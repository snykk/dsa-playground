"""
Hungarian Algorithm: the assignment problem. A matrix holds the cost of every pair of a row and a
column. Give each row a column of its own so that the total cost is as low as possible.

Every row i has a potential u[i] and every column j a potential v[j], with

    u[i] + v[j] <= cost[i][j]        for every cell,

and the reduced cost of a cell is cost[i][j] - u[i] - v[j], which is 0 or more. Subtracting a number
from a whole row or column changes every assignment by the same amount, so a cheapest assignment stays
a cheapest one, and one that uses only cells of reduced cost 0 cannot be beaten.

The rows enter one at a time. From the new row grows a tree of zero cells: a column in the tree is
taken, so the row that has it joins too, and may move to another column. slack[j] is the smallest
reduced cost between a row of the tree and column j. When no zero cell leads on, the smallest slack
delta is added to u on the rows of the tree and subtracted from v on its columns: the zero cells in
use stay zero, nothing falls below 0, and one more column is reached. At a free column the search
ends, and the rows along the way to it move over by one column each.

- min_cost_assignment: the cheapest assignment, with the potentials.
- max_profit_assignment: the one with the largest total, with potentials for that direction.
- proves_min_cost, proves_max_profit: whether potentials prove that an assignment is the best one.

The matrix may have any shape. With more rows than columns every column gets a row instead, and the
rows that are left over get -1: the code exchanges rows and columns, and back at the end.

Ties. The rows enter in the order 0, 1, 2, ... Of several columns with the smallest slack the lowest
is taken, and the way to a column changes only when its slack strictly drops. (With more rows than
columns, read "rows" for "columns" and the other way round.) The C++ and Go versions follow the same
rules and return the same assignment and the same potentials.
"""

import operator
from typing import Iterable, List, NamedTuple, Sequence, Tuple

Matrix = Sequence[Sequence[int]]

_NONE = -1
_INFINITY = float("inf")  # above every integer, whatever its size


class Assignment(NamedTuple):
    """What min_cost_assignment and max_profit_assignment return."""

    total: int
    # column_of[i]: the column of row i, or -1 when the row has none.
    column_of: List[int]
    # The potentials of the rows and the columns. sum(u) + sum(v) == total.
    u: List[int]
    v: List[int]


def _read_matrix(matrix: Iterable[Iterable[int]]) -> List[List[int]]:
    """A copy of the matrix, after checking that the rows are equally long and hold integers."""
    rows = [[operator.index(value) for value in row] for row in matrix]
    for i, row in enumerate(rows):
        if len(row) != len(rows[0]):
            raise ValueError(f"row {i} has {len(row)} entries, but row 0 has {len(rows[0])}")
    return rows


def _lower_slacks(
    costs: List[int], u_row: int, v: List[int], in_tree: List[bool], slack: List[float], parent: List[int], column: int
) -> None:
    """
    A row joined the tree: lower the slack of every column outside it to the row's reduced cost,
    where that is smaller. column is the one the row came by (-1 for the new row), and becomes the
    parent of the columns whose slack drops.
    """
    for j, cost in enumerate(costs):
        if in_tree[j]:
            continue
        reduced = cost - u_row - v[j]
        if reduced < slack[j]:
            slack[j] = reduced
            parent[j] = column


def _nearest_column(slack: List[float], in_tree: List[bool]) -> int:
    """The column outside the tree with the smallest slack, the lowest one on a tie."""
    best = _NONE
    for j, value in enumerate(slack):
        if not in_tree[j] and (best == _NONE or value < slack[best]):
            best = j
    return best


def _apply_delta(
    delta: int, new_row: int, u: List[int], v: List[int], row_of: List[int], in_tree: List[bool], slack: List[float]
) -> None:
    """
    Add delta to u on the rows of the tree and subtract it from v on its columns. A cell between two
    of them keeps its reduced cost; one between a row of the tree and another column loses delta.
    """
    u[new_row] += delta
    for j, inside in enumerate(in_tree):
        if inside:
            u[row_of[j]] += delta
            v[j] -= delta
        else:
            slack[j] -= delta


def _move_rows(parent: List[int], row_of: List[int], column: int, new_row: int) -> None:
    """Along the way back from the free column, each column takes the row of the column before it."""
    while column != _NONE:
        before = parent[column]
        row_of[column] = new_row if before == _NONE else row_of[before]
        column = before


def _insert_row(cost: List[List[int]], u: List[int], v: List[int], row_of: List[int], new_row: int) -> None:
    """Give new_row a column, moving earlier rows where that is cheaper."""
    num_columns = len(v)
    slack: List[float] = [_INFINITY] * num_columns
    parent = [_NONE] * num_columns
    in_tree = [False] * num_columns
    row, column = new_row, _NONE
    while True:
        _lower_slacks(cost[row], u[row], v, in_tree, slack, parent, column)
        column = _nearest_column(slack, in_tree)
        _apply_delta(slack[column], new_row, u, v, row_of, in_tree, slack)
        if row_of[column] == _NONE:
            break
        in_tree[column] = True  # taken: the row that has it joins the tree
        row = row_of[column]
    _move_rows(parent, row_of, column, new_row)


