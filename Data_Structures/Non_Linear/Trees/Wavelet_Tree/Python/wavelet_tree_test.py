"""
Unit tests for the wavelet tree: the worked example level by level, the alphabet and the
stable partition, ceil(log2 sigma) levels, every query against a brute force on seeded arrays
with duplicates, the k-th smallest against the Persistent Segment Tree on the same inputs, the
prefix counts each query reads per level, a merge sort tree (written only here) that must give
the same counts, the edge cases and the errors.
"""

import math
import os
import random
import sys
import unittest
from bisect import bisect_left

import wavelet_tree as module
from wavelet_tree import WaveletTree

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "Persistent_Segment_Tree", "Python"))
from persistent_segment_tree import RangeKthSmallest  # noqa: E402


class ReadLog(list):
    """A list that counts the reads of its items."""

    reads = 0

    def __getitem__(self, index):
        self.reads += 1
        return list.__getitem__(self, index)


class CountingReads:
    """Wraps every level's bits and zeros in a ReadLog and counts the reads of each."""

    def __init__(self, tree):
        self.tree = tree

    def __enter__(self):
        self.real = (self.tree.bits, self.tree.zeros)
        self.bit_logs = [ReadLog(row) for row in self.real[0]]
        self.zero_logs = [ReadLog(row) for row in self.real[1]]
        self.tree.bits, self.tree.zeros = self.bit_logs, self.zero_logs
        return self

    @property
    def zeros(self):
        """The prefix counts read on each level."""
        return [row.reads for row in self.zero_logs]

    @property
    def bits(self):
        """The bits read on each level."""
        return [row.reads for row in self.bit_logs]

    def __exit__(self, *exc):
        self.tree.bits, self.tree.zeros = self.real


def level_orders(values):
    """Level d of the tree, as positions of the array: stably sorted by the top d bits of the codes."""
    alphabet = sorted(set(values))
    codes = [bisect_left(alphabet, x) for x in values]
    height = max(len(alphabet) - 1, 0).bit_length()
    return codes, height, [sorted(range(len(values)), key=lambda i: codes[i] >> (height - d)) for d in range(height + 1)]


def brute_count(values, left, right, lo, hi):
    return sum(1 for x in values[left : right + 1] if lo <= x <= hi)


class MergeSortTree:
    """A merge sort tree, written only for this test: every block of a perfect tree keeps its values sorted.

    A count visits at most two blocks per level, bottom-up, and binary-searches each one twice,
    so it costs O(log^2 n); the binary searches count their probes in `probes`.
    """

    def __init__(self, values):
        self.size = 1
        while self.size < len(values):
            self.size *= 2
        self.blocks = [[] for _ in range(2 * self.size)]
        for i, x in enumerate(values):
            self.blocks[self.size + i] = [x]
        for i in range(self.size - 1, 0, -1):
            self.blocks[i] = sorted(self.blocks[2 * i] + self.blocks[2 * i + 1])
        self.visited = 0
        self.probes = 0

    def _first_not_below(self, block, x, strict):
        """The number of items of block below x (strict) or at most x."""
        lo, hi = 0, len(block)
        while lo < hi:
            self.probes += 1
            mid = (lo + hi) // 2
            if block[mid] < x or (not strict and block[mid] == x):
                lo = mid + 1
            else:
                hi = mid
        return lo

    def count_range(self, left, right, lo, hi):
        total, l, r = 0, left + self.size, right + self.size + 1
        while l < r:
            if l & 1:
                total += self._count(self.blocks[l], lo, hi)
                l += 1
            if r & 1:
                r -= 1
                total += self._count(self.blocks[r], lo, hi)
            l //= 2
            r //= 2
        return total

    def _count(self, block, lo, hi):
        self.visited += 1
        return max(0, self._first_not_below(block, hi, False) - self._first_not_below(block, lo, True))

    def kth_smallest(self, left, right, k, alphabet):
        """A binary search over the alphabet on top of the counts: O(log sigma log^2 n)."""
        lo, hi = 0, len(alphabet) - 1
        while lo < hi:
            mid = (lo + hi) // 2
            if self.count_range(left, right, alphabet[0], alphabet[mid]) >= k:
                hi = mid
            else:
                lo = mid + 1
        return alphabet[lo]


