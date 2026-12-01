"""
Hamming Code

A Hamming code adds r parity bits to k = 2^r - r - 1 data bits, making a codeword of
n = 2^r - 1 bits, and corrects any one flipped bit. Hamming(7, 4) (r = 3) is the classic one.
The extended code (SECDED: single error correction, double error detection) adds one overall
parity bit, n + 1 bits in all, and also detects any two flipped bits.

The bit convention, the same in the Python, C++ and Go versions:

- Positions are numbered from 1 to n. The parity bits sit at the powers of two 1, 2, 4, ...,
  2^(r-1); the data bits fill the other positions in increasing order, so data[0] goes to
  position 3, data[1] to 5, data[2] to 6, data[3] to 7, and so on.
- The parity bit at position 2^j covers every position whose index has bit j set, itself
  included, and makes the number of 1s in that group even.
- A plain codeword is a list of n bits: word[i] holds position i + 1.
- An extended codeword is a list of n + 1 bits: word[i] holds position i, and word[0] is the
  overall parity bit, which makes the number of 1s in the whole word even. So the extended
  word is [overall bit] + the plain word.

The syndrome is the XOR of the positions 1..n that hold a 1. It is 0 for every codeword, and a
flip at position p changes it by p, so after one flip it names the flipped position. The parity
check of group j fails exactly when bit j of the syndrome is 1: the positions of the failing
parity bits add up to the syndrome. Encoding and decoding read the word once, in O(n).

Decoding returns a DecodeResult: what happened (no error, one bit corrected at a named
position, a double error detected by SECDED), the corrected data bits, the syndrome and the
overall parity. Plain Hamming cannot tell two flips from one: the syndrome of two flips at p
and q is p XOR q, a third position, and the decoder "corrects" that one and returns wrong data.

This code supports r from 2 to 12 (MIN_R to MAX_R): codewords of 3 to 4095 bits.
"""

from enum import Enum
from functools import reduce
from itertools import compress, count
from operator import xor
from typing import List, NamedTuple, Optional, Sequence, Tuple

MIN_R = 2
MAX_R = 12


class Status(Enum):
    """What decode found."""

    NO_ERROR = "no error"
    CORRECTED = "corrected"
    DOUBLE_ERROR = "double error"


class DecodeResult(NamedTuple):
    """The result of HammingCode.decode."""

    status: Status
    # The position flipped back: 1..n, or 0 for the overall parity bit of SECDED. None when no
    # bit was flipped (no error, or a double error that SECDED only detects).
    position: Optional[int]
    # The k data bits after the correction; None for a detected double error.
    data: Optional[List[int]]
    # The XOR of the positions 1..n that hold a 1 in the received word.
    syndrome: int
    # SECDED: the parity of all n + 1 received bits (1 after an odd number of flips). Always 0
    # for plain Hamming, which has no overall bit.
    overall: int


def _scan(bits: Sequence[int], first: int) -> Tuple[int, int]:
    """One pass over a word whose bits[i] sits at position first + i.

    Returns the XOR of the positions that hold a 1 and the parity of the number of 1s. Encode
    and decode call it once each; the tests count the calls and the bits they read.
    """
    ones = list(compress(count(first), bits))  # the positions that hold a 1
    return reduce(xor, ones, 0), len(ones) & 1


def _check_bits(bits: Sequence[int], length: int, what: str, code_name: str) -> None:
    """Raise ValueError unless bits has the given length and holds only 0s and 1s.

    The length is checked first, so a list of the wrong length reports its length even if it
    also holds a value that is not a bit. A bit is an int (or a bool) equal to 0 or 1: 1.0 and
    "1" are not bits.
    """
    if len(bits) != length:
        raise ValueError(f"{what} has {len(bits)} bits, but {code_name} takes {length}")
    # Two set() calls check every value in C; only a word that fails them is walked bit by bit
    # to name the first bad index.
    if set(bits) <= {0, 1} and set(map(type, bits)) <= {int, bool}:
        return
    for i, bit in enumerate(bits):
        if not isinstance(bit, int) or bit not in (0, 1):
            raise ValueError(f"{what}[{i}] = {bit!r} is not a bit: every bit must be 0 or 1")


