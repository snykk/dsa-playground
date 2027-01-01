package main

import (
	"errors"
	"math"
	"math/big"
	"math/bits"
	"reflect"
	"slices"
	"testing"
)

// The pinned cases (between the PINNED markers) were computed by the Python implementation
// (hungarian.py): the total, the columns and the potentials of 42 matrices, for the smallest or the
// largest total, some at the ends of the 64-bit range. The rest: the worked example; other shapes;
// invalid input; ties; 4,500 random matrices against every possible assignment and 300 larger ones
// against a DP over sets of columns, with every condition on the potentials checked; the certificate
// check on broken proofs; the counted work; one overflow test per place where a number can leave 64
// bits; and random matrices with huge entries against the small ones they are multiples of.

const half = int64(1) << 62

type pythonCase struct {
	largest bool
	matrix  [][]int64
	result  Assignment
}

// PINNED (generated from Python)
var pythonCases = []pythonCase{
	{false, [][]int64{{4, 2, 7, 1}, {3, 2, 1, 6}, {6, 6, 3, 5}, {5, 7, 2, 1}}, Assignment{9, []int{1, 0, 2, 3}, []int64{3, 3, 5, 3}, []int64{0, -1, -2, -2}}},
	{true, [][]int64{{4, 2, 7, 1}, {3, 2, 1, 6}, {6, 6, 3, 5}, {5, 7, 2, 1}}, Assignment{26, []int{2, 3, 0, 1}, []int64{7, 6, 6, 7}, []int64{0, 0, 0, 0}}},
	{false, [][]int64{{8, 3, 5, 9}, {7, 2, 6, 8}}, Assignment{7, []int{2, 1}, []int64{5, 4}, []int64{0, -2, 0, 0}}},
	{true, [][]int64{{8, 3, 5, 9}, {7, 2, 6, 8}}, Assignment{16, []int{3, 0}, []int64{8, 7}, []int64{0, 0, 0, 1}}},
	{false, [][]int64{{8, 7}, {3, 2}, {5, 6}, {9, 8}}, Assignment{7, []int{-1, 1, 0, -1}, []int64{0, -2, 0, 0}, []int64{5, 4}}},
	{true, [][]int64{{8, 7}, {3, 2}, {5, 6}, {9, 8}}, Assignment{16, []int{1, -1, -1, 0}, []int64{0, 0, 0, 1}, []int64{8, 7}}},
	{false, [][]int64{}, Assignment{0, []int{}, []int64{}, []int64{}}},
	{true, [][]int64{{}, {}}, Assignment{0, []int{-1, -1}, []int64{0, 0}, []int64{}}},
	{false, [][]int64{{-5}}, Assignment{-5, []int{0}, []int64{-5}, []int64{0}}},
	{false, [][]int64{{4, 2, 3, 2}}, Assignment{2, []int{1}, []int64{2}, []int64{0, 0, 0, 0}}},
	{true, [][]int64{{4}, {2}, {3}, {4}}, Assignment{4, []int{0, -1, -1, -1}, []int64{0, 0, 0, 0}, []int64{4}}},
	{false, [][]int64{{7, 7, 7, 7}, {7, 7, 7, 7}, {7, 7, 7, 7}, {7, 7, 7, 7}}, Assignment{28, []int{0, 1, 2, 3}, []int64{7, 7, 7, 7}, []int64{0, 0, 0, 0}}},
	{true, [][]int64{{7, 7}, {7, 7}, {7, 7}, {7, 7}}, Assignment{14, []int{0, 1, -1, -1}, []int64{0, 0, 0, 0}, []int64{7, 7}}},
	{false, [][]int64{{0, 3, 3}, {0, 9, 9}}, Assignment{3, []int{1, 0}, []int64{3, 3}, []int64{-3, 0, 0}}},
	{false, [][]int64{{0, 1, 9}, {0, 1, 1}}, Assignment{1, []int{0, 1}, []int64{1, 1}, []int64{-1, 0, 0}}},
	{true, [][]int64{{9, 5}, {8, 2}}, Assignment{13, []int{1, 0}, []int64{5, 4}, []int64{4, 0}}},
	{false, [][]int64{{math.MinInt64}}, Assignment{math.MinInt64, []int{0}, []int64{math.MinInt64}, []int64{0}}},
	{false, [][]int64{{-9223372036854775807, 0}}, Assignment{-9223372036854775807, []int{0}, []int64{-9223372036854775807}, []int64{0, 0}}},
	{false, [][]int64{{9223372036854775807, 9223372036854775807}, {0, 0}}, Assignment{9223372036854775807, []int{0, 1}, []int64{9223372036854775807, 0}, []int64{0, 0}}},
	{true, [][]int64{{9223372036854775807, 0}, {-5, -9223372036854775807}}, Assignment{0, []int{0, 1}, []int64{5, -9223372036854775807}, []int64{9223372036854775802, 0}}},
	{false, [][]int64{{-4611686018427387903, 0, 0}, {-4611686018427387904, 2305843009213693952, 0}, {4611686018427387904, 0, 0}}, Assignment{-4611686018427387904, []int{1, 0, 2}, []int64{0, -1, 0}, []int64{-4611686018427387903, 0, 0}}},
	{false, [][]int64{{4611686018427387903, 4611686018427387903}, {-4611686018427387904, 4611686018427387903}}, Assignment{-1, []int{1, 0}, []int64{4611686018427387903, -4611686018427387904}, []int64{0, 0}}},
	{false, [][]int64{{0, 0, 1, 1}, {1, 1, 0, 1}, {1, 1, 1, 0}, {1, 1, 0, 0}}, Assignment{1, []int{0, 2, 3, 1}, []int64{0, 1, 1, 1}, []int64{0, 0, -1, -1}}},
	{true, [][]int64{{2, 3, 3, 1}, {3, 2, 2, 3}, {3, 2, 3, 3}, {2, 3, 2, 3}}, Assignment{12, []int{1, 0, 2, 3}, []int64{3, 3, 3, 3}, []int64{0, 0, 0, 0}}},
	{false, [][]int64{{19, -17, 19, 48, -54, -45, 18}, {34, -52, -57, 7, -6, 35, 28}, {54, 17, 47, -14, 7, 5, -25}, {38, -55, 28, -30, -51, 10, 22}}, Assignment{-191, []int{4, 2, 6, 1}, []int64{-54, -57, -25, -55}, []int64{0, 0, 0, 0, 0, 0, 0}}},
	{true, [][]int64{{0, 0, 1, 1, -1}, {-1, 0, 0, 1, -1}, {0, -1, 0, 0, 1}, {1, 0, -1, 0, -1}, {1, 0, 0, 1, 1}, {0, 0, 1, 0, -1}}, Assignment{4, []int{2, 1, 4, 0, 3, -1}, []int64{0, 0, 0, 0, 0, 0}, []int64{1, 0, 1, 1, 1}}},
	{false, [][]int64{{3, 1, 1, 1, 1, 2}, {3, 1, 2, 3, 2, 2}, {2, 2, 1, 3, 2, 3}, {2, 2, 3, 2, 3, 2}, {1, 1, 3, 3, 3, 2}, {3, 1, 1, 2, 1, 1}}, Assignment{7, []int{4, 1, 2, 3, 0, 5}, []int64{1, 1, 1, 2, 1, 1}, []int64{0, 0, 0, 0, 0, 0}}},
	{true, [][]int64{{9, 3, 7, 2, 3}, {6, 0, 1, 1, 7}, {8, 9, 8, 1, 5}, {0, 9, 1, 3, 3}, {2, 9, 9, 1, 9}}, Assignment{37, []int{0, 4, 1, 3, 2}, []int64{4, 2, 3, 3, 4}, []int64{5, 6, 5, 0, 5}}},
	{false, [][]int64{{0, 1, 0, -1, 1}, {-1, 0, -1, 0, -1}, {0, -1, -1, -1, 0}, {1, 1, -1, 0, -1}}, Assignment{-4, []int{3, 0, 1, 2}, []int64{-1, -1, -1, -1}, []int64{0, 0, 0, 0, 0}}},
	{true, [][]int64{{1, 1, 2, 2, 3, 2}, {3, 3, 2, 1, 3, 1}, {3, 2, 1, 3, 1, 1}}, Assignment{9, []int{4, 1, 0}, []int64{3, 3, 3}, []int64{0, 0, 0, 0, 0, 0}}},
	{false, [][]int64{{29, -11, -30, -56, -23}, {-1, -48, 11, 9, 42}, {-6, 2, 37, -27, -27}, {40, -52, 24, 52, 28}, {19, -35, -29, -33, -4}}, Assignment{-165, []int{3, 0, 4, 1, 2}, []int64{-52, -1, -27, -5, -29}, []int64{0, -47, 0, -4, 0}}},
	{true, [][]int64{{9, 0, 9, 0}, {1, 4, 4, 2}, {1, 0, 6, 9}, {7, 8, 4, 2}}, Assignment{30, []int{0, 2, 3, 1}, []int64{9, 4, 9, 8}, []int64{0, 0, 0, 0}}},
	{false, [][]int64{{0, 29, 29, 33, 30, 37, 3}, {-47, -17, -23, -10, -19, 21, -2}, {19, 55, -18, 25, 6, -31, 21}, {31, -33, 26, 52, 30, -50, 58}, {-48, -33, 21, 30, -16, 46, 13}, {54, -18, 3, -12, -46, -40, 21}}, Assignment{-191, []int{6, 0, 2, 5, 1, 4}, []int64{3, -32, -18, -37, -33, -46}, []int64{-15, 0, 0, 0, 0, -13, 0}}},
	{true, [][]int64{{7, 0, 1, 7, 2, 3}, {4, 1, 5, 1, 9, 9}, {0, 3, 9, 6, 4, 9}, {8, 2, 9, 1, 6, 0}, {3, 1, 4, 2, 8, 7}}, Assignment{41, []int{3, 5, 2, 0, 4}, []int64{7, 8, 8, 8, 7}, []int64{0, 0, 1, 0, 1, 1}}},
	{false, [][]int64{{1, 1, 3, 3, 1}, {3, 3, 3, 3, 2}, {1, 2, 3, 1, 2}, {1, 2, 2, 1, 1}, {2, 1, 1, 1, 2}}, Assignment{6, []int{1, 4, 0, 3, 2}, []int64{1, 2, 1, 1, 1}, []int64{0, 0, 0, 0, 0}}},
	{true, [][]int64{{2, 1, 2, 1, 2, 3}, {3, 1, 2, 2, 2, 2}, {3, 2, 1, 1, 2, 3}, {1, 1, 2, 2, 1, 3}, {2, 1, 3, 1, 1, 1}, {3, 2, 2, 2, 3, 1}}, Assignment{16, []int{5, 0, 1, 3, 2, 4}, []int64{2, 2, 2, 2, 3, 3}, []int64{1, 0, 0, 0, 0, 1}}},
	{false, [][]int64{{1, 0, 0, 0}, {1, 1, 1, 0}, {0, 1, 1, 0}, {1, 1, 1, 1}, {0, 1, 0, 0}, {1, 1, 0, 0}}, Assignment{0, []int{1, 3, 0, -1, 2, -1}, []int64{0, 0, 0, 0, 0, 0}, []int64{0, 0, 0, 0}}},
	{true, [][]int64{{6, 6, 4, 5, 9}, {8, 6, 9, 4, 6}, {8, 8, 2, 3, 3}}, Assignment{26, []int{4, 2, 0}, []int64{9, 9, 8}, []int64{0, 0, 0, 0, 0}}},
	{false, [][]int64{{1, 2, 1, 1, 3, 3}, {2, 1, 3, 1, 2, 3}, {1, 2, 2, 2, 1, 1}, {3, 1, 2, 3, 2, 3}, {2, 3, 2, 1, 2, 3}, {3, 1, 1, 1, 2, 2}}, Assignment{7, []int{0, 3, 5, 1, 4, 2}, []int64{1, 2, 1, 2, 2, 1}, []int64{0, -1, 0, -1, 0, 0}}},
	{true, [][]int64{{29, 48, 39, -31}, {58, 5, 21, 44}, {-10, -8, 15, 39}, {13, 0, -48, 43}}, Assignment{164, []int{1, 0, 2, 3}, []int64{48, 58, 15, 19}, []int64{0, 0, 0, 24}}},
	{false, [][]int64{{0, 1, 1, -1}, {1, 0, 0, -1}, {1, 1, 1, 1}}, Assignment{0, []int{0, 3, 1}, []int64{0, 0, 1}, []int64{0, 0, 0, -1}}},
	{true, [][]int64{{2, 2, 3, 1}, {3, 2, 2, 2}, {1, 2, 1, 1}, {3, 3, 1, 3}, {1, 1, 1, 3}, {3, 2, 3, 3}}, Assignment{12, []int{2, 0, -1, 1, 3, -1}, []int64{0, 0, 0, 0, 0, 0}, []int64{3, 3, 3, 3}}},
}

