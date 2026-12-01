"""
Unit tests for the persistent segment tree: the worked example node by node, every version
against a brute-force copy of the array at that time, the exact number of nodes each build and
update makes, path copying that never writes an existing node and shares everything off the
path, the work a query and a k-th walk do, the k-th smallest against a sorted slice, the edge
cases and the errors.
"""

import random
import unittest

import persistent_segment_tree as module
from persistent_segment_tree import PersistentSegmentTree, RangeKthSmallest


def blocks_with_nonzero(values, size):
    """How many blocks of the perfect tree over size positions hold a nonzero value."""
    padded = list(values) + [0] * (size - len(values))
    count, width = 0, 1
    while width <= size:
        count += sum(1 for lo in range(0, size, width) if any(padded[lo : lo + width]))
        width *= 2
    return count


def reachable(tree, root):
    """Every node under root, node 0 included when some block is all zeros."""
    seen, stack = set(), [root]
    while stack:
        node = stack.pop()
        if node in seen:
            continue
        seen.add(node)
        if node != 0:
            stack += [tree.left[node], tree.right[node]]
    return seen


class CountingNodes:
    """Replaces module._new_node with a wrapper that counts the nodes made."""

    def __enter__(self):
        self.real = module._new_node
        self.count = 0

        def counted(tree, left, right, total):
            self.count += 1
            return self.real(tree, left, right, total)

        module._new_node = counted
        return self

    def __exit__(self, *exc):
        module._new_node = self.real


class CountingCalls:
    """Replaces module._range_sum with a wrapper that counts every call, recursive ones too."""

    def __enter__(self):
        self.real = module._range_sum
        self.count = 0

        def counted(*args):
            self.count += 1
            return self.real(*args)

        module._range_sum = counted
        return self

    def __exit__(self, *exc):
        module._range_sum = self.real


class ReadLog(list):
    """A list that counts the reads of its items."""

    reads = 0

    def __getitem__(self, index):
        self.reads += 1
        return list.__getitem__(self, index)


class TestWorkedExample(unittest.TestCase):
    """The example of the README: [1, 3, 5, 7], then two updates of version 0."""

    def setUp(self):
        self.tree = PersistentSegmentTree([1, 3, 5, 7])
        self.v1 = self.tree.update(0, 2, 10)
        self.v2 = self.tree.update(0, 0, 4)

    def test_versions(self):
        self.assertEqual((self.v1, self.v2), (1, 2))
        self.assertEqual(self.tree.to_list(0), [1, 3, 5, 7])
        self.assertEqual(self.tree.to_list(1), [1, 3, 10, 7])
        self.assertEqual(self.tree.to_list(2), [4, 3, 5, 7])
        self.assertEqual([self.tree.query(v, 0, 3) for v in range(3)], [16, 21, 19])
        self.assertEqual(self.tree.query(1, 1, 2), 13)
        self.assertEqual(self.tree.query(2, 1, 2), 8)
        self.assertEqual(self.tree.get(1, 2), 10)
        self.assertEqual(self.tree.get(0, 2), 5)

    def test_node_lists(self):
        # Build (children first): 1, 3, [0..1] = 4, 5, 7, [2..3] = 12, root 16.
        # update(0, 2, 10): leaf 10, [2..3] = 17 keeping node 5, root 21 keeping node 3.
        # update(0, 0, 4): leaf 4, [0..1] = 7 keeping node 2, root 19 keeping node 6.
        self.assertEqual(self.tree.left, [0, 0, 0, 1, 0, 0, 4, 3, 0, 8, 3, 0, 11, 12])
        self.assertEqual(self.tree.right, [0, 0, 0, 2, 0, 0, 5, 6, 0, 5, 9, 0, 2, 6])
        self.assertEqual(self.tree.total, [0, 1, 3, 4, 5, 7, 12, 16, 10, 17, 21, 4, 7, 19])
        self.assertEqual(self.tree.roots, [7, 10, 13])
        self.assertEqual((self.tree.size, self.tree.height, self.tree.node_count), (4, 2, 14))

    def test_sharing(self):
        self.assertEqual(reachable(self.tree, 7), {0, 1, 2, 3, 4, 5, 6, 7})
        self.assertEqual(reachable(self.tree, 10), {0, 1, 2, 3, 5, 8, 9, 10})
        self.assertEqual(reachable(self.tree, 13), {0, 2, 4, 5, 6, 11, 12, 13})
        self.assertEqual(reachable(self.tree, 10) & reachable(self.tree, 13), {0, 2, 5})


