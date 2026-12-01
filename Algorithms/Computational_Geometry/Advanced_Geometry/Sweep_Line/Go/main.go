// Sweep Line
//
// A vertical line moves from left to right and stops only at events, kept sorted by x; the
// status is what the line crosses, in a structure ordered along it. Two applications, exact
// with integer coordinates.
//
// ShamosHoey decides whether any two of n closed segments intersect (touching counts, as in
// Line Intersection) and returns the first pair it finds. Events: the left end of a segment
// inserts it, the right end removes it; sorted by x, inserts before removals, then y, then
// index. The status is a treap ordered by the height at the sweep line, compared at the larger
// of the two left x coordinates by the sign of a cross product (a vertical segment's height is
// its lower end; equal heights put the lower index first). Its priorities come from the same
// fixed 64-bit generator as the Python version's, so both build the same tree and make the
// same comparisons. An insert tests the new segment against its neighbour below, then above; a
// removal tests the two neighbours it leaves next to each other. At most 3n pair tests,
// O(n log n) expected time. Reporting every intersection (Bentley-Ottmann) is not here.
//
// RectangleUnionSweep returns the area of the union of axis-parallel rectangles: events at the
// left and right edges, and a segment tree over the compressed y coordinates that keeps the
// length covered at the line. O(n log n).
//
// The bound: every coordinate must satisfy |x|, |y| <= 10^9 (an error wrapping
// ErrCoordinateRange otherwise). Then a cross product multiplies differences of at most
// 2 * 10^9: each product is at most 4 * 10^18 and their difference at most 8 * 10^18 <
// 2^63 - 1, so an int64 holds it. An area is at most (2 * 10^9)^2 = 4 * 10^18, and the running
// sum of the slabs only grows to it, so it fits too.
package main

import (
	"cmp"
	"errors"
	"fmt"
	"slices"
	"sort"
)

// Point is a point with integer coordinates.
type Point struct {
	X, Y int64
}

// Segment is the closed segment from A to B.
type Segment struct {
	A, B Point
}

// Rectangle is the axis-parallel rectangle X1 <= x <= X2, Y1 <= y <= Y2.
type Rectangle struct {
	X1, Y1, X2, Y2 int64
}

// SweepResult is what ShamosHoey found: whether two segments intersect, the first pair it
// found (I < J), and how many events, pair tests and status comparisons it took.
type SweepResult struct {
	Found       bool
	I, J        int
	Events      int
	Checks      int
	Comparisons int
}

// UnionResult is the union area, the number of events (two per rectangle) and the segment
// tree nodes the updates visited.
type UnionResult struct {
	Area   int64
	Events int
	Visits int
}

// MaxCoordinate is the largest coordinate the sweep functions accept, in absolute value.
const MaxCoordinate = 1_000_000_000

var (
	// ErrCoordinateRange: a segment or a rectangle has a coordinate beyond MaxCoordinate.
	ErrCoordinateRange = errors.New("coordinate outside -10^9..10^9")
	// ErrInvalidRectangle: a rectangle has X1 > X2 or Y1 > Y2.
	ErrInvalidRectangle = errors.New("x1 > x2 or y1 > y2")
)

// CrossProduct of vectors OA and OB: positive if B is left of the line from O to A, negative if
// right, 0 if collinear. Exact for coordinates within the bound.
func CrossProduct(o, a, b Point) int64 {
	return (a.X-o.X)*(b.Y-o.Y) - (a.Y-o.Y)*(b.X-o.X)
}

func sign(v int64) int {
	switch {
	case v > 0:
		return 1
	case v < 0:
		return -1
	}
	return 0
}

// withinBox reports whether p lies in the bounding box of a and b.
func withinBox(a, b, p Point) bool {
	return min(a.X, b.X) <= p.X && p.X <= max(a.X, b.X) && min(a.Y, b.Y) <= p.Y && p.Y <= max(a.Y, b.Y)
}

// SegmentsIntersect reports whether the closed segments share at least one point: a crossing,
// an end on the other segment, a collinear overlap, a segment of length 0 on the other. Line
// Intersection's test; exact for coordinates within the bound.
func SegmentsIntersect(s, t Segment) bool {
	p1, p2, p3, p4 := s.A, s.B, t.A, t.B
	o1 := CrossProduct(p1, p2, p3)
	o2 := CrossProduct(p1, p2, p4)
	o3 := CrossProduct(p3, p4, p1)
	o4 := CrossProduct(p3, p4, p2)
	if sign(o1)*sign(o2) < 0 && sign(o3)*sign(o4) < 0 {
		return true
	}
	return (o1 == 0 && withinBox(p1, p2, p3)) || (o2 == 0 && withinBox(p1, p2, p4)) ||
		(o3 == 0 && withinBox(p3, p4, p1)) || (o4 == 0 && withinBox(p3, p4, p2))
}