// END PINNED

var example = [][]int64{{4, 2, 7, 1}, {3, 2, 1, 6}, {6, 6, 3, 5}, {5, 7, 2, 1}}

func solveFor(matrix [][]int64, sign int) (*Assignment, error) {
	if sign > 0 {
		return MinCostAssignment(matrix)
	}
	return MaxProfitAssignment(matrix)
}

func mustSolve(t *testing.T, matrix [][]int64, sign int) *Assignment {
	t.Helper()
	a, err := solveFor(matrix, sign)
	if err != nil {
		t.Fatalf("%v (sign %d): %v", matrix, sign, err)
	}
	return a
}

func provesFor(t *testing.T, matrix [][]int64, a *Assignment, sign int) bool {
	t.Helper()
	check := ProvesMinCost
	if sign < 0 {
		check = ProvesMaxProfit
	}
	ok, err := check(matrix, a.ColumnOf, a.U, a.V)
	if err != nil {
		t.Fatal(err)
	}
	return ok
}

func turn(matrix [][]int64) [][]int64 {
	out := make([][]int64, len(matrix[0]))
	for j := range out {
		for i := range matrix {
			out[j] = append(out[j], matrix[i][j])
		}
	}
	return out
}

// checkResult checks everything that can be checked on a result of a small matrix without another
// solver. sign is -1 for the maximum.
func checkResult(t *testing.T, matrix [][]int64, a *Assignment, sign int64) {
	t.Helper()
	rows, columns := len(matrix), len(matrix[0])
	if len(a.ColumnOf) != rows || len(a.U) != rows || len(a.V) != columns {
		t.Fatalf("%v: lengths of %+v", matrix, *a)
	}
	used := make([]bool, columns)
	var total, potentials int64
	pairs := 0
	for i, j := range a.ColumnOf {
		potentials += a.U[i]
		if rows > columns && (a.U[i]*sign > 0 || (j == -1 && a.U[i] != 0)) {
			t.Fatalf("%v: u[%d] in %+v", matrix, i, *a)
		}
		for k, value := range matrix[i] {
			if reduced := (value - a.U[i] - a.V[k]) * sign; reduced < 0 || (k == j && reduced != 0) {
				t.Fatalf("%v: cell (%d, %d) in %+v", matrix, i, k, *a)
			}
		}
		if j == -1 {
			continue
		}
		if used[j] {
			t.Fatalf("%v: column %d twice", matrix, j)
		}
		used[j] = true
		total += matrix[i][j]
		pairs++
	}
	for j, v := range a.V {
		potentials += v
		if rows < columns && (v*sign > 0 || (!used[j] && v != 0)) {
			t.Fatalf("%v: v[%d] in %+v", matrix, j, *a)
		}
	}
	if pairs != min(rows, columns) || total != a.Total || potentials != a.Total {
		t.Fatalf("%v: %d pairs, total %d, potentials %d, got %+v", matrix, pairs, total, potentials, *a)
	}
	if !provesFor(t, matrix, a, int(sign)) {
		t.Fatalf("%v: not proved: %+v", matrix, *a)
	}
}