class TestWorkedExample(unittest.TestCase):
    """The example of the README: [3, 1, 4, 1, 5, 9, 2, 6]."""

    def setUp(self):
        self.tree = WaveletTree([3, 1, 4, 1, 5, 9, 2, 6])

    def test_alphabet_and_levels(self):
        tree = self.tree
        self.assertEqual(tree.alphabet, [1, 2, 3, 4, 5, 6, 9])
        self.assertEqual((tree.n, tree.sigma, tree.height), (8, 7, 3))
        # Codes [2, 0, 3, 0, 4, 6, 1, 5]. Level 0 reads bit 2: codes 0..3 go left, 4..7 right.
        self.assertEqual(tree.bits[0], [0, 0, 0, 0, 1, 1, 0, 1])
        self.assertEqual(tree.zeros[0], [0, 1, 2, 3, 4, 4, 4, 5, 5])
        # Level 1 holds [2, 0, 3, 0, 1 | 4, 6, 5] and reads bit 1.
        self.assertEqual(tree.bits[1], [1, 0, 1, 0, 0, 0, 1, 0])
        self.assertEqual(tree.zeros[1], [0, 0, 1, 1, 2, 3, 4, 4, 5])
        # Level 2 holds [0, 0, 1 | 2, 3 | 4, 5 | 6] and reads bit 0.
        self.assertEqual(tree.bits[2], [0, 0, 1, 0, 1, 0, 1, 0])
        self.assertEqual(tree.zeros[2], [0, 1, 2, 2, 3, 3, 4, 4, 5])
        self.assertEqual(tree.to_list(), [3, 1, 4, 1, 5, 9, 2, 6])

    def test_queries(self):
        tree = self.tree
        self.assertEqual(tree.kth_smallest(2, 6, 3), 4)
        self.assertEqual([tree.kth_smallest(0, 7, k) for k in range(1, 9)], [1, 1, 2, 3, 4, 5, 6, 9])
        self.assertEqual(tree.rank(1, 4), 2)
        self.assertEqual(tree.rank(1, 1), 0)
        self.assertEqual(tree.rank(9, 8), 1)
        self.assertEqual(tree.count_equal(0, 7, 1), 2)
        self.assertEqual(tree.count_equal(2, 7, 1), 1)
        self.assertEqual(tree.count_range(1, 6, 2, 5), 3)
        self.assertEqual(tree.count_range(0, 7, 7, 8), 0)
        self.assertEqual(tree.count_range(0, 7, 5, 2), 0)
        self.assertEqual(tree.access(5), 9)

    def test_kth_walk(self):
        """The trace of the README: the range and the node at every level of kth_smallest(2, 6, 3)."""
        tree = self.tree
        steps = []
        real = module._to_child

        def logged(node_lo, node_mid, zeros_node, position, zeros_position, bit):
            out = real(node_lo, node_mid, zeros_node, position, zeros_position, bit)
            steps.append((node_lo, node_mid, position, bit, out))
            return out

        module._to_child = logged
        try:
            self.assertEqual(tree.kth_smallest(2, 6, 3), 4)
        finally:
            module._to_child = real
        # (node start, right child's start, position, bit, new position), left end then right end.
        self.assertEqual(
            steps,
            [(0, 5, 2, 0, 2), (0, 5, 7, 0, 5), (0, 3, 2, 1, 4), (0, 3, 5, 1, 5), (3, 4, 4, 1, 4), (3, 4, 5, 1, 5)],
        )