def _solve(cost: List[List[int]]) -> Tuple[List[int], List[int], List[int]]:
    """(column_of, u, v) of a cheapest assignment of a checked matrix."""
    num_rows = len(cost)
    num_columns = len(cost[0]) if cost else 0
    if num_columns == 0:
        return [_NONE] * num_rows, [0] * num_rows, []
    if num_rows > num_columns:
        # The same problem with rows and columns exchanged: every column gets a row.
        row_of, v, u = _solve([list(column) for column in zip(*cost)])
    else:
        u, v = [0] * num_rows, [0] * num_columns
        row_of = [_NONE] * num_columns
        for i in range(num_rows):
            _insert_row(cost, u, v, row_of, i)
    column_of = [_NONE] * num_rows
    for j, i in enumerate(row_of):
        if i != _NONE:
            column_of[i] = j
    return column_of, u, v


def _total(matrix: List[List[int]], column_of: List[int]) -> int:
    return sum(row[j] for row, j in zip(matrix, column_of) if j != _NONE)


def min_cost_assignment(cost: Iterable[Iterable[int]]) -> Assignment:
    """
    The assignment with the smallest total: min(rows, columns) pairs, no row and no column twice.

    Returns:
        Assignment(total, column_of, u, v). The potentials prove the result: u[i] + v[j] is at most
        cost[i][j] on every cell and equal on the chosen ones. On the longer side of the matrix no
        potential is above 0, and a row or column without a partner has exactly 0. A matrix without
        rows or without columns has the total 0, and every row it has gets -1.

    Raises:
        ValueError: the rows are not equally long.
        TypeError: an entry that is not an integer.

    Time Complexity: O(k^2 l) with k the shorter and l the longer side; O(n^3) for a square
    Space Complexity: O(k l) for the checked copy, O(k + l) besides
    """
    matrix = _read_matrix(cost)
    column_of, u, v = _solve(matrix)
    return Assignment(_total(matrix, column_of), column_of, u, v)


def max_profit_assignment(profit: Iterable[Iterable[int]]) -> Assignment:
    """
    The assignment with the largest total. It solves the minimum for the negated matrix and negates
    the potentials, so here u[i] + v[j] is at least profit[i][j] on every cell, equal on the chosen
    ones, and on the longer side no potential is below 0.

    Raises and complexity: as min_cost_assignment.
    """
    matrix = _read_matrix(profit)
    column_of, u, v = _solve([[-value for value in row] for row in matrix])
    return Assignment(_total(matrix, column_of), column_of, [-x for x in u], [-x for x in v])


def _proves(cost: List[List[int]], column_of: Sequence[int], u: Sequence[int], v: Sequence[int]) -> bool:
    num_rows = len(cost)
    num_columns = len(cost[0]) if cost else 0
    if (len(column_of), len(u), len(v)) != (num_rows, num_rows, num_columns):
        return False
    row_of = [_NONE] * num_columns
    for i, j in enumerate(column_of):
        if j == _NONE:
            continue
        if not 0 <= j < num_columns or row_of[j] != _NONE:
            return False  # no such column, or one column for two rows
        row_of[j] = i
    if num_columns - row_of.count(_NONE) != min(num_rows, num_columns):
        return False  # a row and a column that could still be paired
    for i, row in enumerate(cost):
        for j, value in enumerate(row):
            if u[i] + v[j] > value or (column_of[i] == j and u[i] + v[j] != value):
                return False
    # A square pairs everybody. Otherwise nobody on the longer side may be worth leaving out.
    potentials, partners = (v, row_of) if num_rows < num_columns else (u, column_of)
    return num_rows == num_columns or all(p == 0 if partner == _NONE else p <= 0 for p, partner in zip(potentials, partners))


def proves_min_cost(cost: Iterable[Iterable[int]], column_of: Sequence[int], u: Sequence[int], v: Sequence[int]) -> bool:
    """
    Whether u and v prove that column_of is a cheapest assignment. It is a certificate check, in
    O(rows * columns): anyone can run it without trusting the solver. All of this must hold:

    - column_of pairs min(rows, columns) rows with different columns, and has -1 for the others;
    - u[i] + v[j] <= cost[i][j] on every cell, with equality on the chosen ones;
    - on the longer side of the matrix no potential is above 0, and those without a partner are 0.

    False means that these potentials are no proof; the assignment may still be a cheapest one.

    Raises: as min_cost_assignment, for the matrix.
    """
    return _proves(_read_matrix(cost), column_of, u, v)


def proves_max_profit(profit: Iterable[Iterable[int]], column_of: Sequence[int], u: Sequence[int], v: Sequence[int]) -> bool:
    """The same for the largest total, with every inequality the other way round."""
    return _proves([[-value for value in row] for row in _read_matrix(profit)], column_of, [-x for x in u], [-x for x in v])


if __name__ == "__main__":
    # Hours that each of four workers (rows) needs for each of four jobs (columns).
    hours = [[4, 2, 7, 1], [3, 2, 1, 6], [6, 6, 3, 5], [5, 7, 2, 1]]
    best = min_cost_assignment(hours)
    print("smallest total:", best.total, "columns:", best.column_of)  # 9 [1, 0, 2, 3]
    print("potentials:", best.u, best.v)  # [3, 3, 5, 3] [0, -1, -2, -2]
    print("proved:", proves_min_cost(hours, best.column_of, best.u, best.v))  # True
    print("largest total:", max_profit_assignment(hours))
    # Two rows, four columns: two columns stay free, with the potential 0.
    print("wide:", min_cost_assignment([[8, 3, 5, 9], [7, 2, 6, 8]]))
    # Three rows, one column: two rows stay without one.
    print("tall:", min_cost_assignment([[4], [2], [3]]))
