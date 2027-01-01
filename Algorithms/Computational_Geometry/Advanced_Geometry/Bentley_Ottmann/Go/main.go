// Bentley-Ottmann
//
// Every intersection point of n closed segments in O((n + k) log n) time for k points, with
// exact rational coordinates. It extends Shamos-Hoey in the Sweep Line topic: a vertical line
// moves from left to right and stops at events, and the status lists the segments it crosses
// from bottom to top. Only neighbours in the status are tested; where two of them meet, to the
// right of the line, becomes an event of its own.
//
// The events are points, by x, then by y, each handled once with all the segments that start
// there, end there or pass through (de Berg et al., Computational Geometry, chapter 2): take
// the segments through the point out of the status, report the point if at least two segments
// contain it, put back those that continue in their order just right of the point (by
// direction, a vertical one last, segments on one line by index), and test the new neighbours.
//
// Touching counts. A collinear overlap is reported by the two ends of the shared part; a
// segment of length 0 is a point; equal segments overlap in the whole segment.
//
// The queue is a binary heap of points, with a map from each waiting point to the segments that
// start there, so a point that is already waiting is not added again. The status is the treap of
// the Python version, with the same priorities, so both make the same comparisons.
//
// The bound: |x|, |y| <= B = 10^6 (an error wrapping ErrCoordinateRange otherwise). A crossing
// is the point (x / w, y / w) with 0 < w <= 8 B^2 = 8 * 10^12, the largest cross product of two
// differences of at most 2 B, and it lies on a segment, so |x|, |y| <= B w <= 8 * 10^18 < 2^63:
// an int64 holds each. Comparing two points multiplies a numerator by a denominator, at most
// 64 B^5 = 6.4 * 10^31, and comparing a point with a segment adds three products of at most
// 32 B^4 = 3.2 * 10^25: the 128-bit int128 below, on math/bits, holds both (up to 1.7 * 10^38).
package main

import (
	"container/heap"
	"errors"
	"fmt"
	"math/bits"
	"slices"
)

// Point is a point with integer coordinates.
type Point struct {
	X, Y int64
}

// Segment is a closed segment from A to B.
type Segment struct {
	A, B Point
}

// Fraction is a reduced fraction: Den > 0 and no common factor.
type Fraction struct {
	Num, Den int64
}

func (f Fraction) String() string {
	if f.Den == 1 {
		return fmt.Sprint(f.Num)
	}
	return fmt.Sprintf("%d/%d", f.Num, f.Den)
}

// Intersection is an intersection point and the indices of all segments that contain it,
// increasing, at least two.
type Intersection struct {
	X, Y     Fraction
	Segments []int
}

// SweepResult is every intersection point, by x, then by y, and the work: event points
// handled, pairs of neighbours tested, and comparisons of an event point with a segment in the
// status.
type SweepResult struct {
	Intersections []Intersection
	Events        int
	Checks        int
	Comparisons   int
}

// MaxCoordinate is the largest coordinate BentleyOttmann accepts, in absolute value.
const MaxCoordinate = 1_000_000

// ErrCoordinateRange: a segment has a coordinate beyond MaxCoordinate.
var ErrCoordinateRange = errors.New("coordinate outside -10^6..10^6")

// int128 is a signed 128-bit integer in two's complement.
type int128 struct {
	hi, lo uint64
}

// mul is the full product of two int64.
func mul(a, b int64) int128 {
	hi, lo := bits.Mul64(uint64(a), uint64(b))
	// Read as unsigned, a negative a is a + 2^64, which adds b to the high half; same for b.
	if a < 0 {
		hi -= uint64(b)
	}
	if b < 0 {
		hi -= uint64(a)
	}
	return int128{hi, lo}
}

func (p int128) add(q int128) int128 {
	lo, carry := bits.Add64(p.lo, q.lo, 0)
	hi, _ := bits.Add64(p.hi, q.hi, carry)
	return int128{hi, lo}
}