class TestLevels(unittest.TestCase):
    def test_ceil_log2_sigma_levels(self):
        self.assertEqual(WaveletTree([]).height, 0)
        for sigma in range(1, 300):
            tree = WaveletTree(list(range(sigma)) * 2)
            self.assertEqual(tree.height, math.ceil(math.log2(sigma)))
            self.assertEqual(len(tree.bits), tree.height)
            self.assertEqual(len(tree.zeros), tree.height)
            self.assertEqual(module._levels_for(sigma), tree.height)
        # The values do not matter, only how many differ.
        self.assertEqual(WaveletTree([10**9, -(10**9), 0]).height, 2)
        self.assertEqual(WaveletTree([5] * 100).height, 0)

    def test_levels_are_stable_partitions(self):
        """Level d is the array stably sorted by the top d bits of the codes; bits and counts match it."""
        rng = random.Random(20261128)
        for _ in range(200):
            n = rng.randint(1, 40)
            values = [rng.randint(-6, 6) * rng.choice([1, 10]) for _ in range(n)]
            tree = WaveletTree(values)
            codes, height, orders = level_orders(values)
            self.assertEqual(height, tree.height)
            for d in range(height):
                shift = height - 1 - d
                self.assertEqual(tree.bits[d], [(codes[i] >> shift) & 1 for i in orders[d]])
                self.assertEqual(len(tree.zeros[d]), n + 1)
                for i in range(n + 1):
                    self.assertEqual(tree.zeros[d][i], tree.bits[d][:i].count(0))
                # Within a node the equal values keep their order in the array.
                for a, b in zip(orders[d + 1], orders[d + 1][1:]):
                    if codes[a] >> shift == codes[b] >> shift:
                        self.assertLess(a, b)
            # Below the last level the codes are sorted, and equal ones are in array order.
            self.assertEqual([codes[i] for i in orders[height]], sorted(codes))

    def test_build_does_one_partition_per_level(self):
        rng = random.Random(4)
        for sigma in [1, 2, 3, 8, 9, 100]:
            values = [rng.randrange(sigma) for _ in range(500)] + list(range(sigma))
            calls = []
            real = module._partition

            def counted(codes, shift):
                calls.append((len(codes), shift))
                return real(codes, shift)

            module._partition = counted
            try:
                tree = WaveletTree(values)
            finally:
                module._partition = real
            self.assertEqual(calls, [(len(values), tree.height - 1 - d) for d in range(tree.height)])


class TestAgainstBruteForce(unittest.TestCase):
    def test_every_query_of_small_arrays(self):
        rng = random.Random(1)
        for n in range(1, 11):
            for _ in range(3):
                values = [rng.randint(-3, 3) for _ in range(n)]
                tree = WaveletTree(values)
                self.assertEqual(tree.to_list(), values)
                for end in range(n + 1):
                    for v in range(-4, 5):
                        self.assertEqual(tree.rank(v, end), values[:end].count(v))
                for left in range(n):
                    for right in range(left, n):
                        part = values[left : right + 1]
                        ordered = sorted(part)
                        for k in range(1, len(part) + 1):
                            self.assertEqual(tree.kth_smallest(left, right, k), ordered[k - 1])
                        for v in range(-4, 5):
                            self.assertEqual(tree.count_equal(left, right, v), part.count(v))
                        for lo in range(-4, 5):
                            for hi in range(-4, 5):
                                self.assertEqual(tree.count_range(left, right, lo, hi), brute_count(values, left, right, lo, hi))

    def test_random_arrays_with_duplicates(self):
        rng = random.Random(20261128)
        for _ in range(80):
            n = rng.randint(1, 400)
            spread = rng.choice([1, 3, 10, 1000, 10**18])
            values = [rng.randint(-spread, spread) for _ in range(n)]
            tree = WaveletTree(values)
            self.assertEqual(tree.to_list(), values)
            for _ in range(60):
                left = rng.randrange(n)
                right = rng.randrange(left, n)
                part = values[left : right + 1]
                k = rng.randint(1, len(part))
                self.assertEqual(tree.kth_smallest(left, right, k), sorted(part)[k - 1])
                v = rng.choice(values) if rng.random() < 0.8 else rng.randint(-spread, spread)
                self.assertEqual(tree.count_equal(left, right, v), part.count(v))
                end = rng.randint(0, n)
                self.assertEqual(tree.rank(v, end), values[:end].count(v))
                lo, hi = sorted(rng.choice(values) + rng.randint(-1, 1) for _ in range(2))
                self.assertEqual(tree.count_range(left, right, lo, hi), brute_count(values, left, right, lo, hi))

    def test_kth_equals_the_persistent_segment_tree(self):
        """The same k-th smallest as RangeKthSmallest of the Persistent Segment Tree, on every query of each array."""
        rng = random.Random(1128)
        for trial in range(60):
            n = rng.randint(1, 40 if trial % 2 else 120)
            values = [rng.randint(-rng.choice([2, 9, 500]), 500) for _ in range(n)]
            tree = WaveletTree(values)
            pst = RangeKthSmallest(values)
            self.assertEqual(tree.alphabet, pst.values)  # the same compression
            queries = [(l, r) for l in range(n) for r in range(l, n)] if n <= 40 else [tuple(sorted((rng.randrange(n), rng.randrange(n)))) for _ in range(300)]
            for left, right in queries:
                for k in {1, right - left + 1, rng.randint(1, right - left + 1)}:
                    self.assertEqual(tree.kth_smallest(left, right, k), pst.kth_smallest(left, right, k))


