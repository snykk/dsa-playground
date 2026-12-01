// Tests for main.go: the worked example node by node, every version against a brute-force copy
// of the array at that time, the exact number of nodes each build and update makes, path copying
// that never writes an existing node, the k-th smallest against a sorted slice, the edge cases,
// the errors, overflow, and 5 snapshots, 12 scripts and 7 k-th arrays pinned to the Python
// outputs.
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

// pinnedOp is one pinned operation: 'u' Update(version, i, x), 'a' Add(version, i, x), 'q'
// Query(version, i, x), 'g' Get(version, i); expected is the new version number or the value.
type pinnedOp struct {
	kind     byte
	version  int
	i        int
	x        int64
	expected int64
}

type pinnedSnapshot struct {
	values      []int64
	ops         []pinnedOp
	left, right []int
	total       []int64
	roots       []int
}

type pinnedScript struct {
	values []int64
	ops    []pinnedOp
	nodes  int
}

// pinnedKthCase is the array, then (left, right, k, the k-th smallest) per query, and the node
// count.
type pinnedKthCase struct {
	arr     []int64
	queries [][4]int64
	nodes   int
}

// Computed by the Python implementation (persistent_segment_tree.py).
var pinnedSnapshots = []pinnedSnapshot{
	{[]int64{1, 3, 5, 7},
		[]pinnedOp{{'u', 0, 2, 10, 1}, {'u', 0, 0, 4, 2}, {'q', 1, 1, 2, 13}, {'q', 2, 1, 2, 8}},
		[]int{0, 0, 0, 1, 0, 0, 4, 3, 0, 8, 3, 0, 11, 12},
		[]int{0, 0, 0, 2, 0, 0, 5, 6, 0, 5, 9, 0, 2, 6},
		[]int64{0, 1, 3, 4, 5, 7, 12, 16, 10, 17, 21, 4, 7, 19},
		[]int{7, 10, 13}},
	{[]int64{0, 5, 0, 0, 2},
		[]pinnedOp{{'u', 0, 4, 0, 1}, {'a', 1, 0, 3, 2}, {'u', 0, 1, 5, 3}, {'q', 2, 0, 4, 8}, {'g', 3, 4, 0, 2}},
		[]int{0, 0, 0, 2, 0, 4, 5, 3, 0, 8, 9, 3, 0, 12, 13, 14, 0, 0, 17, 18},
		[]int{0, 0, 1, 0, 0, 0, 0, 6, 0, 0, 0, 10, 0, 1, 0, 10, 0, 16, 0, 6},
		[]int64{0, 5, 5, 5, 2, 2, 2, 7, 0, 0, 0, 5, 3, 8, 8, 8, 5, 5, 5, 7},
		[]int{7, 11, 15, 19}},
	{[]int64{5},
		[]pinnedOp{{'u', 0, 0, 10, 1}, {'a', 1, 0, -3, 2}, {'g', 2, 0, 0, 7}},
		[]int{0, 0, 0, 0},
		[]int{0, 0, 0, 0},
		[]int64{0, 5, 10, 7},
		[]int{1, 2, 3}},
	{[]int64{},
		[]pinnedOp{},
		[]int{0},
		[]int{0},
		[]int64{0},
		[]int{0}},
	{[]int64{4, -4, 0, 9, -1, 2},
		[]pinnedOp{{'a', 0, 3, -9, 1}, {'u', 1, 5, 7, 2}, {'q', 2, 0, 5, 6}, {'q', 0, 0, 5, 10}},
		[]int{0, 0, 0, 1, 0, 0, 3, 0, 0, 7, 9, 6, 0, 0, 3, 14, 0, 7, 17, 14},
		[]int{0, 0, 0, 2, 0, 4, 5, 0, 0, 8, 0, 10, 0, 12, 13, 10, 0, 16, 0, 18},
		[]int64{0, 4, -4, 0, 9, 9, 9, -1, 2, 1, 1, 10, 0, 0, 0, 1, 7, 6, 6, 6},
		[]int{11, 15, 19}},
}

