"""
Unit tests for the Count-Min Sketch: the hash against the published FNV-1a and SplitMix64
values, the byte encoding of items, the uniformity of the hash's low and high bits, the sizing
formulas and their errors, every operation and its edge cases, the one-sided error on seeded
uniform and Zipf-like streams, the measured epsilon * N bound, conservative update against the
plain one, merging, a count of the hashing each operation does, and the values the C++ and Go
tests pin.
"""

import math
import random
import unittest
from collections import Counter
from unittest import mock

import count_min_sketch as module
from count_min_sketch import (
    FNV_OFFSET,
    MAX_CELLS,
    CountMinSketch,
    encode_item,
    fnv1a64,
    hash64,
    int_key,
    mix64,
    row_seeds,
    sketch_size,
)


def chi2_limit(dof, z=3.09):
    """The 99.9% point of the chi-squared distribution (Wilson-Hilferty approximation)."""
    return dof * (1 - 2 / (9 * dof) + z * math.sqrt(2 / (9 * dof))) ** 3


def chi2(counts, total):
    expected = total / len(counts)
    return sum((c - expected) ** 2 / expected for c in counts)


def uniform_stream(rng, updates, items, prefix="u"):
    return [f"{prefix}{rng.randrange(items)}" for _ in range(updates)]


def zipf_stream(rng, updates, items, s=1.1, prefix="z"):
    """Item i with probability proportional to 1 / (i + 1)^s: a few heavy items, a long tail."""
    weights = [1 / (i + 1) ** s for i in range(items)]
    return [f"{prefix}{i}" for i in rng.choices(range(items), weights=weights, k=updates)]


def plain_sketch(stream, width, depth, seed=0):
    sketch = CountMinSketch(width, depth, seed)
    for item in stream:
        sketch.add(item)
    return sketch


def conservative_sketch(stream, width, depth, seed=0):
    sketch = CountMinSketch(width, depth, seed)
    for item in stream:
        sketch.add_conservative(item)
    return sketch


# The worked example of the README and the article: width 8, depth 3, seed 0.
EXAMPLE_STREAM = [("cat", 3), ("ant", 2), ("emu", 1), ("yak", 1)]
EXAMPLE_COLUMNS = {"cat": [7, 5, 3], "ant": [3, 7, 7], "emu": [3, 7, 6], "yak": [1, 1, 7], "ape": [7, 7, 7], "fox": [4, 4, 4]}
EXAMPLE_PLAIN = [[0, 1, 0, 3, 0, 0, 0, 3], [0, 1, 0, 0, 0, 3, 0, 3], [0, 0, 0, 3, 0, 0, 1, 3]]
EXAMPLE_CONSERVATIVE = [[0, 1, 0, 2, 0, 0, 0, 3], [0, 1, 0, 0, 0, 3, 0, 2], [0, 0, 0, 3, 0, 0, 1, 2]]