class TestWork(unittest.TestCase):
    def test_counts_read_per_level(self):
        """kth, count_equal and rank read 4 prefix counts per level, count_range at most 8, access 3 and one bit.

        The work depends on the levels only: the same sigma with 64 or 16384 values reads the same
        number of counts. It fails if a query scans bits or leaves a level early.
        """
        rng = random.Random(9)
        for sigma in [2, 3, 16, 100]:
            for n in [64, 1024, 16384]:
                values = [c * 7 for c in range(sigma)] + [rng.randrange(sigma) * 7 for _ in range(n - sigma)]
                rng.shuffle(values)
                tree = WaveletTree(values)
                h = tree.height
                self.assertEqual(h, math.ceil(math.log2(sigma)))
                for _ in range(25):
                    left = rng.randrange(n)
                    right = rng.randrange(left, n)
                    k = rng.randint(1, right - left + 1)
                    with CountingReads(tree) as reads:
                        tree.kth_smallest(left, right, k)
                    self.assertEqual(reads.zeros, [4] * h)
                    self.assertEqual(reads.bits, [0] * h)
                    with CountingReads(tree) as reads:
                        tree.count_equal(left, right, rng.choice(values))
                    self.assertEqual(reads.zeros, [4] * h)
                    with CountingReads(tree) as reads:
                        tree.rank(rng.choice(values), rng.randint(0, n))
                    self.assertEqual(reads.zeros, [4] * h)
                    lo = rng.randrange(sigma) * 7
                    hi = lo + rng.randrange(sigma) * 7
                    with CountingReads(tree) as reads:
                        tree.count_range(left, right, lo, hi)
                    self.assertTrue(all(r in (0, 4, 8) for r in reads.zeros), reads.zeros)
                    self.assertLessEqual(sum(reads.zeros), 8 * h)
                    with CountingReads(tree) as reads:
                        tree.access(rng.randrange(n))
                    self.assertEqual(reads.zeros, [3] * h)
                    self.assertEqual(reads.bits, [1] * h)

    def test_a_value_outside_the_alphabet_reads_nothing(self):
        tree = WaveletTree([4, 8, 4, 15, 16, 23, 42])
        with CountingReads(tree) as reads:
            self.assertEqual(tree.rank(5, 7), 0)
            self.assertEqual(tree.count_equal(0, 6, 100), 0)
            self.assertEqual(tree.count_range(0, 6, 5, 7), 0)
            self.assertEqual(tree.count_range(0, 6, 30, 20), 0)
        self.assertEqual(sum(reads.zeros), 0)
        # The whole alphabet needs no walk either: everything is below 2^height or nothing is below 0.
        with CountingReads(tree) as reads:
            self.assertEqual(tree.count_range(1, 5, -100, 100), 5)
        self.assertEqual(sum(reads.zeros), 4 * tree.height)  # sigma = 6 < 8: one walk for the top end


