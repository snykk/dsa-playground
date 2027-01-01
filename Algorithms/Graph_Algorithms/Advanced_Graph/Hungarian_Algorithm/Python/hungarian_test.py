"""
Unit tests for the Hungarian algorithm.

On 4,800 seeded random matrices of both shapes the smallest and the largest total are compared with
every possible assignment, and on 240 larger ones with this repository's min-cost max-flow, which
finds them along cheapest paths of a network. Many matrices hold only two or three different
numbers, so that ties are common. On every one of them the potentials are checked here, cell by cell,
and by the module's own certificate check, which in turn is tried on thousands of broken proofs.
Counting wrappers around the module's helpers fail when a row is read twice for one new row, or when
the search starts again after a change of the potentials. The values that the C++ and Go tests pin come
from this module.
"""

import itertools
import os
import random
import sys
import unittest

import hungarian as module
from hungarian import Assignment, max_profit_assignment, min_cost_assignment, proves_max_profit, proves_min_cost

# Min-cost max-flow is a second solver; only this test imports it.
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "Network_Flow", "Min_Cost_Max_Flow", "Python"))
from min_cost_max_flow import min_cost_max_flow  # noqa: E402

# Four workers and four jobs: the example of the README and of the site.
EXAMPLE = [[4, 2, 7, 1], [3, 2, 1, 6], [6, 6, 3, 5], [5, 7, 2, 1]]
WIDE = [[8, 3, 5, 9], [7, 2, 6, 8]]


def transposed(matrix):
    return [list(column) for column in zip(*matrix)]


def negated(matrix):
    return [[-value for value in row] for row in matrix]


def every_total(matrix):
    """The total of every assignment of min(rows, columns) pairs."""
    if not matrix or not matrix[0]:
        return [0]
    if len(matrix) > len(matrix[0]):
        matrix = transposed(matrix)
    return [sum(row[j] for row, j in zip(matrix, columns)) for columns in itertools.permutations(range(len(matrix[0])), len(matrix))]


def by_flow(matrix):
    """The smallest total by min-cost max-flow: source, rows, columns, sink; every capacity is 1."""
    rows, columns = len(matrix), len(matrix[0])
    source, sink = rows + columns, rows + columns + 1
    edges = [(source, i, 1, 0) for i in range(rows)] + [(rows + j, sink, 1, 0) for j in range(columns)]
    edges += [(i, rows + j, 1, matrix[i][j]) for i in range(rows) for j in range(columns)]
    return min_cost_max_flow(edges, rows + columns + 2, source, sink)


def greedy(matrix):
    """Each row in turn takes its cheapest free column."""
    taken = []
    for row in matrix:
        taken.append(min((j for j in range(len(row)) if j not in taken), key=lambda j: row[j]))
    return sum(row[j] for row, j in zip(matrix, taken)), taken


def random_matrix(rng, rows, columns):
    """Mostly few distinct values, so that several assignments and several slacks are equal."""
    low, high = rng.choice([(0, 1), (1, 3), (-1, 1), (0, 9), (-60, 60)])
    return [[rng.randint(low, high) for _ in range(columns)] for _ in range(rows)]


class AssignmentCase(unittest.TestCase):
    def check(self, matrix, result, sign=1):
        """Everything that can be checked without another solver. sign is -1 for the maximum."""
        rows, columns = len(matrix), len(matrix[0]) if matrix else 0
        self.assertEqual((len(result.column_of), len(result.u), len(result.v)), (rows, rows, columns), matrix)
        pairs = [(i, j) for i, j in enumerate(result.column_of) if j != -1]
        self.assertEqual(len(pairs), min(rows, columns), matrix)
        self.assertEqual(len({j for _, j in pairs}), len(pairs), matrix)
        self.assertEqual(result.total, sum(matrix[i][j] for i, j in pairs), matrix)
        for i in range(rows):
            for j in range(columns):
                self.assertGreaterEqual(sign * (matrix[i][j] - result.u[i] - result.v[j]), 0, matrix)
        for i, j in pairs:
            self.assertEqual(matrix[i][j], result.u[i] + result.v[j], matrix)
        if rows <= columns:
            self.assertTrue(all(sign * x <= 0 for x in result.v), matrix)
            self.assertTrue(all(x == 0 for j, x in enumerate(result.v) if j not in result.column_of), matrix)
        if rows > columns:
            self.assertTrue(all(sign * x <= 0 for x in result.u), matrix)
            self.assertTrue(all(x == 0 for x, j in zip(result.u, result.column_of) if j == -1), matrix)
        self.assertEqual(result.total, sum(result.u) + sum(result.v), matrix)
        proves = proves_min_cost if sign == 1 else proves_max_profit
        self.assertTrue(proves(matrix, *result[1:]), matrix)


