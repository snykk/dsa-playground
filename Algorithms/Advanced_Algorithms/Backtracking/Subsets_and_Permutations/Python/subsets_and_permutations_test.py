"""Tests for subsets, combinations, permutations and the next permutation."""

import itertools
import math
import unittest
from collections import Counter

import subsets_and_permutations as module
from subsets_and_permutations import (
    combinations,
    next_permutation,
    permutations,
    subsets,
    unique_permutations,
    unique_subsets,
)

# The same inputs and results are in the C++ and Go tests.
# --- pinned cases, computed by the Python code ---
PINNED_SUBSETS = [
    ([], [[]]),
    ([7], [[], [7]]),
    ([1, 2, 3], [[], [1], [1, 2], [1, 2, 3], [1, 3], [2], [2, 3], [3]]),
    ([3, 1, 2], [[], [3], [3, 1], [3, 1, 2], [3, 2], [1], [1, 2], [2]]),
    ([2, 2, 1], [[], [2], [2, 2], [2, 2, 1], [2, 1], [2], [2, 1], [1]]),
    ([4, -1, 0, 9], [[], [4], [4, -1], [4, -1, 0], [4, -1, 0, 9], [4, -1, 9], [4, 0], [4, 0, 9], [4, 9],
        [-1], [-1, 0], [-1, 0, 9], [-1, 9], [0], [0, 9], [9]]),
]
PINNED_UNIQUE_SUBSETS = [
    ([], [[]]),
    ([5], [[], [5]]),
    ([1, 2, 2], [[], [1], [1, 2], [1, 2, 2], [2], [2, 2]]),
    ([2, 1, 2], [[], [1], [1, 2], [1, 2, 2], [2], [2, 2]]),
    ([0, 0, 0], [[], [0], [0, 0], [0, 0, 0]]),
    ([3, -1, 3, -1], [[], [-1], [-1, -1], [-1, -1, 3], [-1, -1, 3, 3], [-1, 3], [-1, 3, 3], [3], [3, 3]]),
    ([2147483647, -2147483648, 2147483647], [[], [-2147483648], [-2147483648, 2147483647],
        [-2147483648, 2147483647, 2147483647], [2147483647], [2147483647, 2147483647]]),
]
PINNED_PERMUTATIONS = [
    ([], [[]]),
    ([7], [[7]]),
    ([1, 2], [[1, 2], [2, 1]]),
    ([1, 2, 3], [[1, 2, 3], [1, 3, 2], [2, 1, 3], [2, 3, 1], [3, 1, 2], [3, 2, 1]]),
    ([3, 1, 2], [[3, 1, 2], [3, 2, 1], [1, 3, 2], [1, 2, 3], [2, 3, 1], [2, 1, 3]]),
    ([1, 1, 2], [[1, 1, 2], [1, 2, 1], [1, 1, 2], [1, 2, 1], [2, 1, 1], [2, 1, 1]]),
]
PINNED_UNIQUE_PERMUTATIONS = [
    ([], [[]]),
    ([5], [[5]]),
    ([1, 1, 2], [[1, 1, 2], [1, 2, 1], [2, 1, 1]]),
    ([2, 1, 1], [[1, 1, 2], [1, 2, 1], [2, 1, 1]]),
    ([0, 0, 0], [[0, 0, 0]]),
    ([1, 2, 1, 2], [[1, 1, 2, 2], [1, 2, 1, 2], [1, 2, 2, 1], [2, 1, 1, 2], [2, 1, 2, 1], [2, 2, 1, 1]]),
    ([2147483647, -2147483648, 2147483647], [[-2147483648, 2147483647, 2147483647],
        [2147483647, -2147483648, 2147483647], [2147483647, 2147483647, -2147483648]]),
    ([3, 1, 2, 1], [[1, 1, 2, 3], [1, 1, 3, 2], [1, 2, 1, 3], [1, 2, 3, 1], [1, 3, 1, 2], [1, 3, 2, 1],
        [2, 1, 1, 3], [2, 1, 3, 1], [2, 3, 1, 1], [3, 1, 1, 2], [3, 1, 2, 1], [3, 2, 1, 1]]),
]
PINNED_COMBINATIONS = [
    ([], 0, [[]]),
    ([], 1, []),
    ([4, 5, 6], 0, [[]]),
    ([4, 5, 6], 3, [[4, 5, 6]]),
    ([4, 5, 6], 4, []),
    ([1, 2, 3, 4], 2, [[1, 2], [1, 3], [1, 4], [2, 3], [2, 4], [3, 4]]),
    ([9, 9, 1], 2, [[9, 9], [9, 1], [9, 1]]),
    ([1, 2, 3, 4, 5], 3, [[1, 2, 3], [1, 2, 4], [1, 2, 5], [1, 3, 4], [1, 3, 5], [1, 4, 5], [2, 3, 4],
        [2, 3, 5], [2, 4, 5], [3, 4, 5]]),
    ([5, 4, 3, 2, 1, 0], 5, [[5, 4, 3, 2, 1], [5, 4, 3, 2, 0], [5, 4, 3, 1, 0], [5, 4, 2, 1, 0],
        [5, 3, 2, 1, 0], [4, 3, 2, 1, 0]]),
]
PINNED_NEXT_PERMUTATION = [
    ([], [], False),
    ([1], [1], False),
    ([1, 2], [2, 1], True),
    ([2, 1], [1, 2], False),
    ([1, 2, 3], [1, 3, 2], True),
    ([1, 3, 2], [2, 1, 3], True),
    ([3, 2, 1], [1, 2, 3], False),
    ([1, 1, 5], [1, 5, 1], True),
    ([1, 5, 1], [5, 1, 1], True),
    ([1, 3, 5, 4, 2], [1, 4, 2, 3, 5], True),
    ([2, 2, 2], [2, 2, 2], False),
    ([-2147483648, 2147483647, 0], [0, -2147483648, 2147483647], True),
    ([2147483647, 0, -2147483648], [-2147483648, 0, 2147483647], False),
    ([4, -3, 0, 2, 6, -2], [4, -3, 0, 6, -2, 2], True),
    ([4, 4, 0, 4, 6, 4, 0], [4, 4, 0, 6, 0, 4, 4], True),
    ([-1, -2, 1, 5, -3, 4], [-1, -2, 1, 5, 4, -3], True),
    ([3, 5, -1, -3, -3, 6], [3, 5, -1, -3, 6, -3], True),
    ([0, -2, 4, 4, -1, -1, 3], [0, -2, 4, 4, -1, 3, -1], True),
]
# --- end of the pinned cases ---


