"""
Count-Min Sketch

A Count-Min Sketch estimates how often each item occurs in a stream, in a fixed table of
`depth` rows of `width` counters, however many distinct items the stream holds. Each row has
its own hash function, which sends an item to one counter of that row.

- add(item, count): add `count` to the item's counter in every row.
- estimate(item): the smallest of the item's `depth` counters.

A counter holds the item's own count plus the counts of every other item that the row's hash
sent to the same column, so it is never below the true count, and neither is the minimum: the
sketch can only overestimate. With width = ceil(e / epsilon) and depth = ceil(ln(1 / delta)),
the overestimate is at most epsilon * N (N = the sum of all counts added) with probability at
least 1 - delta, for each query.

- add_conservative(item, count): raise each of the item's counters only up to the new minimum,
  estimate(item) + count. It never underestimates either, and every counter stays at or below
  the counter the plain update would hold.
- merge(other): add the counters of a sketch with the same width, depth and seed. For plain
  updates the result is the sketch of the two streams one after the other.

The hash, the same in the Python, C++ and Go versions so that the three give the same counters:

    fnv1a64(data, s): h = 0xcbf29ce484222325 XOR s; for each byte b: h = (h XOR b) * 0x100000001b3 mod 2^64
    mix64(z):         SplitMix64's finalizer (two xor-shift-multiply rounds and a final xor-shift)
    hash64(data, s) = mix64(fnv1a64(data, s))

Row r uses the seed row_seeds(seed, depth)[r], the r-th output of SplitMix64 started at `seed`,
and the item's column in row r is hash64(bytes, row seed) % width. An item is hashed as bytes:
a str as its UTF-8 bytes, bytes as they are, and an int as the 8 bytes of its signed 64-bit
two's complement, least significant byte first (int_key).

Python integers never overflow, so the counters and the total grow without limit here. The C++
and Go versions keep them in unsigned 64-bit integers and report an add or a merge that would
push the total past 2^64 - 1, instead of wrapping around.
"""

import math
from typing import List, Tuple, Union

FNV_OFFSET = 0xCBF29CE484222325
FNV_PRIME = 0x100000001B3
GOLDEN_GAMMA = 0x9E3779B97F4A7C15
MASK64 = (1 << 64) - 1
INT64_MIN = -(1 << 63)
INT64_MAX = (1 << 63) - 1
# The largest table, in counters, that the constructor accepts: 2^30 (8 GiB of 64-bit counters
# in C++ and Go). A larger one is refused with ValueError instead of failing in the allocator.
MAX_CELLS = 1 << 30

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
    """The sketch's hash: FNV-1a over the bytes, then mix64. Called once per row for each operation."""
    return mix64(fnv1a64(data, seed))


def row_seeds(seed: int, depth: int) -> List[int]:
    """The first `depth` outputs of SplitMix64 started at seed: one seed per row."""
    seeds = []
    state = seed
    for _ in range(depth):
        state = (state + GOLDEN_GAMMA) & MASK64
        seeds.append(mix64(state))
    return seeds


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


def sketch_size(epsilon: float, delta: float) -> Tuple[int, int]:
    """(width, depth) = (ceil(e / epsilon), ceil(ln(1 / delta))) for an error of at most
    epsilon * N with probability at least 1 - delta.

    Raises ValueError unless 0 < epsilon < 1 and 0 < delta < 1, and when the table would have
    more than MAX_CELLS counters. The sizes are checked as floats before they are rounded, so a
    tiny epsilon or delta (e / epsilon or ln(1 / delta) infinite) is refused the same way.
    """
    if not 0 < epsilon < 1:
        raise ValueError(f"epsilon = {epsilon}: it must be strictly between 0 and 1")
    if not 0 < delta < 1:
        raise ValueError(f"delta = {delta}: it must be strictly between 0 and 1")
    width_real = math.e / epsilon
    depth_real = math.log(1.0 / delta)
    if width_real > MAX_CELLS or depth_real > MAX_CELLS:
        raise ValueError(f"epsilon = {epsilon}, delta = {delta} need more than {MAX_CELLS} counters")
    width = math.ceil(width_real)
    depth = math.ceil(depth_real)
    if width * depth > MAX_CELLS:
        raise ValueError(f"epsilon = {epsilon}, delta = {delta} need {width} x {depth} counters, more than {MAX_CELLS}")
    return width, depth


def _check_count(count: int) -> None:
    if isinstance(count, bool) or not isinstance(count, int):
        raise TypeError(f"count must be an int, not {type(count).__name__}")
    if count < 0:
        raise ValueError(f"count = {count}: counts must not be negative (a sketch cannot take a count back)")