func (p int128) sub(q int128) int128 {
	lo, borrow := bits.Sub64(p.lo, q.lo, 0)
	hi, _ := bits.Sub64(p.hi, q.hi, borrow)
	return int128{hi, lo}
}

func (p int128) sign() int {
	switch {
	case int64(p.hi) < 0:
		return -1
	case p.hi == 0 && p.lo == 0:
		return 0
	}
	return 1
}

// eventPoint is the point (x / w, y / w), w > 0, with no factor common to all three, so equal
// points are equal triples.
type eventPoint struct {
	x, y, w int64
}

// before is the order of the sweep: by x / w, then by y / w.
func (p eventPoint) before(q eventPoint) bool {
	if c := mul(p.x, q.w).sub(mul(q.x, p.w)).sign(); c != 0 {
		return c < 0
	}
	return mul(p.y, q.w).sub(mul(q.y, p.w)).sign() < 0
}

func endPoint(p Point) eventPoint {
	return eventPoint{p.X, p.Y, 1}
}

// oriented is the segment from its smaller end to its larger end in (x, y) order.
func oriented(s Segment) Segment {
	if s.B.X < s.A.X || (s.B.X == s.A.X && s.B.Y < s.A.Y) {
		return Segment{s.B, s.A}
	}
	return s
}

// sideOf is where p is, seen from s: 1 above it, -1 below it, 0 on its line. The sign of the
// cross product of s.B - s.A and p - s.A, times p.w. Always 0 for a vertical segment in the
// status.
func sideOf(s Segment, p eventPoint) int {
	dx, dy := s.B.X-s.A.X, s.B.Y-s.A.Y
	return mul(dx, p.y).sub(mul(dy, p.x)).add(mul(dy*s.A.X-dx*s.A.Y, p.w)).sign()
}

func gcd(a, b int64) int64 {
	for b != 0 {
		a, b = b, a%b
	}
	return max(a, -a)
}

// crossing is the one point that two closed segments on lines of different directions share;
// ok is false if there is none. Parallel segments give none: the ends of an overlap are ends of
// segments, so events already.
func crossing(s, t Segment) (p eventPoint, ok bool) {
	rx, ry := s.B.X-s.A.X, s.B.Y-s.A.Y
	qx, qy := t.B.X-t.A.X, t.B.Y-t.A.Y
	d := rx*qy - ry*qx
	if d == 0 {
		return eventPoint{}, false
	}
	wx, wy := t.A.X-s.A.X, t.A.Y-s.A.Y
	u := wx*qy - wy*qx
	v := wx*ry - wy*rx
	if d < 0 {
		d, u, v = -d, -u, -v
	}
	if u < 0 || u > d || v < 0 || v > d {
		return eventPoint{}, false
	}
	// A weighted mean of the ends of s: every term and both sums stay within B d <= 8 * 10^18.
	x := s.A.X*(d-u) + s.B.X*u
	y := s.A.Y*(d-u) + s.B.Y*u
	g := gcd(gcd(x, y), d)
	return eventPoint{x / g, y / g, d / g}, true
}

// orderAfter is the order, just right of a point, of two segments that both continue from it:
// negative if i is below j. By direction, a vertical segment last; segments on one line by
// index.
func orderAfter(segs []Segment, i, j int) int {
	s, t := segs[i], segs[j]
	turn := (s.B.X-s.A.X)*(t.B.Y-t.A.Y) - (s.B.Y-s.A.Y)*(t.B.X-t.A.X)
	switch {
	case turn > 0:
		return -1
	case turn < 0:
		return 1
	}
	return i - j
}

// pointHeap is a binary heap of event points for container/heap.
type pointHeap []eventPoint

func (h pointHeap) Len() int           { return len(h) }
func (h pointHeap) Less(i, j int) bool { return h[i].before(h[j]) }
func (h pointHeap) Swap(i, j int)      { h[i], h[j] = h[j], h[i] }
func (h *pointHeap) Push(p any)        { *h = append(*h, p.(eventPoint)) }
func (h *pointHeap) Pop() any {
	last := (*h)[len(*h)-1]
	*h = (*h)[:len(*h)-1]
	return last
}