class TestExample(AssignmentCase):
    def test_the_result(self):
        result = min_cost_assignment(EXAMPLE)
        self.assertEqual(result, Assignment(9, [1, 0, 2, 3], [3, 3, 5, 3], [0, -1, -2, -2]))
        self.check(EXAMPLE, result)
        totals = sorted(every_total(EXAMPLE))
        self.assertEqual((len(totals), totals[:2]), (24, [9, 10]))

    def test_greedy_pays_more(self):
        self.assertEqual(greedy(EXAMPLE), (15, [3, 2, 0, 1]))

    def test_row_by_row(self):
        rows, steps = [], []
        insert, apply = module._insert_row, module._apply_delta

        def spy_insert(cost, u, v, row_of, new_row):
            insert(cost, u, v, row_of, new_row)
            rows.append((list(u), list(v), list(row_of)))

        def spy_apply(delta, new_row, *rest):
            steps.append((new_row, delta))
            apply(delta, new_row, *rest)

        module._insert_row, module._apply_delta = spy_insert, spy_apply
        try:
            min_cost_assignment(EXAMPLE)
        finally:
            module._insert_row, module._apply_delta = insert, apply
        self.assertEqual(
            rows,
            [
                ([1, 0, 0, 0], [0, 0, 0, 0], [-1, -1, -1, 0]),
                ([1, 1, 0, 0], [0, 0, 0, 0], [-1, -1, 1, 0]),
                ([1, 2, 4, 0], [0, 0, -1, 0], [-1, 1, 2, 0]),
                ([3, 3, 5, 3], [0, -1, -2, -2], [1, 0, 2, 3]),
            ],
        )
        self.assertEqual(steps, [(0, 1), (1, 1), (2, 3), (2, 1), (3, 1), (3, 1), (3, 0), (3, 1)])

    def test_the_largest_total(self):
        result = max_profit_assignment(EXAMPLE)
        self.assertEqual(result, Assignment(26, [2, 3, 0, 1], [7, 6, 6, 7], [0, 0, 0, 0]))
        # Here two rows want the same column, so a potential has to rise above 0.
        self.assertEqual(max_profit_assignment([[9, 5], [8, 2]]), Assignment(13, [1, 0], [5, 4], [4, 0]))


class TestShapes(AssignmentCase):
    def test_nothing_to_assign(self):
        for solve in (min_cost_assignment, max_profit_assignment):
            self.assertEqual(solve([]), Assignment(0, [], [], []))
            self.assertEqual(solve([[], [], []]), Assignment(0, [-1, -1, -1], [0, 0, 0], []))
        self.assertTrue(proves_min_cost([], [], [], []))
        self.assertTrue(proves_min_cost([[], []], [-1, -1], [0, 0], []))
        self.assertFalse(proves_min_cost([[], []], [-1, -1], [0, 1], []))

    def test_one_row_or_one_column(self):
        self.assertEqual(min_cost_assignment([[5]]), Assignment(5, [0], [5], [0]))
        self.assertEqual(min_cost_assignment([[-5]]), Assignment(-5, [0], [-5], [0]))
        self.assertEqual(min_cost_assignment([[4, 2, 3, 2]]), Assignment(2, [1], [2], [0, 0, 0, 0]))
        self.assertEqual(max_profit_assignment([[4, 2, 3, 4]]), Assignment(4, [0], [4], [0, 0, 0, 0]))
        self.assertEqual(min_cost_assignment([[4], [2], [3], [2]]), Assignment(2, [-1, 0, -1, -1], [0, 0, 0, 0], [2]))

    def test_a_wide_matrix_leaves_columns_free(self):
        result = min_cost_assignment(WIDE)
        self.assertEqual(result, Assignment(7, [2, 1], [5, 4], [0, -2, 0, 0]))
        self.check(WIDE, result)

    def test_a_tall_matrix_is_the_wide_one_turned(self):
        rng = random.Random(4)
        for _ in range(500):
            rows = rng.randint(1, 5)
            matrix = random_matrix(rng, rows, rng.randint(rows + 1, 7))
            for solve in (min_cost_assignment, max_profit_assignment):
                wide, tall = solve(matrix), solve(transposed(matrix))
                row_of = [wide.column_of.index(j) if j in wide.column_of else -1 for j in range(len(matrix[0]))]
                self.assertEqual(tall, Assignment(wide.total, row_of, wide.v, wide.u), matrix)

    def test_the_input_may_be_any_iterable_and_is_not_changed(self):
        matrix = [list(row) for row in EXAMPLE]
        min_cost_assignment(matrix)
        max_profit_assignment(matrix)
        self.assertEqual(matrix, EXAMPLE)
        self.assertEqual(min_cost_assignment(iter(row) for row in EXAMPLE).total, 9)

    def test_big_integers_stay_exact(self):
        big = 10**30
        result = min_cost_assignment([[big, big + 1], [big + 1, 3 * big]])
        self.assertEqual((result.total, result.column_of), (2 * big + 2, [1, 0]))