class TestHash(unittest.TestCase):
    def test_fnv1a64_matches_the_published_values(self):
        # The FNV-1a 64-bit test vectors: seed 0 leaves the offset basis as it is.
        self.assertEqual(fnv1a64(b""), 0xCBF29CE484222325)
        self.assertEqual(fnv1a64(b"a"), 0xAF63DC4C8601EC8C)
        self.assertEqual(fnv1a64(b"foobar"), 0x85944171F73967E8)

    def test_the_seed_is_xored_into_the_offset_basis(self):
        for seed in (0, 1, 0xDEADBEEF, 2**64 - 1):
            self.assertEqual(fnv1a64(b"", seed), FNV_OFFSET ^ seed)
            h = FNV_OFFSET ^ seed
            for byte in b"cat":
                h = ((h ^ byte) * 0x100000001B3) % 2**64
            self.assertEqual(fnv1a64(b"cat", seed), h)

    def test_row_seeds_are_the_splitmix64_sequence(self):
        # SplitMix64 started at 0 gives these three outputs first (Vigna's reference code).
        self.assertEqual(row_seeds(0, 3), [0xE220A8397B1DCDAF, 0x6E789E6AA1B965F4, 0x06C45D188009454F])
        self.assertEqual(row_seeds(0, 0), [])
        self.assertEqual(row_seeds(5, 4)[:2], row_seeds(5, 2))
        self.assertEqual(mix64(0), 0)

    def test_hash64_is_mix64_of_fnv1a64(self):
        for data in (b"", b"cat", bytes(range(256))):
            for seed in (0, 7, 2**64 - 1):
                self.assertEqual(hash64(data, seed), mix64(fnv1a64(data, seed)))
                self.assertTrue(0 <= hash64(data, seed) < 2**64)

    def test_mix64_is_a_bijection_on_a_sample(self):
        rng = random.Random(64)
        sample = [rng.getrandbits(64) for _ in range(20000)] + list(range(1000))
        self.assertEqual(len({mix64(z) for z in set(sample)}), len(set(sample)))

    def test_items_are_hashed_as_bytes(self):
        self.assertEqual(encode_item("cat"), b"cat")
        self.assertEqual(encode_item("\u00e9"), b"\xc3\xa9")  # UTF-8, two bytes
        self.assertEqual(encode_item(""), b"")
        self.assertEqual(encode_item(b"\x00\xff"), b"\x00\xff")
        self.assertEqual(encode_item(bytearray(b"ab")), b"ab")
        self.assertEqual(encode_item(42), b"\x2a\x00\x00\x00\x00\x00\x00\x00")
        self.assertEqual(encode_item(0), bytes(8))
        self.assertEqual(encode_item(-1), b"\xff" * 8)
        self.assertEqual(encode_item(256), b"\x00\x01" + bytes(6))
        self.assertEqual(encode_item(2**63 - 1), b"\xff" * 7 + b"\x7f")
        self.assertEqual(encode_item(-(2**63)), bytes(7) + b"\x80")

    def test_item_errors(self):
        for big in (2**63, -(2**63) - 1, 10**30):
            with self.assertRaises(OverflowError):
                int_key(big)
            with self.assertRaises(OverflowError):
                CountMinSketch(4, 2).add(big)
        for wrong in (1.5, None, True, ["a"], ("a",)):
            with self.assertRaises(TypeError):
                encode_item(wrong)

    def test_an_item_is_its_bytes(self):
        sketch = CountMinSketch(64, 4)
        self.assertEqual(sketch.columns("cat"), sketch.columns(b"cat"))
        self.assertEqual(sketch.columns(42), sketch.columns(int_key(42)))
        self.assertNotEqual(sketch.columns(1), sketch.columns("1"))

    def test_low_bits_are_uniform(self):
        """hash64 % w, the column, over three kinds of seeded inputs: chi-squared below its 99.9% point."""
        rng = random.Random(2026)
        randoms = set()
        while len(randoms) < 20000:
            randoms.add(bytes(rng.randrange(256) for _ in range(rng.randint(4, 12))))
        inputs = {
            "strings": [f"item-{i}".encode() for i in range(20000)],
            "ints": [int_key(i) for i in range(20000)],
            "random bytes": sorted(randoms),
        }
        for kind, data in inputs.items():
            for seed in (0, *row_seeds(1, 2)):
                hashes = [hash64(d, seed) for d in data]
                for width in (8, 272, 1000):
                    counts = [0] * width
                    for h in hashes:
                        counts[h % width] += 1
                    self.assertLess(chi2(counts, len(data)), chi2_limit(width - 1), f"{kind}, seed {seed}, width {width}")

    def test_high_bits_are_uniform(self):
        """The top 8 and top 4 bits, which a HyperLogLog reads, are uniform too."""
        rng = random.Random(4096)
        data = [f"user-{i}".encode() for i in range(20000)] + [int_key(rng.getrandbits(63)) for _ in range(20000)]
        for seed in (0, *row_seeds(2, 2)):
            hashes = [hash64(d, seed) for d in data]
            for bits in (8, 4):
                counts = [0] * (1 << bits)
                for h in hashes:
                    counts[h >> (64 - bits)] += 1
                self.assertLess(chi2(counts, len(data)), chi2_limit((1 << bits) - 1), f"seed {seed}, top {bits} bits")

    def test_leading_zeros_are_geometric(self):
        """P(the hash has exactly k leading zero bits) = 2^-(k+1), as a HyperLogLog assumes."""
        data = [int_key(i) for i in range(40000)] + [f"page/{i}".encode() for i in range(40000)]
        for seed in (0, 12345):
            buckets = [0] * 11
            for d in data:
                buckets[min(64 - hash64(d, seed).bit_length(), 10)] += 1
            n = len(data)
            expected = [n / 2 ** (k + 1) for k in range(10)] + [n / 2**10]
            stat = sum((b - e) ** 2 / e for b, e in zip(buckets, expected))
            self.assertLess(stat, chi2_limit(10), f"seed {seed}: {buckets}")

    def test_rows_are_independent(self):
        """For two rows, the pair (column in row r, column in row s) is uniform over all w * w pairs."""
        sketch = CountMinSketch(16, 4, seed=99)
        items = [f"k{i}" for i in range(25600)]
        cols = [sketch.columns(item) for item in items]
        for r in range(4):
            for s in range(r + 1, 4):
                counts = [0] * 256
                for c in cols:
                    counts[c[r] * 16 + c[s]] += 1
                self.assertLess(chi2(counts, len(items)), chi2_limit(255), f"rows {r} and {s}")


