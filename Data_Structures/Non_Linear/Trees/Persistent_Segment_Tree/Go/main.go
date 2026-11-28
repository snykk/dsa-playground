// Persistent Segment Tree
//
// A segment tree that keeps every version. An update never changes a node: it copies the nodes
// on the path from the root to the changed leaf, one per level, and links each copy to the child
// of the old node that is off the path. The new root describes the new array, the old root still
// describes the old one, and the two versions share every node the update did not copy.
//
// Node layout (the same in Python, C++ and Go, so the node numbers can be compared):
//
//   - three parallel slices: Left[i] and Right[i] are the children of node i, and Total[i] is
//     the sum of the positions under it;
//   - node 0 is the shared empty node: Left[0] = Right[0] = 0 and Total[0] = 0. Its children
//     are itself, so it stands for a block of zeros of any length, and a block that holds only
//     zeros never gets a node of its own;
//   - Roots[v] is the root node of version v. Version 0 is the array the tree was built from,
//     and each update appends one version.
//
// The tree covers the positions 0..size-1, where size is the smallest power of two >= n (1 for
// an empty array), so every update creates exactly height + 1 nodes, height = log2(size). Nodes
// are numbered in the order they are made: children before their parent.
//
// RangeKthSmallest is the classic use: one version per prefix over the compressed values, and
// the k-th smallest of a[l..r] by walking versions r + 1 and l at once.
//
// Errors wrap one of four sentinels: ErrVersion (a version outside 0..versions-1), ErrIndex (an
// index outside 0..n-1, or left > right), ErrRank (k outside 1..r-l+1) and ErrOverflow (a node
// total or a query sum that does not fit in an int64; Python returns the exact number). An
// update that fails leaves the tree as it was.
package main

import (
	"errors"
	"fmt"
	"math"
	"sort"
)

// ErrVersion is wrapped when a version number does not exist.
var ErrVersion = errors.New("no such version")

// ErrIndex is wrapped when an index is outside 0..n-1 or left > right.
var ErrIndex = errors.New("index out of range")

// ErrRank is wrapped when k is outside 1..right-left+1.
var ErrRank = errors.New("k out of range")

// ErrOverflow is wrapped when a sum does not fit in an int64.
var ErrOverflow = errors.New("sum does not fit in int64")

// PersistentSegmentTree holds range sums over positions 0..n-1 with every version kept.
// Read Left, Right, Total and Roots; do not write them.
type PersistentSegmentTree struct {
	Left, Right []int
	Total       []int64
	Roots       []int
	n           int
	size        int
	height      int
}

// checkedAdd returns a + b, or an error wrapping ErrOverflow when it does not fit in an int64.
func checkedAdd(a, b int64) (int64, error) {
	if (b > 0 && a > math.MaxInt64-b) || (b < 0 && a < math.MinInt64-b) {
		return 0, fmt.Errorf("%d + %d: %w", a, b, ErrOverflow)
	}
	return a + b, nil
}

// NewPersistentSegmentTree builds version 0 from values. O(n): one node per block that holds a
// nonzero value. It fails only with ErrOverflow.
func NewPersistentSegmentTree(values []int64) (*PersistentSegmentTree, error) {
	t := &PersistentSegmentTree{Left: []int{0}, Right: []int{0}, Total: []int64{0}, n: len(values), size: 1}
	for t.size < t.n {
		t.size *= 2
		t.height++
	}
	root, err := t.build(values, 0, t.size-1)
	if err != nil {
		return nil, err
	}
	t.Roots = []int{root}
	return t, nil
}

// newNode appends one node and returns its number. Every node is made here.
func (t *PersistentSegmentTree) newNode(left, right int, total int64) int {
	t.Left = append(t.Left, left)
	t.Right = append(t.Right, right)
	t.Total = append(t.Total, total)
	return len(t.Total) - 1
}

// build returns the node for positions lo..hi of values, children first; 0 when they are all zero.
func (t *PersistentSegmentTree) build(values []int64, lo, hi int) (int, error) {
	if lo >= t.n {
		return 0, nil // padding: zeros, which node 0 already stands for
	}
	if lo == hi {
		if values[lo] == 0 {
			return 0, nil
		}
		return t.newNode(0, 0, values[lo]), nil
	}
	mid := lo + (hi-lo)/2
	left, err := t.build(values, lo, mid)
	if err != nil {
		return 0, err
	}
	right, err := t.build(values, mid+1, hi)
	if err != nil {
		return 0, err
	}
	if left == 0 && right == 0 {
		return 0, nil
	}
	total, err := checkedAdd(t.Total[left], t.Total[right])
	if err != nil {
		return 0, err
	}
	return t.newNode(left, right, total), nil
}

