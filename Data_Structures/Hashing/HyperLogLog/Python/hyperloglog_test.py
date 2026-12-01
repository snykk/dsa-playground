"""
Unit tests for HyperLogLog: the hash against the published FNV-1a values and against the
Count-Min Sketch's hash, which it copies; the split of a hash into a register index and a rank
against the hash's bit string; the registers against a direct computation; duplicates; the empty
sketch and the other edge cases; the switch to linear counting and the error it removes; the
relative error measured on seeded streams against 1.04 / sqrt(m); merging; a count of the work
each operation does; and a few of the values the C++ and Go tests pin.
"""

import math
import os
import random
import sys
import unittest
from collections import Counter
from unittest import mock

import hyperloglog as module
from hyperloglog import (
    FNV_OFFSET,
    MAX_P,
    MIN_P,
    HyperLogLog,
    alpha,
    encode_item,
    fnv1a64,
    harmonic_sum,
    hash64,
    int_key,
    linear_counting,
    mix64,
    split_hash,
)

# The Count-Min Sketch defines the hash that this topic copies; only this test imports it.
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "Count_Min_Sketch", "Python"))
import count_min_sketch  # noqa: E402


def chi2_limit(dof, z=3.09):
    """The 99.9% point of the chi-squared distribution (Wilson-Hilferty approximation)."""
    return dof * (1 - 2 / (9 * dof) + z * math.sqrt(2 / (9 * dof))) ** 3


def direct_split(h, p):
    """(index, rank) read off the 64-character bit string of h: the reference for split_hash."""
    bits = format(h, "064b")
    rest = bits[p:]
    return int(bits[:p], 2), (rest.index("1") + 1 if "1" in rest else len(rest) + 1)


def direct_registers(items, p, seed=0):
    """Each register as the largest rank, over the items routed to it, of their bit strings."""
    registers = [0] * (1 << p)
    for item in items:
        index, rank = direct_split(hash64(encode_item(item), seed), p)
        registers[index] = max(registers[index], rank)
    return registers


def sketch_of(items, p, seed=0):
    sketch = HyperLogLog(p, seed)
    for item in items:
        sketch.add(item)
    return sketch


def relative_errors(p, sizes, trials, first_seed):
    """{n: [estimate / n - 1 for each trial]}: trial t adds the distinct items "t<t>-<i>" to a
    sketch with seed first_seed + t and reads the estimate when it holds n of them."""
    out = {n: [] for n in sizes}
    for t in range(trials):
        seed = first_seed + t
        sketch = HyperLogLog(p, seed)
        for i in range(1, max(sizes) + 1):
            sketch.add_hash(hash64(f"t{t}-{i - 1}".encode(), seed))
            if i in out:
                out[i].append(sketch.estimate() / i - 1)
    return out


def mean_std(xs):
    mean = sum(xs) / len(xs)
    return mean, math.sqrt(sum((x - mean) ** 2 for x in xs) / (len(xs) - 1))


# The worked example of the README and the article: p = 4, seed 0.
EXAMPLE_STREAM = ["cat", "dog", "owl", "ant", "emu", "pig", "rat", "cat", "eel", "dog"]
EXAMPLE_SPLITS = [(10, 1), (8, 3), (14, 1), (15, 6), (4, 2), (4, 1), (15, 3), (10, 1), (2, 2), (8, 3)]
EXAMPLE_ROSE = [True, True, True, True, True, False, False, False, True, False]
EXAMPLE_REGISTERS = [0, 0, 2, 0, 2, 0, 0, 0, 3, 0, 1, 0, 0, 0, 1, 6]