// eventQueue holds the events still to come, and for each the segments that start there.
type eventQueue struct {
	points   pointHeap
	starting map[eventPoint][]int
}

// add adds p, unless it is waiting already, with the segments that start there, if any.
func (q *eventQueue) add(p eventPoint, starting ...int) {
	list, waiting := q.starting[p]
	if !waiting {
		heap.Push(&q.points, p)
	}
	q.starting[p] = append(list, starting...)
}

// pop removes the next event and returns it with the segments that start there.
func (q *eventQueue) pop() (eventPoint, []int) {
	p := heap.Pop(&q.points).(eventPoint)
	starting := q.starting[p]
	delete(q.starting, p)
	return p, starting
}

type treapNode struct {
	seg         int
	priority    uint64
	left, right *treapNode
}

// treapSeed starts the priority generator; the Python and C++ versions use the same number.
const treapSeed = 20270101

// statusTreap is the status: the segments the line crosses, bottom to top, in a treap.
// Priorities come from state = state * 6364136223846793005 + 1442695040888963407 (mod 2^64),
// shifted right by 33: the generator, the split and the merge are the Python version's, so the
// trees and the comparison counts are the same.
type statusTreap struct {
	segs        []Segment
	low         *treapNode // the whole status, except between cut and join
	high        *treapNode // what is above p, between cut and join
	state       uint64
	comparisons int
}

func newStatusTreap(segs []Segment) *statusTreap {
	return &statusTreap{segs: segs, state: treapSeed}
}

// split returns (the nodes from which p has a side of at least least, the rest): bottom to top
// the sides are 1, then 0, then -1. One comparison per level.
func (t *statusTreap) split(node *treapNode, p eventPoint, least int) (*treapNode, *treapNode) {
	if node == nil {
		return nil, nil
	}
	t.comparisons++
	if sideOf(t.segs[node.seg], p) >= least {
		low, high := t.split(node.right, p, least)
		node.right = low
		return node, high
	}
	low, high := t.split(node.left, p, least)
	node.left = high
	return low, node
}

// merge joins two treaps, every node of low before every node of high. No comparisons.
func merge(low, high *treapNode) *treapNode {
	if low == nil {
		return high
	}
	if high == nil {
		return low
	}
	if low.priority > high.priority {
		low.right = merge(low.right, high)
		return low
	}
	high.left = merge(low, high.left)
	return high
}

func appendInOrder(out []int, node *treapNode) []int {
	if node == nil {
		return out
	}
	out = appendInOrder(out, node.left)
	out = append(out, node.seg)
	return appendInOrder(out, node.right)
}

// cut takes out every segment through p and returns the segment just below p, the segments
// through p from bottom to top, and the segment just above p; -1 where there is none.
func (t *statusTreap) cut(p eventPoint) (below int, through []int, above int) {
	low, rest := t.split(t.low, p, 1)
	middle, high := t.split(rest, p, 0)
	t.low, t.high = low, high
	below, above = -1, -1
	for node := low; node != nil; node = node.right {
		below = node.seg
	}
	for node := high; node != nil; node = node.left {
		above = node.seg
	}
	return below, appendInOrder(nil, middle), above
}

// join puts segments back where the last cut was made, in this order from bottom to top.
func (t *statusTreap) join(order []int) {
	for _, seg := range order {
		t.state = t.state*6364136223846793005 + 1442695040888963407
		t.low = merge(t.low, &treapNode{seg: seg, priority: t.state >> 33})
	}
	t.low, t.high = merge(t.low, t.high), nil
}

// inOrder lists the segments from bottom to top.
func (t *statusTreap) inOrder() []int {
	return appendInOrder(nil, t.low)
}

func inRange(p Point) bool {
	return -MaxCoordinate <= p.X && p.X <= MaxCoordinate && -MaxCoordinate <= p.Y && p.Y <= MaxCoordinate
}

