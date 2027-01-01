// Hungarian Algorithm: the assignment problem. A matrix holds the cost of every pair of a row and a
// column. Give each row a column of its own so that the total cost is as low as possible. O(n^3) for
// an n x n matrix, O(k^2 l) with k the shorter and l the longer side of any other.
//
// Every row i has a potential u[i] and every column j a potential v[j], with
// u[i] + v[j] <= cost[i][j] for every cell. The reduced cost of a cell is cost[i][j] - u[i] - v[j].
// Subtracting a number from a whole row or column changes every assignment by the same amount, so an
// assignment that uses only cells of reduced cost 0 cannot be beaten.
//
// The rows enter one at a time. From the new row grows a tree of zero cells: a column in the tree is
// taken, so the row that has it joins too, and may move to another column. slack[j] is the smallest
// reduced cost between a row of the tree and column j. When no zero cell leads on, the smallest slack
// delta is added to u on the rows of the tree and subtracted from v on its columns, and one more column
// is reached. At a free column the rows along the way to it move over by one column each.
//
// The results are those of the Python and C++ versions: the rows enter in the order 0, 1, 2, ..., of
// several columns with the smallest slack the lowest is taken, and the way to a column changes only
// when its slack strictly drops. With more rows than columns the two are exchanged, and every column
// gets a row.
//
// 64 bits: every sum and difference is checked, and one that does not fit is an error wrapping
// ErrOverflow instead of a wrapped number. With C the largest |entry| and k pairs, the potentials on
// the shorter side stay within [-C, C], those on the longer side within [-2C, 2C], and nothing can
// fail while 4C and k * C are below 2^63.
package main

import (
	"errors"
	"fmt"
)

// Assignment is what MinCostAssignment and MaxProfitAssignment return.
type Assignment struct {
	Total    int64
	ColumnOf []int   // ColumnOf[i] is the column of row i, or -1 when the row has none
	U        []int64 // the potentials of the rows
	V        []int64 // the potentials of the columns; all of U and V add up to Total
}

var (
	// ErrRaggedMatrix is returned when the rows are not equally long.
	ErrRaggedMatrix = errors.New("the rows are not equally long")
	// ErrOverflow is returned when a sum or a difference does not fit in 64 bits.
	ErrOverflow = errors.New("a result does not fit in 64 bits")
)

const none = -1

func checkedAdd(a, b int64) (int64, error) {
	sum := a + b
	if (sum > a) != (b > 0) {
		return 0, fmt.Errorf("%w: %d + %d", ErrOverflow, a, b)
	}
	return sum, nil
}

func checkedSubtract(a, b int64) (int64, error) {
	difference := a - b
	if (difference < a) != (b > 0) {
		return 0, fmt.Errorf("%w: %d - %d", ErrOverflow, a, b)
	}
	return difference, nil
}

// compareSum returns -1, 0 or 1 as a + b is below, equal to or above c, for any values.
func compareSum(a, b, c int64) int {
	sum := a + b
	switch {
	case a > 0 && b > 0 && sum < 0:
		return 1 // above every int64
	case a < 0 && b < 0 && sum >= 0:
		return -1 // below every int64
	case sum < c:
		return -1
	case sum > c:
		return 1
	}
	return 0
}

func checkMatrix(matrix [][]int64) error {
	for i, row := range matrix {
		if len(row) != len(matrix[0]) {
			return fmt.Errorf("%w: row %d has %d entries, but row 0 has %d", ErrRaggedMatrix, i, len(row), len(matrix[0]))
		}
	}
	return nil
}

// negated returns the matrix with every sign changed.
func negated(matrix [][]int64) ([][]int64, error) {
	out := make([][]int64, len(matrix))
	for i, row := range matrix {
		out[i] = append([]int64{}, row...)
		if err := negate(out[i]); err != nil {
			return nil, err
		}
	}
	return out, nil
}

func negate(values []int64) (err error) {
	for k := range values {
		if values[k], err = checkedSubtract(0, values[k]); err != nil {
			return err
		}
	}
	return nil
}

// counters records the work of one call, for the tests: the rows that joined a tree, and the cells
// read for them, one per column outside the tree.
type counters struct {
	rowReads, cellReads int
}

// tree is the state while one new row looks for a column.
type tree struct {
	slack   []int64 // the smallest reduced cost between a row of the tree and the column
	parent  []int   // the column before it on the way, none for the new row itself
	inTree  []bool
	started bool // the first row sets every slack
}