class HammingCode:
    """The Hamming code with r parity bits, plain or extended (SECDED).

    HammingCode(3) is Hamming(7, 4); HammingCode(3, extended=True) is the extended (8, 4)
    code. Raises TypeError if r is not an int and ValueError if it is outside MIN_R..MAX_R.
    """

    def __init__(self, r: int = 3, extended: bool = False) -> None:
        if not isinstance(r, int):
            raise TypeError(f"r must be an int, got {type(r).__name__}")
        if r < MIN_R or r > MAX_R:
            # Checked before 1 << r is formed; the C++ and Go versions rely on the same order.
            raise ValueError(
                f"r = {r}: this code supports r from {MIN_R} to {MAX_R} "
                f"(codewords of {(1 << MIN_R) - 1} to {(1 << MAX_R) - 1} bits)"
            )
        self.r = r
        self.extended = bool(extended)
        self.n = (1 << r) - 1
        self.k = self.n - r
        self.length = self.n + 1 if self.extended else self.n
        self.parity_positions = [1 << j for j in range(r)]
        self.data_positions = [p for p in range(1, self.n + 1) if p & (p - 1) != 0]
        self.name = (
            f"extended Hamming({self.n + 1}, {self.k})" if self.extended else f"Hamming({self.n}, {self.k})"
        )
        # word[i] holds position first + i: position 1 first for plain, position 0 for SECDED.
        self._first = 0 if self.extended else 1
        # 1 where word[i] is a data bit: compress(word, mask) lists the data in position order.
        self._data_mask = [0] * self.length
        for p in self.data_positions:
            self._data_mask[p - self._first] = 1

    @property
    def rate(self) -> float:
        """Data bits per codeword bit: k / n, or k / (n + 1) for SECDED."""
        return self.k / self.length

    def encode(self, data: Sequence[int]) -> List[int]:
        """The codeword of k data bits: O(n), one pass.

        The data bits go to their positions with every parity bit at 0; the syndrome of that
        word is then the XOR of the data positions holding a 1, and setting parity bit 2^j to
        bit j of it brings the syndrome to 0. SECDED sets word[0] last, so that the whole word
        has an even number of 1s. Raises ValueError for data of the wrong length or a value
        that is not 0 or 1.
        """
        _check_bits(data, self.k, "data", self.name)
        first = self._first
        word = [0] * self.length
        for bit, position in zip(data, self.data_positions):
            word[position - first] = int(bit)
        syndrome, data_parity = _scan(word, first)
        for j in range(self.r):
            word[(1 << j) - first] = (syndrome >> j) & 1
        if self.extended:
            # The parity bits add bin(syndrome).count("1") more 1s to the data's ones.
            word[0] = (data_parity + bin(syndrome).count("1")) & 1
        return word

    def syndrome(self, word: Sequence[int]) -> int:
        """The XOR of the positions 1..n that hold a 1: 0 for a codeword. O(n).

        For an extended word the overall bit at position 0 adds nothing. Raises ValueError for
        a word of the wrong length or a value that is not 0 or 1.
        """
        _check_bits(word, self.length, "word", self.name)
        return _scan(word, self._first)[0]

    def decode(self, word: Sequence[int]) -> DecodeResult:
        """Correct up to one flipped bit, and with SECDED detect two: O(n), one pass.

        Plain Hamming: syndrome 0 means no error; any other syndrome s is taken as one flip at
        position s, which is flipped back. Two flips at p and q give s = p XOR q, so the
        decoder flips a third bit and returns wrong data with the status CORRECTED.

        SECDED also reads the overall parity of all n + 1 bits:
        - syndrome 0, parity even: no error;
        - parity odd: one flip, at position syndrome (0 means the overall bit itself);
        - syndrome not 0, parity even: two flips, detected but not corrected (data is None).

        Raises ValueError for a word of the wrong length or a value that is not 0 or 1.
        """
        _check_bits(word, self.length, "word", self.name)
        first = self._first
        syndrome, parity = _scan(word, first)
        overall = parity if self.extended else 0
        if self.extended and syndrome != 0 and overall == 0:
            return DecodeResult(Status.DOUBLE_ERROR, None, None, syndrome, overall)
        if syndrome == 0 and overall == 0:
            status, position = Status.NO_ERROR, None
        else:
            status, position = Status.CORRECTED, syndrome
        corrected = list(map(int, word))  # a copy; True and False become 1 and 0
        if position is not None:
            corrected[position - first] ^= 1
        data = list(compress(corrected, self._data_mask))
        return DecodeResult(status, position, data, syndrome, overall)


def main() -> None:
    code = HammingCode(3)
    data = [1, 0, 1, 1]
    sent = code.encode(data)
    print(f"{code.name}: data {data} -> codeword {sent} (positions 1..7)")
    received = list(sent)
    received[5 - 1] ^= 1
    result = code.decode(received)
    print(f"flip position 5: {received} -> syndrome {result.syndrome}, {result.status.value} at {result.position}, data {result.data}")

    secded = HammingCode(3, extended=True)
    sent8 = secded.encode(data)
    print(f"{secded.name}: data {data} -> codeword {sent8} (positions 0..7)")
    twice = list(sent8)
    twice[2] ^= 1
    twice[6] ^= 1
    result = secded.decode(twice)
    print(f"flip positions 2 and 6: syndrome {result.syndrome}, overall {result.overall} -> {result.status.value}, data {result.data}")

    plain = list(sent)
    plain[2 - 1] ^= 1
    plain[6 - 1] ^= 1
    result = code.decode(plain)
    print(f"plain {code.name}, the same two flips: {result.status.value} at {result.position}, data {result.data} (sent {data})")

    for r in range(MIN_R, MAX_R + 1):
        c = HammingCode(r)
        print(f"r = {r:2}: Hamming({c.n}, {c.k}), rate {c.rate:.4f}; SECDED ({c.n + 1}, {c.k}), rate {HammingCode(r, True).rate:.4f}")


if __name__ == "__main__":
    main()
