"""
Unit tests for the Cyclic Redundancy Check: long division against the shift register, the
parametrised CRC against every published check value and against the long division, CRC-32
bitwise and table-driven against zlib.crc32, the incremental use, the detection guarantees
(checked exhaustively on CRC-8 and a toy generator, and on real CRC-16 and CRC-32 codewords),
the forged collision, the edge cases and the work (table lookups and register clocks).
"""

import binascii
import gzip
import itertools
import lzma
import random
import unittest
import zlib

import cyclic_redundancy_check as module
from cyclic_redundancy_check import (
    CRC5_USB,
    CRC8_SMBUS,
    CRC16_ARC,
    CRC16_CCITT_FALSE,
    CRC16_XMODEM,
    CRC32,
    CRC32_BZIP2,
    CRC32_POLY,
    CRC32_POLY_REFLECTED,
    CRC32_TABLE,
    CRC32C,
    CRC64_XZ,
    STANDARDS,
    Crc,
    CrcParams,
    Division,
    checksum,
    crc32_bitwise,
    crc32_forge,
    crc32_table_driven,
    long_division,
    make_crc32_table,
    reflect,
    shift_register,
)


def bits(s):
    return [int(c) for c in s]


def text(bs):
    return "".join(str(b) for b in bs)


def value_of(bs):
    """The bits, highest power first, as an int."""
    out = 0
    for b in bs:
        out = (out << 1) | b
    return out


def bits_of(value, width):
    return [(value >> (width - 1 - i)) & 1 for i in range(width)]


def by_name(name):
    return next(p for p in STANDARDS if p.name == name)


def generator_bits(params):
    """The generator with its x^width term: 1 followed by poly in width bits."""
    return [1] + bits_of(params.poly, params.width)


def random_bytes(rng, n):
    return bytes(rng.randrange(256) for _ in range(n))


# ---------- polynomials over GF(2) as ints, bit i = the coefficient of x^i ----------


def gf2_mul(a, b):
    out = 0
    while b:
        if b & 1:
            out ^= a
        a <<= 1
        b >>= 1
    return out


def gf2_mod(a, g):
    dg = g.bit_length() - 1
    while a and a.bit_length() - 1 >= dg:
        a ^= g << (a.bit_length() - 1 - dg)
    return a


def gf2_pow_mod(base, e, g):
    out, base = 1, gf2_mod(base, g)
    while e:
        if e & 1:
            out = gf2_mod(gf2_mul(out, base), g)
        base = gf2_mod(gf2_mul(base, base), g)
        e >>= 1
    return out


def period(g):
    """The smallest e > 0 with x^e = 1 mod g, by stepping x^1, x^2, ... (g with a constant term)."""
    e, power = 1, gf2_mod(2, g)
    while power != 1:
        power = gf2_mod(power << 1, g)
        e += 1
    return e


def message_bits(data, refin):
    """The bits of data in the order the CRC reads them: each byte from its highest bit, or
    from its lowest bit when refin."""
    out = []
    for byte in data:
        out.extend(((byte >> i) & 1) for i in (range(8) if refin else range(7, -1, -1)))
    return out


def crc_by_long_division(data, params):
    """The parametrised CRC rebuilt from long_division: read the bits as the CRC does, XOR init
    into the first width of them, divide, then reflect (refout) and XOR xorout. Needs at least
    width message bits, so that init lands inside the message."""
    msg = message_bits(data, params.refin)
    assert len(msg) >= params.width
    for i, b in enumerate(bits_of(params.init, params.width)):
        msg[i] ^= b
    register = value_of(long_division(msg, generator_bits(params)).remainder)
    if params.refout:
        register = reflect(register, params.width)
    return register ^ params.xorout


# ---------- codewords on bits, for the detection tests ----------

CRC8_GENERATOR = generator_bits(CRC8_SMBUS)  # x^8 + x^2 + x + 1 = 100000111
TOY_GENERATOR = bits("1011")  # x^3 + x + 1


def codeword(message, generator):
    return list(message) + shift_register(message, generator)


def undetected(word, error, generator):
    """The receiver recomputes the CRC of the received message bits and compares it with the
    received CRC bits; True when they agree although the word changed."""
    r = len(generator) - 1
    received = [w ^ e for w, e in zip(word, error)]
    return shift_register(received[:-r], generator) == received[-r:]


def syndrome(word, error, generator):
    """What the receiver sees: the recomputed CRC XOR the received CRC (zero when it accepts)."""
    r = len(generator) - 1
    received = [w ^ e for w, e in zip(word, error)]
    return [a ^ b for a, b in zip(shift_register(received[:-r], generator), received[-r:])]


def burst_patterns(size):
    """Every burst pattern of exactly `size` bits: first and last bit 1, the inside free."""
    if size == 1:
        yield [1]
        return
    for inside in itertools.product((0, 1), repeat=size - 2):
        yield [1, *inside, 1]


def place(pattern, at, length):
    error = [0] * length
    error[at : at + len(pattern)] = pattern
    return error


# ---------- codewords on bytes, for CRC-16 and CRC-32 ----------