var pinnedScripts = []pinnedScript{
	{[]int64{0, -20, 4, 0, -6, -14, -8, -3}, []pinnedOp{{'u', 0, 3, 6, 1}, {'q', 1, 5, 5, -14}, {'u', 1, 3, -8, 2}, {'q', 0, 2, 3, 4}, {'q', 1, 4, 6, -28}, {'g', 0, 3, 0, 0}, {'q', 2, 4, 7, -31}}, 22},
	{[]int64{0, 0, 0, 0, 18, 0}, []pinnedOp{{'u', 0, 4, 5, 1}, {'q', 1, 2, 3, 0}, {'u', 0, 0, 14, 2}, {'u', 2, 4, -7, 3}, {'q', 3, 4, 5, -7}, {'q', 0, 2, 4, 18}}, 17},
	{[]int64{15}, []pinnedOp{{'q', 0, 0, 0, 15}, {'q', 0, 0, 0, 15}, {'q', 0, 0, 0, 15}, {'q', 0, 0, 0, 15}, {'g', 0, 0, 0, 15}, {'u', 0, 0, -14, 1}}, 3},
	{[]int64{0}, []pinnedOp{{'a', 0, 0, -11, 1}, {'g', 0, 0, 0, 0}, {'g', 1, 0, 0, -11}, {'q', 1, 0, 0, -11}, {'q', 1, 0, 0, -11}}, 2},
	{[]int64{0, 0}, []pinnedOp{{'q', 0, 1, 1, 0}, {'q', 0, 1, 1, 0}, {'u', 0, 0, -7, 1}}, 3},
	{[]int64{-5, -6, 0}, []pinnedOp{{'a', 0, 0, 17, 1}, {'a', 0, 2, -19, 2}, {'q', 1, 1, 1, -6}, {'q', 1, 2, 2, 0}, {'q', 1, 0, 2, 6}}, 11},
	{[]int64{18, 0, -8, 0, 0, 12, 0, 14, -7}, []pinnedOp{{'u', 0, 0, 10, 1}, {'u', 1, 4, -13, 2}, {'u', 1, 2, -3, 3}}, 32},
	{[]int64{0, 0, 14, 15, 6, -11, 0, 0, 0, 0}, []pinnedOp{{'u', 0, 5, -20, 1}, {'q', 0, 4, 6, -5}, {'g', 0, 7, 0, 0}, {'q', 1, 1, 6, 15}, {'u', 1, 5, -13, 2}, {'q', 0, 3, 3, 15}}, 21},
	{[]int64{0, -5, 7, 11, 0}, []pinnedOp{{'q', 0, 4, 4, 0}, {'a', 0, 1, -8, 1}, {'g', 0, 0, 0, 0}, {'u', 1, 0, -8, 2}, {'u', 2, 1, -13, 3}, {'a', 1, 0, 11, 4}}, 24},
	{[]int64{0, 9, 0, 0, -17}, []pinnedOp{{'u', 0, 3, -7, 1}, {'q', 1, 2, 3, -7}, {'q', 0, 1, 2, 9}, {'a', 1, 3, 0, 2}}, 16},
	{[]int64{-12, 0, 0, 0, 0, -1, 0}, []pinnedOp{{'g', 0, 0, 0, -12}, {'a', 0, 0, 20, 1}, {'u', 0, 1, -18, 2}, {'g', 2, 0, 0, -12}, {'q', 1, 4, 4, 0}, {'q', 0, 4, 5, -1}}, 16},
	{[]int64{0}, []pinnedOp{{'u', 0, 0, 18, 1}, {'u', 0, 0, 1, 2}, {'u', 1, 0, -2, 3}, {'q', 2, 0, 0, 1}, {'a', 1, 0, -1, 4}, {'u', 2, 0, -2, 5}}, 6},
}