func inRange(v int64) bool {
	return -MaxCoordinate <= v && v <= MaxCoordinate
}

// less is the (x, y) order of points.
func less(p, q Point) bool {
	return p.X < q.X || (p.X == q.X && p.Y < q.Y)
}

// oriented is the segment from its smaller end to its larger end in (x, y) order.
func oriented(s Segment) Segment {
	if less(s.B, s.A) {
		return Segment{s.B, s.A}
	}
	return s
}

const (
	insertEvent = 0 // at the same x an insert sorts first
	removeEvent = 1
)

type event struct {
	x     int64
	kind  int
	y     int64
	index int
}

// sweepEvents lists every event, sorted by x, inserts before removals, then y, then index.
func sweepEvents(segs []Segment) []event {
	events := make([]event, 0, 2*len(segs))
	for i, s := range segs {
		events = append(events, event{s.A.X, insertEvent, s.A.Y, i}, event{s.B.X, removeEvent, s.B.Y, i})
	}
	slices.SortFunc(events, func(p, q event) int {
		return cmp.Or(cmp.Compare(p.x, q.x), cmp.Compare(p.kind, q.kind), cmp.Compare(p.y, q.y), cmp.Compare(p.index, q.index))
	})
	return events
}

// heightSign is the sign of p.Y minus the height of s at x = p.X (p.X within the x range of
// s). A vertical segment's height is its lower end; otherwise the cross product is positive
// exactly when p is above the line, because s runs left to right.
func heightSign(s Segment, p Point) int {
	if s.A.X == s.B.X {
		return sign(p.Y - s.A.Y)
	}
	return sign(CrossProduct(s.A, s.B, p))
}

// compareSegments is the status order of two oriented segments: -1 if i is below j, 1 if
// above, 0 only for i == j. Compared at the larger of the two left x coordinates, where both
// exist; equal heights (a shared point) put the lower index first.
func compareSegments(segs []Segment, i, j int) int {
	s, t := segs[i], segs[j]
	var c int
	if s.A.X >= t.A.X {
		c = heightSign(t, s.A)
	} else {
		c = -heightSign(s, t.A)
	}
	if c != 0 {
		return c
	}
	return cmp.Compare(i, j)
}

type treapNode struct {
	seg         int
	priority    uint64
	left, right *treapNode
}

// treapSeed starts the priority generator; the Python version uses the same number.
const treapSeed = 20261128

// statusTreap is the status: segment indices in a treap ordered by compareSegments. Priorities
// come from state = state * 6364136223846793005 + 1442695040888963407 (mod 2^64), shifted right
// by 33: the generator and the split and merge steps are the Python version's, so the trees
// and the comparison counts are the same.
type statusTreap struct {
	segs        []Segment
	root        *treapNode
	state       uint64
	size        int
	comparisons int
}

func newStatusTreap(segs []Segment) *statusTreap {
	return &statusTreap{segs: segs, state: treapSeed}
}

func (t *statusTreap) nextPriority() uint64 {
	t.state = t.state*6364136223846793005 + 1442695040888963407
	return t.state >> 33
}

// split returns (the nodes before seg, the nodes from seg on), one comparison per level.
func (t *statusTreap) split(node *treapNode, seg int) (*treapNode, *treapNode) {
	if node == nil {
		return nil, nil
	}
	t.comparisons++
	if compareSegments(t.segs, node.seg, seg) < 0 {
		low, high := t.split(node.right, seg)
		node.right = low
		return node, high
	}
	low, high := t.split(node.left, seg)
	node.left = high
	return low, node
}

// merge joins two treaps, every node of low before every node of high. No comparisons.
func (t *statusTreap) merge(low, high *treapNode) *treapNode {
	if low == nil {
		return high
	}
	if high == nil {
		return low
	}
	if low.priority > high.priority {
		low.right = t.merge(low.right, high)
		return low
	}
	high.left = t.merge(low, high.left)
	return high
}

func lastOf(node *treapNode) int {
	if node == nil {
		return -1
	}
	for node.right != nil {
		node = node.right
	}
	return node.seg
}

func firstOf(node *treapNode) int {
	if node == nil {
		return -1
	}
	for node.left != nil {
		node = node.left
	}
	return node.seg
}

func dropFirst(node *treapNode) *treapNode {
	if node.left == nil {
		return node.right
	}
	node.left = dropFirst(node.left)
	return node
}