class TestMergeSortTree(unittest.TestCase):
    """The comparison of the README: a merge sort tree gives the same counts with O(log^2 n) work."""

    def test_same_counts_and_k_th(self):
        rng = random.Random(77)
        for _ in range(40):
            n = rng.randint(1, 200)
            values = [rng.randint(-30, 30) for _ in range(n)]
            tree = WaveletTree(values)
            mst = MergeSortTree(values)
            for _ in range(50):
                left = rng.randrange(n)
                right = rng.randrange(left, n)
                lo, hi = rng.randint(-35, 35), rng.randint(-35, 35)
                self.assertEqual(mst.count_range(left, right, lo, hi), tree.count_range(left, right, lo, hi))
                k = rng.randint(1, right - left + 1)
                self.assertEqual(mst.kth_smallest(left, right, k, tree.alphabet), tree.kth_smallest(left, right, k))

    def test_work_grows_as_log_squared(self):
        """At most two blocks per level and two binary searches per block, against 8 counts per level."""
        rng = random.Random(5)
        for log_n in [6, 10, 14]:
            n = 1 << log_n
            values = [rng.randrange(1 << 16) for _ in range(n)]
            tree = WaveletTree(values)
            mst = MergeSortTree(values)
            worst_visits = worst_probes = 0
            for _ in range(200):
                left = rng.randrange(n)
                right = rng.randrange(left, n)
                lo, hi = sorted((rng.randrange(1 << 16), rng.randrange(1 << 16)))
                mst.visited = mst.probes = 0
                self.assertEqual(mst.count_range(left, right, lo, hi), tree.count_range(left, right, lo, hi))
                worst_visits = max(worst_visits, mst.visited)
                worst_probes = max(worst_probes, mst.probes)
            self.assertLessEqual(worst_visits, 2 * log_n)
            # A block of 2^j values takes at most j + 1 probes per search.
            self.assertLessEqual(worst_probes, sum(2 * 2 * (j + 1) for j in range(log_n)))
            self.assertGreater(worst_probes, worst_visits)  # each visited block costs a binary search