class CountMinSketch:
    """depth rows of width counters; every operation hashes the item once per row.

    Attributes: width, depth, seed, row_seeds (one per row), table (depth lists of width
    counters) and total (N, the sum of every count added, merges included).
    """

    def __init__(self, width: int, depth: int, seed: int = 0):
        """An empty sketch. Raises ValueError if width < 1, depth < 1, width * depth > MAX_CELLS,
        or seed is outside 0 .. 2^64 - 1; TypeError if width or depth is not an int.
        """
        for name, value in (("width", width), ("depth", depth)):
            if isinstance(value, bool) or not isinstance(value, int):
                raise TypeError(f"{name} must be an int, not {type(value).__name__}")
            if value < 1:
                raise ValueError(f"{name} = {value}: it must be at least 1")
        if width * depth > MAX_CELLS:
            raise ValueError(f"{width} x {depth} counters is more than {MAX_CELLS}")
        if isinstance(seed, bool) or not isinstance(seed, int) or not 0 <= seed <= MASK64:
            raise ValueError(f"seed = {seed!r}: it must be an int from 0 to 2^64 - 1")
        self.width = width
        self.depth = depth
        self.seed = seed
        self.row_seeds = row_seeds(seed, depth)
        self.table = [[0] * width for _ in range(depth)]
        self.total = 0

    @classmethod
    def from_error(cls, epsilon: float, delta: float, seed: int = 0) -> "CountMinSketch":
        """The sketch sized by sketch_size(epsilon, delta)."""
        width, depth = sketch_size(epsilon, delta)
        return cls(width, depth, seed)

    @property
    def epsilon(self) -> float:
        """e / width: the overestimate stays within epsilon * total with probability at least 1 - delta."""
        return math.e / self.width

    @property
    def delta(self) -> float:
        """e^(-depth): the chance that one query misses the epsilon * total bound is at most this."""
        return math.exp(-self.depth)

    def columns(self, item: Item) -> List[int]:
        """The item's column in each row: hash64(bytes, row seed) % width. The bytes are encoded once."""
        data = encode_item(item)
        return [hash64(data, s) % self.width for s in self.row_seeds]

    def add(self, item: Item, count: int = 1) -> None:
        """Plain update: add count to the item's counter in every row. O(depth).

        count = 0 changes nothing. Raises ValueError for a negative count, TypeError for a
        count that is not an int.
        """
        _check_count(count)
        for row, col in enumerate(self.columns(item)):
            self.table[row][col] += count
        self.total += count

    def add_conservative(self, item: Item, count: int = 1) -> None:
        """Conservative update: raise each of the item's counters only up to estimate + count.

        A counter already at or above that value keeps it. The columns are hashed once and serve
        both the minimum and the update. Same errors as add.
        """
        _check_count(count)
        cols = self.columns(item)
        target = min(self.table[row][col] for row, col in enumerate(cols)) + count
        for row, col in enumerate(cols):
            if self.table[row][col] < target:
                self.table[row][col] = target
        self.total += count

    def estimate(self, item: Item) -> int:
        """The smallest of the item's counters: never below its true count. 0 on an empty sketch."""
        return min(self.table[row][col] for row, col in enumerate(self.columns(item)))

    def merge(self, other: "CountMinSketch") -> None:
        """Add other's counters and total into this sketch: O(width * depth), no hashing.

        Raises TypeError if other is not a CountMinSketch, ValueError if its width, depth or
        seed differs (its columns would mean different items). A sketch may merge itself.
        """
        if not isinstance(other, CountMinSketch):
            raise TypeError(f"can only merge a CountMinSketch, not {type(other).__name__}")
        mine = (self.width, self.depth, self.seed)
        theirs = (other.width, other.depth, other.seed)
        if mine != theirs:
            raise ValueError(f"cannot merge sketches with different (width, depth, seed): {mine} and {theirs}")
        for row, other_row in zip(self.table, other.table):
            for col in range(self.width):
                row[col] += other_row[col]
        self.total += other.total


def main() -> None:
    sketch = CountMinSketch(8, 3)
    stream = [("cat", 3), ("dog", 2), ("owl", 1), ("cat", 1)]
    for item, count in stream:
        sketch.add(item, count)
    print("width 8, depth 3, seed 0, total", sketch.total)
    for row in sketch.table:
        print(" ", row)
    for item in ("cat", "dog", "owl", "fox"):
        print(f"estimate({item!r}) = {sketch.estimate(item)}, columns {sketch.columns(item)}")
    print("from_error(0.01, 0.01):", sketch_size(0.01, 0.01))


if __name__ == "__main__":
    main()