// insert adds seg and returns its neighbours (below, above), -1 where there is none.
func (t *statusTreap) insert(seg int) (int, int) {
	low, high := t.split(t.root, seg)
	below, above := lastOf(low), firstOf(high)
	t.root = t.merge(t.merge(low, &treapNode{seg: seg, priority: t.nextPriority()}), high)
	t.size++
	return below, above
}

// remove deletes seg, which must be present, and returns its former neighbours (below, above).
func (t *statusTreap) remove(seg int) (int, int) {
	low, high := t.split(t.root, seg)
	high = dropFirst(high) // the first node from seg on is seg itself
	below, above := lastOf(low), firstOf(high)
	t.root = t.merge(low, high)
	t.size--
	return below, above
}

// inOrder lists the segments from bottom to top.
func (t *statusTreap) inOrder() []int {
	var out []int
	var walk func(*treapNode)
	walk = func(n *treapNode) {
		if n == nil {
			return
		}
		walk(n.left)
		out = append(out, n.seg)
		walk(n.right)
	}
	walk(t.root)
	return out
}

func checkSegments(segments []Segment) error {
	for i, s := range segments {
		if !inRange(s.A.X) || !inRange(s.A.Y) || !inRange(s.B.X) || !inRange(s.B.Y) {
			return fmt.Errorf("segment %d ((%d, %d), (%d, %d)): %w", i, s.A.X, s.A.Y, s.B.X, s.B.Y, ErrCoordinateRange)
		}
	}
	return nil
}

// ShamosHoey returns the first intersecting pair the sweep finds (Found false if none) and
// the work counts. An error wraps ErrCoordinateRange for a coordinate beyond the bound.
// O(n log n) expected.
func ShamosHoey(segments []Segment) (SweepResult, error) {
	if err := checkSegments(segments); err != nil {
		return SweepResult{}, err
	}
	segs := make([]Segment, len(segments))
	for i, s := range segments {
		segs[i] = oriented(s)
	}
	status := newStatusTreap(segs)
	var r SweepResult
	found := func(i, j int) SweepResult {
		r.Found, r.I, r.J, r.Comparisons = true, min(i, j), max(i, j), status.comparisons
		return r
	}
	for _, e := range sweepEvents(segs) {
		r.Events++
		i := e.index
		if e.kind == insertEvent {
			below, above := status.insert(i)
			for _, other := range []int{below, above} {
				if other < 0 {
					continue
				}
				r.Checks++
				if SegmentsIntersect(segs[other], segs[i]) {
					return found(other, i), nil
				}
			}
		} else {
			below, above := status.remove(i)
			if below >= 0 && above >= 0 {
				r.Checks++
				if SegmentsIntersect(segs[below], segs[above]) {
					return found(below, above), nil
				}
			}
		}
	}
	r.Comparisons = status.comparisons
	return r, nil
}

// FindIntersectingPair returns the pair ShamosHoey finds, i < j, with found false if no two
// segments intersect.
func FindIntersectingPair(segments []Segment) (i, j int, found bool, err error) {
	r, err := ShamosHoey(segments)
	return r.I, r.J, r.Found, err
}

// AnySegmentsIntersect reports whether at least two of the closed segments share a point.
func AnySegmentsIntersect(segments []Segment) (bool, error) {
	r, err := ShamosHoey(segments)
	return r.Found, err
}

// coverTree is a segment tree over the elementary intervals [ys[k], ys[k+1]): count[v] open
// rectangles cover all of node v's range (added there), covered[v] is the length of the range
// covered at least once. An interval is removed at exactly the nodes it was added to, so
// nothing is pushed down.
type coverTree struct {
	ys      []int64
	m       int
	count   []int
	covered []int64
	visits  int
}

func newCoverTree(ys []int64) *coverTree {
	m := max(len(ys)-1, 0)
	size := 4 * max(m, 1)
	return &coverTree{ys: ys, m: m, count: make([]int, size), covered: make([]int64, size)}
}

func (t *coverTree) coveredLength() int64 {
	if t.m == 0 {
		return 0
	}
	return t.covered[1]
}

// add adds delta (+1 open, -1 close) to the cover count of [y1, y2); both are in ys.
func (t *coverTree) add(y1, y2 int64, delta int) {
	lo := sort.Search(len(t.ys), func(k int) bool { return t.ys[k] >= y1 })
	hi := sort.Search(len(t.ys), func(k int) bool { return t.ys[k] >= y2 })
	if lo < hi {
		t.update(1, 0, t.m, lo, hi, delta)
	}
}