// byPermutations returns the best total over every assignment of min(rows, columns) pairs.
func byPermutations(matrix [][]int64, sign int64) int64 {
	if len(matrix) > len(matrix[0]) {
		return byPermutations(turn(matrix), sign)
	}
	best, found := int64(0), false
	used := make([]bool, len(matrix[0]))
	var place func(row int, total int64)
	place = func(row int, total int64) {
		if row == len(matrix) {
			if !found || total*sign < best*sign {
				best, found = total, true
			}
			return
		}
		for j, value := range matrix[row] {
			if !used[j] {
				used[j] = true
				place(row+1, total+value)
				used[j] = false
			}
		}
	}
	place(0, 0)
	return best
}

// bySets returns the smallest total by a DP over the sets of columns that the first rows use.
func bySets(matrix [][]int64) int64 {
	if len(matrix) > len(matrix[0]) {
		return bySets(turn(matrix))
	}
	best := make([]int64, 1<<len(matrix[0]))
	for set := range best {
		best[set] = half
	}
	best[0] = 0
	answer := half
	for set := range best {
		row := bits.OnesCount(uint(set))
		if row == len(matrix) {
			answer = min(answer, best[set])
		}
		if row >= len(matrix) {
			continue
		}
		for j, value := range matrix[row] {
			if next := set | 1<<j; next != set {
				best[next] = min(best[next], best[set]+value)
			}
		}
	}
	return answer
}