func reduced(num, den int64) Fraction {
	g := gcd(num, den)
	return Fraction{num / g, den / g}
}

// BentleyOttmann returns every point that at least two of the closed segments share, by x, then
// by y, with the work counts. An error wraps ErrCoordinateRange for a coordinate beyond the
// bound. O((n + k) log n) expected for k points if no two segments overlap.
func BentleyOttmann(segments []Segment) (SweepResult, error) {
	segs := make([]Segment, len(segments))
	queue := &eventQueue{starting: make(map[eventPoint][]int)}
	for i, s := range segments {
		if !inRange(s.A) || !inRange(s.B) {
			return SweepResult{}, fmt.Errorf("segment %d ((%d, %d), (%d, %d)): %w", i, s.A.X, s.A.Y, s.B.X, s.B.Y, ErrCoordinateRange)
		}
		segs[i] = oriented(s)
		queue.add(endPoint(segs[i].A), i)
		queue.add(endPoint(segs[i].B))
	}
	status := newStatusTreap(segs)
	var r SweepResult
	for len(queue.points) > 0 {
		p, starting := queue.pop()
		r.Events++
		below, through, above := status.cut(p)
		here := append(through, starting...)
		slices.Sort(here)
		if len(here) > 1 {
			r.Intersections = append(r.Intersections, Intersection{reduced(p.x, p.w), reduced(p.y, p.w), here})
		}
		var goingOn []int
		for _, i := range here {
			if endPoint(segs[i].B) != p {
				goingOn = append(goingOn, i)
			}
		}
		slices.SortFunc(goingOn, func(i, j int) int { return orderAfter(segs, i, j) })
		status.join(goingOn)

		test := func(i, j int) {
			if i < 0 || j < 0 {
				return
			}
			r.Checks++
			if q, ok := crossing(segs[i], segs[j]); ok && p.before(q) {
				queue.add(q)
			}
		}
		if len(goingOn) == 0 {
			test(below, above)
		} else {
			test(below, goingOn[0])
			test(goingOn[len(goingOn)-1], above)
		}
	}
	r.Comparisons = status.comparisons
	return r, nil
}

// FindIntersections returns the intersection points alone.
func FindIntersections(segments []Segment) ([]Intersection, error) {
	r, err := BentleyOttmann(segments)
	return r.Intersections, err
}

func main() {
	examples := []struct {
		name     string
		segments []Segment
	}{
		{"Four segments", []Segment{{Point{0, 0}, Point{8, 4}}, {Point{0, 3}, Point{3, 2}}, {Point{1, 6}, Point{8, 1}}, {Point{2, 0}, Point{7, 6}}}},
		{"Three through one point", []Segment{{Point{0, 0}, Point{4, 4}}, {Point{0, 4}, Point{4, 0}}, {Point{0, 2}, Point{4, 2}}}},
		{"A vertical segment and shared ends", []Segment{{Point{3, 0}, Point{3, 6}}, {Point{0, 1}, Point{3, 3}}, {Point{3, 3}, Point{6, 1}}, {Point{1, 6}, Point{6, 4}}}},
		{"A collinear overlap", []Segment{{Point{0, 0}, Point{4, 2}}, {Point{2, 1}, Point{6, 3}}}},
	}
	for _, e := range examples {
		r, err := BentleyOttmann(e.segments)
		if err != nil {
			fmt.Println(err)
			continue
		}
		fmt.Printf("%s:\n", e.name)
		for _, p := range r.Intersections {
			fmt.Printf("  (%v, %v) on segments %v\n", p.X, p.Y, p.Segments)
		}
		fmt.Printf("  %d events, %d pair tests, %d comparisons\n", r.Events, r.Checks, r.Comparisons)
	}
	if _, err := FindIntersections([]Segment{{Point{0, 0}, Point{MaxCoordinate + 1, 1}}}); err != nil {
		fmt.Println("Past the bound:", err)
	}
}
