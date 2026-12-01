// Tests for main.go: the worked example level by level, ceil(log2 sigma) levels, the stable
// partition, every query against a brute force on seeded arrays with duplicates, the edge cases,
// the errors, the 64-bit extremes, and 7 level layouts and 6 query scripts pinned to the Python
// outputs. The pinned k-th answers are also those of the Persistent Segment Tree's
// RangeKthSmallest: a Go test cannot import another module's package main, so the generator
// checked the two Python implementations against each other instead.
package main

import (
	"errors"
	"math"
	"math/rand"
	"reflect"
	"sort"
	"strings"
	"testing"
)

// pinnedLevel is one level layout: the values, the number of levels and each level's bits.
type pinnedLevel struct {
	values []int64
	height int
	bits   []string
}

// pinnedQuery is one pinned query: 'k' KthSmallest(left, right, x), 'r' Rank(x, right), 'e'
// CountEqual(left, right, x), 'c' CountRange(left, right, x, y), 'a' Access(left).
type pinnedQuery struct {
	kind     byte
	left     int
	right    int
	x        int64
	y        int64
	expected int64
}

type pinnedCase struct {
	values  []int64
	queries []pinnedQuery
}

// Computed by the Python implementation (wavelet_tree.py); every k-th answer also equals
// RangeKthSmallest of the Python persistent segment tree.
var pinnedLevels = []pinnedLevel{
	{[]int64{3, 1, 4, 1, 5, 9, 2, 6}, 3, []string{"00001101", "10100010", "00101010"}},
	{[]int64{7, 7, 7, 7}, 0, []string{}},
	{[]int64{42}, 0, []string{}},
	{[]int64{}, 0, []string{}},
	{[]int64{5, -5, 5, 5, -5}, 1, []string{"10110"}},
	{[]int64{40, 10, 70, 30, 10, 80, 50, 20, 60, 70, 30, 40}, 3, []string{"001001101100", "101001111001", "001100101010"}},
	{[]int64{-9, 1000000, -9, 0, 3, 0, 1000000, 3, -9}, 2, []string{"010010110", "001101010"}},
}

var pinnedCases = []pinnedCase{
	{[]int64{3, 1, 4, 1, 5, 9, 2, 6},
		[]pinnedQuery{{'k', 2, 6, 3, 0, 4}, {'r', 0, 4, 1, 0, 2}, {'e', 0, 7, 1, 0, 2}, {'c', 1, 6, 2, 5, 3}, {'c', 0, 7, 7, 8, 0}, {'c', 0, 7, 5, 2, 0}, {'a', 5, 5, 0, 0, 9}}},
	{[]int64{43, -38, 49, 49, 49, -38, -38, 43, 43, -38, 49, 43, -38},
		[]pinnedQuery{{'k', 2, 11, 1, 0, -38}, {'k', 6, 10, 4, 0, 43}, {'r', 0, 13, 43, 0, 4}, {'e', 0, 11, 43, 0, 4}, {'c', 5, 12, -37, -29, 0}, {'c', 0, 9, 45, 45, 0}, {'a', 2, 2, 0, 0, 49}}},
	{[]int64{11, 26, 11, -16, 41, 41, 41, 26, -4, -16, 11, -4, 26},
		[]pinnedQuery{{'k', 4, 10, 6, 0, 41}, {'k', 2, 9, 3, 0, -4}, {'r', 0, 13, 26, 0, 3}, {'e', 5, 6, -16, 0, 0}, {'c', 6, 6, 25, 56, 1}, {'c', 3, 6, 9, 19, 0}, {'a', 2, 2, 0, 0, 11}}},
	{[]int64{-27, -32, -32, -47, -47, -2, -2, -32, -27},
		[]pinnedQuery{{'k', 3, 6, 2, 0, -47}, {'k', 0, 6, 7, 0, -2}, {'r', 0, 3, -32, 0, 2}, {'e', 4, 7, -27, 0, 0}, {'c', 0, 8, -33, -5, 5}, {'c', 0, 6, -29, -21, 1}, {'a', 0, 0, 0, 0, -27}}},
	{[]int64{-43, -43, -41, -21, -43, -43, -40, -43, -21, -41, -40},
		[]pinnedQuery{{'k', 4, 10, 7, 0, -21}, {'k', 4, 5, 2, 0, -43}, {'r', 0, 6, -41, 0, 1}, {'e', 4, 9, -43, 0, 3}, {'c', 3, 5, -41, -31, 0}, {'c', 1, 6, -40, -29, 1}, {'a', 3, 3, 0, 0, -21}}},
	{[]int64{-22, -29, -22, -22, -29, 34, -22, -22, 34, -22, 34, 34, -9, -45},
		[]pinnedQuery{{'k', 6, 13, 3, 0, -22}, {'k', 2, 9, 4, 0, -22}, {'r', 0, 9, -29, 0, 2}, {'e', 5, 7, 34, 0, 1}, {'c', 0, 13, -21, 4, 1}, {'c', 1, 11, -27, 7, 5}, {'a', 2, 2, 0, 0, -22}}},
}

