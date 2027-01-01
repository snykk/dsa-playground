# Hungarian Algorithm -- Go Implementation

The assignment with the smallest or the largest total, with the potentials that prove it, in checked `int64` numbers. For the idea, the trace and the complexity, see the topic README: [../README.md](../README.md).

## Files

| File | Purpose |
|------|---------|
| `main.go` | `MinCostAssignment`, `MaxProfitAssignment`, `ProvesMinCost`, `ProvesMaxProfit`, their types and a demo `main` |
| `main_test.go` | 10 test functions: the worked example, shapes, invalid input, ties, 4,500 random matrices against every assignment and 300 larger ones against a table over all sets of columns, the proof, the counted work, overflow, 4,000 matrices with huge numbers against `math/big`, and 42 matrices pinned to the Python outputs |
| `go.mod` | Module definition (`go 1.21`) |

## API

- `type Assignment struct { Total int64; ColumnOf []int; U, V []int64 }`: `ColumnOf[i]` is the column of row i, or -1 when it has none; `U` and `V` are the potentials of the rows and the columns, and add up to `Total`.
- `MinCostAssignment(cost [][]int64) (*Assignment, error)`: the assignment with the smallest total.
- `MaxProfitAssignment(profit [][]int64) (*Assignment, error)`: the one with the largest total.
- `ProvesMinCost(cost [][]int64, columnOf []int, u, v []int64) (bool, error)`: whether the potentials prove that `columnOf` is a cheapest assignment.
- `ProvesMaxProfit(profit [][]int64, columnOf []int, u, v []int64) (bool, error)`: the same for the largest total.

Every error wraps one of these, so check it with `errors.Is`:

| Error | When |
|-------|------|
| `ErrRaggedMatrix` | rows of different lengths |
| `ErrOverflow` | a sum or a difference that does not fit in 64 bits, or an entry of -2^63 for the largest total; the two check functions never return it |

```go
hours := [][]int64{{4, 2, 7, 1}, {3, 2, 1, 6}, {6, 6, 3, 5}, {5, 7, 2, 1}}
best, _ := MinCostAssignment(hours)                               // Total 9, ColumnOf [1 0 2 3]
proved, _ := ProvesMinCost(hours, best.ColumnOf, best.U, best.V)  // true: U is [3 3 5 3], V is [0 -1 -2 -2]
largest, _ := MaxProfitAssignment(hours)                          // largest.Total is 26
tall, _ := MinCostAssignment([][]int64{{4}, {2}, {3}})            // tall.ColumnOf is [-1 0 -1]
```

## Go-Specific Notes

- **Checked numbers.** Integer overflow wraps silently in Go, so `checkedAdd` and `checkedSubtract` test every result. Nothing fails while 4C and k C are below 2^63, with C the largest absolute entry and k the shorter side.
- **The proof check cannot overflow.** `compareSum` decides whether a + b is below, equal to or above c for any three numbers, without a wider type.
- **A nil matrix is an empty one.** Its total is 0, and there is no error.
- **-1 is not an index.** In a tall matrix `matrix[i][best.ColumnOf[i]]` panics for a row without a column.

## How to Run

```bash
cd "Algorithms/Graph_Algorithms/Advanced_Graph/Hungarian_Algorithm/Go"
go test ./...
go run main.go   # demo: the worked example, the largest total, a wide, a tall and a ragged matrix
```

## Key Takeaways

1. An overflow is an error value, never a wrong total.
2. `ProvesMinCost` returns false for a claim that it cannot confirm, and an error only for a ragged matrix.
3. The slacks need no "infinity": the first row that is read sets all of them.