// copyPath is path copying: a copy of node in which position index holds value; one new node
// per level, each keeping the old child that is off the path.
func (t *PersistentSegmentTree) copyPath(node, lo, hi, index int, value int64) (int, error) {
	if lo == hi {
		return t.newNode(0, 0, value), nil
	}
	mid := lo + (hi-lo)/2
	if index <= mid {
		child, err := t.copyPath(t.Left[node], lo, mid, index, value)
		if err != nil {
			return 0, err
		}
		kept := t.Right[node]
		total, err := checkedAdd(t.Total[child], t.Total[kept])
		if err != nil {
			return 0, err
		}
		return t.newNode(child, kept, total), nil
	}
	child, err := t.copyPath(t.Right[node], mid+1, hi, index, value)
	if err != nil {
		return 0, err
	}
	kept := t.Left[node]
	total, err := checkedAdd(t.Total[kept], t.Total[child])
	if err != nil {
		return 0, err
	}
	return t.newNode(kept, child, total), nil
}

// rangeSum returns the sum of positions left..right under node, which covers lo..hi.
func (t *PersistentSegmentTree) rangeSum(node, lo, hi, left, right int) (int64, error) {
	if node == 0 || right < lo || hi < left {
		return 0, nil // all zeros, or outside the range
	}
	if left <= lo && hi <= right {
		return t.Total[node], nil
	}
	mid := lo + (hi-lo)/2
	a, err := t.rangeSum(t.Left[node], lo, mid, left, right)
	if err != nil {
		return 0, err
	}
	b, err := t.rangeSum(t.Right[node], mid+1, hi, left, right)
	if err != nil {
		return 0, err
	}
	return checkedAdd(a, b)
}

// collect appends the values of positions lo..hi (only those below n) under node to out.
func (t *PersistentSegmentTree) collect(node, lo, hi int, out []int64) []int64 {
	if lo >= t.n {
		return out
	}
	if lo == hi {
		return append(out, t.Total[node])
	}
	mid := lo + (hi-lo)/2
	out = t.collect(t.Left[node], lo, mid, out)
	return t.collect(t.Right[node], mid+1, hi, out)
}

func (t *PersistentSegmentTree) checkVersion(version int) error {
	if version < 0 || version >= len(t.Roots) {
		return fmt.Errorf("version %d does not exist (versions 0..%d): %w", version, len(t.Roots)-1, ErrVersion)
	}
	return nil
}

func (t *PersistentSegmentTree) checkIndex(index int) error {
	if index < 0 || index >= t.n {
		return fmt.Errorf("index %d out of range for size %d: %w", index, t.n, ErrIndex)
	}
	return nil
}

// Len is n, the number of positions.
func (t *PersistentSegmentTree) Len() int { return t.n }

// Size is the smallest power of two >= n (1 for n = 0).
func (t *PersistentSegmentTree) Size() int { return t.size }

// Height is log2(Size): every update makes Height + 1 nodes.
func (t *PersistentSegmentTree) Height() int { return t.height }

// Versions is the number of versions.
func (t *PersistentSegmentTree) Versions() int { return len(t.Roots) }

// Nodes is the number of nodes, node 0 included: 1 + (build nodes) + (Height + 1) per update.
func (t *PersistentSegmentTree) Nodes() int { return len(t.Total) }

// Update makes a new version: version with values[index] = value, and returns its number.
// O(log n). It creates exactly Height + 1 nodes, even when value is the old value or 0.
func (t *PersistentSegmentTree) Update(version, index int, value int64) (int, error) {
	if err := t.checkVersion(version); err != nil {
		return 0, err
	}
	if err := t.checkIndex(index); err != nil {
		return 0, err
	}
	mark := len(t.Total)
	root, err := t.copyPath(t.Roots[version], 0, t.size-1, index, value)
	if err != nil {
		// Drop the nodes this update made, so the tree is as it was.
		t.Left, t.Right, t.Total = t.Left[:mark], t.Right[:mark], t.Total[:mark]
		return 0, err
	}
	t.Roots = append(t.Roots, root)
	return len(t.Roots) - 1, nil
}

// Add makes a new version: version with values[index] += delta, and returns its number. O(log n).
func (t *PersistentSegmentTree) Add(version, index int, delta int64) (int, error) {
	old, err := t.Get(version, index)
	if err != nil {
		return 0, err
	}
	value, err := checkedAdd(old, delta)
	if err != nil {
		return 0, err
	}
	return t.Update(version, index, value)
}

// Query returns the sum of positions left..right (inclusive) of version. O(log n).
func (t *PersistentSegmentTree) Query(version, left, right int) (int64, error) {
	if err := t.checkVersion(version); err != nil {
		return 0, err
	}
	if err := t.checkIndex(left); err != nil {
		return 0, err
	}
	if err := t.checkIndex(right); err != nil {
		return 0, err
	}
	if left > right {
		return 0, fmt.Errorf("left %d is greater than right %d: %w", left, right, ErrIndex)
	}
	return t.rangeSum(t.Roots[version], 0, t.size-1, left, right)
}