// lcg is a small linear congruential generator, so the random matrices are the same everywhere.
type lcg uint64

func (r *lcg) below(n int) int {
	*r = *r*6364136223846793005 + 1442695040888963407
	return int(uint64(*r) >> 33 % uint64(n))
}

// randomMatrix has mostly few distinct values, so that several assignments and slacks are equal.
func randomMatrix(rng *lcg, rows, columns int) [][]int64 {
	ranges := [][2]int{{0, 2}, {1, 3}, {-1, 3}, {0, 10}, {-60, 121}} // the lowest value, how many
	r := ranges[rng.below(len(ranges))]
	matrix := make([][]int64, rows)
	for i := range matrix {
		for j := 0; j < columns; j++ {
			matrix[i] = append(matrix[i], int64(r[0]+rng.below(r[1])))
		}
	}
	return matrix
}

func equal(rows, columns int, value int64) [][]int64 {
	matrix := make([][]int64, rows)
	for i := range matrix {
		for j := 0; j < columns; j++ {
			matrix[i] = append(matrix[i], value)
		}
	}
	return matrix
}

func expect(t *testing.T, matrix [][]int64, sign int, want Assignment) {
	t.Helper()
	if got := mustSolve(t, matrix, sign); !reflect.DeepEqual(*got, want) {
		t.Errorf("%v (sign %d): got %+v, want %+v", matrix, sign, *got, want)
	}
}

