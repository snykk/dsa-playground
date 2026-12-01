"""
HyperLogLog

A HyperLogLog estimates how many distinct items a stream holds, in m = 2^p small registers,
however long the stream is and however many distinct items it has. Each item is hashed to 64
bits; the top p bits pick a register, and the register keeps the largest rank it has seen, where
the rank is the number of leading zeros of the other 64 - p bits, plus 1.

- add(item): raise the item's register to the item's rank, if the rank is larger.
- estimate(): the harmonic-mean estimate alpha_m * m^2 / sum(2^-M[j]), and below 2.5 * m, while
  some register is still 0, linear counting instead: m * ln(m / V), V = the registers at 0.
- merge(other): the register-wise maximum, which is the sketch of the union of the two streams.

The rank of an item is 1 with probability 1/2, 2 with probability 1/4, k with probability 2^-k:
a register that has seen n / m items holds about log2(n / m), and the harmonic mean over the
registers turns that into a count. The standard error is about 1.04 / sqrt(m): 26% at p = 4,
1.6% at p = 12. Adding an item that is already in the sketch never changes it, because the same
bytes give the same hash, the same register and the same rank.

The hash is the Count-Min Sketch's, copied here so that the topic stands alone, and the same in
the Python, C++ and Go versions so that the three give the same registers and estimates:

    fnv1a64(data, s): h = 0xcbf29ce484222325 XOR s; for each byte b: h = (h XOR b) * 0x100000001b3 mod 2^64
    mix64(z):         SplitMix64's finalizer (two xor-shift-multiply rounds and a final xor-shift)
    hash64(data, s) = mix64(fnv1a64(data, s))

The sketch hashes with its own seed. An item is hashed as bytes: a str as its UTF-8 bytes, bytes
as they are, and an int as the 8 bytes of its signed 64-bit two's complement, least significant
byte first (int_key).

The estimate is a float computed in one fixed order, so that the three languages give the same
double: the sum of 2^-M[j] from j = 0 up, then ((alpha_m * m) * m) / sum. Python's built-in
sum() is not used: from Python 3.12 it compensates rounding errors, which a plain loop in C++
and Go does not.
"""

import math
from typing import List, Tuple, Union

FNV_OFFSET = 0xCBF29CE484222325
FNV_PRIME = 0x100000001B3
MASK64 = (1 << 64) - 1
INT64_MIN = -(1 << 63)
INT64_MAX = (1 << 63) - 1
# The precisions the constructor accepts: m = 16 to 65,536 registers. alpha_m is defined from
# m = 16, and 2^16 registers already give a standard error of 0.4%.
MIN_P = 4
MAX_P = 16

Item = Union[str, bytes, int]


def fnv1a64(data: bytes, seed: int = 0) -> int:
    """64-bit FNV-1a of data, started at the FNV offset basis XOR seed. seed = 0 is plain FNV-1a."""
    h = FNV_OFFSET ^ seed
    for byte in data:
        h = ((h ^ byte) * FNV_PRIME) & MASK64
    return h


def mix64(z: int) -> int:
    """SplitMix64's finalizer: a bijection on 64-bit values in which every input bit moves every output bit."""
    z = ((z ^ (z >> 30)) * 0xBF58476D1CE4E5B9) & MASK64
    z = ((z ^ (z >> 27)) * 0x94D049BB133111EB) & MASK64
    return z ^ (z >> 31)


def hash64(data: bytes, seed: int = 0) -> int:
    """The sketch's hash: FNV-1a over the bytes, then mix64. Called once per add."""
    return mix64(fnv1a64(data, seed))


def int_key(value: int) -> bytes:
    """The 8 bytes an int is hashed as: signed 64-bit two's complement, least significant byte first.

    Raises OverflowError outside -2^63 .. 2^63 - 1, the range the C++ and Go versions take.
    """
    if not INT64_MIN <= value <= INT64_MAX:
        raise OverflowError(f"int item {value} is outside the signed 64-bit range -2^63 .. 2^63 - 1")
    return value.to_bytes(8, "little", signed=True)


def encode_item(item: Item) -> bytes:
    """The bytes the sketch hashes for an item: str as UTF-8, bytes as they are, int by int_key.

    Raises TypeError for any other type, bool included (True is an int, but almost never meant as one).
    """
    if isinstance(item, str):
        return item.encode("utf-8")
    if isinstance(item, (bytes, bytearray)):
        return bytes(item)
    if isinstance(item, int) and not isinstance(item, bool):
        return int_key(item)
    raise TypeError(f"items are str, bytes or int, not {type(item).__name__}")


def _check_precision(p: int) -> None:
    if isinstance(p, bool) or not isinstance(p, int):
        raise TypeError(f"p must be an int, not {type(p).__name__}")
    if not MIN_P <= p <= MAX_P:
        raise ValueError(f"p = {p}: it must be from {MIN_P} to {MAX_P} (m = 16 to 65536 registers)")


def _check_hash(h: int) -> None:
    if isinstance(h, bool) or not isinstance(h, int) or not 0 <= h <= MASK64:
        raise ValueError(f"h = {h!r}: a hash is an int from 0 to 2^64 - 1")


def _split(h: int, p: int) -> Tuple[int, int]:
    rest_bits = 64 - p
    rest = h & ((1 << rest_bits) - 1)
    return h >> rest_bits, rest_bits - rest.bit_length() + 1


def split_hash(h: int, p: int) -> Tuple[int, int]:
    """(index, rank) of a 64-bit hash: index = the top p bits; rank = the number of leading zeros
    of the other 64 - p bits, plus 1. When those bits are all zero the rank is 64 - p + 1, the
    largest a register can hold.

    Raises ValueError if p is outside MIN_P .. MAX_P or h outside 0 .. 2^64 - 1, TypeError if p
    is not an int.
    """
    _check_precision(p)
    _check_hash(h)
    return _split(h, p)