class TestHash(unittest.TestCase):
    def test_fnv1a64_matches_the_published_values(self):
        self.assertEqual(fnv1a64(b""), 0xCBF29CE484222325)
        self.assertEqual(fnv1a64(b"a"), 0xAF63DC4C8601EC8C)
        self.assertEqual(fnv1a64(b"foobar"), 0x85944171F73967E8)
        for seed in (0, 1, 2**64 - 1):
            self.assertEqual(fnv1a64(b"", seed), FNV_OFFSET ^ seed)
        self.assertEqual(mix64(0), 0)

    def test_the_hash_is_the_count_min_sketch_hash(self):
        """The same bytes for every item and the same 64-bit value for every seed."""
        rng = random.Random(1128)
        items = ["", "a", "cat", "\xfcber", "item-42", 0, 1, -1, 42, 2**63 - 1, -(2**63), b"\x00\xff", bytes(range(256))]
        items += [rng.getrandbits(63) - (1 << 62) for _ in range(200)] + [f"user-{i}" for i in range(200)]
        items += [bytes(rng.randrange(256) for _ in range(rng.randint(0, 20))) for _ in range(200)]
        seeds = [0, 1, 7, 0xDEADBEEF, 2**64 - 1] + count_min_sketch.row_seeds(5, 3)
        for item in items:
            data = encode_item(item)
            self.assertEqual(data, count_min_sketch.encode_item(item), repr(item))
            for seed in seeds:
                self.assertEqual(hash64(data, seed), count_min_sketch.hash64(data, seed), f"{item!r}, seed {seed}")
                self.assertEqual(fnv1a64(data, seed), count_min_sketch.fnv1a64(data, seed))
        for z in [0, 1, 2**64 - 1] + [rng.getrandbits(64) for _ in range(500)]:
            self.assertEqual(mix64(z), count_min_sketch.mix64(z))

    def test_items_are_hashed_as_bytes(self):
        self.assertEqual(encode_item("cat"), b"cat")
        self.assertEqual(encode_item("\xe9"), b"\xc3\xa9")
        self.assertEqual(encode_item(b"\x00\xff"), b"\x00\xff")
        self.assertEqual(encode_item(bytearray(b"ab")), b"ab")
        self.assertEqual(encode_item(42), b"\x2a" + bytes(7))
        self.assertEqual(encode_item(-1), b"\xff" * 8)
        self.assertEqual(encode_item(-(2**63)), bytes(7) + b"\x80")
        sketch = HyperLogLog(8)
        self.assertEqual(sketch.index_and_rank("cat"), sketch.index_and_rank(b"cat"))
        self.assertEqual(sketch.index_and_rank(42), sketch.index_and_rank(int_key(42)))
        self.assertNotEqual(hash64(encode_item(1)), hash64(encode_item("1")))

    def test_item_errors(self):
        sketch = HyperLogLog(4)
        for big in (2**63, -(2**63) - 1, 10**30):
            with self.assertRaises(OverflowError):
                sketch.add(big)
        for wrong in (1.5, None, True, ["a"]):
            with self.assertRaises(TypeError):
                sketch.add(wrong)
        self.assertEqual(sketch.registers, [0] * 16)

    def test_a_low_seed_bit_is_a_first_byte_bit(self):
        """The seed is XORed into the start, where the first byte goes next: seed 1 hashes
        "cat" as seed 0 hashes "bat" (0x63 ^ 1 = 0x62). The README says so."""
        self.assertEqual(hash64(b"cat", 1), hash64(b"bat", 0))
        self.assertEqual(hash64(b"cat", 1), 0x2FF571DFED0209EE)