// must returns value, and panics (failing the test) on an unexpected error.
func must[T any](value T, err error) T {
	if err != nil {
		panic(err)
	}
	return value
}

// expectErr checks that err wraps target and its message contains part.
func expectErr(t *testing.T, err, target error, part string) {
	t.Helper()
	if !errors.Is(err, target) {
		t.Fatalf("error %v does not wrap %v", err, target)
	}
	if !strings.Contains(err.Error(), part) {
		t.Fatalf("message %q lacks %q", err.Error(), part)
	}
}

func bitString(row []uint8) string {
	var b strings.Builder
	for _, bit := range row {
		b.WriteByte('0' + bit)
	}
	return b.String()
}

func bruteCount(values []int64, left, right int, lo, hi int64) int {
	count := 0
	for _, v := range values[left : right+1] {
		if lo <= v && v <= hi {
			count++
		}
	}
	return count
}

func bruteEqual(values []int64, x int64) int {
	count := 0
	for _, v := range values {
		if v == x {
			count++
		}
	}
	return count
}

func sortedCopy(values []int64) []int64 {
	out := append([]int64(nil), values...)
	sort.Slice(out, func(i, j int) bool { return out[i] < out[j] })
	return out
}

func TestWorkedExample(t *testing.T) {
	tree := NewWaveletTree([]int64{3, 1, 4, 1, 5, 9, 2, 6})
	if !reflect.DeepEqual(tree.Alphabet, []int64{1, 2, 3, 4, 5, 6, 9}) || tree.Len() != 8 || tree.Sigma() != 7 || tree.Height() != 3 {
		t.Fatalf("alphabet %v, n %d, sigma %d, height %d", tree.Alphabet, tree.Len(), tree.Sigma(), tree.Height())
	}
	wantBits := []string{"00001101", "10100010", "00101010"}
	wantZeros := [][]int{{0, 1, 2, 3, 4, 4, 4, 5, 5}, {0, 0, 1, 1, 2, 3, 4, 4, 5}, {0, 1, 2, 2, 3, 3, 4, 4, 5}}
	for d := range wantBits {
		if bitString(tree.Bits[d]) != wantBits[d] || !reflect.DeepEqual(tree.Zeros[d], wantZeros[d]) {
			t.Fatalf("level %d: bits %s, zeros %v", d, bitString(tree.Bits[d]), tree.Zeros[d])
		}
	}
	if got := tree.Values(); !reflect.DeepEqual(got, []int64{3, 1, 4, 1, 5, 9, 2, 6}) {
		t.Fatalf("Values() = %v", got)
	}
	sorted := []int64{1, 1, 2, 3, 4, 5, 6, 9}
	for k := 1; k <= 8; k++ {
		if got := must(tree.KthSmallest(0, 7, k)); got != sorted[k-1] {
			t.Fatalf("KthSmallest(0, 7, %d) = %d", k, got)
		}
	}
	checks := []struct {
		got, want int64
	}{
		{must(tree.KthSmallest(2, 6, 3)), 4},
		{int64(must(tree.Rank(1, 4))), 2},
		{int64(must(tree.Rank(1, 1))), 0},
		{int64(must(tree.Rank(9, 8))), 1},
		{int64(must(tree.CountEqual(0, 7, 1))), 2},
		{int64(must(tree.CountEqual(2, 7, 1))), 1},
		{int64(must(tree.CountRange(1, 6, 2, 5))), 3},
		{int64(must(tree.CountRange(0, 7, 7, 8))), 0},
		{int64(must(tree.CountRange(0, 7, 5, 2))), 0},
		{must(tree.Access(5)), 9},
	}
	for i, c := range checks {
		if c.got != c.want {
			t.Fatalf("check %d: got %d, want %d", i, c.got, c.want)
		}
	}
}