class TestInvalidInput(unittest.TestCase):
    SOLVERS = (min_cost_assignment, max_profit_assignment)
    CHECKS = (proves_min_cost, proves_max_profit)

    def assert_refused(self, matrix, error):
        for solve in self.SOLVERS:
            with self.assertRaises(error):
                solve(matrix)
        for proves in self.CHECKS:
            with self.assertRaises(error):
                proves(matrix, [], [], [])

    def test_a_ragged_matrix(self):
        for matrix in ([[1, 2], [3]], [[1], [2, 3]], [[], [1]], [[1], []]):
            self.assert_refused(matrix, ValueError)
        with self.assertRaisesRegex(ValueError, "row 2 has 1 entries, but row 0 has 2"):
            min_cost_assignment([[1, 2], [3, 4], [5]])

    def test_entries_that_are_not_integers(self):
        for bad in (1.5, 2.0, "3", None, float("inf")):
            self.assert_refused([[1, 2], [3, bad]], TypeError)


class TestTies(AssignmentCase):
    def test_equal_costs_give_the_diagonal(self):
        for rows, columns in itertools.product(range(1, 6), repeat=2):
            column_of = [i if i < columns else -1 for i in range(rows)]
            for solve in (min_cost_assignment, max_profit_assignment):
                self.assertEqual(solve([[7] * columns] * rows).column_of, column_of)

    def test_the_rules_choose_among_several_cheapest(self):
        # Three cheapest assignments: 0, 1 / 0, 2 / 1, 2. Row 0 takes column 0 on its tie. Row 1 then
        # finds the slacks 1, 0, 0 and takes column 1.
        self.assertEqual(min_cost_assignment([[1, 1, 2], [2, 1, 1]]).column_of, [0, 1])
        # Row 1 needs column 0. Row 0 must leave it, and of the equal columns 1 and 2 the lower wins.
        self.assertEqual(min_cost_assignment([[0, 3, 3], [0, 9, 9]]).column_of, [1, 0])
        # Columns 1 and 2 are reached with the slack 1, column 1 over row 0 as well as from row 1
        # itself. The way changes only on a strict drop, so row 1 goes there and row 0 stays.
        self.assertEqual(min_cost_assignment([[0, 1, 9], [0, 1, 1]]).column_of, [0, 1])


class TestAgainstOtherSolvers(AssignmentCase):
    def test_every_assignment(self):
        rng = random.Random(20270101)
        tied = moved = 0
        for shape in ("square", "wide", "tall"):
            for _ in range(1600):
                k = rng.randint(1, 5)
                rows, columns = {"square": (k, k), "wide": (k, rng.randint(k, 6)), "tall": (rng.randint(k, 6), k)}[shape]
                matrix = random_matrix(rng, rows, columns)
                totals = every_total(matrix)
                low, high = min_cost_assignment(matrix), max_profit_assignment(matrix)
                self.check(matrix, low)
                self.check(matrix, high, sign=-1)
                self.assertEqual((low.total, high.total), (min(totals), max(totals)), matrix)
                tied += totals.count(low.total) > 1
                moved += shape != "tall" and low.total < greedy(matrix)[0]
        self.assertTrue(tied > 2000 and moved > 600, (tied, moved))

    def test_min_cost_flow(self):
        rng = random.Random(1955)
        for _ in range(240):
            matrix = random_matrix(rng, rng.randint(4, 14), rng.randint(4, 14))
            low, high = min_cost_assignment(matrix), max_profit_assignment(matrix)
            self.check(matrix, low)
            self.check(matrix, high, sign=-1)
            flow = by_flow(matrix)
            self.assertEqual((flow.flow, flow.cost), (min(len(matrix), len(matrix[0])), low.total), matrix)
            self.assertEqual(by_flow(negated(matrix)).cost, -high.total, matrix)