func (t *coverTree) update(node, lo, hi, left, right, delta int) {
	t.visits++
	if right <= lo || hi <= left {
		return
	}
	if left <= lo && hi <= right {
		t.count[node] += delta
	} else {
		mid := (lo + hi) / 2
		t.update(2*node, lo, mid, left, right, delta)
		t.update(2*node+1, mid, hi, left, right, delta)
	}
	switch {
	case t.count[node] > 0:
		t.covered[node] = t.ys[hi] - t.ys[lo]
	case hi-lo == 1:
		t.covered[node] = 0
	default:
		t.covered[node] = t.covered[2*node] + t.covered[2*node+1]
	}
}

const (
	openEdge  = 0 // at the same x an open sorts first
	closeEdge = 1
)

// RectangleUnionSweep returns the area of the union of the rectangles, the number of events
// and the tree visits. An error wraps ErrCoordinateRange for a coordinate beyond the bound or
// ErrInvalidRectangle for X1 > X2 or Y1 > Y2. A rectangle of width or height 0 adds nothing.
// O(n log n).
func RectangleUnionSweep(rectangles []Rectangle) (UnionResult, error) {
	ys := make([]int64, 0, 2*len(rectangles))
	for i, r := range rectangles {
		if !inRange(r.X1) || !inRange(r.Y1) || !inRange(r.X2) || !inRange(r.Y2) {
			return UnionResult{}, fmt.Errorf("rectangle %d (%d, %d, %d, %d): %w", i, r.X1, r.Y1, r.X2, r.Y2, ErrCoordinateRange)
		}
		if r.X1 > r.X2 || r.Y1 > r.Y2 {
			return UnionResult{}, fmt.Errorf("rectangle %d (%d, %d, %d, %d): %w", i, r.X1, r.Y1, r.X2, r.Y2, ErrInvalidRectangle)
		}
		ys = append(ys, r.Y1, r.Y2)
	}
	slices.Sort(ys)
	ys = slices.Compact(ys)
	type edge struct {
		x     int64
		kind  int
		index int
	}
	events := make([]edge, 0, 2*len(rectangles))
	for i, r := range rectangles {
		events = append(events, edge{r.X1, openEdge, i}, edge{r.X2, closeEdge, i})
	}
	slices.SortFunc(events, func(p, q edge) int {
		return cmp.Or(cmp.Compare(p.x, q.x), cmp.Compare(p.kind, q.kind), cmp.Compare(p.index, q.index))
	})
	tree := newCoverTree(ys)
	var area int64
	var prevX int64
	if len(events) > 0 {
		prevX = events[0].x
	}
	for _, e := range events {
		area += tree.coveredLength() * (e.x - prevX) // at most 2 * 10^9 * 2 * 10^9
		r := rectangles[e.index]
		delta := 1
		if e.kind == closeEdge {
			delta = -1
		}
		tree.add(r.Y1, r.Y2, delta)
		prevX = e.x
	}
	return UnionResult{Area: area, Events: len(events), Visits: tree.visits}, nil
}

// RectangleUnionArea returns the area covered by at least one rectangle. O(n log n).
func RectangleUnionArea(rectangles []Rectangle) (int64, error) {
	r, err := RectangleUnionSweep(rectangles)
	return r.Area, err
}

func main() {
	segments := []Segment{{Point{0, 0}, Point{8, 4}}, {Point{0, 3}, Point{3, 2}}, {Point{1, 6}, Point{8, 1}}}
	r, _ := ShamosHoey(segments)
	fmt.Printf("Three segments: pair (%d, %d), %d events, %d pair tests, %d comparisons\n", r.I, r.J, r.Events, r.Checks, r.Comparisons)
	apart := []Segment{{Point{0, 0}, Point{4, 0}}, {Point{0, 1}, Point{4, 2}}, {Point{1, 3}, Point{3, 3}}}
	meets, _ := AnySegmentsIntersect(apart)
	fmt.Println("Three segments apart, any intersection:", meets)
	touching := []Segment{{Point{0, 0}, Point{2, 0}}, {Point{2, 0}, Point{3, 1}}}
	meets, _ = AnySegmentsIntersect(touching)
	fmt.Println("Touching at (2, 0), any intersection:", meets)

	rectangles := []Rectangle{{0, 0, 4, 3}, {2, 1, 6, 4}, {1, 2, 3, 5}}
	u, _ := RectangleUnionSweep(rectangles)
	fmt.Printf("Three rectangles: union area %d, %d events, %d tree visits\n", u.Area, u.Events, u.Visits)
	area, _ := RectangleUnionArea([]Rectangle{{0, 0, 4, 4}, {1, 1, 2, 2}, {4, 0, 6, 4}})
	fmt.Println("Nested and touching:", area)
	if _, err := RectangleUnionArea([]Rectangle{{0, 0, MaxCoordinate + 1, 1}}); err != nil {
		fmt.Println("Past the bound:", err)
	}
}