def small_inputs():
    """Every list of up to 5 elements over {0, 1, 2}, and of 6 elements over {0, 1}."""
    for n in range(6):
        for items in itertools.product(range(3), repeat=n):
            yield list(items)
    for items in itertools.product(range(2), repeat=6):
        yield list(items)


def lists(tuples):
    return [list(t) for t in tuples]


def by_start_index(items):
    """The subsets in the order the README states, from itertools: index tuples, a prefix first."""
    n = len(items)
    picks = sorted(pick for k in range(n + 1) for pick in itertools.combinations(range(n), k))
    return [[items[i] for i in pick] for pick in picks]


class CountedCalls(unittest.TestCase):
    """Base class: count the calls to a module-level search function, one per node of its tree."""

    def nodes(self, helper, run):
        real = getattr(module, helper)
        count = [0]

        def counted(*args):
            count[0] += 1
            return real(*args)

        setattr(module, helper, counted)
        try:
            run()
        finally:
            setattr(module, helper, real)
        return count[0]


class TestAgainstItertools(unittest.TestCase):
    """Every small input, with and without duplicates: the same results in the specified order."""

    def test_subsets(self):
        for items in small_inputs():
            got = subsets(items)
            self.assertEqual(got, by_start_index(items), items)
            self.assertEqual(len(got), 2 ** len(items), items)

    def test_unique_subsets(self):
        for items in small_inputs():
            got = unique_subsets(items)
            want = {t for k in range(len(items) + 1) for t in itertools.combinations(sorted(items), k)}
            self.assertEqual(got, sorted(map(list, want)), items)  # sorted: also no result twice
            # A value that occurs c times is taken 0 to c times.
            self.assertEqual(len(got), math.prod(c + 1 for c in Counter(items).values()), items)

    def test_combinations(self):
        for items in small_inputs():
            n = len(items)
            for k in range(n + 3):
                got = combinations(items, k)
                self.assertEqual(got, lists(itertools.combinations(items, k)), (items, k))
                self.assertEqual(len(got), math.comb(n, k), (items, k))

    def test_permutations(self):
        for items in small_inputs():
            got = permutations(items)
            self.assertEqual(got, lists(itertools.permutations(items)), items)
            self.assertEqual(len(got), math.factorial(len(items)), items)

    def test_unique_permutations(self):
        for items in small_inputs():
            got = unique_permutations(items)
            self.assertEqual(got, sorted(map(list, set(itertools.permutations(items)))), items)
            count = math.factorial(len(items))
            for c in Counter(items).values():
                count //= math.factorial(c)
            self.assertEqual(len(got), count, items)

    def test_different_elements_need_no_unique_version(self):
        for n in range(7):
            items = list(range(n))
            self.assertEqual(unique_subsets(items), subsets(items))
            self.assertEqual(unique_permutations(items), permutations(items))

    def test_combinations_are_the_subsets_of_that_size(self):
        items = [3, 1, 4, 1, 5, 9]
        for k in range(len(items) + 1):
            self.assertEqual(combinations(items, k), [s for s in subsets(items) if len(s) == k])