class TestEveryVersion(unittest.TestCase):
    def test_every_version_against_brute_force(self):
        """After each update, every version so far still matches its own copy of the array."""
        rng = random.Random(20261128)
        for n in range(1, 25):
            arr = [rng.randint(-20, 20) for _ in range(n)]
            tree = PersistentSegmentTree(arr)
            copies = [list(arr)]
            for _ in range(30):
                version = rng.randrange(len(copies))
                index = rng.randrange(n)
                if rng.random() < 0.5:
                    value = rng.randint(-20, 20)
                    new = tree.update(version, index, value)
                    copy = list(copies[version])
                    copy[index] = value
                else:
                    delta = rng.randint(-5, 5)
                    new = tree.add(version, index, delta)
                    copy = list(copies[version])
                    copy[index] += delta
                copies.append(copy)
                self.assertEqual(new, len(copies) - 1)
                for v, expected in enumerate(copies):
                    self.assertEqual(tree.to_list(v), expected)
                    lo = rng.randrange(n)
                    hi = rng.randrange(lo, n)
                    self.assertEqual(tree.query(v, lo, hi), sum(expected[lo : hi + 1]))
                    i = rng.randrange(n)
                    self.assertEqual(tree.get(v, i), expected[i])

    def test_every_range_of_every_version(self):
        rng = random.Random(7)
        arr = [rng.randint(-9, 9) for _ in range(11)]
        tree = PersistentSegmentTree(arr)
        copies = [list(arr)]
        for _ in range(8):
            version, index, value = rng.randrange(len(copies)), rng.randrange(11), rng.randint(-9, 9)
            tree.update(version, index, value)
            copies.append(list(copies[version]))
            copies[-1][index] = value
        for v, expected in enumerate(copies):
            for lo in range(11):
                for hi in range(lo, 11):
                    self.assertEqual(tree.query(v, lo, hi), sum(expected[lo : hi + 1]))

    def test_old_nodes_are_never_written(self):
        rng = random.Random(11)
        tree = PersistentSegmentTree([rng.randint(-9, 9) for _ in range(13)])
        for _ in range(40):
            before = (list(tree.left), list(tree.right), list(tree.total), list(tree.roots))
            tree.update(rng.randrange(tree.version_count), rng.randrange(13), rng.randint(-9, 9))
            count = len(before[0])
            self.assertEqual((tree.left[:count], tree.right[:count], tree.total[:count]), before[:3])
            self.assertEqual(tree.roots[:-1], before[3])

    def test_a_new_version_shares_everything_off_the_path(self):
        rng = random.Random(12)
        tree = PersistentSegmentTree([rng.randint(1, 9) for _ in range(16)])
        for _ in range(30):
            version = rng.randrange(tree.version_count)
            first = tree.node_count
            new = tree.update(version, rng.randrange(16), rng.randint(1, 9))
            old_nodes = reachable(tree, tree.roots[version])
            new_nodes = reachable(tree, tree.roots[new])
            made = set(range(first, tree.node_count))
            # The new version is the old one with exactly one node per level replaced.
            self.assertEqual(new_nodes - made, new_nodes & old_nodes)
            self.assertEqual(len(old_nodes - new_nodes), tree.height + 1)
            self.assertTrue(made <= new_nodes)