func TestLevels(t *testing.T) {
	if NewWaveletTree(nil).Height() != 0 {
		t.Fatal("an empty array has levels")
	}
	for sigma := 1; sigma < 300; sigma++ {
		values := make([]int64, 0, 2*sigma)
		for rep := 0; rep < 2; rep++ {
			for v := 0; v < sigma; v++ {
				values = append(values, int64(v))
			}
		}
		tree := NewWaveletTree(values)
		want := int(math.Ceil(math.Log2(float64(sigma))))
		if tree.Height() != want || len(tree.Bits) != want || len(tree.Zeros) != want {
			t.Fatalf("sigma %d: height %d, want %d", sigma, tree.Height(), want)
		}
	}
	// Level d is the array stably sorted by the top d bits of the codes.
	rng := rand.New(rand.NewSource(20261128))
	for trial := 0; trial < 150; trial++ {
		n := 1 + rng.Intn(40)
		values := make([]int64, n)
		for i := range values {
			values[i] = int64(rng.Intn(13)-6) * []int64{1, 10}[rng.Intn(2)]
		}
		tree := NewWaveletTree(values)
		codes := make([]int, n)
		for i, v := range values {
			codes[i] = sort.Search(len(tree.Alphabet), func(c int) bool { return tree.Alphabet[c] >= v })
		}
		h := tree.Height()
		for d := 0; d < h; d++ {
			order := make([]int, n)
			for i := range order {
				order[i] = i
			}
			sort.SliceStable(order, func(a, b int) bool { return codes[order[a]]>>(h-d) < codes[order[b]]>>(h-d) })
			if len(tree.Zeros[d]) != n+1 || tree.Zeros[d][0] != 0 {
				t.Fatalf("level %d: %d counts", d, len(tree.Zeros[d]))
			}
			zeros := 0
			for i, p := range order {
				bit := (codes[p] >> (h - 1 - d)) & 1
				zeros += 1 - bit
				if int(tree.Bits[d][i]) != bit || tree.Zeros[d][i+1] != zeros {
					t.Fatalf("%v level %d position %d: bit %d, zeros %d", values, d, i, tree.Bits[d][i], tree.Zeros[d][i+1])
				}
			}
		}
	}
}