class TestEdgeCases(unittest.TestCase):
    def test_empty_input(self):
        # There is exactly one way to choose nothing, and one order of nothing.
        for search in (subsets, unique_subsets, permutations, unique_permutations):
            self.assertEqual(search([]), [[]], search.__name__)
        self.assertEqual(combinations([], 0), [[]])

    def test_one_element(self):
        self.assertEqual(subsets([7]), [[], [7]])
        self.assertEqual(unique_subsets([7]), [[], [7]])
        self.assertEqual(combinations([7], 1), [[7]])
        self.assertEqual(permutations([7]), [[7]])
        self.assertEqual(unique_permutations([7]), [[7]])

    def test_sizes_at_and_past_the_ends(self):
        items = [4, 5, 6]
        self.assertEqual(combinations(items, 0), [[]])
        self.assertEqual(combinations(items, 3), [[4, 5, 6]])
        self.assertEqual(combinations(items, 4), [])
        self.assertEqual(combinations(items, 10**9), [])

    def test_negative_size_raises(self):
        for k in (-1, -5):
            with self.assertRaises(ValueError) as ctx:
                combinations([1, 2], k)
            self.assertIn(f"k = {k}", str(ctx.exception))

    def test_duplicates_are_kept_apart_by_position(self):
        self.assertEqual(subsets([2, 2]), [[], [2], [2, 2], [2]])
        self.assertEqual(combinations([2, 2, 3], 2), [[2, 2], [2, 3], [2, 3]])
        self.assertEqual(permutations([2, 2]), [[2, 2], [2, 2]])

    def test_any_sequence_is_accepted(self):
        self.assertEqual(subsets((1, 2)), [[], [1], [1, 2], [2]])
        self.assertEqual(unique_permutations(range(2)), [[0, 1], [1, 0]])

    def test_pinned_cases(self):
        for items, want in PINNED_SUBSETS:
            self.assertEqual(subsets(items), want, items)
        for items, want in PINNED_UNIQUE_SUBSETS:
            self.assertEqual(unique_subsets(items), want, items)
        for items, k, want in PINNED_COMBINATIONS:
            self.assertEqual(combinations(items, k), want, (items, k))
        for items, want in PINNED_PERMUTATIONS:
            self.assertEqual(permutations(items), want, items)
        for items, want in PINNED_UNIQUE_PERMUTATIONS:
            self.assertEqual(unique_permutations(items), want, items)
        for items, want, found in PINNED_NEXT_PERMUTATION:
            got = list(items)
            self.assertEqual(next_permutation(got), found, items)
            self.assertEqual(got, want, items)


class TestCopies(unittest.TestCase):
    """The input stays as it was, and no result shares a list with another."""

    SEARCHES = [
        subsets,
        unique_subsets,
        lambda items: combinations(items, 2),
        permutations,
        unique_permutations,
    ]

    def test_input_is_not_changed(self):
        for search in self.SEARCHES:
            items = [3, 1, 2, 1]
            search(items)
            self.assertEqual(items, [3, 1, 2, 1])

    def test_results_are_separate_lists(self):
        for search in self.SEARCHES:
            results = search([3, 1, 2, 1])
            want = [list(r) for r in results]
            results[0].append(99)
            self.assertEqual(results[1:], want[1:])
            self.assertEqual(len({id(r) for r in results}), len(results))

    def test_saving_the_path_itself_loses_every_result(self):
        # The mistake the article shows: the same search without the copy.
        def extend(items, start, path, results):
            results.append(path)
            for i in range(start, len(items)):
                path.append(items[i])
                extend(items, i + 1, path, results)
                path.pop()

        results = []
        extend([1, 2], 0, [], results)
        self.assertEqual(results, [[], [], [], []])