class TestEdgeCasesAndErrors(unittest.TestCase):
    def test_empty_array(self):
        tree = WaveletTree([])
        self.assertEqual((tree.n, tree.alphabet, tree.sigma, tree.height, tree.bits, tree.zeros), (0, [], 0, 0, [], []))
        self.assertEqual(tree.to_list(), [])
        self.assertEqual(tree.rank(5, 0), 0)
        with self.assertRaisesRegex(IndexError, r"end 1 out of range 0\.\.0"):
            tree.rank(5, 1)
        for call in [
            lambda: tree.access(0),
            lambda: tree.kth_smallest(0, 0, 1),
            lambda: tree.count_equal(0, 0, 5),
            lambda: tree.count_range(0, 0, 0, 9),
        ]:
            with self.assertRaisesRegex(IndexError, "index 0 out of range for size 0"):
                call()

    def test_one_value(self):
        tree = WaveletTree([42])
        self.assertEqual((tree.alphabet, tree.sigma, tree.height, tree.bits), ([42], 1, 0, []))
        self.assertEqual(tree.access(0), 42)
        self.assertEqual(tree.kth_smallest(0, 0, 1), 42)
        self.assertEqual((tree.rank(42, 0), tree.rank(42, 1), tree.rank(41, 1)), (0, 1, 0))
        self.assertEqual(tree.count_equal(0, 0, 42), 1)
        self.assertEqual([tree.count_range(0, 0, lo, hi) for lo, hi in [(42, 42), (0, 100), (43, 50), (0, 41), (50, 0)]], [1, 1, 0, 0, 0])
        with self.assertRaisesRegex(ValueError, r"k = 2: a\[0\.\.0\] has 1 values"):
            tree.kth_smallest(0, 0, 2)

    def test_all_values_equal(self):
        tree = WaveletTree([7] * 9)
        self.assertEqual((tree.sigma, tree.height, tree.bits, tree.zeros), (1, 0, [], []))
        self.assertEqual([tree.kth_smallest(2, 6, k) for k in range(1, 6)], [7] * 5)
        self.assertEqual((tree.rank(7, 4), tree.count_equal(3, 8, 7), tree.count_range(0, 8, 7, 7), tree.count_range(0, 8, 8, 9)), (4, 6, 9, 0))
        self.assertEqual(tree.to_list(), [7] * 9)

    def test_two_values_one_level(self):
        tree = WaveletTree([5, -5, 5, 5, -5])
        self.assertEqual((tree.height, tree.bits, tree.zeros), (1, [[1, 0, 1, 1, 0]], [[0, 0, 1, 1, 1, 2]]))
        self.assertEqual([tree.kth_smallest(0, 4, k) for k in range(1, 6)], [-5, -5, 5, 5, 5])

    def test_k_out_of_range(self):
        tree = WaveletTree([5, 2, 8, 2])
        for k in [0, -1, 4, 100]:
            with self.assertRaisesRegex(ValueError, r"k = %d: a\[1\.\.3\] has 3 values" % k):
                tree.kth_smallest(1, 3, k)

    def test_empty_value_ranges(self):
        tree = WaveletTree([10, 20, 30, 20, 10])
        # Between two values, below the minimum, above the maximum, and lo > hi.
        for lo, hi in [(11, 19), (-5, 9), (31, 99), (25, 15), (20, 19), (30, 10)]:
            self.assertEqual(tree.count_range(0, 4, lo, hi), 0)
        self.assertEqual(tree.count_range(0, 4, 20, 20), 2)
        self.assertEqual(tree.count_range(0, 4, 10, 30), 5)

    def test_bad_indices(self):
        tree = WaveletTree([5, 2, 8, 2])
        for index in [-1, 4, 10]:
            with self.assertRaisesRegex(IndexError, "index %d out of range for size 4" % index):
                tree.access(index)
        for args in [(-1, 2), (0, 4), (4, 4)]:
            with self.assertRaises(IndexError):
                tree.kth_smallest(*args, 1)
            with self.assertRaises(IndexError):
                tree.count_range(*args, 0, 9)
            with self.assertRaises(IndexError):
                tree.count_equal(*args, 2)
        for call in [lambda: tree.kth_smallest(3, 2, 1), lambda: tree.count_range(3, 2, 0, 9), lambda: tree.count_equal(3, 2, 2)]:
            with self.assertRaisesRegex(IndexError, "left 3 is greater than right 2"):
                call()
        # An index error comes before a bad k, and before an empty value range.
        with self.assertRaises(IndexError):
            tree.kth_smallest(3, 2, 0)
        with self.assertRaises(IndexError):
            tree.count_range(3, 2, 9, 0)
        for end in [-1, 5]:
            with self.assertRaisesRegex(IndexError, r"end %d out of range 0\.\.4" % end):
                tree.rank(2, end)

    def test_values_beyond_64_bits(self):
        # Only compared, never added: Python and the 64-bit C++ and Go agree up to the 64-bit limits.
        big = 2**70
        tree = WaveletTree([big, -big, 3, big])
        self.assertEqual(tree.kth_smallest(0, 3, 1), -big)
        self.assertEqual(tree.count_range(0, 3, -big, big), 4)
        self.assertEqual(tree.rank(big, 4), 2)


if __name__ == "__main__":
    unittest.main()