class TestProof(AssignmentCase):
    def test_each_condition_counts(self):
        good = ([1, 0, 2, 3], [3, 3, 5, 3], [0, -1, -2, -2])
        self.assertTrue(proves_min_cost(EXAMPLE, *good))
        self.assertTrue(proves_min_cost(EXAMPLE, good[0], [x + 7 for x in good[1]], [x - 7 for x in good[2]]))
        bad = {
            "another assignment": ([1, 2, 0, 3], *good[1:]),
            "a column twice": ([1, 1, 2, 3], *good[1:]),
            "a column that does not exist": ([1, 0, 2, 4], *good[1:]),
            "a negative column": ([1, 0, 2, -2], *good[1:]),
            "a row left out": ([1, 0, 2, -1], *good[1:]),
            "too few rows": ([1, 0, 2], *good[1:]),
            "u too short": (good[0], good[1][:3], good[2]),
            "v too long": (*good[:2], good[2] + [0]),
            "a potential too high": (good[0], [3, 3, 5, 4], good[2]),
            "a potential too low": (good[0], [3, 3, 5, 2], good[2]),
        }
        for what, proof in bad.items():
            self.assertFalse(proves_min_cost(EXAMPLE, *proof), what)
        # With rows to spare the number of columns in use does not give a column used twice away.
        self.assertFalse(proves_min_cost([[1], [1]], [0, 0], [0, 0], [1]))
        self.assertTrue(proves_min_cost([[1], [1]], [-1, 0], [0, 0], [1]))

    def test_the_longer_side(self):
        # Row 0 at column 0 costs 8, not the smallest. These potentials fit every cell and are equal
        # on the chosen one, but column 0 has one above 0, or a free column one below 0.
        self.assertFalse(proves_min_cost([[8, 3]], [0], [3], [5, 0]))
        self.assertFalse(proves_min_cost([[8, 3]], [0], [8], [0, -5]))
        self.assertTrue(proves_min_cost([[8, 3]], [1], [3], [0, 0]))
        self.assertFalse(proves_min_cost([[8], [3]], [0, -1], [5, 0], [3]))
        self.assertFalse(proves_min_cost([[8], [3]], [0, -1], [0, -5], [8]))
        self.assertTrue(proves_max_profit([[8], [3]], [0, -1], [0, 0], [8]))
        self.assertFalse(proves_max_profit([[8], [3]], [-1, 0], [5, 0], [3]))

    def test_it_never_proves_a_wrong_assignment(self):
        # Any assignment with any potentials from a small range: a proof must mean the best total.
        rng = random.Random(8)
        proved = 0
        for _ in range(40000):
            rows, columns = rng.randint(1, 3), rng.randint(1, 3)
            matrix = [[rng.randint(0, 2) for _ in range(columns)] for _ in range(rows)]
            order = rng.sample(range(columns), columns) + [-1] * rows
            column_of = order[:rows]
            rng.shuffle(column_of)
            u = [rng.randint(-1, 2) for _ in range(rows)]
            v = [rng.randint(-1, 1) for _ in range(columns)]
            pairs = [(i, j) for i, j in enumerate(column_of) if j != -1]
            total = sum(matrix[i][j] for i, j in pairs)
            for proves, best in ((proves_min_cost, min), (proves_max_profit, max)):
                if proves(matrix, column_of, u, v):
                    proved += 1
                    self.assertEqual(total, best(every_total(matrix)), (matrix, column_of, u, v))
        self.assertGreater(proved, 400)