class TestSplit(unittest.TestCase):
    def test_split_hash_against_the_bit_string(self):
        rng = random.Random(64)
        for p in range(MIN_P, MAX_P + 1):
            edges = [0, 1, 2**64 - 1, 1 << 63, (1 << (64 - p)) - 1, 1 << (64 - p), 1 << (63 - p), (1 << (63 - p)) - 1]
            for h in edges + [rng.getrandbits(64) for _ in range(300)] + [rng.getrandbits(64 - p - rng.randint(0, 60 - p)) for _ in range(100)]:
                self.assertEqual(split_hash(h, p), direct_split(h, p), f"p {p}, h {h:#x}")

    def test_rank_edges(self):
        for p in range(MIN_P, MAX_P + 1):
            # The rest all zero: rank 64 - p + 1, the largest a register holds.
            self.assertEqual(split_hash(0, p), (0, 65 - p))
            self.assertEqual(split_hash(((1 << p) - 1) << (64 - p), p), ((1 << p) - 1, 65 - p))
            # The first bit after the index is 1: rank 1.
            self.assertEqual(split_hash(2**64 - 1, p), ((1 << p) - 1, 1))
            self.assertEqual(split_hash(1 << (63 - p), p), (0, 1))
            # Only the last bit set: 63 - p leading zeros, rank 64 - p.
            self.assertEqual(split_hash(1, p), (0, 64 - p))

    def test_split_hash_errors(self):
        for p in (3, 17, 0):
            with self.assertRaises(ValueError):
                split_hash(5, p)
        with self.assertRaises(TypeError):
            split_hash(5, 4.0)
        sketch = HyperLogLog(4)
        for h in (-1, 2**64, 1.0, None):
            with self.assertRaises(ValueError, msg=repr(h)):
                split_hash(h, 4)
            with self.assertRaises(ValueError, msg=repr(h)):
                sketch.add_hash(h)
        self.assertEqual(sketch.registers, [0] * 16)
        self.assertTrue(sketch.add_hash(2**64 - 1))
        self.assertEqual(sketch.registers[15], 1)

    def test_index_is_uniform_and_rank_is_geometric(self):
        """The top p bits fill the registers evenly, and rank k comes with probability 2^-k."""
        data = [f"page/{i}".encode() for i in range(30000)] + [int_key(i) for i in range(30000)]
        for p, seed in ((4, 0), (8, 99)):
            hashes = [hash64(d, seed) for d in data]
            splits = [split_hash(h, p) for h in hashes]
            n = len(data)
            counts = Counter(index for index, _ in splits)
            m = 1 << p
            stat = sum((counts[j] - n / m) ** 2 / (n / m) for j in range(m))
            self.assertLess(stat, chi2_limit(m - 1), f"index, p {p}")
            ranks = Counter(min(rank, 12) for _, rank in splits)
            expected = [n / 2**k for k in range(1, 12)] + [n / 2**11]
            stat = sum((ranks[k] - e) ** 2 / e for k, e in zip(range(1, 13), expected))
            self.assertLess(stat, chi2_limit(11), f"rank, p {p}: {sorted(ranks.items())}")