class TestSizing(unittest.TestCase):
    def test_sketch_size(self):
        self.assertEqual(sketch_size(0.01, 0.01), (272, 5))
        self.assertEqual(sketch_size(0.1, 0.1), (28, 3))
        self.assertEqual(sketch_size(0.001, 0.001), (2719, 7))
        self.assertEqual(sketch_size(0.5, 0.5), (6, 1))
        self.assertEqual(sketch_size(0.05, 0.05), (55, 3))
        self.assertEqual(sketch_size(0.999, 0.999), (3, 1))
        for eps in (0.3, 0.2, 0.1, 0.05, 0.02, 0.01, 0.005, 0.001):
            for delta in (0.5, 0.25, 0.1, 0.05, 0.01, 0.001, 1e-6):
                width, depth = sketch_size(eps, delta)
                self.assertEqual(width, math.ceil(math.e / eps))
                self.assertEqual(depth, math.ceil(math.log(1 / delta)))
                # The sketch is at least as good as asked: e / width <= eps and e^-depth <= delta.
                self.assertLessEqual(math.e / width, eps)
                self.assertLessEqual(math.exp(-depth), delta * (1 + 1e-12))

    def test_from_error(self):
        sketch = CountMinSketch.from_error(0.01, 0.01, seed=3)
        self.assertEqual((sketch.width, sketch.depth, sketch.seed), (272, 5, 3))
        self.assertAlmostEqual(sketch.epsilon, math.e / 272)
        self.assertLessEqual(sketch.epsilon, 0.01)
        self.assertAlmostEqual(sketch.delta, math.exp(-5))
        self.assertLessEqual(sketch.delta, 0.01)

    def test_invalid_epsilon_or_delta(self):
        for eps, delta in ((0, 0.1), (1, 0.1), (-0.5, 0.1), (1.5, 0.1), (float("nan"), 0.1), (0.1, 0), (0.1, 1), (0.1, -1), (0.1, float("nan"))):
            with self.assertRaises(ValueError, msg=f"{eps}, {delta}"):
                sketch_size(eps, delta)
            with self.assertRaises(ValueError):
                CountMinSketch.from_error(eps, delta)

    def test_too_large_a_table(self):
        # e / 1e-9 is 2.7e9 counters in one row; 5e-324 makes e / epsilon and ln(1 / delta) infinite.
        for eps, delta in ((1e-9, 0.5), (5e-324, 0.5), (0.5, 5e-324), (1e-6, 1e-300)):
            with self.assertRaises(ValueError, msg=f"{eps}, {delta}"):
                sketch_size(eps, delta)
        with self.assertRaises(ValueError):
            CountMinSketch(1 << 20, 1 << 11)
        with self.assertRaises(ValueError):
            CountMinSketch(MAX_CELLS + 1, 1)

    def test_invalid_sizes_and_seeds(self):
        for width, depth in ((0, 3), (3, 0), (-1, 3), (3, -2)):
            with self.assertRaises(ValueError):
                CountMinSketch(width, depth)
        for width, depth in ((2.5, 3), (3, "4"), (True, 3)):
            with self.assertRaises(TypeError):
                CountMinSketch(width, depth)
        for seed in (-1, 2**64, 1.0, None):
            with self.assertRaises(ValueError):
                CountMinSketch(4, 2, seed)
        self.assertEqual(CountMinSketch(4, 2, 2**64 - 1).seed, 2**64 - 1)