// lowerSlacks is called when a row joined over column (none for the new row). It lowers the slacks to
// the reduced costs of that row.
func (t *tree) lowerSlacks(costs []int64, uRow int64, v []int64, column int, c *counters) error {
	if c != nil {
		c.rowReads++
	}
	for j, cost := range costs {
		if t.inTree[j] {
			continue
		}
		if c != nil {
			c.cellReads++
		}
		reduced, err := checkedSubtract(cost, uRow)
		if err != nil {
			return err
		}
		if reduced, err = checkedSubtract(reduced, v[j]); err != nil {
			return err
		}
		if !t.started || reduced < t.slack[j] {
			t.slack[j] = reduced
			t.parent[j] = column
		}
	}
	t.started = true
	return nil
}

// nearestColumn returns the column outside the tree with the smallest slack, the lowest one on a tie.
func (t *tree) nearestColumn() int {
	best := none
	for j, slack := range t.slack {
		if !t.inTree[j] && (best == none || slack < t.slack[best]) {
			best = j
		}
	}
	return best
}

// applyDelta adds delta to u on the rows of the tree and subtracts it from v on its columns. A cell
// between two of them keeps its reduced cost; one between a row of the tree and another column loses
// delta.
func (t *tree) applyDelta(delta int64, newRow int, u, v []int64, rowOf []int) (err error) {
	if u[newRow], err = checkedAdd(u[newRow], delta); err != nil {
		return err
	}
	for j := range v {
		if !t.inTree[j] {
			if t.slack[j], err = checkedSubtract(t.slack[j], delta); err != nil {
				return err
			}
			continue
		}
		if u[rowOf[j]], err = checkedAdd(u[rowOf[j]], delta); err != nil {
			return err
		}
		if v[j], err = checkedSubtract(v[j], delta); err != nil {
			return err
		}
	}
	return nil
}

// insertRow gives newRow a column, moving earlier rows where that is cheaper.
func insertRow(cost [][]int64, u, v []int64, rowOf []int, newRow int, c *counters) error {
	t := &tree{slack: make([]int64, len(v)), parent: make([]int, len(v)), inTree: make([]bool, len(v))}
	row, column := newRow, none
	for {
		if err := t.lowerSlacks(cost[row], u[row], v, column, c); err != nil {
			return err
		}
		column = t.nearestColumn()
		if err := t.applyDelta(t.slack[column], newRow, u, v, rowOf); err != nil {
			return err
		}
		if rowOf[column] == none {
			break
		}
		t.inTree[column] = true // taken: the row that has it joins the tree
		row = rowOf[column]
	}
	// Along the way back from the free column, each column takes the row of the column before it.
	for column != none {
		before := t.parent[column]
		if before == none {
			rowOf[column] = newRow
		} else {
			rowOf[column] = rowOf[before]
		}
		column = before
	}
	return nil
}

// solve returns columnOf, u and v of a cheapest assignment of a checked matrix.
func solve(cost [][]int64, c *counters) (columnOf []int, u, v []int64, err error) {
	rows, columns := len(cost), 0
	if rows > 0 {
		columns = len(cost[0])
	}
	columnOf = make([]int, rows)
	for i := range columnOf {
		columnOf[i] = none
	}
	u, v = make([]int64, rows), make([]int64, columns)
	if columns == 0 {
		return columnOf, u, v, nil
	}
	var rowOf []int
	if rows > columns {
		// The same problem with rows and columns exchanged: every column gets a row.
		turned := make([][]int64, columns)
		for j := range turned {
			turned[j] = make([]int64, rows)
			for i := range cost {
				turned[j][i] = cost[i][j]
			}
		}
		if rowOf, v, u, err = solve(turned, c); err != nil {
			return nil, nil, nil, err
		}
	} else {
		rowOf = make([]int, columns)
		for j := range rowOf {
			rowOf[j] = none
		}
		for i := range cost {
			if err = insertRow(cost, u, v, rowOf, i, c); err != nil {
				return nil, nil, nil, err
			}
		}
	}
	for j, i := range rowOf {
		if i != none {
			columnOf[i] = j
		}
	}
	return columnOf, u, v, nil
}

// withTotal adds up the chosen cells of the matrix.
func withTotal(matrix [][]int64, columnOf []int, u, v []int64) (*Assignment, error) {
	total, err := int64(0), error(nil)
	for i, j := range columnOf {
		if j == none {
			continue
		}
		if total, err = checkedAdd(total, matrix[i][j]); err != nil {
			return nil, err
		}
	}
	return &Assignment{total, columnOf, u, v}, nil
}

// MinCostAssignment returns the assignment with the smallest total: min(rows, columns) pairs, no row
// and no column twice. The potentials prove it: U[i] + V[j] is at most cost[i][j] on every cell and
// equal on the chosen ones, and on the longer side of the matrix no potential is above 0, and one
// without a partner is exactly 0. A matrix without rows or without columns has the total 0, and every
// row it has gets -1. The error wraps ErrRaggedMatrix or ErrOverflow.
func MinCostAssignment(cost [][]int64) (*Assignment, error) {
	if err := checkMatrix(cost); err != nil {
		return nil, err
	}
	columnOf, u, v, err := solve(cost, nil)
	if err != nil {
		return nil, err
	}
	return withTotal(cost, columnOf, u, v)
}