class TestSketch(unittest.TestCase):
    def test_empty_sketch(self):
        for p in range(MIN_P, MAX_P + 1):
            sketch = HyperLogLog(p)
            m = 1 << p
            self.assertEqual((sketch.p, sketch.m, sketch.seed), (p, m, 0))
            self.assertEqual(sketch.registers, [0] * m)
            self.assertEqual(sketch.zero_registers(), m)
            self.assertEqual(sketch.raw_estimate(), alpha(m) * m)  # the sum is m, so raw = alpha_m * m
            self.assertEqual(sketch.estimate(), 0.0)  # linear counting: m * ln(m / m)

    def test_one_item(self):
        for p in (4, 10, 16):
            sketch = HyperLogLog(p, 3)
            index, rank = sketch.index_and_rank("cat")
            self.assertTrue(sketch.add("cat"))
            self.assertEqual(sketch.registers[index], rank)
            self.assertEqual(sum(1 for r in sketch.registers if r), 1)
            m = 1 << p
            self.assertEqual(sketch.estimate(), m * math.log(m / (m - 1)))
            self.assertAlmostEqual(sketch.estimate(), 1.0, delta=0.04)

    def test_worked_example(self):
        """The trace in the README and the article."""
        sketch = HyperLogLog(4)
        for item, split, rose in zip(EXAMPLE_STREAM, EXAMPLE_SPLITS, EXAMPLE_ROSE):
            self.assertEqual(sketch.index_and_rank(item), split, item)
            self.assertEqual(sketch.add(item), rose, item)
        self.assertEqual(sketch.registers, EXAMPLE_REGISTERS)
        self.assertEqual(hash64(b"cat"), 0xABC55D317F9D6792)
        self.assertEqual(hash64(b"ant"), 0xF07F835520FEAE8D)
        self.assertEqual(sketch.zero_registers(), 10)
        self.assertEqual(harmonic_sum(sketch.registers), 11.640625)
        self.assertAlmostEqual(sketch.raw_estimate(), 14.8006, places=4)
        self.assertAlmostEqual(sketch.estimate(), 7.5201, places=4)  # 16 * ln(16 / 10); 8 distinct items

    def test_registers_match_a_direct_computation(self):
        rng = random.Random(2026)
        for trial in range(8):
            p = rng.choice([4, 5, 7, 10, 14, 16])
            seed = rng.choice([0, rng.getrandbits(64)])
            items = [rng.choice([f"w{rng.randrange(500)}", rng.randrange(-1000, 1000), bytes([rng.randrange(256)] * rng.randint(0, 3))]) for _ in range(1500)]
            self.assertEqual(sketch_of(items, p, seed).registers, direct_registers(items, p, seed), f"p {p}, seed {seed}")

    def test_registers_never_exceed_65_minus_p(self):
        sketch = HyperLogLog(4)
        self.assertTrue(sketch.add_hash(0))
        self.assertEqual(sketch.registers[0], 61)
        self.assertFalse(sketch.add_hash(0))
        for p in range(MIN_P, MAX_P + 1):
            s = HyperLogLog(p)
            s.add_hash(0)
            self.assertEqual(max(s.registers), 65 - p)

    def test_duplicates_change_nothing(self):
        rng = random.Random(7)
        items = [f"d{rng.randrange(300)}" for _ in range(2000)]
        once = sketch_of(dict.fromkeys(items), 8)
        again = sketch_of(items, 8)
        self.assertEqual(again.registers, once.registers)
        before = list(again.registers)
        for item in reversed(items):
            self.assertFalse(again.add(item), item)
        self.assertEqual(again.registers, before)
        self.assertEqual(again.estimate(), once.estimate())
        # The order of the stream does not matter either.
        shuffled = list(items)
        rng.shuffle(shuffled)
        self.assertEqual(sketch_of(shuffled, 8).registers, before)

    def test_estimate_branches(self):
        """Linear counting exactly when the raw estimate is at most 2.5 * m and a register is 0."""
        rng = random.Random(31)
        seen = Counter()
        # At p = 4 some streams fill all 16 registers before the raw estimate passes 40.
        for p, streams in ((4, 40), (6, 3), (9, 1)):
            m = 1 << p
            for _ in range(streams):
                sketch = HyperLogLog(p, rng.getrandbits(64))
                for i in range(8 * m):
                    sketch.add(f"b{i}")
                    raw, zeros = sketch.raw_estimate(), sketch.zero_registers()
                    if raw <= 2.5 * m and zeros > 0:
                        seen["linear"] += 1
                        self.assertEqual(sketch.estimate(), linear_counting(m, zeros))
                    else:
                        seen["raw, no zero register" if raw <= 2.5 * m else "raw"] += 1
                        self.assertEqual(sketch.estimate(), raw)
        self.assertEqual(set(seen), {"linear", "raw", "raw, no zero register"}, seen)

    def test_no_zero_register_below_2_5_m_keeps_the_raw_estimate(self):
        sketch = HyperLogLog(5)
        sketch.registers = [1] * 32  # the sum is 16, so raw = 2 * alpha_32 * 32 = 44.6 <= 80
        self.assertEqual(sketch.zero_registers(), 0)
        self.assertEqual(sketch.raw_estimate(), 2 * 0.697 * 32)
        self.assertEqual(sketch.estimate(), sketch.raw_estimate())

    def test_the_largest_estimate_passes_2_to_the_64(self):
        """With every register at 65 - p, the estimate is alpha_m * 2^65: the sketch can count up
        to the size of the hash range, so a 64-bit hash, not the registers, sets the limit."""
        for p in range(MIN_P, MAX_P + 1):
            sketch = HyperLogLog(p)
            sketch.registers = [65 - p] * sketch.m
            self.assertEqual(sketch.estimate(), alpha(sketch.m) * 2.0**65)
            self.assertGreater(sketch.estimate(), 2.0**64)

    def test_alpha_and_standard_error(self):
        self.assertEqual([alpha(m) for m in (16, 32, 64)], [0.673, 0.697, 0.709])
        self.assertEqual(alpha(128), 0.7213 / (1 + 1.079 / 128))
        self.assertAlmostEqual(alpha(1 << 16), 0.7213, places=4)
        for p in range(MIN_P, MAX_P + 1):
            self.assertEqual(HyperLogLog(p).standard_error, 1.04 / math.sqrt(1 << p))
        self.assertAlmostEqual(HyperLogLog(4).standard_error, 0.26)
        self.assertAlmostEqual(HyperLogLog(14).standard_error, 0.008125)

    def test_invalid_precision_and_seed(self):
        for p in (0, 1, 3, 17, 64, -4):
            with self.assertRaises(ValueError, msg=str(p)):
                HyperLogLog(p)
        for p in (4.0, "4", None, True):
            with self.assertRaises(TypeError, msg=repr(p)):
                HyperLogLog(p)
        for seed in (-1, 2**64, 1.0, None, True):
            with self.assertRaises(ValueError, msg=repr(seed)):
                HyperLogLog(8, seed)
        self.assertEqual(HyperLogLog(4, 2**64 - 1).seed, 2**64 - 1)