var pinnedKth = []pinnedKthCase{
	{[]int64{3, 1, 4, 1, 5, 9, 2, 6}, [][4]int64{{0, 7, 1, 1}, {0, 7, 8, 9}, {2, 6, 3, 4}, {1, 3, 2, 1}}, 33},
	{[]int64{7, 7, 7, 7}, [][4]int64{{0, 2, 1, 7}, {2, 2, 1, 7}}, 5},
	{[]int64{42}, [][4]int64{{0, 0, 1, 42}}, 2},
	{[]int64{-34, 4, -36, 24, 5, -36}, [][4]int64{{1, 2, 1, -36}, {1, 1, 1, 4}, {0, 0, 1, -34}, {0, 4, 5, 24}}, 25},
	{[]int64{-1, 9, 2, 4, -2, 0, -9, 0, 1}, [][4]int64{{3, 5, 3, 4}, {6, 8, 2, 0}, {6, 6, 1, -9}, {8, 8, 1, 1}}, 37},
	{[]int64{-50, 5, -9, -4, -48, 15, -6, -47, 41, 24, 34, 15}, [][4]int64{{8, 9, 1, 24}, {1, 5, 5, 15}, {11, 11, 1, 15}, {0, 2, 3, 5}}, 61},
	{[]int64{-3, 3, -1, 0, -1, -2, -1, 1, 0, 0}, [][4]int64{{4, 5, 2, -1}, {0, 2, 3, 3}, {0, 8, 4, -1}, {9, 9, 1, 0}}, 41},
}