func TestExample(t *testing.T) {
	expect(t, example, 1, Assignment{9, []int{1, 0, 2, 3}, []int64{3, 3, 5, 3}, []int64{0, -1, -2, -2}})
	expect(t, example, -1, Assignment{26, []int{2, 3, 0, 1}, []int64{7, 6, 6, 7}, []int64{0, 0, 0, 0}})
	expect(t, [][]int64{{9, 5}, {8, 2}}, -1, Assignment{13, []int{1, 0}, []int64{5, 4}, []int64{4, 0}})
	checkResult(t, example, mustSolve(t, example, 1), 1)
	checkResult(t, example, mustSolve(t, example, -1), -1)
}

func TestShapes(t *testing.T) {
	for _, sign := range []int{1, -1} {
		expect(t, [][]int64{}, sign, Assignment{0, []int{}, []int64{}, []int64{}})
		expect(t, [][]int64{{}, {}, {}}, sign, Assignment{0, []int{-1, -1, -1}, []int64{0, 0, 0}, []int64{}})
		if !provesFor(t, [][]int64{}, &Assignment{}, sign) || !provesFor(t, [][]int64{{}, {}}, &Assignment{0, []int{-1, -1}, []int64{0, 0}, nil}, sign) {
			t.Error("an empty assignment of an empty matrix is proved")
		}
		if provesFor(t, [][]int64{{}, {}}, &Assignment{0, []int{-1, -1}, []int64{0, int64(sign)}, nil}, sign) {
			t.Error("a row without a column needs the potential 0")
		}
	}
	expect(t, [][]int64{{5}}, 1, Assignment{5, []int{0}, []int64{5}, []int64{0}})
	expect(t, [][]int64{{-5}}, 1, Assignment{-5, []int{0}, []int64{-5}, []int64{0}})
	expect(t, [][]int64{{4, 2, 3, 2}}, 1, Assignment{2, []int{1}, []int64{2}, []int64{0, 0, 0, 0}})
	expect(t, [][]int64{{4, 2, 3, 4}}, -1, Assignment{4, []int{0}, []int64{4}, []int64{0, 0, 0, 0}})
	expect(t, [][]int64{{4}, {2}, {3}, {2}}, 1, Assignment{2, []int{-1, 0, -1, -1}, []int64{0, 0, 0, 0}, []int64{2}})
	expect(t, [][]int64{{8, 3, 5, 9}, {7, 2, 6, 8}}, 1, Assignment{7, []int{2, 1}, []int64{5, 4}, []int64{0, -2, 0, 0}})
}