// MaxProfitAssignment returns the assignment with the largest total: the minimum for the negated
// matrix, with the potentials negated again. So U[i] + V[j] is at least profit[i][j] on every cell, and
// on the longer side no potential is below 0. The errors are those of MinCostAssignment; -2^63 has no
// negative and is an overflow.
func MaxProfitAssignment(profit [][]int64) (*Assignment, error) {
	if err := checkMatrix(profit); err != nil {
		return nil, err
	}
	cost, err := negated(profit)
	if err != nil {
		return nil, err
	}
	columnOf, u, v, err := solve(cost, nil)
	if err != nil {
		return nil, err
	}
	if err = negate(u); err != nil {
		return nil, err
	}
	if err = negate(v); err != nil {
		return nil, err
	}
	return withTotal(profit, columnOf, u, v)
}

// proves checks the certificate; sign is 1 for the smallest and -1 for the largest total.
func proves(matrix [][]int64, columnOf []int, u, v []int64, sign int) (bool, error) {
	if err := checkMatrix(matrix); err != nil {
		return false, err
	}
	rows, columns := len(matrix), 0
	if rows > 0 {
		columns = len(matrix[0])
	}
	if len(columnOf) != rows || len(u) != rows || len(v) != columns {
		return false, nil
	}
	rowOf := make([]int, columns)
	for j := range rowOf {
		rowOf[j] = none
	}
	pairs := 0
	for i, j := range columnOf {
		if j == none {
			continue
		}
		if j < 0 || j >= columns || rowOf[j] != none {
			return false, nil // no such column, or one column for two rows
		}
		rowOf[j] = i
		pairs++
	}
	if pairs != min(rows, columns) {
		return false, nil // a row and a column that could still be paired
	}
	for i, row := range matrix {
		for j, value := range row {
			side := compareSum(u[i], v[j], value) * sign
			if side > 0 || (side != 0 && columnOf[i] == j) {
				return false, nil
			}
		}
	}
	if rows == columns {
		return true, nil
	}
	// Nobody on the longer side may be worth leaving out.
	potentials, partners := v, rowOf
	if rows > columns {
		potentials, partners = u, columnOf
	}
	for k, p := range potentials {
		side := compareSum(p, 0, 0) * sign
		if side > 0 || (side != 0 && partners[k] == none) {
			return false, nil
		}
	}
	return true, nil
}

// ProvesMinCost reports whether u and v prove that columnOf is a cheapest assignment: a certificate
// check in O(rows * columns). It holds when columnOf pairs min(rows, columns) rows with different
// columns and has -1 for the others, and u and v are as MinCostAssignment describes them. false means
// that these potentials are no proof; the assignment may still be a cheapest one. The error wraps
// ErrRaggedMatrix.
func ProvesMinCost(cost [][]int64, columnOf []int, u, v []int64) (bool, error) {
	return proves(cost, columnOf, u, v, 1)
}

// ProvesMaxProfit is the same for the largest total, with every inequality the other way round.
func ProvesMaxProfit(profit [][]int64, columnOf []int, u, v []int64) (bool, error) {
	return proves(profit, columnOf, u, v, -1)
}

func main() {
	// Hours that each of four workers (rows) needs for each of four jobs (columns).
	hours := [][]int64{{4, 2, 7, 1}, {3, 2, 1, 6}, {6, 6, 3, 5}, {5, 7, 2, 1}}
	best, _ := MinCostAssignment(hours)
	fmt.Println("smallest total:", best.Total, "columns:", best.ColumnOf)
	fmt.Println("potentials:", best.U, best.V)
	proved, _ := ProvesMinCost(hours, best.ColumnOf, best.U, best.V)
	fmt.Println("proved:", proved)
	largest, _ := MaxProfitAssignment(hours)
	fmt.Printf("largest total: %+v\n", *largest)
	// Two rows, four columns: two columns stay free, with the potential 0.
	wide, _ := MinCostAssignment([][]int64{{8, 3, 5, 9}, {7, 2, 6, 8}})
	fmt.Printf("wide: %+v\n", *wide)
	// Three rows, one column: two rows stay without one.
	tall, _ := MinCostAssignment([][]int64{{4}, {2}, {3}})
	fmt.Printf("tall: %+v\n", *tall)
	_, err := MinCostAssignment([][]int64{{1, 2}, {3}})
	fmt.Println("ragged:", err)
}