class TestAccuracy(unittest.TestCase):
    def test_standard_deviation_is_close_to_1_04_over_sqrt_m(self):
        """Over 150 seeded streams per p, at counts of 10 m and more, the relative error has a
        mean near 0 and a standard deviation within 15% of 1.04 / sqrt(m)."""
        for p, sizes in ((4, (160, 400, 1000, 2500)), (6, (640, 1000, 2500)), (8, (2560,))):
            errors = relative_errors(p, sizes, 150, first_seed=100 * p)
            pooled = [e for n in sizes for e in errors[n]]
            mean, std = mean_std(pooled)
            target = 1.04 / math.sqrt(1 << p)
            self.assertLess(abs(std / target - 1), 0.15, f"p {p}: std {std:.4f}, 1.04 / sqrt(m) = {target:.4f}")
            self.assertLess(abs(mean), 0.35 * target, f"p {p}: mean {mean:+.4f}")

    def test_linear_counting_lowers_the_error_at_small_counts(self):
        """At n <= m the raw estimate is far too high (about alpha_m * m for an almost empty
        sketch); the estimate switches to linear counting there, which is within a few percent."""
        p, m = 8, 256
        sizes = (8, 32, 128, 256)
        for n in sizes:
            raw_err, est_err = [], []
            for t in range(40):
                sketch = HyperLogLog(p, 5000 + t)
                for i in range(n):
                    sketch.add(f"s{t}-{i}")
                self.assertTrue(sketch.raw_estimate() <= 2.5 * m and sketch.zero_registers() > 0, "linear counting is used")
                raw_err.append(abs(sketch.raw_estimate() / n - 1))
                est_err.append(abs(sketch.estimate() / n - 1))
            self.assertLess(sum(est_err) / 40, 0.05, f"n {n}")
            self.assertGreater(sum(raw_err) / 40, 0.3, f"n {n}")

    def test_the_switch_happens_near_2_5_m(self):
        """The estimate uses linear counting until the raw estimate passes 2.5 * m, at about 2.5 m
        items, and the raw estimate from then on."""
        m = 64
        switches = []
        for t in range(60):
            sketch = HyperLogLog(6, 900 + t)
            for i in range(1, 12 * m):
                sketch.add(f"q{t}-{i}")
                if sketch.raw_estimate() > 2.5 * m:
                    switches.append(i)
                    break
            # Once past 2.5 * m, more items only raise registers, so the raw branch stays.
            self.assertEqual(sketch.estimate(), sketch.raw_estimate())
        mean = sum(switches) / len(switches)
        self.assertLess(abs(mean / (2.5 * m) - 1), 0.15, f"mean switch at {mean} items")

    def test_no_two_items_share_a_hash(self):
        """The reason for no large-range correction: 200,000 distinct items give 200,000 distinct
        64-bit hashes (about n^2 / 2^65 = 1e-9 collisions are expected)."""
        hashes = {hash64(f"x{i}".encode(), 77) for i in range(200000)}
        self.assertEqual(len(hashes), 200000)