func TestAgainstBruteForce(t *testing.T) {
	rng := rand.New(rand.NewSource(1))
	// Every query of small arrays with many duplicates.
	for n := 1; n <= 10; n++ {
		values := make([]int64, n)
		for i := range values {
			values[i] = int64(rng.Intn(7) - 3)
		}
		tree := NewWaveletTree(values)
		if !reflect.DeepEqual(tree.Values(), values) {
			t.Fatalf("Values() = %v, want %v", tree.Values(), values)
		}
		for end := 0; end <= n; end++ {
			for v := int64(-4); v <= 4; v++ {
				if got := must(tree.Rank(v, end)); got != bruteEqual(values[:end], v) {
					t.Fatalf("%v: Rank(%d, %d) = %d", values, v, end, got)
				}
			}
		}
		for left := 0; left < n; left++ {
			for right := left; right < n; right++ {
				sorted := sortedCopy(values[left : right+1])
				for k := 1; k <= right-left+1; k++ {
					if got := must(tree.KthSmallest(left, right, k)); got != sorted[k-1] {
						t.Fatalf("%v: KthSmallest(%d, %d, %d) = %d", values, left, right, k, got)
					}
				}
				for v := int64(-4); v <= 4; v++ {
					if got := must(tree.CountEqual(left, right, v)); got != bruteEqual(values[left:right+1], v) {
						t.Fatalf("%v: CountEqual(%d, %d, %d) = %d", values, left, right, v, got)
					}
					for hi := int64(-4); hi <= 4; hi++ {
						if got := must(tree.CountRange(left, right, v, hi)); got != bruteCount(values, left, right, v, hi) {
							t.Fatalf("%v: CountRange(%d, %d, %d, %d) = %d", values, left, right, v, hi, got)
						}
					}
				}
			}
		}
	}
	// Random arrays with duplicates.
	for trial := 0; trial < 60; trial++ {
		n := 1 + rng.Intn(300)
		spread := []int64{1, 3, 10, 1000, 1000000000}[rng.Intn(5)]
		values := make([]int64, n)
		for i := range values {
			values[i] = rng.Int63n(2*spread+1) - spread
		}
		tree := NewWaveletTree(values)
		if !reflect.DeepEqual(tree.Values(), values) {
			t.Fatal("Values() differs from the array")
		}
		for q := 0; q < 60; q++ {
			left := rng.Intn(n)
			right := left + rng.Intn(n-left)
			k := 1 + rng.Intn(right-left+1)
			if got := must(tree.KthSmallest(left, right, k)); got != sortedCopy(values[left : right+1])[k-1] {
				t.Fatalf("KthSmallest(%d, %d, %d) = %d", left, right, k, got)
			}
			v := values[rng.Intn(n)]
			if rng.Intn(5) == 0 {
				v = rng.Int63n(2*spread+1) - spread
			}
			if got := must(tree.CountEqual(left, right, v)); got != bruteEqual(values[left:right+1], v) {
				t.Fatalf("CountEqual(%d, %d, %d) = %d", left, right, v, got)
			}
			end := rng.Intn(n + 1)
			if got := must(tree.Rank(v, end)); got != bruteEqual(values[:end], v) {
				t.Fatalf("Rank(%d, %d) = %d", v, end, got)
			}
			lo := values[rng.Intn(n)] + int64(rng.Intn(3)-1)
			hi := values[rng.Intn(n)] + int64(rng.Intn(3)-1)
			if lo > hi {
				lo, hi = hi, lo
			}
			if got := must(tree.CountRange(left, right, lo, hi)); got != bruteCount(values, left, right, lo, hi) {
				t.Fatalf("CountRange(%d, %d, %d, %d) = %d", left, right, lo, hi, got)
			}
		}
	}
}