class TestOperations(unittest.TestCase):
    def test_empty_sketch(self):
        sketch = CountMinSketch(10, 4)
        self.assertEqual(sketch.total, 0)
        self.assertEqual(sketch.table, [[0] * 10 for _ in range(4)])
        for item in ("cat", "", b"\x00", 0, -7):
            self.assertEqual(sketch.estimate(item), 0)
            cols = sketch.columns(item)
            self.assertEqual(len(cols), 4)
            self.assertTrue(all(0 <= c < 10 for c in cols))

    def test_one_item_is_exact(self):
        for update in (CountMinSketch.add, CountMinSketch.add_conservative):
            sketch = CountMinSketch(5, 3)
            update(sketch, "cat", 4)
            update(sketch, "cat")
            self.assertEqual(sketch.estimate("cat"), 5)
            self.assertEqual(sketch.total, 5)

    def test_width_one_counts_everything(self):
        sketch = CountMinSketch(1, 3)
        for item, count in (("a", 2), ("b", 5), (7, 1)):
            sketch.add(item, count)
        self.assertEqual([sketch.estimate(x) for x in ("a", "b", 7, "never")], [8, 8, 8, 8])

    def test_duplicates_accumulate(self):
        a, b = CountMinSketch(16, 3), CountMinSketch(16, 3)
        for _ in range(3):
            a.add("cat")
        b.add("cat", 3)
        self.assertEqual(a.table, b.table)
        self.assertEqual(a.total, b.total)

    def test_count_zero_changes_nothing(self):
        sketch = CountMinSketch(8, 3)
        sketch.add("cat", 2)
        before = [row[:] for row in sketch.table]
        sketch.add("dog", 0)
        sketch.add_conservative("cat", 0)
        sketch.add_conservative("owl", 0)
        self.assertEqual(sketch.table, before)
        self.assertEqual(sketch.total, 2)

    def test_invalid_counts_change_nothing(self):
        sketch = CountMinSketch(8, 3)
        sketch.add("cat", 2)
        before = [row[:] for row in sketch.table]
        for update in (sketch.add, sketch.add_conservative):
            with self.assertRaises(ValueError):
                update("cat", -1)
            for wrong in (1.5, True, "3", None):
                with self.assertRaises(TypeError):
                    update("cat", wrong)
        self.assertEqual(sketch.table, before)
        self.assertEqual(sketch.total, 2)

    def test_counts_beyond_64_bits(self):
        """Python's counters never overflow; C++ and Go report this case instead."""
        sketch = CountMinSketch(8, 3)
        sketch.add("cat", 2**64 - 1)
        sketch.add("cat", 1)
        sketch.add_conservative("dog", 2**64)
        self.assertEqual(sketch.estimate("cat"), 2**64)
        self.assertGreaterEqual(sketch.estimate("dog"), 2**64)
        self.assertEqual(sketch.total, 2**65)

    def test_worked_example(self):
        """The trace in the README and the article: width 8, depth 3, seed 0."""
        plain, cons = CountMinSketch(8, 3), CountMinSketch(8, 3)
        for item, cols in EXAMPLE_COLUMNS.items():
            self.assertEqual(plain.columns(item), cols, item)
        for item, count in EXAMPLE_STREAM:
            plain.add(item, count)
            cons.add_conservative(item, count)
        self.assertEqual(plain.table, EXAMPLE_PLAIN)
        self.assertEqual(cons.table, EXAMPLE_CONSERVATIVE)
        self.assertEqual(plain.total, 7)
        self.assertEqual([plain.estimate(x) for x in ("cat", "ant", "emu", "yak", "ape", "fox")], [3, 3, 1, 1, 3, 0])
        self.assertEqual([cons.estimate(x) for x in ("cat", "ant", "emu", "yak", "ape", "fox")], [3, 2, 1, 1, 2, 0])
        # e / 8 * 7 = 2.38: ape's error of 3 is above epsilon * N, one of the misses delta allows.
        self.assertAlmostEqual(plain.epsilon * plain.total, 2.378, places=3)
        self.assertAlmostEqual(plain.delta, 0.0498, places=4)

    def test_never_underestimates(self):
        """On seeded uniform and Zipf-like streams, for plain and conservative updates, every
        estimate is at least the true count; items never added included."""
        for trial in range(6):
            rng = random.Random(500 + trial)
            width, depth = rng.choice([(4, 2), (16, 3), (50, 4), (7, 1)])
            for stream in (uniform_stream(rng, 1500, 300), zipf_stream(rng, 1500, 300)):
                truth = Counter(stream)
                for sketch in (plain_sketch(stream, width, depth, trial), conservative_sketch(stream, width, depth, trial)):
                    self.assertEqual(sketch.total, len(stream))
                    for item in list(truth) + [f"absent{i}" for i in range(100)]:
                        self.assertGreaterEqual(sketch.estimate(item), truth.get(item, 0), item)

    def test_weighted_updates_never_underestimate(self):
        rng = random.Random(77)
        plain, cons = CountMinSketch(20, 3, 5), CountMinSketch(20, 3, 5)
        truth = Counter()
        for _ in range(800):
            item = rng.randrange(150)  # int items
            count = rng.choice([0, 1, 1, 2, 5, 40])
            plain.add(item, count)
            cons.add_conservative(item, count)
            truth[item] += count
        for item in range(200):
            self.assertGreaterEqual(cons.estimate(item), truth[item])
            self.assertGreaterEqual(plain.estimate(item), cons.estimate(item))

    def test_conservative_is_never_worse_than_plain(self):
        """After every update of the same stream, each conservative counter is at most the plain one."""
        for trial in range(4):
            rng = random.Random(900 + trial)
            stream = zipf_stream(rng, 1200, 200) if trial % 2 else uniform_stream(rng, 1200, 200)
            plain, cons = CountMinSketch(12, 3, trial), CountMinSketch(12, 3, trial)
            for item in stream:
                plain.add(item)
                cons.add_conservative(item)
                for prow, crow in zip(plain.table, cons.table):
                    self.assertTrue(all(c <= p for c, p in zip(crow, prow)))
            truth = Counter(stream)
            strictly_better = 0
            for item in truth:
                self.assertLessEqual(cons.estimate(item), plain.estimate(item))
                strictly_better += cons.estimate(item) < plain.estimate(item)
            self.assertGreater(strictly_better, 0)

    def test_error_bound_holds_on_seeded_trials(self):
        """width = ceil(e / eps), depth = ceil(ln(1 / delta)): over seeded trials, the fraction of
        queries whose overestimate exceeds eps * N stays at most delta, and in one row the fraction
        stays at most 1 / e (the Markov step of the proof)."""
        for eps, delta in ((0.05, 0.1), (0.1, 0.25), (0.2, 0.5)):
            width, depth = sketch_size(eps, delta)
            for kind in ("uniform", "zipf"):
                over = queries = row_over = rows = 0
                for trial in range(8):
                    rng = random.Random(1000 + trial)
                    make = uniform_stream if kind == "uniform" else zipf_stream
                    truth = Counter(make(rng, 5000, 500))
                    n = sum(truth.values())
                    sketch = CountMinSketch(width, depth, seed=trial)
                    for item, count in truth.items():  # plain updates commute: one add per item
                        sketch.add(item, count)
                    for item in list(truth) + [f"absent{i}" for i in range(len(truth))]:
                        true = truth.get(item, 0)
                        cols = sketch.columns(item)
                        error = min(sketch.table[r][c] for r, c in enumerate(cols)) - true
                        queries += 1
                        over += error > eps * n
                        for r, c in enumerate(cols):
                            rows += 1
                            row_over += sketch.table[r][c] - true > eps * n
                self.assertLessEqual(over / queries, delta, f"eps {eps}, delta {delta}, {kind}")
                self.assertLessEqual(row_over / rows, 1 / math.e, f"eps {eps}, delta {delta}, {kind}")

    def test_merge_equals_the_concatenated_stream(self):
        for trial in range(5):
            rng = random.Random(300 + trial)
            first, second = zipf_stream(rng, 700, 120), uniform_stream(rng, 500, 120)
            a = plain_sketch(first, 24, 4, seed=trial)
            b = plain_sketch(second, 24, 4, seed=trial)
            whole = plain_sketch(first + second, 24, 4, seed=trial)
            a.merge(b)
            self.assertEqual(a.table, whole.table)
            self.assertEqual(a.total, whole.total)
            b.merge(plain_sketch(first, 24, 4, seed=trial))  # the other order
            self.assertEqual(b.table, whole.table)

    def test_merge_edge_cases(self):
        sketch = plain_sketch(["cat", "dog", "cat"], 8, 3)
        before = [row[:] for row in sketch.table]
        sketch.merge(CountMinSketch(8, 3))  # an empty sketch changes nothing
        self.assertEqual(sketch.table, before)
        sketch.merge(sketch)  # merging itself doubles every counter
        self.assertEqual(sketch.table, [[2 * c for c in row] for row in before])
        self.assertEqual(sketch.total, 6)
        for other in (CountMinSketch(9, 3), CountMinSketch(8, 2), CountMinSketch(8, 3, seed=1)):
            with self.assertRaises(ValueError):
                sketch.merge(other)
        with self.assertRaises(TypeError):
            sketch.merge([[0] * 8] * 3)
        self.assertEqual(sketch.total, 6)

    def test_merged_conservative_sketches_never_underestimate(self):
        """Merging adds counters, so two conservative sketches merge into a valid upper bound,
        but not into the conservative sketch of the whole stream: that one is often smaller."""
        differs = 0
        for trial in range(5):
            rng = random.Random(40 + trial)
            first, second = uniform_stream(rng, 400, 80), zipf_stream(rng, 400, 80)
            a = conservative_sketch(first, 10, 3, trial)
            a.merge(conservative_sketch(second, 10, 3, trial))
            whole = conservative_sketch(first + second, 10, 3, trial)
            truth = Counter(first + second)
            for item in truth:
                self.assertGreaterEqual(a.estimate(item), truth[item])
                self.assertGreaterEqual(whole.estimate(item), truth[item])
            differs += a.table != whole.table
        self.assertGreater(differs, 0)