func TestInvalidInput(t *testing.T) {
	for _, ragged := range [][][]int64{{{1, 2}, {3}}, {{1}, {2, 3}}, {{}, {1}}, {{1}, {}}} {
		_, err1 := MinCostAssignment(ragged)
		_, err2 := MaxProfitAssignment(ragged)
		_, err3 := ProvesMinCost(ragged, nil, nil, nil)
		_, err4 := ProvesMaxProfit(ragged, nil, nil, nil)
		for _, err := range []error{err1, err2, err3, err4} {
			if !errors.Is(err, ErrRaggedMatrix) {
				t.Errorf("%v: got %v", ragged, err)
			}
		}
	}
}

func TestTies(t *testing.T) {
	// Equal costs give the diagonal, in every shape.
	for rows := 1; rows <= 5; rows++ {
		for columns := 1; columns <= 5; columns++ {
			diagonal := make([]int, rows)
			for i := range diagonal {
				diagonal[i] = i
				if i >= columns {
					diagonal[i] = -1
				}
			}
			for _, sign := range []int{1, -1} {
				if got := mustSolve(t, equal(rows, columns, 7), sign).ColumnOf; !slices.Equal(got, diagonal) {
					t.Errorf("%d x %d: got %v", rows, columns, got)
				}
			}
		}
	}
	for _, c := range []struct {
		matrix [][]int64
		want   []int
	}{
		{[][]int64{{1, 1, 2}, {2, 1, 1}}, []int{0, 1}},
		{[][]int64{{0, 3, 3}, {0, 9, 9}}, []int{1, 0}}, // of the columns 1 and 2, the lower
		{[][]int64{{0, 1, 9}, {0, 1, 1}}, []int{0, 1}}, // the way changes on a strict drop only
	} {
		if got := mustSolve(t, c.matrix, 1).ColumnOf; !slices.Equal(got, c.want) {
			t.Errorf("%v: got %v, want %v", c.matrix, got, c.want)
		}
	}
}

func TestRandomMatrices(t *testing.T) {
	rng := lcg(20270101)
	for k := 0; k < 4500; k++ {
		rows := 1 + rng.below(5)
		columns := rows
		if k%3 > 0 {
			columns += rng.below(7 - rows)
		}
		if k%3 == 2 {
			rows, columns = columns, rows
		}
		matrix := randomMatrix(&rng, rows, columns)
		for _, sign := range []int{1, -1} {
			a := mustSolve(t, matrix, sign)
			checkResult(t, matrix, a, int64(sign))
			if want := byPermutations(matrix, int64(sign)); a.Total != want {
				t.Fatalf("%v (sign %d): got %d, want %d", matrix, sign, a.Total, want)
			}
		}
	}
	for k := 0; k < 300; k++ {
		matrix := randomMatrix(&rng, 5+rng.below(8), 5+rng.below(8))
		a := mustSolve(t, matrix, 1)
		checkResult(t, matrix, a, 1)
		if want := bySets(matrix); a.Total != want {
			t.Fatalf("%v: got %d, want %d", matrix, a.Total, want)
		}
	}
}