func TestEdgeCases(t *testing.T) {
	empty := NewWaveletTree([]int64{})
	if empty.Len() != 0 || empty.Sigma() != 0 || empty.Height() != 0 || len(empty.Bits) != 0 || len(empty.Values()) != 0 || must(empty.Rank(5, 0)) != 0 {
		t.Fatal("empty tree")
	}
	_, err := empty.Rank(5, 1)
	expectErr(t, err, ErrIndex, "end 1 out of range 0..0")
	_, err = empty.Access(0)
	expectErr(t, err, ErrIndex, "index 0 out of range for size 0")
	_, err = empty.KthSmallest(0, 0, 1)
	expectErr(t, err, ErrIndex, "index 0 out of range for size 0")
	_, err = empty.CountEqual(0, 0, 5)
	expectErr(t, err, ErrIndex, "index 0 out of range for size 0")
	_, err = empty.CountRange(0, 0, 0, 9)
	expectErr(t, err, ErrIndex, "index 0 out of range for size 0")

	one := NewWaveletTree([]int64{42})
	if one.Sigma() != 1 || one.Height() != 0 || must(one.Access(0)) != 42 || must(one.KthSmallest(0, 0, 1)) != 42 {
		t.Fatal("one value")
	}
	if must(one.Rank(42, 0)) != 0 || must(one.Rank(42, 1)) != 1 || must(one.Rank(41, 1)) != 0 || must(one.CountEqual(0, 0, 42)) != 1 {
		t.Fatal("one value: ranks")
	}
	for _, c := range [][3]int64{{42, 42, 1}, {0, 100, 1}, {43, 50, 0}, {0, 41, 0}, {50, 0, 0}} {
		if got := must(one.CountRange(0, 0, c[0], c[1])); int64(got) != c[2] {
			t.Fatalf("one value: CountRange(0, 0, %d, %d) = %d", c[0], c[1], got)
		}
	}
	_, err = one.KthSmallest(0, 0, 2)
	expectErr(t, err, ErrRank, "k = 2: a[0..0] has 1 values")

	equal := NewWaveletTree([]int64{7, 7, 7, 7, 7, 7, 7, 7, 7})
	if equal.Sigma() != 1 || equal.Height() != 0 || len(equal.Zeros) != 0 {
		t.Fatal("all equal: levels")
	}
	for k := 1; k <= 5; k++ {
		if must(equal.KthSmallest(2, 6, k)) != 7 {
			t.Fatal("all equal: k-th")
		}
	}
	if must(equal.Rank(7, 4)) != 4 || must(equal.CountEqual(3, 8, 7)) != 6 || must(equal.CountRange(0, 8, 7, 7)) != 9 || must(equal.CountRange(0, 8, 8, 9)) != 0 {
		t.Fatal("all equal: counts")
	}

	two := NewWaveletTree([]int64{5, -5, 5, 5, -5})
	if two.Height() != 1 || bitString(two.Bits[0]) != "10110" || !reflect.DeepEqual(two.Zeros[0], []int{0, 0, 1, 1, 1, 2}) {
		t.Fatal("two values: one level")
	}
	for k, want := range []int64{-5, -5, 5, 5, 5} {
		if must(two.KthSmallest(0, 4, k+1)) != want {
			t.Fatal("two values: k-th")
		}
	}

	// Empty value ranges: between two values, below the minimum, above the maximum, and lo > hi.
	tens := NewWaveletTree([]int64{10, 20, 30, 20, 10})
	for _, r := range [][2]int64{{11, 19}, {-5, 9}, {31, 99}, {25, 15}, {20, 19}, {30, 10}} {
		if got := must(tens.CountRange(0, 4, r[0], r[1])); got != 0 {
			t.Fatalf("CountRange(0, 4, %d, %d) = %d", r[0], r[1], got)
		}
	}
	if must(tens.CountRange(0, 4, 20, 20)) != 2 || must(tens.CountRange(0, 4, 10, 30)) != 5 {
		t.Fatal("non-empty value ranges")
	}
}