class TestPotentials(AssignmentCase):
    def test_a_constant_on_a_row_or_column_changes_every_assignment_alike(self):
        rng = random.Random(3)
        for _ in range(300):
            n = rng.randint(1, 5)
            matrix = random_matrix(rng, n, n)
            by_row = [rng.randint(-9, 9) for _ in range(n)]
            by_column = [rng.randint(-9, 9) for _ in range(n)]
            changed = [[matrix[i][j] - by_row[i] - by_column[j] for j in range(n)] for i in range(n)]
            constant = sum(by_row) + sum(by_column)
            self.assertEqual([t - constant for t in every_total(matrix)], every_total(changed))

    def test_the_deltas_of_a_row_add_up_to_what_it_adds_to_the_total(self):
        rng = random.Random(6)
        real, deltas = module._apply_delta, []

        def spy(delta, *rest):
            deltas.append(delta)
            real(delta, *rest)

        module._apply_delta = spy
        try:
            for _ in range(300):
                rows = rng.randint(1, 6)
                matrix = random_matrix(rng, rows, rng.randint(rows, 7))
                before = 0
                for k in range(1, rows + 1):
                    deltas.clear()
                    total = min_cost_assignment(matrix[:k]).total
                    self.assertEqual(sum(deltas), total, matrix)
                    self.assertGreaterEqual(total - before, min(matrix[k - 1]), matrix)
                    before = total
        finally:
            module._apply_delta = real

    def test_their_size(self):
        # With C the largest absolute cost: -C <= u <= C and -2C <= v <= 0. Both ends are reached.
        rng = random.Random(7)
        seen = set()
        for _ in range(3000):
            rows = rng.randint(1, 4)
            columns = rng.randint(rows, 5)
            matrix = [[rng.choice([-1, 0, 1]) for _ in range(columns)] for _ in range(rows)]
            result = min_cost_assignment(matrix)
            self.assertTrue(all(-1 <= x <= 1 for x in result.u) and all(-2 <= x <= 0 for x in result.v), matrix)
            seen.update(("u", x) for x in result.u)
            seen.update(("v", x) for x in result.v)
        self.assertEqual(seen, {("u", -1), ("u", 0), ("u", 1), ("v", -2), ("v", -1), ("v", 0)})


class TestWork(unittest.TestCase):
    """Counted work, so that losing the O(n^3) bound fails a test."""

    def cells(self, matrix):
        """The cells that min_cost_assignment reads: the columns outside the tree, per row that joins."""
        real, count = module._lower_slacks, [0]

        def counted(costs, u_row, v, in_tree, *rest):
            count[0] += in_tree.count(False)
            real(costs, u_row, v, in_tree, *rest)

        module._lower_slacks = counted
        try:
            min_cost_assignment(matrix)
        finally:
            module._lower_slacks = real
        return count[0]

    def test_the_most_cells_is_a_sum_of_squares(self):
        # Equal costs are a worst case: every new row meets all the taken columns first.
        for n in (1, 2, 5, 10, 20, 40):
            most = n * (n + 1) * (2 * n + 1) // 6
            self.assertEqual(self.cells([[1] * n] * n), most)
            self.assertEqual(self.cells([[(i + 1) * (j + 1) for j in range(n)] for i in range(n)]), most)
        self.assertEqual(self.cells([[1] * 9] * 4), 4 * 9 + 3 * 8 + 2 * 7 + 1 * 6)
        self.assertEqual(self.cells([[1] * 4] * 9), 4 * 9 + 3 * 8 + 2 * 7 + 1 * 6)

    def test_no_matrix_reads_more(self):
        rng = random.Random(9)
        for _ in range(600):
            rows, columns = rng.randint(1, 9), rng.randint(1, 9)
            most = sum((min(rows, columns) - t) * (max(rows, columns) - t) for t in range(min(rows, columns)))
            self.assertLessEqual(self.cells(random_matrix(rng, rows, columns)), most)

    def test_a_row_joins_the_tree_once_for_every_new_row(self):
        rng = random.Random(10)
        matrix = [[rng.randint(1, 1000) for _ in range(60)] for _ in range(60)]
        real, joined = module._lower_slacks, []

        def spy(costs, u_row, v, in_tree, slack, parent, column):
            if column == -1:
                joined.append([])
            joined[-1].append(tuple(costs))
            real(costs, u_row, v, in_tree, slack, parent, column)

        module._lower_slacks = spy
        try:
            min_cost_assignment(matrix)
        finally:
            module._lower_slacks = real
        self.assertEqual(len(joined), 60)
        self.assertTrue(all(len(rows) == len(set(rows)) <= i + 1 for i, rows in enumerate(joined)))


if __name__ == "__main__":
    unittest.main()