func TestProof(t *testing.T) {
	columns, u, v := []int{1, 0, 2, 3}, []int64{3, 3, 5, 3}, []int64{0, -1, -2, -2}
	for _, c := range []struct {
		what     string
		matrix   [][]int64
		columnOf []int
		u, v     []int64
		sign     int
		want     bool
	}{
		{"the result", example, columns, u, v, 1, true},
		{"7 moved from v to u", example, columns, []int64{10, 10, 12, 10}, []int64{-7, -8, -9, -9}, 1, true},
		{"another assignment", example, []int{1, 2, 0, 3}, u, v, 1, false},
		{"a column twice", example, []int{1, 1, 2, 3}, u, v, 1, false},
		{"a column that does not exist", example, []int{1, 0, 2, 4}, u, v, 1, false},
		{"a negative column", example, []int{1, 0, 2, -2}, u, v, 1, false},
		{"a row left out", example, []int{1, 0, 2, -1}, u, v, 1, false},
		{"too few rows", example, []int{1, 0, 2}, u, v, 1, false},
		{"u too short", example, columns, u[:3], v, 1, false},
		{"v too long", example, columns, u, []int64{0, -1, -2, -2, 0}, 1, false},
		{"a potential too high", example, columns, []int64{3, 3, 5, 4}, v, 1, false},
		{"a potential too low", example, columns, []int64{3, 3, 5, 2}, v, 1, false},
		// The longer side: no potential above 0, and exactly 0 without a partner.
		{"v above 0", [][]int64{{8, 3}}, []int{0}, []int64{3}, []int64{5, 0}, 1, false},
		{"a free column below 0", [][]int64{{8, 3}}, []int{0}, []int64{8}, []int64{0, -5}, 1, false},
		{"one row", [][]int64{{8, 3}}, []int{1}, []int64{3}, []int64{0, 0}, 1, true},
		{"u above 0", [][]int64{{8}, {3}}, []int{0, -1}, []int64{5, 0}, []int64{3}, 1, false},
		{"a free row below 0", [][]int64{{8}, {3}}, []int{0, -1}, []int64{0, -5}, []int64{8}, 1, false},
		{"the largest", [][]int64{{8}, {3}}, []int{0, -1}, []int64{0, 0}, []int64{8}, -1, true},
		{"not the largest", [][]int64{{8}, {3}}, []int{-1, 0}, []int64{5, 0}, []int64{3}, -1, false},
		{"one column for two rows", [][]int64{{1}, {1}}, []int{0, 0}, []int64{0, 0}, []int64{1}, 1, false},
		{"one of the two", [][]int64{{1}, {1}}, []int{-1, 0}, []int64{0, 0}, []int64{1}, 1, true},
		// Sums that leave 64 bits are compared, not wrapped: 2^63 is above -2^63, and -2^64 below 0.
		{"2^63 against -2^63", [][]int64{{math.MinInt64}}, []int{0}, []int64{half}, []int64{half}, 1, false},
		{"-2^64 against 0", [][]int64{{0}}, []int{0}, []int64{math.MinInt64}, []int64{math.MinInt64}, 1, false},
		{"2^63 against -2^63", [][]int64{{math.MinInt64}}, []int{0}, []int64{half}, []int64{half}, -1, false},
		{"-2^64 against 0", [][]int64{{0}}, []int{0}, []int64{math.MinInt64}, []int64{math.MinInt64}, -1, false},
	} {
		if got := provesFor(t, c.matrix, &Assignment{0, c.columnOf, c.u, c.v}, c.sign); got != c.want {
			t.Errorf("%s (sign %d): got %v", c.what, c.sign, got)
		}
	}
}

func cellReads(t *testing.T, matrix [][]int64) int {
	t.Helper()
	c := &counters{}
	if _, _, _, err := solve(matrix, c); err != nil {
		t.Fatal(err)
	}
	return c.cellReads
}

func TestWork(t *testing.T) {
	// Equal costs are a worst case: every new row meets all the taken columns first. The cells read
	// are then a sum of squares, 1 + 4 + ... + n^2, and no matrix reads more.
	for _, n := range []int{1, 2, 5, 10, 20, 40, 80} {
		if got, want := cellReads(t, equal(n, n, 1)), n*(n+1)*(2*n+1)/6; got != want {
			t.Errorf("n = %d: got %d, want %d", n, got, want)
		}
	}
	for _, shape := range [][2]int{{4, 9}, {9, 4}} {
		if got, want := cellReads(t, equal(shape[0], shape[1], 1)), 4*9+3*8+2*7+1*6; got != want {
			t.Errorf("%v: got %d, want %d", shape, got, want)
		}
	}
	rng := lcg(9)
	for k := 0; k < 600; k++ {
		rows, columns := 1+rng.below(9), 1+rng.below(9)
		most := 0
		for s := 0; s < min(rows, columns); s++ {
			most += (rows - s) * (columns - s)
		}
		matrix := randomMatrix(&rng, rows, columns)
		if got := cellReads(t, matrix); got > most {
			t.Fatalf("%v: got %d, at most %d", matrix, got, most)
		}
	}
}