func TestErrors(t *testing.T) {
	tree := NewWaveletTree([]int64{5, 2, 8, 2})
	for _, k := range []int{0, -1, 4, 100} {
		_, err := tree.KthSmallest(1, 3, k)
		expectErr(t, err, ErrRank, "a[1..3] has 3 values")
	}
	_, err := tree.KthSmallest(2, 6, 6)
	expectErr(t, err, ErrIndex, "index 6 out of range for size 4")
	for _, index := range []int{-1, 4, 10} {
		_, err := tree.Access(index)
		expectErr(t, err, ErrIndex, "out of range for size 4")
	}
	for _, r := range [][2]int{{-1, 2}, {0, 4}, {4, 4}} {
		_, err := tree.KthSmallest(r[0], r[1], 1)
		expectErr(t, err, ErrIndex, "out of range for size 4")
		_, err = tree.CountRange(r[0], r[1], 0, 9)
		expectErr(t, err, ErrIndex, "out of range for size 4")
		_, err = tree.CountEqual(r[0], r[1], 2)
		expectErr(t, err, ErrIndex, "out of range for size 4")
	}
	_, err = tree.KthSmallest(3, 2, 1)
	expectErr(t, err, ErrIndex, "left 3 is greater than right 2")
	_, err = tree.CountRange(3, 2, 0, 9)
	expectErr(t, err, ErrIndex, "left 3 is greater than right 2")
	_, err = tree.CountEqual(3, 2, 2)
	expectErr(t, err, ErrIndex, "left 3 is greater than right 2")
	// An index error comes before a bad k and before an empty value range.
	_, err = tree.KthSmallest(3, 2, 0)
	expectErr(t, err, ErrIndex, "left 3 is greater than right 2")
	_, err = tree.CountRange(3, 2, 9, 0)
	expectErr(t, err, ErrIndex, "left 3 is greater than right 2")
	_, err = tree.Rank(2, -1)
	expectErr(t, err, ErrIndex, "end -1 out of range 0..4")
	_, err = tree.Rank(2, 5)
	expectErr(t, err, ErrIndex, "end 5 out of range 0..4")
	_, err = tree.KthSmallest(1, 3, 4)
	if err == nil || err.Error() != "k = 4: a[1..3] has 3 values: k out of range" {
		t.Fatalf("message %v", err)
	}
}

func TestExtremes(t *testing.T) {
	// The values are only compared, so the 64-bit extremes are ordinary values and lo..hi may span them.
	tree := NewWaveletTree([]int64{math.MaxInt64, math.MinInt64, 0, math.MaxInt64, -1})
	if must(tree.KthSmallest(0, 4, 1)) != math.MinInt64 || must(tree.KthSmallest(0, 4, 5)) != math.MaxInt64 {
		t.Fatal("extremes: k-th")
	}
	if must(tree.CountRange(0, 4, math.MinInt64, math.MaxInt64)) != 5 || must(tree.CountRange(0, 4, math.MaxInt64, math.MaxInt64)) != 2 {
		t.Fatal("extremes: full range")
	}
	if must(tree.CountRange(0, 4, math.MaxInt64, math.MinInt64)) != 0 || must(tree.CountRange(1, 3, math.MinInt64+1, math.MaxInt64-1)) != 1 {
		t.Fatal("extremes: inner ranges")
	}
	if must(tree.Rank(math.MaxInt64, 5)) != 2 || must(tree.CountEqual(0, 4, math.MinInt64)) != 1 || must(tree.Access(3)) != math.MaxInt64 {
		t.Fatal("extremes: ranks")
	}
}

func TestAgreementWithPython(t *testing.T) {
	for _, p := range pinnedLevels {
		tree := NewWaveletTree(p.values)
		if tree.Height() != p.height || len(tree.Bits) != len(p.bits) {
			t.Fatalf("%v: height %d, want %d", p.values, tree.Height(), p.height)
		}
		for d, want := range p.bits {
			if got := bitString(tree.Bits[d]); got != want {
				t.Fatalf("%v level %d: bits %s, want %s", p.values, d, got, want)
			}
		}
		if len(p.values) > 0 && !reflect.DeepEqual(tree.Values(), p.values) {
			t.Fatalf("%v: Values() = %v", p.values, tree.Values())
		}
	}
	for _, c := range pinnedCases {
		tree := NewWaveletTree(c.values)
		for _, q := range c.queries {
			var got int64
			switch q.kind {
			case 'k':
				got = must(tree.KthSmallest(q.left, q.right, int(q.x)))
			case 'r':
				got = int64(must(tree.Rank(q.x, q.right)))
			case 'e':
				got = int64(must(tree.CountEqual(q.left, q.right, q.x)))
			case 'c':
				got = int64(must(tree.CountRange(q.left, q.right, q.x, q.y)))
			default:
				got = must(tree.Access(q.left))
			}
			if got != q.expected {
				t.Fatalf("%v: %c %d %d %d %d = %d, want %d", c.values, q.kind, q.left, q.right, q.x, q.y, got, q.expected)
			}
		}
	}
}
