"""
Cyclic Redundancy Check

A CRC treats a message as a polynomial over GF(2), the field {0, 1} where adding is XOR: the bits
1101 are x^3 + x^2 + 1. To protect a message M(x) with a generator G(x) of degree r, append r zero
bits (multiply by x^r), divide by G(x) and keep the remainder R(x): those r bits are the CRC. The
codeword M(x) x^r + R(x) is then a multiple of G(x), and a receiver that finds a nonzero
remainder knows the data changed. It does not know where: a CRC detects, it does not correct.

This module builds the CRC in three steps, each checked against the one before:

1. long_division: the teaching form. The message bits with r zeros appended, and the generator
   slid under every leading 1 and XORed in. The last r bits are the remainder.
2. shift_register: the same remainder from an r-bit register that takes one message bit per
   step, with no zeros appended.
3. The parametrised CRC of the Rocksoft model (width, poly, init, refin, refout, xorout), which
   covers the standard CRCs: Crc and checksum, bit by bit; and CRC-32 as zlib, gzip, PNG and
   Ethernet use it, both bitwise (crc32_bitwise) and with a 256-entry table (crc32_table_driven).

Bit order: a list of bits is written highest power first, as in long division; the generator
includes its leading x^r term, so 1011 is x^3 + x + 1. CrcParams.poly is the generator without
that term, in the usual "normal" form: CRC-32 is width 32, poly 0x04C11DB7. Its reflected form,
0xEDB88320, is the same polynomial with the bits in the opposite order; the reflected algorithm
shifts right and reads each byte from its lowest bit.

What a CRC detects (G of degree r, with a constant term 1):
- every single-bit error;
- every two-bit error in a codeword no longer than the period of G, the smallest e with
  x^e + 1 a multiple of G: 2^32 - 1 bits for CRC-32;
- every error with an odd number of flipped bits when (x + 1) divides G;
- every burst of at most r bits; a longer burst slips through with probability 2^-(r-1) at
  length r + 1 and 2^-r beyond.

It is not a cryptographic hash: the CRC is affine in the message bits, so crc32_forge finds the
four bytes that give any chosen CRC-32.
"""

from typing import List, NamedTuple, Sequence

MAX_WIDTH = 64

# CRC-32 as zlib, gzip, PNG and Ethernet compute it: the generator without its x^32 term, in
# normal form (highest power first) and reflected (lowest power first).
CRC32_POLY = 0x04C11DB7
CRC32_POLY_REFLECTED = 0xEDB88320
_MASK32 = 0xFFFFFFFF


class Division(NamedTuple):
    """The result of long_division: both lists are written highest power first."""

    # One bit per message bit: 1 where the generator was subtracted (XORed) under that bit.
    quotient: List[int]
    # The r bits left after the last subtraction: the CRC.
    remainder: List[int]


class CrcParams(NamedTuple):
    """A CRC in the Rocksoft model, the format of the catalogue of standard CRCs.

    width: the number of bits in the CRC (the degree r of the generator), 1 to 64.
    poly: the generator without its x^width term, highest power in the top bit.
    init: the register before the first bit.
    refin: read each byte from its lowest bit (True) or from its highest bit (False).
    refout: reverse the register's bits before the final XOR.
    xorout: XORed into the register at the end.
    check: the published CRC of the nine ASCII bytes b"123456789"; it is not used to compute.
    """

    name: str
    width: int
    poly: int
    init: int
    refin: bool
    refout: bool
    xorout: int
    check: int