func TestOverflowIsReported(t *testing.T) {
	steep := func(last int64) [][]int64 { return [][]int64{{-half + 1, 0, 0}, {-half, half / 2, 0}, {last, 0, 0}} }
	for _, c := range []struct {
		where  string
		matrix [][]int64
		sign   int
		total  int64
		err    error
	}{
		{"a slack that loses delta, 0 - (-2^63)", [][]int64{{math.MinInt64, 0}}, 1, 0, ErrOverflow},
		{"one less", [][]int64{{math.MinInt64 + 1, 0}}, 1, math.MinInt64 + 1, nil},
		{"the lowest entry alone", [][]int64{{math.MinInt64}}, 1, math.MinInt64, nil},
		{"the highest entry", [][]int64{{math.MaxInt64, math.MaxInt64}}, 1, math.MaxInt64, nil},
		// Column 0 has fallen to -3 * 2^61, and the last row costs 2^63-1 there.
		{"a reduced cost", steep(math.MaxInt64), 1, 0, ErrOverflow},
		{"a reduced cost that fits", steep(half), 1, -half, nil},
		{"the total", [][]int64{{0, -math.MaxInt64}, {-half, 0}}, 1, 0, ErrOverflow},
		{"the largest total", [][]int64{{0, math.MaxInt64}, {half, 0}}, -1, 0, ErrOverflow},
		{"the negated matrix", [][]int64{{math.MinInt64}}, -1, 0, ErrOverflow},
		{"a negated matrix that fits", [][]int64{{math.MinInt64 + 1}}, -1, math.MinInt64 + 1, nil},
	} {
		a, err := solveFor(c.matrix, c.sign)
		if !errors.Is(err, c.err) || (err == nil && a.Total != c.total) {
			t.Errorf("%s: got %v, %v", c.where, a, err)
		}
	}
}

func TestHugeNumbers(t *testing.T) {
	// Small matrices with every entry times a factor: the result is the small one times the factor.
	// While 4C and k * C are below 2^63 nothing is reported; above it the result is exact or
	// ErrOverflow, never a wrong number.
	times := func(a, b int64) *big.Int { return new(big.Int).Mul(big.NewInt(a), big.NewInt(b)) }
	rng := lcg(62)
	exact, reported := 0, 0
	for k := 0; k < 4000; k++ {
		rows, columns, sign := 1+rng.below(6), 1+rng.below(6), 1-2*rng.below(2)
		matrix := randomMatrix(&rng, rows, columns)
		largest := int64(1)
		for _, row := range matrix {
			for _, value := range row {
				largest = max(largest, value, -value)
			}
		}
		factor := math.MaxInt64 / int64(1+rng.below(8)) / largest
		huge := make([][]int64, rows)
		for i, row := range matrix {
			for _, value := range row {
				huge[i] = append(huge[i], value*factor)
			}
		}
		a := mustSolve(t, matrix, sign)
		b, err := solveFor(huge, sign)
		if err != nil {
			within := times(largest*factor, int64(max(4, min(rows, columns)))).Cmp(big.NewInt(math.MaxInt64)) <= 0
			if !errors.Is(err, ErrOverflow) || within {
				t.Fatalf("%v: %v", huge, err)
			}
			reported++
			continue
		}
		exact++
		ok := slices.Equal(a.ColumnOf, b.ColumnOf) && times(a.Total, factor).Cmp(big.NewInt(b.Total)) == 0 && provesFor(t, huge, b, sign)
		for i := range a.U {
			ok = ok && times(a.U[i], factor).Cmp(big.NewInt(b.U[i])) == 0
		}
		for j := range a.V {
			ok = ok && times(a.V[j], factor).Cmp(big.NewInt(b.V[j])) == 0
		}
		if !ok {
			t.Fatalf("%v: got %+v, small %+v, factor %d", huge, *b, *a, factor)
		}
	}
	if exact < 1500 || reported < 300 {
		t.Errorf("%d exact, %d reported", exact, reported)
	}
}

func TestAgreementWithPython(t *testing.T) {
	for i, c := range pythonCases {
		sign := 1
		if c.largest {
			sign = -1
		}
		if got := mustSolve(t, c.matrix, sign); !reflect.DeepEqual(*got, c.result) {
			t.Errorf("case %d: got %+v, want %+v", i, *got, c.result)
		}
	}
}