def alpha(m: int) -> float:
    """The bias correction alpha_m of the harmonic mean: 0.673, 0.697 and 0.709 for m = 16, 32
    and 64, and 0.7213 / (1 + 1.079 / m) from m = 128 on (Flajolet et al., 2007)."""
    if m == 16:
        return 0.673
    if m == 32:
        return 0.697
    if m == 64:
        return 0.709
    return 0.7213 / (1.0 + 1.079 / m)


def harmonic_sum(registers: List[int]) -> float:
    """sum(2^-M[j]) from j = 0 up, one float addition per register. Each term is exact."""
    total = 0.0
    for r in registers:
        total += math.ldexp(1.0, -r)
    return total


def linear_counting(m: int, zeros: int) -> float:
    """m * ln(m / V): the expected number of distinct items that leave V of m registers at 0."""
    return m * math.log(m / zeros)


class HyperLogLog:
    """m = 2^p registers, each the largest rank seen among the items routed to it.

    Attributes: p, m, seed, and registers (a list of m ints, each from 0 to 65 - p).
    """

    def __init__(self, p: int, seed: int = 0):
        """An empty sketch: every register 0. Raises ValueError if p is outside MIN_P .. MAX_P
        (4 to 16) or seed is outside 0 .. 2^64 - 1, TypeError if p is not an int.
        """
        _check_precision(p)
        if isinstance(seed, bool) or not isinstance(seed, int) or not 0 <= seed <= MASK64:
            raise ValueError(f"seed = {seed!r}: it must be an int from 0 to 2^64 - 1")
        self.p = p
        self.m = 1 << p
        self.seed = seed
        self.registers = [0] * self.m

    @property
    def standard_error(self) -> float:
        """1.04 / sqrt(m): the relative standard error of the estimate for large counts."""
        return 1.04 / math.sqrt(self.m)

    def index_and_rank(self, item: Item) -> Tuple[int, int]:
        """The item's register and rank: split_hash(hash64(bytes, seed), p)."""
        return _split(hash64(encode_item(item), self.seed), self.p)

    def _raise(self, index: int, rank: int) -> bool:
        if rank > self.registers[index]:
            self.registers[index] = rank
            return True
        return False

    def add(self, item: Item) -> bool:
        """Hash the item once and raise its register to its rank if the rank is larger. O(1)
        plus the hash, which reads every byte. Returns True if the register rose: adding an item
        the sketch has seen returns False and changes nothing.
        """
        return self._raise(*_split(hash64(encode_item(item), self.seed), self.p))

    def add_hash(self, h: int) -> bool:
        """Add an item by its 64-bit hash, which the caller computed with hash64 and this
        sketch's seed (to hash once for several sketches). Returns True if a register rose;
        raises ValueError if h is outside 0 .. 2^64 - 1."""
        _check_hash(h)
        return self._raise(*_split(h, self.p))

    def zero_registers(self) -> int:
        """V: the number of registers still at 0."""
        return self.registers.count(0)

    def raw_estimate(self) -> float:
        """alpha_m * m^2 / sum(2^-M[j]), computed as ((alpha_m * m) * m) / harmonic_sum. O(m)."""
        return alpha(self.m) * self.m * self.m / harmonic_sum(self.registers)

    def estimate(self) -> float:
        """The estimated number of distinct items added. O(m).

        The raw estimate, except in the small range: when it is at most 2.5 * m and some
        register is still 0, linear counting, m * ln(m / V), which is more accurate there. An
        empty sketch estimates 0.0 (V = m, and ln(1) = 0). No large-range correction: with a
        64-bit hash, distinct items share a hash too rarely to matter (see the README).
        """
        raw = self.raw_estimate()
        if raw <= 2.5 * self.m:
            zeros = self.zero_registers()
            if zeros > 0:
                return linear_counting(self.m, zeros)
        return raw

    def merge(self, other: "HyperLogLog") -> None:
        """Take the register-wise maximum with other: the sketch of the union of both streams.
        O(m), no hashing.

        Raises TypeError if other is not a HyperLogLog, ValueError if its p or seed differs (its
        registers would mean other items). A sketch may merge itself, which changes nothing.
        """
        if not isinstance(other, HyperLogLog):
            raise TypeError(f"can only merge a HyperLogLog, not {type(other).__name__}")
        if (self.p, self.seed) != (other.p, other.seed):
            raise ValueError(f"cannot merge sketches with different (p, seed): {(self.p, self.seed)} and {(other.p, other.seed)}")
        mine = self.registers
        for j, r in enumerate(other.registers):
            if r > mine[j]:
                mine[j] = r


def main() -> None:
    sketch = HyperLogLog(4)
    words = ["cat", "dog", "owl", "fox", "bee", "ant", "cat", "dog"]
    for word in words:
        index, rank = sketch.index_and_rank(word)
        rose = sketch.add(word)
        print(f"add({word!r}): register {index}, rank {rank}, {'raised' if rose else 'unchanged'}")
    print("registers", sketch.registers)
    print(f"estimate {sketch.estimate():.3f} for {len(set(words))} distinct items")

    big = HyperLogLog(12)
    for i in range(100000):
        big.add(f"item-{i}")
    estimate = big.estimate()
    print(f"p = 12: estimate {estimate:.1f} for 100000 distinct items, error {estimate / 100000 - 1:+.2%}, standard error {big.standard_error:.2%}")


if __name__ == "__main__":
    main()