CRC5_USB = CrcParams("CRC-5/USB", 5, 0x05, 0x1F, True, True, 0x1F, 0x19)
CRC8_SMBUS = CrcParams("CRC-8/SMBUS", 8, 0x07, 0x00, False, False, 0x00, 0xF4)
CRC16_ARC = CrcParams("CRC-16/ARC", 16, 0x8005, 0x0000, True, True, 0x0000, 0xBB3D)
CRC16_CCITT_FALSE = CrcParams("CRC-16/CCITT-FALSE", 16, 0x1021, 0xFFFF, False, False, 0x0000, 0x29B1)
CRC16_XMODEM = CrcParams("CRC-16/XMODEM", 16, 0x1021, 0x0000, False, False, 0x0000, 0x31C3)
CRC32 = CrcParams("CRC-32", 32, CRC32_POLY, _MASK32, True, True, _MASK32, 0xCBF43926)
CRC32_BZIP2 = CrcParams("CRC-32/BZIP2", 32, CRC32_POLY, _MASK32, False, False, _MASK32, 0xFC891918)
CRC32C = CrcParams("CRC-32C", 32, 0x1EDC6F41, _MASK32, True, True, _MASK32, 0xE3069283)
CRC64_XZ = CrcParams(
    "CRC-64/XZ", 64, 0x42F0E1EBA9EA3693, 0xFFFFFFFFFFFFFFFF, True, True, 0xFFFFFFFFFFFFFFFF, 0x995DC9BBDF1939FA
)
STANDARDS = (CRC5_USB, CRC8_SMBUS, CRC16_ARC, CRC16_CCITT_FALSE, CRC16_XMODEM, CRC32, CRC32_BZIP2, CRC32C, CRC64_XZ)


# ---------- checks ----------


def _hex(value: int) -> str:
    """0x1FF, or -0x1 for a negative value: the form the C++ and Go messages use."""
    return f"0x{value:X}" if value >= 0 else f"-0x{-value:X}"


def _check_bits(bits: Sequence[int], what: str) -> None:
    """Raise ValueError unless every value is 0 or 1 (an int or a bool: 1.0 and "1" are not)."""
    if set(bits) <= {0, 1} and set(map(type, bits)) <= {int, bool}:
        return
    for i, bit in enumerate(bits):
        if not isinstance(bit, int) or bit not in (0, 1):
            raise ValueError(f"{what}[{i}] = {bit!r} is not a bit: every bit must be 0 or 1")


def _check_generator(generator: Sequence[int]) -> None:
    """The bits first, then the length (degree 1 or more), then the leading 1."""
    _check_bits(generator, "generator")
    if len(generator) < 2:
        raise ValueError(f"the generator has {len(generator)} bits, but a generator needs at least 2 (degree 1 or more)")
    if generator[0] != 1:
        raise ValueError(f"the generator starts with 0, but its first bit is the x^{len(generator) - 1} term and must be 1")


def _check_width(width: int) -> None:
    if not isinstance(width, int) or isinstance(width, bool):
        raise TypeError(f"width must be an int, got {type(width).__name__}")
    if width < 1 or width > MAX_WIDTH:
        raise ValueError(f"width = {width}: a CRC here is 1 to {MAX_WIDTH} bits wide")


def _check_fits(value: int, width: int, what: str) -> None:
    """Report a value wider than the CRC instead of masking it."""
    if not isinstance(value, int):
        raise TypeError(f"{what} must be an int, got {type(value).__name__}")
    if value < 0 or value >> width:
        raise ValueError(f"{what} = {_hex(value)} does not fit in {width} bits")


def _check_params(params: CrcParams) -> None:
    _check_width(params.width)
    for what in ("poly", "init", "xorout", "check"):
        _check_fits(getattr(params, what), params.width, what)


def _byte_view(data) -> memoryview:
    """The bytes of a bytes-like object; TypeError for a str, an int or a list."""
    return memoryview(data).cast("B")


# ---------- 1. long division, the teaching form ----------


def _subtract(bits: List[int], at: int, generator: Sequence[int]) -> None:
    """XOR the generator into bits[at:at + len(generator)]: one step of the long division."""
    for j, g in enumerate(generator):
        bits[at + j] ^= g


def long_division(message: Sequence[int], generator: Sequence[int]) -> Division:
    """Divide message(x) * x^r by generator(x) over GF(2), on bits: O(n r).

    r = len(generator) - 1. The message gets r zero bits appended; then for each message bit
    from the left, if the running bit there is 1, the generator is XORed in under it (that
    quotient bit is 1), and if it is 0 the generator is skipped (quotient bit 0). After the last
    message bit the r bits left are the remainder, the CRC. An empty message gives r zeros.

    Raises ValueError for a value that is not 0 or 1, a generator shorter than 2 bits or one
    that does not start with 1.
    """
    _check_generator(generator)
    _check_bits(message, "message")
    gen = [int(g) for g in generator]
    r, n = len(gen) - 1, len(message)
    bits = [int(b) for b in message] + [0] * r
    quotient = [0] * n
    for i in range(n):
        if bits[i]:
            quotient[i] = 1
            _subtract(bits, i, gen)
    return Division(quotient, bits[n:])