func mustTree(t *testing.T, values []int64) *PersistentSegmentTree {
	t.Helper()
	tree, err := NewPersistentSegmentTree(values)
	if err != nil {
		t.Fatalf("NewPersistentSegmentTree(%v): %v", values, err)
	}
	return tree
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

func sumOf(values []int64, lo, hi int) int64 {
	var s int64
	for i := lo; i <= hi; i++ {
		s += values[i]
	}
	return s
}

// blocksWithNonzero counts the blocks of the perfect tree over size positions that hold a
// nonzero value.
func blocksWithNonzero(values []int64, size int) int {
	padded := make([]int64, size)
	copy(padded, values)
	count := 0
	for width := 1; width <= size; width *= 2 {
		for lo := 0; lo < size; lo += width {
			for _, v := range padded[lo : lo+width] {
				if v != 0 {
					count++
					break
				}
			}
		}
	}
	return count
}

func reachable(tree *PersistentSegmentTree, root int) map[int]bool {
	seen := map[int]bool{}
	stack := []int{root}
	for len(stack) > 0 {
		node := stack[len(stack)-1]
		stack = stack[:len(stack)-1]
		if seen[node] {
			continue
		}
		seen[node] = true
		if node != 0 {
			stack = append(stack, tree.Left[node], tree.Right[node])
		}
	}
	return seen
}

func setOf(nodes ...int) map[int]bool {
	out := map[int]bool{}
	for _, n := range nodes {
		out[n] = true
	}
	return out
}

func TestWorkedExample(t *testing.T) {
	tree := mustTree(t, []int64{1, 3, 5, 7})
	if v := must(tree.Update(0, 2, 10)); v != 1 {
		t.Fatalf("first update made version %d", v)
	}
	if v := must(tree.Update(0, 0, 4)); v != 2 {
		t.Fatalf("second update made version %d", v)
	}
	want := [][]int64{{1, 3, 5, 7}, {1, 3, 10, 7}, {4, 3, 5, 7}}
	sums := []int64{16, 21, 19}
	for v := range want {
		if got := must(tree.Values(v)); !reflect.DeepEqual(got, want[v]) {
			t.Fatalf("version %d = %v, want %v", v, got, want[v])
		}
		if got := must(tree.Query(v, 0, 3)); got != sums[v] {
			t.Fatalf("sum of version %d = %d, want %d", v, got, sums[v])
		}
	}
	if !reflect.DeepEqual(tree.Left, []int{0, 0, 0, 1, 0, 0, 4, 3, 0, 8, 3, 0, 11, 12}) ||
		!reflect.DeepEqual(tree.Right, []int{0, 0, 0, 2, 0, 0, 5, 6, 0, 5, 9, 0, 2, 6}) ||
		!reflect.DeepEqual(tree.Total, []int64{0, 1, 3, 4, 5, 7, 12, 16, 10, 17, 21, 4, 7, 19}) ||
		!reflect.DeepEqual(tree.Roots, []int{7, 10, 13}) {
		t.Fatalf("node slices %v %v %v %v", tree.Left, tree.Right, tree.Total, tree.Roots)
	}
	if tree.Size() != 4 || tree.Height() != 2 || tree.Nodes() != 14 {
		t.Fatalf("size %d, height %d, nodes %d", tree.Size(), tree.Height(), tree.Nodes())
	}
	if !reflect.DeepEqual(reachable(tree, 10), setOf(0, 1, 2, 3, 5, 8, 9, 10)) ||
		!reflect.DeepEqual(reachable(tree, 13), setOf(0, 2, 4, 5, 6, 11, 12, 13)) {
		t.Fatal("versions 1 and 2 do not share the nodes they should")
	}
}

func TestEveryVersionAgainstBruteForce(t *testing.T) {
	rng := rand.New(rand.NewSource(20261128))
	for n := 1; n <= 20; n++ {
		arr := make([]int64, n)
		for i := range arr {
			arr[i] = int64(rng.Intn(41) - 20)
		}
		tree := mustTree(t, arr)
		copies := [][]int64{append([]int64(nil), arr...)}
		build := blocksWithNonzero(arr, tree.Size())
		if tree.Nodes() != 1+build {
			t.Fatalf("n = %d: build made %d nodes, want %d", n, tree.Nodes()-1, build)
		}
		for u := 1; u <= 25; u++ {
			version, index := rng.Intn(len(copies)), rng.Intn(n)
			before := append([]int64(nil), tree.Total...)
			leftBefore := append([]int(nil), tree.Left...)
			next := append([]int64(nil), copies[version]...)
			var made int
			if u%2 == 1 {
				value := int64(rng.Intn(41) - 20)
				made = must(tree.Update(version, index, value))
				next[index] = value
			} else {
				delta := int64(rng.Intn(11) - 5)
				made = must(tree.Add(version, index, delta))
				next[index] += delta
			}
			copies = append(copies, next)
			if made != len(copies)-1 {
				t.Fatalf("update made version %d, want %d", made, len(copies)-1)
			}
			// Exactly Height + 1 new nodes, and no existing node was written.
			if tree.Nodes() != 1+build+u*(tree.Height()+1) {
				t.Fatalf("n = %d, %d updates: %d nodes", n, u, tree.Nodes())
			}
			if !reflect.DeepEqual(tree.Total[:len(before)], before) || !reflect.DeepEqual(tree.Left[:len(leftBefore)], leftBefore) {
				t.Fatal("an update wrote an existing node")
			}
			for v, want := range copies {
				if got := must(tree.Values(v)); !reflect.DeepEqual(got, want) {
					t.Fatalf("version %d = %v, want %v", v, got, want)
				}
				lo := rng.Intn(n)
				hi := lo + rng.Intn(n-lo)
				if got := must(tree.Query(v, lo, hi)); got != sumOf(want, lo, hi) {
					t.Fatalf("Query(%d, %d, %d) = %d, want %d", v, lo, hi, got, sumOf(want, lo, hi))
				}
				i := rng.Intn(n)
				if got := must(tree.Get(v, i)); got != want[i] {
					t.Fatalf("Get(%d, %d) = %d, want %d", v, i, got, want[i])
				}
			}
		}
	}
}

func TestNodeCounts(t *testing.T) {
	for n := 1; n < 70; n++ {
		ones := make([]int64, n)
		for i := range ones {
			ones[i] = 1
		}
		tree := mustTree(t, ones)
		want := 0
		for j := 0; j <= tree.Height(); j++ {
			want += (n + (1 << j) - 1) >> j // ceil(n / 2^j)
		}
		if tree.Nodes()-1 != want {
			t.Fatalf("n = %d: %d build nodes, want %d", n, tree.Nodes()-1, want)
		}
		if n&(n-1) == 0 && tree.Nodes()-1 != 2*n-1 {
			t.Fatalf("n = %d: %d build nodes, want 2n - 1", n, tree.Nodes()-1)
		}
	}
	zeros := mustTree(t, make([]int64, 5))
	if !reflect.DeepEqual(zeros.Roots, []int{0}) || zeros.Nodes() != 1 || must(zeros.Query(0, 0, 4)) != 0 {
		t.Fatal("an all-zero array should make no node")
	}
	sparse := mustTree(t, []int64{0, 5, 0, 0})
	if sparse.Nodes() != 4 || sparse.Left[2] != 0 {
		t.Fatalf("[0, 5, 0, 0]: %d nodes, left %v", sparse.Nodes(), sparse.Left)
	}
	must(sparse.Update(0, 1, 0))
	must(sparse.Update(0, 1, 5))
	if sparse.Nodes() != 4+2*(sparse.Height()+1) {
		t.Fatalf("writing 0 or the same value made %d nodes", sparse.Nodes()-4)
	}
	if !reflect.DeepEqual(must(sparse.Values(1)), []int64{0, 0, 0, 0}) || !reflect.DeepEqual(must(sparse.Values(2)), []int64{0, 5, 0, 0}) {
		t.Fatal("versions 1 and 2 of [0, 5, 0, 0]")
	}
}

func sortedSlice(arr []int64, lo, hi int) []int64 {
	s := append([]int64(nil), arr[lo:hi+1]...)
	sort.Slice(s, func(i, j int) bool { return s[i] < s[j] })
	return s
}

func TestKthSmallest(t *testing.T) {
	example := NewRangeKthSmallest([]int64{3, 1, 4, 1, 5, 9, 2, 6})
	if !reflect.DeepEqual(example.Values, []int64{1, 2, 3, 4, 5, 6, 9}) {
		t.Fatalf("values %v", example.Values)
	}
	for _, q := range [][4]int{{0, 7, 1, 1}, {0, 7, 2, 1}, {0, 7, 8, 9}, {2, 6, 3, 4}, {1, 3, 2, 1}} {
		if got := must(example.KthSmallest(q[0], q[1], q[2])); got != int64(q[3]) {
			t.Fatalf("KthSmallest(%d, %d, %d) = %d, want %d", q[0], q[1], q[2], got, q[3])
		}
	}
	rng := rand.New(rand.NewSource(1))
	// Every query of small arrays with many duplicates.
	for n := 1; n <= 12; n++ {
		arr := make([]int64, n)
		for i := range arr {
			arr[i] = int64(rng.Intn(9) - 4)
		}
		kth := NewRangeKthSmallest(arr)
		for lo := 0; lo < n; lo++ {
			for hi := lo; hi < n; hi++ {
				want := sortedSlice(arr, lo, hi)
				for k := 1; k <= hi-lo+1; k++ {
					if got := must(kth.KthSmallest(lo, hi, k)); got != want[k-1] {
						t.Fatalf("%v: KthSmallest(%d, %d, %d) = %d, want %d", arr, lo, hi, k, got, want[k-1])
					}
				}
			}
		}
	}
	// Random arrays with duplicates, and the node count of the build.
	for trial := 0; trial < 40; trial++ {
		n := 1 + rng.Intn(200)
		spread := []int{1, 3, 10, 1000}[rng.Intn(4)]
		arr := make([]int64, n)
		for i := range arr {
			arr[i] = int64(rng.Intn(2*spread+1) - spread)
		}
		kth := NewRangeKthSmallest(arr)
		h := kth.Tree.Height()
		if kth.Tree.Nodes() != 1+n*(h+1) || kth.Tree.Roots[0] != 0 || kth.Tree.Versions() != n+1 || kth.Tree.Size() < len(kth.Values) {
			t.Fatalf("n = %d: %d nodes, height %d", n, kth.Tree.Nodes(), h)
		}
		for q := 0; q < 60; q++ {
			lo := rng.Intn(n)
			hi := lo + rng.Intn(n-lo)
			k := 1 + rng.Intn(hi-lo+1)
			if got, want := must(kth.KthSmallest(lo, hi, k)), sortedSlice(arr, lo, hi)[k-1]; got != want {
				t.Fatalf("KthSmallest(%d, %d, %d) = %d, want %d", lo, hi, k, got, want)
			}
		}
	}
	equal := NewRangeKthSmallest([]int64{7, 7, 7, 7, 7, 7, 7, 7, 7})
	if equal.Tree.Size() != 1 || equal.Tree.Height() != 0 || equal.Tree.Nodes() != 10 {
		t.Fatalf("nine sevens: size %d, height %d, nodes %d", equal.Tree.Size(), equal.Tree.Height(), equal.Tree.Nodes())
	}
	extremes := NewRangeKthSmallest([]int64{math.MaxInt64, math.MinInt64, 0})
	if must(extremes.KthSmallest(0, 2, 1)) != math.MinInt64 || must(extremes.KthSmallest(0, 2, 3)) != math.MaxInt64 {
		t.Fatal("the extremes of int64")
	}
}

func TestEdgeCases(t *testing.T) {
	empty := mustTree(t, nil)
	if empty.Len() != 0 || empty.Size() != 1 || empty.Height() != 0 || !reflect.DeepEqual(empty.Roots, []int{0}) || empty.Nodes() != 1 {
		t.Fatal("the empty tree")
	}
	if values := must(empty.Values(0)); len(values) != 0 {
		t.Fatalf("empty Values = %v", values)
	}
	_, err := empty.Query(0, 0, 0)
	expectErr(t, err, ErrIndex, "index 0 out of range for size 0")
	_, err = empty.Update(0, 0, 1)
	expectErr(t, err, ErrIndex, "index 0 out of range for size 0")

	one := mustTree(t, []int64{5})
	if one.Nodes() != 2 || !reflect.DeepEqual(one.Roots, []int{1}) {
		t.Fatal("one element: one node")
	}
	if must(one.Update(0, 0, 10)) != 1 || must(one.Add(1, 0, -3)) != 2 {
		t.Fatal("one element: versions")
	}
	if must(one.Get(0, 0)) != 5 || must(one.Get(1, 0)) != 10 || must(one.Get(2, 0)) != 7 || one.Nodes() != 4 {
		t.Fatal("one element: values")
	}

	single := NewRangeKthSmallest([]int64{42})
	if must(single.KthSmallest(0, 0, 1)) != 42 {
		t.Fatal("single element")
	}
	_, err = single.KthSmallest(0, 0, 2)
	expectErr(t, err, ErrRank, "k = 2: a[0..0] has 1 values")
	none := NewRangeKthSmallest(nil)
	if len(none.Values) != 0 || none.Tree.Nodes() != 1 {
		t.Fatal("empty array")
	}
	_, err = none.KthSmallest(0, 0, 1)
	expectErr(t, err, ErrIndex, "index 0 out of range for size 0")
}

func TestErrors(t *testing.T) {
	tree := mustTree(t, []int64{1, 2, 3})
	must(tree.Update(0, 1, 5))
	for _, version := range []int{-1, 2, 99} {
		part := "does not exist (versions 0..1)"
		_, err := tree.Query(version, 0, 2)
		expectErr(t, err, ErrVersion, part)
		_, err = tree.Get(version, 0)
		expectErr(t, err, ErrVersion, part)
		_, err = tree.Update(version, 0, 1)
		expectErr(t, err, ErrVersion, part)
		_, err = tree.Add(version, 0, 1)
		expectErr(t, err, ErrVersion, part)
		_, err = tree.Values(version)
		expectErr(t, err, ErrVersion, part)
	}
	for _, index := range []int{-1, 3, 10} {
		_, err := tree.Get(0, index)
		expectErr(t, err, ErrIndex, "out of range for size 3")
		_, err = tree.Update(0, index, 1)
		expectErr(t, err, ErrIndex, "out of range for size 3")
		_, err = tree.Query(0, index, 2)
		expectErr(t, err, ErrIndex, "out of range for size 3")
	}
	_, err := tree.Query(0, 2, 1)
	expectErr(t, err, ErrIndex, "left 2 is greater than right 1")
	if tree.Versions() != 2 || tree.Nodes() != 1+6+3 {
		t.Fatalf("failed calls changed the tree: %d versions, %d nodes", tree.Versions(), tree.Nodes())
	}

	kth := NewRangeKthSmallest([]int64{5, 2, 8, 2})
	for _, k := range []int{0, -1, 4, 100} {
		_, err := kth.KthSmallest(1, 3, k)
		expectErr(t, err, ErrRank, "a[1..3] has 3 values")
	}
	_, err = kth.KthSmallest(-1, 2, 1)
	expectErr(t, err, ErrIndex, "index -1 out of range for size 4")
	_, err = kth.KthSmallest(0, 4, 1)
	expectErr(t, err, ErrIndex, "index 4 out of range for size 4")
	_, err = kth.KthSmallest(3, 2, 1)
	expectErr(t, err, ErrIndex, "left 3 is greater than right 2")
}

func TestOverflow(t *testing.T) {
	const big = int64(1) << 62
	// Building: two blocks of 2^62 make 2^63, one above math.MaxInt64.
	_, err := NewPersistentSegmentTree([]int64{big, big})
	expectErr(t, err, ErrOverflow, "does not fit in int64")
	// Every block fits, but positions 1..2 add up to 2^63.
	tree := mustTree(t, []int64{-big, big, big, -big})
	if must(tree.Query(0, 0, 3)) != 0 || must(tree.Query(0, 1, 1)) != big {
		t.Fatal("sums that fit")
	}
	_, err = tree.Query(0, 1, 2)
	expectErr(t, err, ErrOverflow, "does not fit in int64")
	// An update whose path overflows leaves the tree as it was.
	nodes := tree.Nodes()
	total := append([]int64(nil), tree.Total...)
	_, err = tree.Update(0, 0, big)
	expectErr(t, err, ErrOverflow, "does not fit in int64")
	if tree.Nodes() != nodes || tree.Versions() != 1 || !reflect.DeepEqual(tree.Total, total) {
		t.Fatal("a failed update changed the tree")
	}
	_, err = tree.Add(0, 1, big)
	expectErr(t, err, ErrOverflow, "does not fit in int64")
	if tree.Nodes() != nodes || tree.Versions() != 1 {
		t.Fatal("a failed add changed the tree")
	}
	// The extremes fit when every sum does.
	edges := mustTree(t, []int64{math.MaxInt64, math.MinInt64})
	if must(edges.Query(0, 0, 1)) != -1 || must(edges.Get(0, 0)) != math.MaxInt64 || must(edges.Get(0, 1)) != math.MinInt64 {
		t.Fatal("the extremes of int64")
	}
	if must(edges.Update(0, 1, -math.MaxInt64)) != 1 || must(edges.Query(1, 0, 1)) != 0 {
		t.Fatal("assigning -MaxInt64")
	}
	_, err = edges.Add(0, 0, 1)
	expectErr(t, err, ErrOverflow, "does not fit in int64")
}

func runOps(t *testing.T, tree *PersistentSegmentTree, ops []pinnedOp) {
	t.Helper()
	for _, op := range ops {
		var got int64
		switch op.kind {
		case 'u':
			got = int64(must(tree.Update(op.version, op.i, op.x)))
		case 'a':
			got = int64(must(tree.Add(op.version, op.i, op.x)))
		case 'q':
			got = must(tree.Query(op.version, op.i, int(op.x)))
		default:
			got = must(tree.Get(op.version, op.i))
		}
		if got != op.expected {
			t.Fatalf("%c(%d, %d, %d) = %d, want %d", op.kind, op.version, op.i, op.x, got, op.expected)
		}
	}
}

func TestAgreementWithPython(t *testing.T) {
	for _, s := range pinnedSnapshots {
		tree := mustTree(t, s.values)
		runOps(t, tree, s.ops)
		if !reflect.DeepEqual(tree.Left, s.left) || !reflect.DeepEqual(tree.Right, s.right) ||
			!reflect.DeepEqual(tree.Total, s.total) || !reflect.DeepEqual(tree.Roots, s.roots) {
			t.Fatalf("%v: node slices differ from Python", s.values)
		}
	}
	for _, s := range pinnedScripts {
		tree := mustTree(t, s.values)
		runOps(t, tree, s.ops)
		if tree.Nodes() != s.nodes {
			t.Fatalf("%v: %d nodes, Python made %d", s.values, tree.Nodes(), s.nodes)
		}
	}
	for _, c := range pinnedKth {
		kth := NewRangeKthSmallest(c.arr)
		if kth.Tree.Nodes() != c.nodes {
			t.Fatalf("%v: %d nodes, Python made %d", c.arr, kth.Tree.Nodes(), c.nodes)
		}
		for _, q := range c.queries {
			if got := must(kth.KthSmallest(int(q[0]), int(q[1]), int(q[2]))); got != q[3] {
				t.Fatalf("%v: KthSmallest(%d, %d, %d) = %d, want %d", c.arr, q[0], q[1], q[2], got, q[3])
			}
		}
	}
}