// Get returns values[index] of version: one walk from the root to the leaf. O(log n).
func (t *PersistentSegmentTree) Get(version, index int) (int64, error) {
	if err := t.checkVersion(version); err != nil {
		return 0, err
	}
	if err := t.checkIndex(index); err != nil {
		return 0, err
	}
	node, lo, hi := t.Roots[version], 0, t.size-1
	for lo < hi {
		mid := lo + (hi-lo)/2
		if index <= mid {
			node, hi = t.Left[node], mid
		} else {
			node, lo = t.Right[node], mid+1
		}
	}
	return t.Total[node], nil
}

// Values returns the whole array of version. O(n).
func (t *PersistentSegmentTree) Values(version int) ([]int64, error) {
	if err := t.checkVersion(version); err != nil {
		return nil, err
	}
	return t.collect(t.Roots[version], 0, t.size-1, make([]int64, 0, t.n)), nil
}

// kthRank walks two versions at once and returns the position where the k-th unit of newer
// minus older lies. At each level the left child of newer minus the left child of older counts
// the units in the left half; if k fits there go left, otherwise skip them and go right.
func kthRank(t *PersistentSegmentTree, newer, older, k int) int {
	lo, hi := 0, t.size-1
	for lo < hi {
		mid := lo + (hi-lo)/2
		count := int(t.Total[t.Left[newer]] - t.Total[t.Left[older]])
		if k <= count {
			newer, older, hi = t.Left[newer], t.Left[older], mid
		} else {
			k -= count
			newer, older, lo = t.Right[newer], t.Right[older], mid+1
		}
	}
	return lo
}

// RangeKthSmallest answers the k-th smallest value of any a[left..right] online, in O(log n)
// per query: version i of Tree, over the ranks of the sorted distinct Values, counts a[0..i-1].
type RangeKthSmallest struct {
	Values []int64 // the sorted distinct values: rank r stands for Values[r]
	Tree   *PersistentSegmentTree
	n      int
}

// NewRangeKthSmallest builds one version per prefix: n * (Height + 1) nodes.
func NewRangeKthSmallest(arr []int64) *RangeKthSmallest {
	values := append([]int64(nil), arr...)
	sort.Slice(values, func(i, j int) bool { return values[i] < values[j] })
	distinct := values[:0]
	for i, v := range values {
		if i == 0 || v != values[i-1] {
			distinct = append(distinct, v)
		}
	}
	// Counts are at most n, so neither the build nor an Add can overflow or fail.
	tree, _ := NewPersistentSegmentTree(make([]int64, len(distinct)))
	for i, x := range arr {
		rank := sort.Search(len(distinct), func(r int) bool { return distinct[r] >= x })
		if _, err := tree.Add(i, rank, 1); err != nil {
			panic(err)
		}
	}
	return &RangeKthSmallest{Values: distinct, Tree: tree, n: len(arr)}
}

// Len is the length of the array.
func (r *RangeKthSmallest) Len() int { return r.n }

// KthSmallest returns the k-th smallest (k = 1 is the minimum) of a[left..right], duplicates
// counted.
func (r *RangeKthSmallest) KthSmallest(left, right, k int) (int64, error) {
	for _, index := range []int{left, right} {
		if index < 0 || index >= r.n {
			return 0, fmt.Errorf("index %d out of range for size %d: %w", index, r.n, ErrIndex)
		}
	}
	if left > right {
		return 0, fmt.Errorf("left %d is greater than right %d: %w", left, right, ErrIndex)
	}
	if k < 1 || k > right-left+1 {
		return 0, fmt.Errorf("k = %d: a[%d..%d] has %d values: %w", k, left, right, right-left+1, ErrRank)
	}
	rank := kthRank(r.Tree, r.Tree.Roots[right+1], r.Tree.Roots[left], k)
	return r.Values[rank], nil
}

func main() {
	tree, _ := NewPersistentSegmentTree([]int64{1, 3, 5, 7})
	v1, _ := tree.Update(0, 2, 10)
	v2, _ := tree.Update(0, 0, 4)
	for _, v := range []int{0, v1, v2} {
		values, _ := tree.Values(v)
		sum, _ := tree.Query(v, 0, 3)
		fmt.Printf("version %d: %v, sum %d\n", v, values, sum)
	}
	fmt.Printf("nodes: %d = 1 + 7 + 2 * (height + 1) with height %d\n", tree.Nodes(), tree.Height())
	fmt.Println("left: ", tree.Left)
	fmt.Println("right:", tree.Right)
	fmt.Println("total:", tree.Total)
	fmt.Println("roots:", tree.Roots)

	kth := NewRangeKthSmallest([]int64{3, 1, 4, 1, 5, 9, 2, 6})
	third, _ := kth.KthSmallest(2, 6, 3)
	fmt.Println("compressed values:", kth.Values)
	fmt.Printf("KthSmallest(2, 6, 3) = %d (a[2..6] sorted: [1 2 4 5 9])\n", third)
	fmt.Printf("nodes: %d = 1 + 8 * (height + 1) with height %d\n", kth.Tree.Nodes(), kth.Tree.Height())
	if _, err := kth.KthSmallest(2, 6, 6); err != nil {
		fmt.Println("KthSmallest(2, 6, 6):", err)
	}
}