class TestNodesVisited(CountedCalls):
    """The size of each search tree. These fail if the cut or a skip rule is lost."""

    def test_subsets_visit_one_node_per_result(self):
        for n in range(11):
            self.assertEqual(self.nodes("_extend_subsets", lambda: subsets(range(n))), 2**n)

    def test_unique_subsets_visit_one_node_per_result(self):
        for items in small_inputs():
            nodes = self.nodes("_extend_unique_subsets", lambda: unique_subsets(items))
            self.assertEqual(nodes, len(unique_subsets(items)), items)
        # 31 nodes, where the plain search visits 2^30.
        self.assertEqual(self.nodes("_extend_unique_subsets", lambda: unique_subsets([1] * 30)), 31)

    def test_the_cut_leaves_only_nodes_that_reach_a_result(self):
        for n in range(11):
            for k in range(n + 1):
                nodes = self.nodes("_extend_combinations", lambda: combinations(range(n), k))
                self.assertEqual(nodes, math.comb(n + 1, k), (n, k))
        # k > n is given up at the root, without a special case.
        self.assertEqual(self.nodes("_extend_combinations", lambda: combinations(range(5), 6)), 1)

    def test_the_cut_for_20_choose_15(self):
        nodes = self.nodes("_extend_combinations", lambda: combinations(range(20), 15))
        self.assertEqual(nodes, 54264)
        # Without the cut, every subset of at most 15 elements is a node.
        self.assertEqual(sum(math.comb(20, j) for j in range(16)), 1042380)

    def test_permutations_visit_every_ordered_prefix(self):
        for n in range(8):
            nodes = self.nodes("_extend_permutations", lambda: permutations(range(n)))
            self.assertEqual(nodes, sum(math.factorial(n) // math.factorial(j) for j in range(n + 1)))

    def test_unique_permutations_visit_each_different_prefix_once(self):
        for items in small_inputs():
            nodes = self.nodes("_extend_unique_permutations", lambda: unique_permutations(items))
            prefixes = {p[:j] for p in itertools.permutations(items) for j in range(len(items) + 1)}
            self.assertEqual(nodes, len(prefixes), items)
        # 31 nodes for 30 equal elements: one path, and no dead end.
        self.assertEqual(self.nodes("_extend_unique_permutations", lambda: unique_permutations([1] * 30)), 31)


class TestNextPermutation(unittest.TestCase):
    def test_walks_through_the_unique_permutations(self):
        for items in small_inputs():
            order = unique_permutations(items)
            current = sorted(items)
            for want in order[1:]:
                self.assertTrue(next_permutation(current), items)
                self.assertEqual(current, want, items)
            # After the last order the list is sorted again.
            self.assertFalse(next_permutation(current), items)
            self.assertEqual(current, order[0], items)

    def test_zero_and_one_element(self):
        for items in ([], [4]):
            got = list(items)
            self.assertFalse(next_permutation(got))
            self.assertEqual(got, items)

    def test_changes_the_list_it_is_given(self):
        items = [1, 3, 5, 4, 2]
        self.assertIs(next_permutation(items), True)
        self.assertEqual(items, [1, 4, 2, 3, 5])

    def test_partner_is_above_the_pivot_not_equal_to_it(self):
        # Swapping with an equal element would leave the prefix as it was.
        items = [1, 2, 3, 1, 1]
        next_permutation(items)
        self.assertEqual(items, [1, 3, 1, 1, 2])


class TestNextPermutationWork(unittest.TestCase):
    """Counts swaps through the module-level _swap, and comparisons through the elements."""

    def setUp(self):
        real = module._swap
        self.swaps = 0

        def counted(items, i, j):
            self.swaps += 1
            real(items, i, j)

        module._swap = counted
        self.addCleanup(setattr, module, "_swap", real)

    def cycle(self, items):
        """Calls and swaps from the sorted order back to the sorted order."""
        current = sorted(items)
        self.swaps = 0
        calls = 1
        while next_permutation(current):
            calls += 1
        return calls, self.swaps

    def test_a_full_cycle_costs_about_one_and_a_half_swaps_per_call(self):
        # A tail of at least 2j elements is non-increasing in 1 of (2j)! orders, and adds the
        # j-th swap of the reversal; every call but the last also swaps the pivot. The average
        # tends to 1 + 1/2! + 1/4! + ... = cosh(1).
        for n in range(1, 9):
            calls, swaps = self.cycle(range(n))
            self.assertEqual(calls, math.factorial(n))
            want = math.factorial(n) - 1 + sum(math.factorial(n) // math.factorial(2 * j) for j in range(1, n // 2 + 1))
            self.assertEqual(swaps, want, n)
        self.assertAlmostEqual(swaps / calls, math.cosh(1), places=4)

    def test_comparisons_per_call(self):
        class Counting(int):
            compared = 0

            def __ge__(self, other):
                Counting.compared += 1
                return int(self) >= int(other)

            def __le__(self, other):
                Counting.compared += 1
                return int(self) <= int(other)

        current = [Counting(v) for v in range(8)]
        calls = 1
        while next_permutation(current):
            calls += 1
        self.assertEqual(calls, 40320)
        self.assertAlmostEqual(Counting.compared / calls, 1.5 * math.e - 1, places=3)  # 3.077

    def test_equal_elements_can_cost_a_linear_number_of_swaps(self):
        # One 2 walks left through n - 1 ones, and every call reverses the ones behind it.
        for n in (10, 20, 40, 80):
            calls, swaps = self.cycle([1] * (n - 1) + [2])
            self.assertEqual(calls, n)
            self.assertEqual(swaps, n * n // 4 + n - 1)  # about n / 4 per call


if __name__ == "__main__":
    unittest.main()
