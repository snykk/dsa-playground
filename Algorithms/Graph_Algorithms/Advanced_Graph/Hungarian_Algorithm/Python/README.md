# Hungarian Algorithm -- Python Implementation

The assignment with the smallest or the largest total, with the potentials that prove it. For the idea, the trace and the complexity, see the topic README: [../README.md](../README.md).

## Files

| File | Purpose |
|------|---------|
| `hungarian.py` | `min_cost_assignment`, `max_profit_assignment`, `proves_min_cost`, `proves_max_profit`, the result type and a demo |
| `hungarian_test.py` | 25 unit tests: the worked example row by row, empty, wide and tall matrices, ties, invalid input, 4,800 random matrices against every assignment, 240 larger ones against this repository's min-cost max-flow, the proof on right and wrong claims, the size of the potentials, and the counted work |

## API

- `min_cost_assignment(cost) -> Assignment`: the assignment with the smallest total.
- `max_profit_assignment(profit) -> Assignment`: the one with the largest total.
- `proves_min_cost(cost, column_of, u, v) -> bool`: whether the potentials prove that `column_of` is a cheapest assignment.
- `proves_max_profit(profit, column_of, u, v) -> bool`: the same for the largest total.

A matrix is any iterable of equally long rows of integers. `Assignment` is a `NamedTuple`:

| Field | Meaning |
|-------|---------|
| `total` | the sum of the chosen entries |
| `column_of` | `column_of[i]` is the column of row i, or -1 when there are more rows than columns and it has none |
| `u`, `v` | the potentials of the rows and the columns; together they add up to `total` |

| Input | Raises |
|-------|--------|
| rows of different lengths | `ValueError` |
| an entry that is not an integer, such as `1.5` or `None` | `TypeError` |

```python
from hungarian import max_profit_assignment, min_cost_assignment, proves_min_cost

hours = [[4, 2, 7, 1], [3, 2, 1, 6], [6, 6, 3, 5], [5, 7, 2, 1]]
best = min_cost_assignment(hours)
best.total, best.column_of                                # (9, [1, 0, 2, 3])
best.u, best.v                                            # ([3, 3, 5, 3], [0, -1, -2, -2])
proves_min_cost(hours, best.column_of, best.u, best.v)    # True
max_profit_assignment(hours).total                        # 26
min_cost_assignment([[4], [2], [3]]).column_of            # [-1, 0, -1]
```

## Python-Specific Notes

- **Integers only.** Entries go through `operator.index`, so a float is refused. With rounded differences a zero cell could miss 0, and the proof would fail. Scale prices to cents first.
- **No overflow.** Integers grow as needed. The slacks start at `float("inf")`, which is above every integer whatever its size.
- **The input is copied**, so it may be a generator, and it is never changed.
- **`-1` is a valid index in Python.** `profit[i][column_of[i]]` reads the last column when row i has none, without an error. Check for -1 first in a tall matrix.
- **Helpers at module level.** `_lower_slacks`, `_nearest_column`, `_apply_delta` and `_move_rows` are looked up when they are called, so the tests wrap them to count the work, and the site's fixture generator records them the same way.

## How to Run

```bash
cd "Algorithms/Graph_Algorithms/Advanced_Graph/Hungarian_Algorithm/Python"
python3 -m unittest hungarian_test
python3 hungarian.py   # demo: the worked example, the largest total, a wide and a tall matrix
```

## Key Takeaways

1. `row_of` is the state of the run, one entry per column; `column_of` is made from it at the end.
2. The first delta of a new row may be negative, when its costs are; every later one is 0 or more.
3. A tall matrix is turned with `zip(*cost)`, and then `u` and `v` change places.