def flip_bit(word, k, reflected):
    """Flip bit k of a byte codeword in the CRC's own bit order: for a reflected CRC the bits
    of each byte are read from the lowest, otherwise from the highest."""
    word[k // 8] ^= 1 << (k % 8 if reflected else 7 - k % 8)


def crc32_codeword(data):
    """data followed by its CRC-32, least significant byte first, as zlib and Ethernet send it."""
    return bytearray(data + crc32_table_driven(data).to_bytes(4, "little"))


def crc32_accepts(word):
    return crc32_table_driven(bytes(word[:-4])) == int.from_bytes(word[-4:], "little")


def ccitt_codeword(data):
    """data followed by its CRC-16/CCITT-FALSE, most significant byte first."""
    return bytearray(data + checksum(data, CRC16_CCITT_FALSE).to_bytes(2, "big"))


def ccitt_accepts(word):
    return checksum(bytes(word[:-2]), CRC16_CCITT_FALSE) == int.from_bytes(word[-2:], "big")


# PINNED (generated from this module): (standard, data as hex, CRC)
PINNED_CRC = [
    ("CRC-5/USB", "313233343536373839", 0x19),
    ("CRC-8/SMBUS", "313233343536373839", 0xF4),
    ("CRC-16/ARC", "313233343536373839", 0xBB3D),
    ("CRC-16/CCITT-FALSE", "313233343536373839", 0x29B1),
    ("CRC-16/XMODEM", "313233343536373839", 0x31C3),
    ("CRC-32", "313233343536373839", 0xCBF43926),
    ("CRC-32/BZIP2", "313233343536373839", 0xFC891918),
    ("CRC-32C", "313233343536373839", 0xE3069283),
    ("CRC-64/XZ", "313233343536373839", 0x995DC9BBDF1939FA),
    ("CRC-5/USB", "", 0x0),
    ("CRC-8/SMBUS", "", 0x0),
    ("CRC-16/ARC", "", 0x0),
    ("CRC-16/CCITT-FALSE", "", 0xFFFF),
    ("CRC-16/XMODEM", "", 0x0),
    ("CRC-32", "", 0x0),
    ("CRC-32/BZIP2", "", 0x0),
    ("CRC-32C", "", 0x0),
    ("CRC-64/XZ", "", 0x0),
    ("CRC-5/USB", "3a3007c9c7", 0x12),
    ("CRC-8/SMBUS", "1d77b7", 0xF6),
    ("CRC-16/ARC", "fd", 0x81C1),
    ("CRC-16/CCITT-FALSE", "f789", 0x97F8),
    ("CRC-16/XMODEM", "173f74", 0xED4B),
    ("CRC-32", "d2d6d7ad542caa7263d90f495d", 0x912E2FC5),
    ("CRC-32/BZIP2", "c0c1849e717389f1bf6b1f61752b242c30b93a03c9", 0x511CF901),
    ("CRC-32C", "0397cebda5541670346a6fc1d5ccf718bda518cddc", 0xD93F0DB6),
    ("CRC-64/XZ", "ea1e12dcf05e1fcdfd1d9b86d341a6f914132d4ade", 0xD41D5FE9FE3546CA),
    ("CRC-32", "00", 0xD202EF8D),
    ("CRC-32", "ff", 0xFF000000),
    ("CRC-32", "0000000000000000", 0x6522DF69),
    ("CRC-32", "ffffffff", 0xFFFFFFFF),
    ("CRC-32", "54686520717569636b2062726f776e20666f78206a756d7073206f76657220746865206c617a7920646f67", 0x414FA339),
]
# (message, generator, quotient, remainder)
PINNED_DIVISION = [
    ("11010011101100", "1011", "11110001111100", "100"),
    ("", "1011", "", "000"),
    ("1", "11", "1", "1"),
    ("11010011101100100", "1011", "11110001111100000", "000"),
    ("10110", "100000111", "10110", "01100010"),
    ("11001100", "10010001", "11010111", "0100111"),
    ("01000100110010110001", "110001", "01111010000100101111", "11111"),
    ("011011110011000111010100", "10111", "011110011110100001001011", "0001"),
    ("00100011101011", "1110011", "00110101000110", "101010"),
]
# (prefix as hex, target CRC-32, the 4 forged bytes as hex)
PINNED_FORGE = [
    ("", 0x00000000, "9d0ad96d"),
    ("506179204d616c6c6f727920393030206575726f732e", 0x894D9C4C, "9cd22a88"),
    ("313233343536373839", 0xDEADBEEF, "e5e1d0cd"),
    ("471daab2992e569f006932", 0x3C19C840, "e8d08d61"),
]
# (index, CRC32_TABLE[index])
PINNED_TABLE = [(0x00, 0x00000000), (0x01, 0x77073096), (0x02, 0xEE0E612C), (0x03, 0x990951BA), (0x80, 0xEDB88320), (0xCE, 0x7CDCEFB7), (0xFF, 0x2D02EF8D)]


class TestLongDivision(unittest.TestCase):
    def test_worked_example(self):
        div = long_division(bits("11010011101100"), bits("1011"))
        self.assertEqual(div, Division(bits("11110001111100"), bits("100")))
        self.assertEqual(text(shift_register(bits("11010011101100"), bits("1011"))), "100")

    def test_the_codeword_leaves_remainder_zero(self):
        rng = random.Random(1)
        for _ in range(300):
            gen = [1] + [rng.randint(0, 1) for _ in range(rng.randint(1, 16))]
            msg = [rng.randint(0, 1) for _ in range(rng.randint(0, 64))]
            rem = long_division(msg, gen).remainder
            self.assertEqual(long_division(msg + rem, gen).remainder, [0] * (len(gen) - 1))

    def test_message_times_x_r_is_quotient_times_generator_plus_remainder(self):
        rng = random.Random(2)
        for _ in range(300):
            gen = [1] + [rng.randint(0, 1) for _ in range(rng.randint(1, 16))]
            msg = [rng.randint(0, 1) for _ in range(rng.randint(0, 64))]
            r = len(gen) - 1
            q, rem = long_division(msg, gen)
            self.assertEqual(len(q), len(msg))
            self.assertEqual(len(rem), r)
            self.assertEqual(value_of(msg) << r, gf2_mul(value_of(q), value_of(gen)) ^ value_of(rem))

    def test_empty_message_gives_r_zeros(self):
        self.assertEqual(long_division([], bits("1011")), Division([], [0, 0, 0]))
        self.assertEqual(shift_register([], bits("100000111")), [0] * 8)

    def test_generator_x_plus_1_gives_the_parity_bit(self):
        rng = random.Random(3)
        for _ in range(100):
            msg = [rng.randint(0, 1) for _ in range(rng.randint(0, 40))]
            self.assertEqual(long_division(msg, [1, 1]).remainder, [sum(msg) % 2])
            self.assertEqual(shift_register(msg, [1, 1]), [sum(msg) % 2])


class TestShiftRegister(unittest.TestCase):
    def test_equals_long_division_on_every_short_message(self):
        for gen in (bits("11"), bits("1011"), bits("10011"), bits("100000111"), bits("110")):
            for n in range(0, 11):
                for msg in itertools.product((0, 1), repeat=n):
                    self.assertEqual(shift_register(list(msg), gen), long_division(list(msg), gen).remainder, (msg, gen))

    def test_equals_long_division_on_random_inputs(self):
        rng = random.Random(4)
        for _ in range(500):
            gen = [1] + [rng.randint(0, 1) for _ in range(rng.randint(1, 32))]
            msg = [rng.randint(0, 1) for _ in range(rng.randint(0, 200))]
            self.assertEqual(shift_register(msg, gen), long_division(msg, gen).remainder)


class TestParametrisedCrc(unittest.TestCase):
    def test_every_published_check_value(self):
        for p in STANDARDS:
            self.assertEqual(checksum(b"123456789", p), p.check, p.name)
        self.assertEqual(len(STANDARDS), 9)

    def test_parameters_of_crc32_and_crc16_ccitt_false(self):
        self.assertEqual(tuple(CRC32), ("CRC-32", 32, 0x04C11DB7, 0xFFFFFFFF, True, True, 0xFFFFFFFF, 0xCBF43926))
        self.assertEqual(tuple(CRC16_CCITT_FALSE), ("CRC-16/CCITT-FALSE", 16, 0x1021, 0xFFFF, False, False, 0, 0x29B1))
        self.assertEqual(reflect(CRC32_POLY, 32), CRC32_POLY_REFLECTED)

    def test_against_python_standard_library(self):
        rng = random.Random(5)
        for n in list(range(0, 40)) + [100, 1000]:
            data = random_bytes(rng, n)
            self.assertEqual(checksum(data, CRC32), zlib.crc32(data))
            self.assertEqual(checksum(data, CRC16_XMODEM), binascii.crc_hqx(data, 0))
            self.assertEqual(checksum(data, CRC16_CCITT_FALSE), binascii.crc_hqx(data, 0xFFFF))

    def test_crc64_xz_is_the_check_field_of_an_xz_file(self):
        # An .xz stream with CHECK_CRC64 stores the CRC-64 of the data, least significant byte
        # first, right after the compressed block; its index then starts with a 0 byte.
        rng = random.Random(6)
        for n in (1, 9, 100, 3000):
            data = random_bytes(rng, n)
            stream = lzma.compress(data, format=lzma.FORMAT_XZ, check=lzma.CHECK_CRC64)
            self.assertIn(checksum(data, CRC64_XZ).to_bytes(8, "little") + b"\x00", stream)

    def test_equals_the_long_division_of_the_message(self):
        rng = random.Random(7)
        for p in STANDARDS:
            for n in range(p.width // 8 + 1, p.width // 8 + 12):
                data = random_bytes(rng, n)
                self.assertEqual(checksum(data, p), crc_by_long_division(data, p), (p.name, n))

    def test_crc32_is_the_long_division_of_the_reflected_message(self):
        # Read each byte from its lowest bit, complement the first 32 bits (init), divide by
        # x^32 + 0x04C11DB7, reverse the remainder (refout) and complement it (xorout).
        data = b"123456789"
        msg = []
        for byte in data:
            msg.extend((byte >> i) & 1 for i in range(8))
        msg = [b ^ 1 if i < 32 else b for i, b in enumerate(msg)]
        rem = long_division(msg, [1] + bits_of(0x04C11DB7, 32)).remainder
        self.assertEqual(reflect(value_of(rem), 32) ^ 0xFFFFFFFF, 0xCBF43926)

    def test_the_empty_input(self):
        for p in STANDARDS:
            expected = (reflect(p.init, p.width) if p.refout else p.init) ^ p.xorout
            self.assertEqual(checksum(b"", p), expected, p.name)
        self.assertEqual(checksum(b"", CRC32), 0)
        self.assertEqual(checksum(b"", CRC16_CCITT_FALSE), 0xFFFF)

    def test_width_1_is_the_parity_of_the_bits(self):
        parity = CrcParams("CRC-1", 1, 1, 0, False, False, 0, 1)
        rng = random.Random(8)
        for n in range(0, 30):
            data = random_bytes(rng, n)
            self.assertEqual(checksum(data, parity), sum(bin(b).count("1") for b in data) % 2)
        self.assertEqual(checksum(b"123456789", parity), 1)

    def test_widths_that_are_not_a_multiple_of_8(self):
        rng = random.Random(9)
        for width in (1, 3, 5, 7, 12, 31, 33, 63):
            p = CrcParams("custom", width, rng.randrange(1 << width) | 1, rng.randrange(1 << width), rng.random() < 0.5, rng.random() < 0.5, rng.randrange(1 << width), 0)
            for n in range(width // 8 + 1, width // 8 + 5):
                data = random_bytes(rng, n)
                self.assertEqual(checksum(data, p), crc_by_long_division(data, p), width)
                self.assertLess(checksum(data, p), 1 << width)

    def test_inputs_that_are_bytes_like(self):
        self.assertEqual(checksum(bytearray(b"123456789"), CRC32), 0xCBF43926)
        self.assertEqual(checksum(memoryview(b"123456789"), CRC32), 0xCBF43926)


class TestIncremental(unittest.TestCase):
    def test_every_split_gives_the_same_value_for_every_standard(self):
        rng = random.Random(10)
        for p in STANDARDS:
            data = random_bytes(rng, 24)
            whole = checksum(data, p)
            for cut in range(len(data) + 1):
                self.assertEqual(Crc(p).update(data[:cut]).update(data[cut:]).value(), whole, (p.name, cut))

    def test_many_pieces_and_empty_pieces(self):
        rng = random.Random(11)
        data = random_bytes(rng, 200)
        running = Crc(CRC64_XZ)
        at = 0
        while at < len(data):
            step = rng.randint(0, 9)
            running.update(data[at : at + step])
            at += step
        self.assertEqual(running.value(), checksum(data, CRC64_XZ))

    def test_value_does_not_disturb_the_running_crc(self):
        running = Crc(CRC16_CCITT_FALSE).update(b"1234")
        self.assertEqual(running.value(), checksum(b"1234", CRC16_CCITT_FALSE))
        self.assertEqual(running.update(b"56789").value(), 0x29B1)
        self.assertEqual(running.value(), 0x29B1)

    def test_crc32_chains_like_zlib(self):
        rng = random.Random(12)
        data = random_bytes(rng, 64)
        whole = zlib.crc32(data)
        for cut in range(len(data) + 1):
            for f in (crc32_bitwise, crc32_table_driven):
                self.assertEqual(f(data[cut:], f(data[:cut])), whole)
            self.assertEqual(crc32_table_driven(data[cut:], zlib.crc32(data[:cut])), whole)
        self.assertEqual(crc32_table_driven(b"56789", crc32_table_driven(b"1234")), 0xCBF43926)


class TestCrc32(unittest.TestCase):
    def test_check_value(self):
        self.assertEqual(crc32_bitwise(b"123456789"), 0xCBF43926)
        self.assertEqual(crc32_table_driven(b"123456789"), 0xCBF43926)

    def test_both_equal_zlib_on_seeded_random_inputs(self):
        # The milestone's exit criterion: many lengths, the empty input included.
        rng = random.Random(13)
        lengths = list(range(0, 130)) + [255, 256, 257, 1000, 1023, 4096, 10007]
        for n in lengths:
            data = random_bytes(rng, n)
            want = zlib.crc32(data)
            self.assertEqual(crc32_table_driven(data), want, n)
            if n <= 4096:
                self.assertEqual(crc32_bitwise(data), want, n)
            start = rng.randrange(2**32)
            self.assertEqual(crc32_table_driven(data, start), zlib.crc32(data, start))
        self.assertEqual(crc32_bitwise(b""), 0)
        self.assertEqual(crc32_table_driven(b""), 0)

    def test_equals_the_parametrised_crc(self):
        rng = random.Random(14)
        for n in range(0, 50):
            data = random_bytes(rng, n)
            self.assertEqual(crc32_bitwise(data), checksum(data, CRC32))

    def test_the_table(self):
        self.assertEqual(make_crc32_table(), CRC32_TABLE)
        self.assertEqual(len(CRC32_TABLE), 256)
        for i, entry in enumerate(CRC32_TABLE):
            register = i
            for _ in range(8):
                register = (register >> 1) ^ 0xEDB88320 if register & 1 else register >> 1
            self.assertEqual(entry, register, i)
        # The top bytes of the entries are all different: crc32_forge relies on it.
        self.assertEqual(sorted(entry >> 24 for entry in CRC32_TABLE), list(range(256)))

    def test_table_equals_bitwise_for_every_byte_value(self):
        rng = random.Random(15)
        starts = [0, 0xFFFFFFFF] + [rng.randrange(2**32) for _ in range(6)]
        for b in range(256):
            for start in starts:
                one = bytes([b])
                self.assertEqual(crc32_table_driven(one, start), crc32_bitwise(one, start), (b, start))
                self.assertEqual(crc32_table_driven(one, start), zlib.crc32(one, start))

    def test_known_values(self):
        self.assertEqual(crc32_table_driven(b"The quick brown fox jumps over the lazy dog"), 0x414FA339)
        self.assertEqual(crc32_table_driven(b"IEND"), 0xAE426082)  # the last chunk of every PNG file

    def test_gzip_stores_this_crc(self):
        rng = random.Random(16)
        for n in (0, 1, 100, 5000):
            data = random_bytes(rng, n)
            self.assertEqual(int.from_bytes(gzip.compress(data)[-8:-4], "little"), crc32_table_driven(data))

    def test_a_codeword_with_its_crc_appended_has_a_constant_crc(self):
        rng = random.Random(17)
        for n in range(0, 40):
            word = crc32_codeword(random_bytes(rng, n))
            self.assertEqual(crc32_table_driven(bytes(word)), 0x2144DF1C)

    def test_linearity_for_messages_of_equal_length(self):
        rng = random.Random(18)
        for n in range(0, 40):
            a, b, c = (random_bytes(rng, n) for _ in range(3))
            mixed = bytes(x ^ y ^ z for x, y, z in zip(a, b, c))
            self.assertEqual(crc32_table_driven(mixed), crc32_table_driven(a) ^ crc32_table_driven(b) ^ crc32_table_driven(c))


class TestForge(unittest.TestCase):
    def test_two_messages_with_the_same_crc32(self):
        sent = b"Pay Alice 100 euros."
        prefix = b"Pay Mallory 900 euros."
        forged = prefix + crc32_forge(prefix, crc32_table_driven(sent))
        self.assertNotEqual(forged, sent)
        self.assertEqual(crc32_table_driven(forged), crc32_table_driven(sent))
        self.assertEqual(zlib.crc32(forged), zlib.crc32(sent))

    def test_any_prefix_reaches_any_target(self):
        rng = random.Random(19)
        for n in list(range(0, 20)) + [100, 1000]:
            prefix = random_bytes(rng, n)
            for target in (0, 0xFFFFFFFF, rng.randrange(2**32)):
                suffix = crc32_forge(prefix, target)
                self.assertEqual(len(suffix), 4)
                self.assertEqual(zlib.crc32(prefix + suffix), target)

    def test_target_out_of_range(self):
        for target in (-1, 2**32):
            with self.assertRaisesRegex(ValueError, r"target = -?0x[0-9A-F]+ does not fit in 32 bits"):
                crc32_forge(b"", target)


class TestDetection(unittest.TestCase):
    """What a CRC always detects, and what slips through, by running the code."""

    def test_every_single_bit_error(self):
        rng = random.Random(20)
        for gen in (CRC8_GENERATOR, TOY_GENERATOR, bits("11")):
            word = codeword([rng.randint(0, 1) for _ in range(255)], gen)
            for k in range(len(word)):
                self.assertFalse(undetected(word, place([1], k, len(word)), gen), (gen, k))
        data = random_bytes(rng, 64)
        for k in range(8 * 68):
            word = crc32_codeword(data)
            flip_bit(word, k, True)
            self.assertFalse(crc32_accepts(word), k)

    def test_the_periods_of_the_generators(self):
        self.assertEqual(period(value_of(CRC8_GENERATOR)), 127)
        self.assertEqual(period(0b1011), 7)
        self.assertEqual(period((1 << 16) | 0x1021), 32767)
        self.assertEqual(period((1 << 16) | 0x8005), 32767)
        # CRC-32's generator is primitive: x has order 2^32 - 1, so no x^d + 1 with a smaller d
        # is a multiple of it. 2^32 - 1 = 3 * 5 * 17 * 257 * 65537, and x^((2^32 - 1) / p) is not 1.
        g = (1 << 32) | CRC32_POLY
        n = 2**32 - 1
        self.assertEqual(3 * 5 * 17 * 257 * 65537, n)
        self.assertEqual(gf2_pow_mod(2, n, g), 1)
        for p in (3, 5, 17, 257, 65537):
            self.assertNotEqual(gf2_pow_mod(2, n // p, g), 1, p)

    def test_every_two_bit_error_within_the_period_of_crc8(self):
        # Period 127: in a codeword of 127 bits every pair is caught; at 128 bits the pair
        # (0, 127) is x^127 + 1, a multiple of the generator, and slips through.
        rng = random.Random(21)
        for length, missed in ((127, []), (128, [(0, 127)])):
            word = codeword([rng.randint(0, 1) for _ in range(length - 8)], CRC8_GENERATOR)
            got = []
            for i, j in itertools.combinations(range(length), 2):
                error = [0] * length
                error[i] = error[j] = 1
                if undetected(word, error, CRC8_GENERATOR):
                    got.append((i, j))
            self.assertEqual(got, missed, length)

    def test_two_bit_error_at_the_period_of_crc16_slips_through(self):
        # CRC-16/CCITT-FALSE has period 32767. A codeword of 4094 data bytes and 2 CRC bytes has
        # 32768 bits: flips at its first and last bit are 32767 apart and go unseen, and any two
        # flips closer together are caught.
        rng = random.Random(22)
        word = ccitt_codeword(random_bytes(rng, 4094))
        self.assertEqual(len(word) * 8, 32768)
        far = bytearray(word)
        flip_bit(far, 0, False)
        flip_bit(far, 32767, False)
        self.assertTrue(ccitt_accepts(far))
        near = bytearray(word)
        flip_bit(near, 1, False)
        flip_bit(near, 32767, False)
        self.assertFalse(ccitt_accepts(near))

    def test_two_bit_errors_in_crc32_codewords(self):
        rng = random.Random(23)
        data = random_bytes(rng, 256)
        for _ in range(1500):
            word = crc32_codeword(data)
            i, j = rng.sample(range(8 * len(word)), 2)
            flip_bit(word, i, True)
            flip_bit(word, j, True)
            self.assertFalse(crc32_accepts(word))

    def test_which_generators_have_x_plus_1_as_a_factor(self):
        # (x + 1) divides G exactly when G(1) = 0, when G has an even number of terms.
        has = {p.name: bin((1 << p.width) | p.poly).count("1") % 2 == 0 for p in STANDARDS}
        self.assertEqual(
            has,
            {
                "CRC-5/USB": False,
                "CRC-8/SMBUS": True,
                "CRC-16/ARC": True,
                "CRC-16/CCITT-FALSE": True,
                "CRC-16/XMODEM": True,
                "CRC-32": False,
                "CRC-32/BZIP2": False,
                "CRC-32C": True,
                "CRC-64/XZ": True,
            },
        )
        for p in STANDARDS:
            g = (1 << p.width) | p.poly
            self.assertEqual(gf2_mod(g, 0b11) == 0, has[p.name], p.name)

    def test_every_odd_number_of_flips_with_x_plus_1(self):
        # CRC-8/SMBUS = (x + 1)(x^7 + x^6 + x^5 + x^4 + x^3 + x^2 + 1): every error pattern of odd
        # weight on a 16-bit codeword is caught, all 32768 of them.
        self.assertEqual(gf2_mul(0b11, 0b11111101), value_of(CRC8_GENERATOR))
        word = codeword([1, 0, 1, 1, 0, 0, 1, 0], CRC8_GENERATOR)
        odd = 0
        for pattern in range(1, 1 << 16):
            if bin(pattern).count("1") % 2:
                odd += 1
                self.assertFalse(undetected(word, bits_of(pattern, 16), CRC8_GENERATOR), pattern)
        self.assertEqual(odd, 32768)

    def test_odd_flips_in_crc16_codewords(self):
        rng = random.Random(24)
        data = random_bytes(rng, 64)
        for _ in range(500):
            word = ccitt_codeword(data)
            for k in rng.sample(range(8 * len(word)), rng.choice([3, 5, 7, 9, 21])):
                flip_bit(word, k, False)
            self.assertFalse(ccitt_accepts(word))

    def test_without_x_plus_1_an_odd_error_can_slip_through(self):
        # x^3 + x + 1 has three terms: the generator itself, shifted anywhere, is a 3-bit error
        # it cannot see. CRC-32 has 15 terms, so it gives no guarantee for odd errors either.
        rng = random.Random(25)
        word = codeword([rng.randint(0, 1) for _ in range(20)], TOY_GENERATOR)
        for at in range(len(word) - 3):
            self.assertTrue(undetected(word, place(TOY_GENERATOR, at, len(word)), TOY_GENERATOR))
        self.assertEqual(bin((1 << 32) | CRC32_POLY).count("1"), 15)

    def test_every_burst_of_at_most_r_bits(self):
        # Every burst of 1 to 8 bits at every position of a 64-bit CRC-8 codeword: 7423 patterns.
        rng = random.Random(26)
        word = codeword([rng.randint(0, 1) for _ in range(56)], CRC8_GENERATOR)
        tried = 0
        for size in range(1, 9):
            for pattern in burst_patterns(size):
                for at in range(0, 64 - size + 1):
                    tried += 1
                    self.assertFalse(undetected(word, place(pattern, at, 64), CRC8_GENERATOR), (size, at))
        self.assertEqual(tried, 7423)

    def test_bursts_in_crc16_and_crc32_codewords(self):
        rng = random.Random(27)
        data = random_bytes(rng, 100)
        for _ in range(1500):
            size = rng.randint(1, 32)
            word = crc32_codeword(data)
            at = rng.randrange(8 * len(word) - size + 1)
            for k in range(at, at + size):
                if k in (at, at + size - 1) or rng.random() < 0.5:
                    flip_bit(word, k, True)
            self.assertFalse(crc32_accepts(word), (size, at))
            size = rng.randint(1, 16)
            word = ccitt_codeword(data)
            at = rng.randrange(8 * len(word) - size + 1)
            for k in range(at, at + size):
                if k in (at, at + size - 1) or rng.random() < 0.5:
                    flip_bit(word, k, False)
            self.assertFalse(ccitt_accepts(word), (size, at))

    def test_the_fraction_of_longer_bursts_that_slip_through(self):
        # CRC-8: a burst of 9 bits slips through only when it equals the generator, 1 of 2^7
        # patterns; a burst of b >= 10 bits when it is G times a polynomial with both ends 1,
        # 2^(b-10) of 2^(b-2) patterns: always 1 in 2^8.
        rng = random.Random(28)
        word = codeword([rng.randint(0, 1) for _ in range(32)], CRC8_GENERATOR)
        counts = {}
        for size in range(9, 17):
            missed = sum(undetected(word, place(p, 5, 40), CRC8_GENERATOR) for p in burst_patterns(size))
            counts[size] = (missed, 2 ** (size - 2))
        self.assertEqual(counts[9], (1, 128))
        for size in range(10, 17):
            self.assertEqual(counts[size], (2 ** (size - 10), 2 ** (size - 2)), size)

    def test_the_fraction_of_all_errors_that_slip_through(self):
        # Every nonzero error pattern on a 16-bit CRC-8 codeword: the multiples of G among them,
        # 2^8 - 1 = 255 of 65535, slip through, 1 in 257.
        word = codeword([0, 1, 1, 0, 1, 0, 0, 1], CRC8_GENERATOR)
        missed = sum(undetected(word, bits_of(e, 16), CRC8_GENERATOR) for e in range(1, 1 << 16))
        self.assertEqual(missed, 255)


class TestWhatACrcDoesNot(unittest.TestCase):
    def test_different_errors_can_leave_the_same_remainder(self):
        # The receiver only learns the remainder of the error. In a 255-bit CRC-8 codeword a
        # flip at i and a flip at i + 127 leave the same one, so it cannot tell where the flip is.
        rng = random.Random(29)
        word = codeword([rng.randint(0, 1) for _ in range(247)], CRC8_GENERATOR)
        for i in range(0, 128):
            one = syndrome(word, place([1], i, 255), CRC8_GENERATOR)
            other = syndrome(word, place([1], i + 127, 255), CRC8_GENERATOR)
            self.assertNotEqual(one, [0] * 8)
            self.assertEqual(one, other, i)

    def test_short_codewords_of_a_primitive_generator_are_a_hamming_code(self):
        # x^3 + x + 1 on 7-bit codewords: 16 codewords at minimum distance 3, and the 7 single
        # flips leave 7 different nonzero remainders, the cyclic Hamming(7, 4) code.
        words = [codeword(list(m), TOY_GENERATOR) for m in itertools.product((0, 1), repeat=4)]
        distances = [sum(a != b for a, b in zip(u, v)) for u, v in itertools.combinations(words, 2)]
        self.assertEqual(min(distances), 3)
        zero = [0] * 7
        seen = {text(syndrome(zero, place([1], k, 7), TOY_GENERATOR)) for k in range(7)}
        self.assertEqual(seen, {text(bits_of(v, 3)) for v in range(1, 8)})


class TestEdgeCases(unittest.TestCase):
    def test_bad_generators(self):
        for gen, message in (
            ([], r"the generator has 0 bits, but a generator needs at least 2 \(degree 1 or more\)"),
            ([1], r"the generator has 1 bits, but a generator needs at least 2"),
            ([0, 1, 1], r"the generator starts with 0, but its first bit is the x\^2 term and must be 1"),
            ([1, 2, 1], r"generator\[1\] = 2 is not a bit: every bit must be 0 or 1"),
        ):
            for f in (long_division, shift_register):
                with self.assertRaisesRegex(ValueError, message):
                    f([1, 0, 1], gen)

    def test_bad_message_bits(self):
        for bad in (2, -1, 1.0, None, "1"):
            for f in (long_division, shift_register):
                with self.assertRaisesRegex(ValueError, r"message\[1\] = .* is not a bit"):
                    f([1, bad, 0], [1, 0, 1, 1])

    def test_the_generator_is_checked_before_the_message(self):
        with self.assertRaisesRegex(ValueError, "the generator starts with 0"):
            long_division([2], [0, 1])

    def test_bools_are_bits_and_tuples_work(self):
        self.assertEqual(long_division((True, False, True), (True, True)), Division([1, 1, 0], [0]))
        self.assertEqual(shift_register((True, True), [1, 1]), [0])
        self.assertTrue(all(type(b) is int for b in long_division([True], [True, False, True]).remainder))

    def test_input_is_not_changed(self):
        msg, gen = [1, 0, 1, 1], [1, 0, 1, 1]
        long_division(msg, gen)
        shift_register(msg, gen)
        self.assertEqual((msg, gen), ([1, 0, 1, 1], [1, 0, 1, 1]))

    def test_the_register_holds_at_most_64_bits(self):
        wide = [1] + [0] * 64 + [1]  # degree 65: long division takes it, the register does not
        self.assertEqual(len(long_division([1, 0, 1], wide).remainder), 65)
        with self.assertRaisesRegex(ValueError, r"the generator has degree 65, but the register holds at most 64 bits"):
            shift_register([1, 0, 1], wide)
        g64 = generator_bits(CRC64_XZ)
        self.assertEqual(shift_register(bits("1101"), g64), long_division(bits("1101"), g64).remainder)

    def test_bad_widths(self):
        for width in (0, -1, 65, 128):
            with self.assertRaisesRegex(ValueError, rf"width = {width}: a CRC here is 1 to 64 bits wide"):
                Crc(CRC32._replace(width=width, poly=1, init=0, xorout=0, check=0))
            with self.assertRaisesRegex(ValueError, "a CRC here is 1 to 64 bits wide"):
                reflect(0, width)
        with self.assertRaises(TypeError):
            Crc(CRC32._replace(width=32.0))

    def test_values_that_do_not_fit_are_reported_not_masked(self):
        for field, value, message in (
            ("poly", 0x1FF, r"poly = 0x1FF does not fit in 8 bits"),
            ("init", 0x100, r"init = 0x100 does not fit in 8 bits"),
            ("xorout", -1, r"xorout = -0x1 does not fit in 8 bits"),
            ("check", 1 << 8, r"check = 0x100 does not fit in 8 bits"),
        ):
            with self.assertRaisesRegex(ValueError, message):
                checksum(b"", CRC8_SMBUS._replace(**{field: value}))
        with self.assertRaisesRegex(ValueError, r"poly = 0x10000000000000000 does not fit in 64 bits"):
            Crc(CRC64_XZ._replace(poly=1 << 64))
        with self.assertRaisesRegex(ValueError, r"value = 0x10 does not fit in 4 bits"):
            reflect(16, 4)
        for f in (crc32_bitwise, crc32_table_driven):
            with self.assertRaisesRegex(ValueError, r"value = 0x100000000 does not fit in 32 bits"):
                f(b"", 1 << 32)
            with self.assertRaisesRegex(ValueError, r"value = -0x1 does not fit in 32 bits"):
                f(b"", -1)

    def test_the_largest_values_are_accepted(self):
        self.assertEqual(crc32_table_driven(b"", 0xFFFFFFFF), 0xFFFFFFFF)
        self.assertEqual(reflect(0xFFFFFFFFFFFFFFFF, 64), 0xFFFFFFFFFFFFFFFF)
        self.assertEqual(reflect(1, 64), 1 << 63)
        self.assertEqual(reflect(0b0001, 4), 0b1000)
        self.assertEqual(reflect(0b1101, 4), 0b1011)
        self.assertEqual(reflect(1, 1), 1)

    def test_data_that_is_not_bytes(self):
        for bad in ("123456789", 5, [1, 2, 3], None):
            for f in (crc32_bitwise, crc32_table_driven, lambda d: checksum(d, CRC16_ARC), lambda d: Crc(CRC32).update(d), lambda d: crc32_forge(d, 0)):
                with self.assertRaises(TypeError):
                    f(bad)


class TestWork(unittest.TestCase):
    """Counts register clocks and table lookups through the module-level helpers."""

    def setUp(self):
        self.calls = {"reflected": 0, "shift_in": 0, "subtract": 0, "lookups": 0}
        real_reflected, real_shift_in, real_subtract, real_table = module._reflected_step, module._shift_in, module._subtract, module.CRC32_TABLE
        calls = self.calls

        def reflected(register):
            calls["reflected"] += 1
            return real_reflected(register)

        def shift_in(*args):
            calls["shift_in"] += 1
            return real_shift_in(*args)

        def subtract(*args):
            calls["subtract"] += 1
            return real_subtract(*args)

        class CountingTable(list):
            def __getitem__(self, i):
                calls["lookups"] += 1
                return list.__getitem__(self, i)

        module._reflected_step, module._shift_in, module._subtract = reflected, shift_in, subtract
        module.CRC32_TABLE = CountingTable(real_table)
        self.addCleanup(setattr, module, "_reflected_step", real_reflected)
        self.addCleanup(setattr, module, "_shift_in", real_shift_in)
        self.addCleanup(setattr, module, "_subtract", real_subtract)
        self.addCleanup(setattr, module, "CRC32_TABLE", real_table)

    def reset(self):
        for key in self.calls:
            self.calls[key] = 0

    def test_table_driven_is_one_lookup_per_byte_and_no_clock(self):
        for n in (0, 1, 9, 100, 1000):
            data = bytes(range(256)) * (n // 256) + bytes(range(n % 256))
            self.reset()
            crc32_table_driven(data)
            self.assertEqual(self.calls, {"reflected": 0, "shift_in": 0, "subtract": 0, "lookups": n}, n)
            self.reset()
            crc32_bitwise(data)
            self.assertEqual(self.calls["reflected"], 8 * n, n)

    def test_the_table_is_built_once(self):
        self.reset()
        make_crc32_table()
        self.assertEqual(self.calls["reflected"], 256 * 8)
        self.reset()
        for _ in range(10):
            crc32_table_driven(b"123456789")
        self.assertEqual(self.calls["reflected"], 0)

    def test_the_parametrised_crc_clocks_once_per_bit(self):
        for p in STANDARDS:
            self.reset()
            checksum(b"123456789", p)
            self.assertEqual(self.calls["shift_in"], 72, p.name)

    def test_shift_register_and_long_division(self):
        rng = random.Random(30)
        for n in (0, 1, 50, 300):
            msg = [rng.randint(0, 1) for _ in range(n)]
            self.reset()
            shift_register(msg, CRC8_GENERATOR)
            self.assertEqual(self.calls["shift_in"], n)
            self.reset()
            div = long_division(msg, CRC8_GENERATOR)
            # One subtraction per 1 in the quotient: a 0 leading bit costs no XOR.
            self.assertEqual(self.calls["subtract"], sum(div.quotient))


class TestPinned(unittest.TestCase):
    def test_pinned_cases(self):
        self.assertGreaterEqual(len(PINNED_CRC) + len(PINNED_DIVISION) + len(PINNED_FORGE) + len(PINNED_TABLE), 40)
        for name, data, value in PINNED_CRC:
            self.assertEqual(checksum(bytes.fromhex(data), by_name(name)), value, (name, data))
            if name == "CRC-32":
                self.assertEqual(crc32_bitwise(bytes.fromhex(data)), value)
                self.assertEqual(crc32_table_driven(bytes.fromhex(data)), value)
        for message, generator, quotient, remainder in PINNED_DIVISION:
            self.assertEqual(long_division(bits(message), bits(generator)), Division(bits(quotient), bits(remainder)))
            self.assertEqual(shift_register(bits(message), bits(generator)), bits(remainder))
        for prefix, target, suffix in PINNED_FORGE:
            self.assertEqual(crc32_forge(bytes.fromhex(prefix), target).hex(), suffix)
            self.assertEqual(crc32_table_driven(bytes.fromhex(prefix + suffix)), target)
        for index, entry in PINNED_TABLE:
            self.assertEqual(CRC32_TABLE[index], entry)


if __name__ == "__main__":
    unittest.main()