class TestMerge(unittest.TestCase):
    def test_merge_equals_the_sketch_of_the_union(self):
        rng = random.Random(5)
        for trial in range(6):
            p = rng.choice([4, 6, 10, 12])
            seed = rng.getrandbits(64)
            first = [f"u{rng.randrange(3000)}" for _ in range(rng.randint(0, 2500))]
            second = [rng.randrange(5000) for _ in range(rng.randint(0, 2500))] + first[: len(first) // 3]
            a, b = sketch_of(first, p, seed), sketch_of(second, p, seed)
            whole = sketch_of(first + second, p, seed)
            a.merge(b)
            self.assertEqual(a.registers, whole.registers)
            self.assertEqual(a.estimate(), whole.estimate())
            b.merge(sketch_of(first, p, seed))  # the other order
            self.assertEqual(b.registers, whole.registers)

    def test_merge_edge_cases(self):
        sketch = sketch_of(["cat", "dog", "owl"], 6)
        before = list(sketch.registers)
        sketch.merge(HyperLogLog(6))  # an empty sketch changes nothing
        self.assertEqual(sketch.registers, before)
        sketch.merge(sketch)  # merging itself changes nothing
        sketch.merge(sketch_of(["dog"], 6))  # a subset changes nothing
        self.assertEqual(sketch.registers, before)
        for other in (HyperLogLog(7), HyperLogLog(6, seed=1), HyperLogLog(5, seed=1)):
            with self.assertRaises(ValueError):
                sketch.merge(other)
        with self.assertRaises(TypeError):
            sketch.merge([0] * 64)
        self.assertEqual(sketch.registers, before)


class TestWork(unittest.TestCase):
    def counted(self):
        calls = Counter()
        real = {name: getattr(module, name) for name in ("hash64", "encode_item", "harmonic_sum", "linear_counting")}

        def wrap(name):
            def wrapper(*args):
                calls[name] += 1
                return real[name](*args)

            return wrapper

        return calls, mock.patch.multiple(module, **{name: wrap(name) for name in real})

    def test_each_operation_does_a_fixed_amount_of_work(self):
        """add and index_and_rank encode the item once and hash it once, however many items are
        stored and whatever p is; estimate hashes nothing, sums the registers once and takes a
        logarithm only for linear counting; merge hashes nothing. Fails if add hashed twice (once
        for the index, once for the rank) or if estimate summed the registers again."""
        for p in (4, 10, 16):
            sketch, other = HyperLogLog(p), HyperLogLog(p)
            calls, patch = self.counted()
            with patch:
                for n in range(400):
                    calls.clear()
                    sketch.add(f"x{n}")
                    sketch.index_and_rank(n)
                    self.assertEqual(calls, Counter(hash64=2, encode_item=2), f"p {p}, after {n} items")
                    linear = sketch.raw_estimate() <= 2.5 * sketch.m and sketch.zero_registers() > 0
                    calls.clear()
                    sketch.estimate()
                    want = Counter(harmonic_sum=1, linear_counting=1) if linear else Counter(harmonic_sum=1)
                    self.assertEqual(calls, want, f"p {p}, after {n} items")
                calls.clear()
                sketch.merge(other)
                self.assertEqual(calls, Counter())


# The values the C++ and Go tests pin come from this module (see the README); a few of them:
PINNED_RAW = [
    (4, ["cat", "dog", "owl", "ant", "emu", "pig", "rat", "cat", "eel", "dog"], 14.800579865771812),
]


class TestPinned(unittest.TestCase):
    def test_pinned_raw_estimates(self):
        """The raw estimate uses only +, * and / in a fixed order, so every language gets this double."""
        for p, items, raw in PINNED_RAW:
            self.assertEqual(sketch_of(items, p).raw_estimate(), raw)


if __name__ == "__main__":
    unittest.main()