class TestWork(unittest.TestCase):
    def counted(self):
        calls = Counter()
        real_hash, real_encode = module.hash64, module.encode_item

        def hash_wrapper(data, seed=0):
            calls["hash64"] += 1
            return real_hash(data, seed)

        def encode_wrapper(item):
            calls["encode_item"] += 1
            return real_encode(item)

        return calls, mock.patch.multiple(module, hash64=hash_wrapper, encode_item=encode_wrapper)

    def test_each_operation_hashes_once_per_row(self):
        """add, add_conservative and estimate encode the item once and hash it once per row,
        however many items are stored and however wide the table is; merge hashes nothing.
        Fails if conservative update hashes the columns twice (once for the minimum, once to write)."""
        for width, depth in ((8, 1), (272, 5), (1000, 7)):
            sketch = CountMinSketch(width, depth)
            other = CountMinSketch(width, depth)
            calls, patch = self.counted()
            with patch:
                for n in range(300):
                    for op in (lambda: sketch.add(f"x{n}", 2), lambda: sketch.add_conservative(f"y{n}"), lambda: sketch.estimate(n)):
                        calls.clear()
                        op()
                        self.assertEqual(calls, Counter(hash64=depth, encode_item=1), f"{width} x {depth}, after {n} items")
                calls.clear()
                sketch.merge(other)
                self.assertEqual(calls, Counter())


# The values the C++ and Go tests pin come from this module (see the README); a few of them:
PINNED_HASHES = [
    (b"", 0, 0xCBF29CE484222325),
    (b"cat", 0, 0xABC55D317F9D6792),
]


class TestPinned(unittest.TestCase):
    def test_pinned_hashes(self):
        self.assertEqual(fnv1a64(PINNED_HASHES[0][0], PINNED_HASHES[0][1]), PINNED_HASHES[0][2])
        self.assertEqual(hash64(PINNED_HASHES[1][0], PINNED_HASHES[1][1]), PINNED_HASHES[1][2])


if __name__ == "__main__":
    unittest.main()