# ---------- 2. the shift register ----------


def _shift_in(register: int, bit: int, top: int, mask: int, poly: int) -> int:
    """One clock of the register: the bit falling out of the top, XORed with the incoming bit,
    decides whether poly is XORed in after the shift."""
    feedback = (1 if register & top else 0) ^ bit
    register = (register << 1) & mask
    return register ^ poly if feedback else register


def shift_register(message: Sequence[int], generator: Sequence[int]) -> List[int]:
    """The remainder of message(x) * x^r divided by generator(x), from an r-bit register: O(n).

    Each message bit enters at the top: no zeros are appended, because feeding the bit into
    the feedback is the same as having it reach the top r steps later. Returns the r bits of
    the register, highest power first, equal to long_division(message, generator).remainder.
    Raises ValueError like long_division, and for a generator of degree above 64, the size of
    the register in the C++ and Go versions.
    """
    _check_generator(generator)
    _check_bits(message, "message")
    r = len(generator) - 1
    if r > MAX_WIDTH:
        # The C++ and Go registers are 64-bit words; Python keeps the same limit.
        raise ValueError(f"the generator has degree {r}, but the register holds at most {MAX_WIDTH} bits")
    poly = 0
    for g in generator[1:]:
        poly = (poly << 1) | int(g)
    top, mask = 1 << (r - 1), (1 << r) - 1
    register = 0
    for bit in message:
        register = _shift_in(register, int(bit), top, mask, poly)
    return [(register >> (r - 1 - i)) & 1 for i in range(r)]


# ---------- 3. the parametrised CRC ----------


def reflect(value: int, width: int) -> int:
    """The low width bits of value in the opposite order: reflect(0b0001, 4) == 0b1000.

    Raises ValueError for a width outside 1..64 or a value that does not fit in width bits.
    """
    _check_width(width)
    _check_fits(value, width, "value")
    out = 0
    for _ in range(width):
        out = (out << 1) | (value & 1)
        value >>= 1
    return out


_REFLECTED_BYTE = [reflect(b, 8) for b in range(256)]


class Crc:
    """A running CRC with any parameters: update with data in pieces, read value() at any time.

    Crc(CRC16_CCITT_FALSE).update(b"1234").update(b"56789").value() == 0x29B1. The register
    takes the bits of each byte from the highest (refin False) or the lowest (refin True), one
    clock per bit: O(8 n) for n bytes. Raises TypeError or ValueError for parameters outside
    the model (width 1 to 64; poly, init, xorout and check must fit in width bits).
    """

    def __init__(self, params: CrcParams) -> None:
        _check_params(params)
        self.params = params
        self._top = 1 << (params.width - 1)
        self._mask = (1 << params.width) - 1
        self._register = params.init

    def update(self, data) -> "Crc":
        """Feed bytes (bytes, bytearray or memoryview); returns self, so calls chain."""
        p = self.params
        top, mask, poly = self._top, self._mask, p.poly
        register = self._register
        for byte in _byte_view(data):
            if p.refin:
                byte = _REFLECTED_BYTE[byte]
            for i in range(7, -1, -1):
                register = _shift_in(register, (byte >> i) & 1, top, mask, poly)
        self._register = register
        return self

    def value(self) -> int:
        """The CRC of everything fed so far; the running state does not change."""
        p = self.params
        register = reflect(self._register, p.width) if p.refout else self._register
        return register ^ p.xorout


def checksum(data, params: CrcParams) -> int:
    """The CRC of data with the given parameters: Crc(params).update(data).value()."""
    return Crc(params).update(data).value()


# ---------- CRC-32, bitwise and table-driven ----------


def _reflected_step(register: int) -> int:
    """One clock of the reflected CRC-32 register: shift right, and XOR 0xEDB88320 when the bit
    shifted out was 1."""
    return (register >> 1) ^ CRC32_POLY_REFLECTED if register & 1 else register >> 1


def make_crc32_table() -> List[int]:
    """table[i] is the register after 8 clocks starting from i: what byte i contributes. O(256 * 8)."""
    table = []
    for i in range(256):
        register = i
        for _ in range(8):
            register = _reflected_step(register)
        table.append(register)
    return table