class TestNodeCounts(unittest.TestCase):
    def test_each_update_makes_height_plus_one_nodes(self):
        rng = random.Random(3)
        for n in [1, 2, 3, 4, 5, 7, 8, 9, 16, 17, 31, 64, 100]:
            arr = [rng.randint(-5, 5) for _ in range(n)]
            with CountingNodes() as made:
                tree = PersistentSegmentTree(arr)
            build = blocks_with_nonzero(arr, tree.size)
            self.assertEqual(made.count, build)
            self.assertEqual(tree.node_count, 1 + build)
            self.assertEqual(tree.height, (n - 1).bit_length())
            for u in range(1, 21):
                with CountingNodes() as made:
                    if u % 2:
                        tree.update(rng.randrange(tree.version_count), rng.randrange(n), rng.randint(-5, 5))
                    else:
                        tree.add(rng.randrange(tree.version_count), rng.randrange(n), rng.randint(-5, 5))
                self.assertEqual(made.count, tree.height + 1)
                self.assertEqual(tree.node_count, 1 + build + u * (tree.height + 1))

    def test_build_nodes(self):
        # Every value nonzero: n + ceil(n/2) + ceil(n/4) + ... + 1 nodes, 2n - 1 when n is a power of two.
        for n in range(1, 70):
            tree = PersistentSegmentTree([1] * n)
            expected = sum(-(-n // 2**j) for j in range(tree.height + 1))
            self.assertEqual(tree.node_count - 1, expected)
            if n & (n - 1) == 0:
                self.assertEqual(tree.node_count - 1, 2 * n - 1)
        self.assertEqual(PersistentSegmentTree([1] * 6).node_count - 1, 12)

    def test_zeros_share_node_zero(self):
        tree = PersistentSegmentTree([0, 0, 0, 0, 0])
        self.assertEqual((tree.roots, tree.node_count), ([0], 1))
        self.assertEqual(tree.to_list(0), [0, 0, 0, 0, 0])
        self.assertEqual(tree.query(0, 0, 4), 0)
        tree = PersistentSegmentTree([0, 5, 0, 0])
        self.assertEqual(tree.node_count - 1, 3)  # leaf 5, block [0..1], the root
        self.assertEqual(tree.left[2], 0)  # the zero at position 0 is node 0
        # Writing a zero, or the value already there, still copies the whole path.
        before = tree.node_count
        tree.update(0, 1, 0)
        tree.update(0, 1, 5)
        self.assertEqual(tree.node_count, before + 2 * (tree.height + 1))
        self.assertEqual(tree.to_list(1), [0, 0, 0, 0])
        self.assertEqual(tree.to_list(2), [0, 5, 0, 0])

    def test_kth_build_nodes(self):
        rng = random.Random(5)
        for n in range(0, 60):
            arr = [rng.randint(0, 12) for _ in range(n)]
            with CountingNodes() as made:
                kth = RangeKthSmallest(arr)
            height = kth.tree.height
            self.assertEqual(kth.tree.size, max(1, 1 << (len(set(arr)) - 1).bit_length()) if arr else 1)
            self.assertEqual(made.count, n * (height + 1))
            self.assertEqual(kth.tree.node_count, 1 + n * (height + 1))
            self.assertEqual(kth.tree.roots[0], 0)
            self.assertEqual(kth.tree.version_count, n + 1)
            self.assertEqual(kth.tree.roots[1:], [(i + 1) * (height + 1) for i in range(n)])


class TestWork(unittest.TestCase):
    def test_query_makes_at_most_4h_minus_1_calls(self):
        """Fails if the query descends into blocks that lie wholly inside or outside the range."""
        rng = random.Random(9)
        for n in [1, 2, 3, 4, 5, 8, 16, 33]:
            tree = PersistentSegmentTree([rng.randint(1, 9) for _ in range(n)])
            worst = 0
            for lo in range(n):
                for hi in range(lo, n):
                    with CountingCalls() as calls:
                        tree.query(0, lo, hi)
                    worst = max(worst, calls.count)
            bound = max(1, 4 * tree.height - 1)
            self.assertLessEqual(worst, bound)
            if n & (n - 1) == 0:
                self.assertEqual(worst, bound)  # some range reaches it
        for n in [128, 1000]:
            tree = PersistentSegmentTree([rng.choice([0, 1, 5]) for _ in range(n)])
            for _ in range(500):
                lo = rng.randrange(n)
                hi = rng.randrange(lo, n)
                with CountingCalls() as calls:
                    tree.query(0, lo, hi)
                self.assertLessEqual(calls.count, 4 * tree.height - 1)
            with CountingCalls() as calls:
                tree.query(0, 0, n - 1)
            self.assertLessEqual(calls.count, 2 * tree.height + 1)

    def test_kth_walk_reads_two_totals_per_level(self):
        rng = random.Random(10)
        arr = [rng.randint(0, 40) for _ in range(200)]
        kth = RangeKthSmallest(arr)
        tree = kth.tree
        for _ in range(100):
            lo = rng.randrange(200)
            hi = rng.randrange(lo, 200)
            k = rng.randint(1, hi - lo + 1)
            log = ReadLog(tree.total)
            tree.total = log
            try:
                value = kth.kth_smallest(lo, hi, k)
            finally:
                tree.total = list(log)
            self.assertEqual(log.reads, 2 * tree.height)
            self.assertEqual(value, sorted(arr[lo : hi + 1])[k - 1])


class TestKthSmallest(unittest.TestCase):
    def test_example(self):
        arr = [3, 1, 4, 1, 5, 9, 2, 6]
        kth = RangeKthSmallest(arr)
        self.assertEqual(kth.values, [1, 2, 3, 4, 5, 6, 9])
        self.assertEqual(kth.kth_smallest(0, 7, 1), 1)
        self.assertEqual(kth.kth_smallest(0, 7, 2), 1)
        self.assertEqual(kth.kth_smallest(0, 7, 8), 9)
        self.assertEqual(kth.kth_smallest(2, 6, 3), 4)
        self.assertEqual(kth.kth_smallest(1, 3, 2), 1)
        self.assertEqual(kth.kth_smallest(5, 5, 1), 9)

    def test_every_query_of_small_arrays(self):
        rng = random.Random(1)
        for n in range(1, 13):
            for _ in range(4):
                arr = [rng.randint(-4, 4) for _ in range(n)]
                kth = RangeKthSmallest(arr)
                for lo in range(n):
                    for hi in range(lo, n):
                        ordered = sorted(arr[lo : hi + 1])
                        for k in range(1, hi - lo + 2):
                            self.assertEqual(kth.kth_smallest(lo, hi, k), ordered[k - 1])

    def test_random_arrays_with_duplicates(self):
        rng = random.Random(20261128)
        for _ in range(60):
            n = rng.randint(1, 300)
            spread = rng.choice([1, 3, 10, 1000, 10**18])
            arr = [rng.randint(-spread, spread) for _ in range(n)]
            kth = RangeKthSmallest(arr)
            for _ in range(80):
                lo = rng.randrange(n)
                hi = rng.randrange(lo, n)
                k = rng.randint(1, hi - lo + 1)
                self.assertEqual(kth.kth_smallest(lo, hi, k), sorted(arr[lo : hi + 1])[k - 1])

    def test_all_equal_and_sorted_inputs(self):
        kth = RangeKthSmallest([7] * 9)
        self.assertEqual(kth.values, [7])
        self.assertEqual((kth.tree.size, kth.tree.height, kth.tree.node_count), (1, 0, 10))
        self.assertEqual([kth.kth_smallest(2, 6, k) for k in range(1, 6)], [7] * 5)
        desc = list(range(20, 0, -1))
        kth = RangeKthSmallest(desc)
        self.assertEqual([kth.kth_smallest(4, 9, k) for k in range(1, 7)], [11, 12, 13, 14, 15, 16])

    def test_single_element(self):
        kth = RangeKthSmallest([42])
        self.assertEqual(kth.kth_smallest(0, 0, 1), 42)
        with self.assertRaises(ValueError):
            kth.kth_smallest(0, 0, 2)
        with self.assertRaises(IndexError):
            kth.kth_smallest(0, 1, 1)

    def test_empty_array(self):
        kth = RangeKthSmallest([])
        self.assertEqual((kth.values, kth.tree.roots, kth.tree.node_count), ([], [0], 1))
        for args in [(0, 0, 1), (-1, 0, 1), (0, -1, 1)]:
            with self.assertRaises(IndexError):
                kth.kth_smallest(*args)

    def test_errors(self):
        kth = RangeKthSmallest([5, 2, 8, 2])
        for k in [0, -1, 4, 100]:
            with self.assertRaises(ValueError):
                kth.kth_smallest(1, 3, k)
        for args in [(-1, 2, 1), (0, 4, 1), (4, 4, 1), (3, 2, 1), (2, 1, 1)]:
            with self.assertRaises(IndexError):
                kth.kth_smallest(*args)
        with self.assertRaisesRegex(ValueError, r"k = 4: a\[1\.\.3\] has 3 values"):
            kth.kth_smallest(1, 3, 4)
        with self.assertRaisesRegex(IndexError, "left 3 is greater than right 2"):
            kth.kth_smallest(3, 2, 1)


class TestEdgeCasesAndErrors(unittest.TestCase):
    def test_empty_tree(self):
        tree = PersistentSegmentTree([])
        self.assertEqual((tree.n, tree.size, tree.height, tree.roots, tree.node_count), (0, 1, 0, [0], 1))
        self.assertEqual(tree.to_list(0), [])
        for call in [lambda: tree.query(0, 0, 0), lambda: tree.get(0, 0), lambda: tree.update(0, 0, 1), lambda: tree.add(0, 0, 1)]:
            with self.assertRaises(IndexError):
                call()
        self.assertEqual(tree.node_count, 1)

    def test_single_element(self):
        tree = PersistentSegmentTree([5])
        self.assertEqual((tree.size, tree.height, tree.node_count, tree.roots), (1, 0, 2, [1]))
        self.assertEqual(tree.update(0, 0, 10), 1)
        self.assertEqual(tree.add(1, 0, -3), 2)
        self.assertEqual([tree.get(v, 0) for v in range(3)], [5, 10, 7])
        self.assertEqual([tree.query(v, 0, 0) for v in range(3)], [5, 10, 7])
        self.assertEqual(tree.node_count, 4)  # one node per update: the leaf is the root

    def test_bad_version(self):
        tree = PersistentSegmentTree([1, 2, 3])
        tree.update(0, 1, 5)
        for version in [-1, 2, 99]:
            for call in [
                lambda: tree.query(version, 0, 2),
                lambda: tree.get(version, 0),
                lambda: tree.update(version, 0, 1),
                lambda: tree.add(version, 0, 1),
                lambda: tree.to_list(version),
            ]:
                with self.assertRaisesRegex(IndexError, "version %d does not exist" % version):
                    call()
        self.assertEqual((tree.version_count, tree.node_count), (2, 1 + 6 + 3))

    def test_bad_index_and_range(self):
        tree = PersistentSegmentTree([1, 2, 3])
        for index in [-1, 3, 10]:
            with self.assertRaisesRegex(IndexError, "index %d out of range for size 3" % index):
                tree.get(0, index)
            with self.assertRaises(IndexError):
                tree.update(0, index, 1)
            with self.assertRaises(IndexError):
                tree.query(0, index, 2)
        with self.assertRaisesRegex(IndexError, "left 2 is greater than right 1"):
            tree.query(0, 2, 1)
        self.assertEqual((tree.version_count, tree.node_count), (1, 7))

    def test_values_beyond_64_bits(self):
        # Python integers do not overflow; C++ and Go report these sums instead.
        big = 2**62
        tree = PersistentSegmentTree([big, big, -big, -big])
        self.assertEqual(tree.query(0, 0, 1), 2**63)
        self.assertEqual(tree.query(0, 0, 3), 0)
        v = tree.add(0, 0, big)
        self.assertEqual(tree.get(v, 0), 2**63)
        kth = RangeKthSmallest([2**70, -(2**70), 3])
        self.assertEqual(kth.kth_smallest(0, 2, 1), -(2**70))


if __name__ == "__main__":
    unittest.main()