CRC32_TABLE = make_crc32_table()
# The top byte of CRC32_TABLE[i] is different for every i, so it names i: crc32_forge runs the
# table step backwards with it.
_CRC32_INDEX_OF_TOP = [0] * 256
for _i, _entry in enumerate(CRC32_TABLE):
    _CRC32_INDEX_OF_TOP[_entry >> 24] = _i


def _check_crc32(value: int, what: str) -> None:
    _check_fits(value, 32, what)


def crc32_bitwise(data, value: int = 0) -> int:
    """CRC-32 (zlib, gzip, PNG, Ethernet), one bit at a time: O(8 n).

    The register starts at value XOR 0xFFFFFFFF, takes each byte into its low bits, and clocks
    8 times; the result is the register XOR 0xFFFFFFFF. value is the CRC of the data before, so
    crc32_bitwise(b, crc32_bitwise(a)) == crc32_bitwise(a + b), as with zlib.crc32. Raises
    TypeError for data that is not bytes-like and ValueError for a value outside 0..0xFFFFFFFF.
    """
    _check_crc32(value, "value")
    register = value ^ _MASK32
    for byte in _byte_view(data):
        register ^= byte
        for _ in range(8):
            register = _reflected_step(register)
    return register ^ _MASK32


def crc32_table_driven(data, value: int = 0) -> int:
    """CRC-32 with one table lookup per byte: O(n), equal to crc32_bitwise.

    The low byte of the register XOR the data byte picks the entry; the other three bytes shift
    down by 8 and are XORed with it. Raises like crc32_bitwise.
    """
    _check_crc32(value, "value")
    table = CRC32_TABLE
    register = value ^ _MASK32
    for byte in _byte_view(data):
        register = (register >> 8) ^ table[(register ^ byte) & 0xFF]
    return register ^ _MASK32


def crc32_forge(prefix, target: int) -> bytes:
    """The 4 bytes that, appended to prefix, make the CRC-32 equal target. O(len(prefix)).

    Appending 4 bytes p (little-endian) to a prefix whose register is s gives the register Z(s
    XOR p), where Z clocks in 4 zero bytes and can be undone: the top byte of a table entry
    names its index. So p = Z^-1(target register) XOR s. Any message can be given any CRC-32
    this way, which is why a CRC is no defence against someone who changes data on purpose.
    Raises like crc32_bitwise.
    """
    _check_crc32(target, "target")
    start = crc32_table_driven(prefix) ^ _MASK32
    register = target ^ _MASK32
    for _ in range(4):
        index = _CRC32_INDEX_OF_TOP[register >> 24]
        register = ((register ^ CRC32_TABLE[index]) << 8) | index
    return (register ^ start).to_bytes(4, "little")


def _bits_text(bits: Sequence[int]) -> str:
    return "".join(str(b) for b in bits)


def main() -> None:
    message = [int(c) for c in "11010011101100"]
    generator = [1, 0, 1, 1]
    div = long_division(message, generator)
    print(f"long division: {_bits_text(message)} + 000 divided by 1011 -> quotient {_bits_text(div.quotient)}, remainder {_bits_text(div.remainder)}")
    print(f"shift register: remainder {_bits_text(shift_register(message, generator))}")
    print(f"codeword {_bits_text(message + div.remainder)} -> remainder {_bits_text(long_division(message + div.remainder, generator).remainder)}")

    data = b"123456789"
    print(f"CRC-32 of {data!r}: bitwise 0x{crc32_bitwise(data):08X}, table-driven 0x{crc32_table_driven(data):08X}")
    for p in STANDARDS:
        digits = (p.width + 3) // 4
        print(f"{p.name:<20} width {p.width:2}  poly 0x{p.poly:0{digits}X}  check 0x{checksum(data, p):0{digits}X} (published 0x{p.check:0{digits}X})")
    print(f"in two pieces: 0x{crc32_table_driven(b'56789', crc32_table_driven(b'1234')):08X}")

    sent = b"Pay Alice 100 euros."
    forged = b"Pay Mallory 900 euros." + crc32_forge(b"Pay Mallory 900 euros.", crc32_table_driven(sent))
    print(f"{sent!r} and {forged!r}: both have CRC-32 0x{crc32_table_driven(sent):08X} 0x{crc32_table_driven(forged):08X}")


if __name__ == "__main__":
    main()
