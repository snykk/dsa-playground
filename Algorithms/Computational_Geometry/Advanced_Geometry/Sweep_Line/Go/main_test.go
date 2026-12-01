package main

import (
	"errors"
	"math"
	"math/big"
	"reflect"
	"slices"
	"strings"
	"testing"
)

// The pinned cases (between the PINNED markers) were computed by the Python implementation
// (sweep_line.py): the pair, the events, the pair tests and the status comparisons of every
// segment set (the treap here draws the same priorities as Python's, so it makes the same
// comparisons), and the area, events and tree visits of every rectangle set. The rest checks
// ShamosHoey against a brute force over all pairs with an independent parametric test on
// seeded random sets full of degenerate segments, the treap's order against exact heights at
// the sweep line and its heap, every degenerate rule and the tie rule, the union area against
// the compressed grid, inclusion-exclusion and a count of unit squares, the work (events, pair
// tests, comparisons, tree visits) and the 64-bit bound.

const bound = MaxCoordinate

type pinnedSweep struct {
	segments    []Segment
	i, j        int // -1, -1: no two segments intersect
	events      int
	checks      int
	comparisons int
}

type pinnedUnion struct {
	rectangles []Rectangle
	area       int64
	events     int
	visits     int
}

// PINNED (generated from Python)
var pinnedSweeps = []pinnedSweep{
	{[]Segment{{Point{0, 0}, Point{8, 4}}, {Point{0, 3}, Point{3, 2}}, {Point{1, 6}, Point{8, 1}}}, 0, 2, 4, 3, 5},
	{[]Segment{{Point{8, 4}, Point{0, 0}}, {Point{3, 2}, Point{0, 3}}, {Point{8, 1}, Point{1, 6}}}, 0, 2, 4, 3, 5},
	{[]Segment{{Point{0, 0}, Point{4, 0}}, {Point{0, 1}, Point{4, 2}}, {Point{1, 3}, Point{3, 3}}}, -1, -1, 6, 2, 7},
	{[]Segment{{Point{0, 0}, Point{8, 4}}, {Point{0, 6}, Point{8, 1}}}, 0, 1, 2, 1, 1},
	{[]Segment{{Point{0, 0}, Point{2, 0}}, {Point{2, 0}, Point{3, 1}}}, 0, 1, 2, 1, 1},
	{[]Segment{{Point{0, 0}, Point{4, 0}}, {Point{2, 0}, Point{2, 3}}}, 0, 1, 2, 1, 1},
	{[]Segment{{Point{0, 0}, Point{2, 0}}, {Point{1, 0}, Point{3, 0}}}, 0, 1, 2, 1, 1},
	{[]Segment{{Point{0, 0}, Point{1, 0}}, {Point{1, 0}, Point{2, 0}}}, 0, 1, 2, 1, 1},
	{[]Segment{{Point{0, 0}, Point{1, 0}}, {Point{2, 0}, Point{3, 0}}}, -1, -1, 4, 0, 2},
	{[]Segment{{Point{2, -1}, Point{2, 3}}, {Point{0, 1}, Point{4, 1}}}, 0, 1, 2, 1, 1},
	{[]Segment{{Point{1, 0}, Point{1, 2}}, {Point{1, 1}, Point{1, 4}}}, 0, 1, 2, 1, 1},
	{[]Segment{{Point{1, 0}, Point{1, 1}}, {Point{1, 2}, Point{1, 4}}}, -1, -1, 4, 1, 4},
	{[]Segment{{Point{0, 0}, Point{4, 4}}, {Point{2, 2}, Point{2, 2}}}, 0, 1, 2, 1, 1},
	{[]Segment{{Point{3, 3}, Point{3, 3}}, {Point{3, 3}, Point{3, 3}}}, 0, 1, 2, 1, 1},
	{[]Segment{{Point{0, 0}, Point{4, 4}}, {Point{3, 1}, Point{3, 1}}}, -1, -1, 4, 1, 3},
	{[]Segment{{Point{0, 0}, Point{2, 1}}, {Point{5, 5}, Point{6, 6}}, {Point{0, 0}, Point{2, 1}}}, 0, 2, 2, 1, 1},
	{[]Segment{}, -1, -1, 0, 0, 0},
	{[]Segment{{Point{0, 0}, Point{1, 1}}}, -1, -1, 2, 0, 1},
	{[]Segment{{Point{0, 0}, Point{2, 0}}, {Point{0, 1}, Point{2, 1}}, {Point{0, 2}, Point{2, 2}}, {Point{3, 0}, Point{4, 3}}}, -1, -1, 8, 2, 9},
	{[]Segment{{Point{0, 0}, Point{4, 4}}, {Point{0, 4}, Point{4, 0}}, {Point{0, 2}, Point{4, 2}}}, 0, 2, 2, 1, 1},
	{[]Segment{{Point{-bound, -bound}, Point{bound, bound}}, {Point{-bound, bound}, Point{bound, -bound}}}, 0, 1, 2, 1, 1},
	{[]Segment{{Point{-bound, -bound}, Point{bound, -bound}}, {Point{-bound, bound}, Point{bound, bound}}, {Point{-bound + 1, -bound + 1}, Point{bound - 1, bound - 1}}}, -1, -1, 6, 4, 8},
	{[]Segment{{Point{-5, -6}, Point{-4, -6}}, {Point{0, -1}, Point{1, -1}}, {Point{-1, -5}, Point{1, -6}}, {Point{-1, 5}, Point{1, 4}}, {Point{-1, -5}, Point{1, -4}}, {Point{4, -1}, Point{5, -1}}}, 2, 4, 4, 1, 2},
	{[]Segment{{Point{6, 6}, Point{6, 6}}, {Point{-3, -5}, Point{-5, 6}}, {Point{-6, 0}, Point{-1, -5}}, {Point{3, 2}, Point{-6, -2}}, {Point{-1, -4}, Point{-1, 4}}}, 2, 3, 2, 1, 1},
	{[]Segment{{Point{-3, 0}, Point{2, -3}}, {Point{0, 3}, Point{2, -3}}, {Point{-6, 6}, Point{0, 6}}}, 0, 1, 3, 2, 3},
	{[]Segment{{Point{5, -6}, Point{7, -7}}, {Point{-6, 0}, Point{-4, -1}}, {Point{3, 3}, Point{3, 2}}}, -1, -1, 6, 0, 3},
	{[]Segment{{Point{0, -5}, Point{0, -5}}, {Point{-4, 1}, Point{-1, 1}}, {Point{-5, 6}, Point{-4, 1}}, {Point{3, 4}, Point{3, -6}}, {Point{1, -4}, Point{-5, 4}}, {Point{5, 5}, Point{5, -5}}, {Point{1, 1}, Point{4, 6}}}, 2, 4, 2, 1, 1},
	{[]Segment{{Point{6, 1}, Point{-5, 0}}, {Point{-4, 6}, Point{-4, 6}}, {Point{6, 5}, Point{1, 4}}, {Point{5, -3}, Point{-1, -2}}, {Point{5, -6}, Point{3, -2}}, {Point{0, 1}, Point{0, 1}}, {Point{3, 3}, Point{-1, 3}}}, 3, 4, 9, 8, 19},
}

var pinnedUnions = []pinnedUnion{
	{[]Rectangle{{0, 0, 4, 3}, {2, 1, 6, 4}, {1, 2, 3, 5}}, 23, 6, 34},
	{[]Rectangle{{0, 0, 4, 4}, {1, 1, 2, 2}}, 16, 4, 12},
	{[]Rectangle{{0, 0, 2, 2}, {2, 0, 4, 2}}, 8, 4, 4},
	{[]Rectangle{{0, 0, 1, 1}, {1, 1, 2, 2}}, 2, 4, 12},
	{[]Rectangle{{0, 0, 3, 3}, {0, 0, 3, 3}}, 9, 4, 4},
	{[]Rectangle{{1, 0, 1, 5}, {0, 0, 2, 2}}, 4, 4, 8},
	{[]Rectangle{{0, 3, 5, 3}}, 0, 2, 0},
	{[]Rectangle{}, 0, 0, 0},
	{[]Rectangle{{-3, -3, -1, -1}, {-2, -2, 2, 2}}, 19, 4, 16},
	{[]Rectangle{{0, 1, 3, 2}, {1, 0, 2, 3}}, 5, 4, 12},
	{[]Rectangle{{0, 0, 1, 1}, {0, 1, 1, 2}, {0, 2, 1, 3}, {1, 0, 2, 3}}, 6, 8, 28},
	{[]Rectangle{{-bound, -bound, bound, bound}}, 4000000000000000000, 2, 2},
	{[]Rectangle{{-bound, -bound, 0, 0}, {0, 0, bound, bound}, {-bound, 0, 0, bound}, {-bound, -bound, bound, -bound}}, 3000000000000000000, 8, 18},
	{[]Rectangle{{-1, -5, 6, 4}, {-3, -3, 0, 2}, {-4, -4, -2, 6}, {2, -2, 2, 5}}, 88, 8, 56},
	{[]Rectangle{{-5, -3, 2, -2}, {1, 4, 2, 6}, {-5, -6, -4, -1}, {1, -3, 6, -2}, {-5, -4, -2, -1}, {-4, 3, -2, 5}}, 25, 12, 76},
	{[]Rectangle{{-2, 3, 4, 4}, {-3, 2, 3, 5}, {1, 1, 2, 6}, {0, -4, 3, -2}}, 27, 8, 52},
}

// END PINNED

/* ---------- independent references ---------- */

func cross(o, a, b Point) int64 { return (a.X-o.X)*(b.Y-o.Y) - (a.Y-o.Y)*(b.X-o.X) }

// onSegment: p on the closed segment ef, collinear and between the ends by a dot product.
func onSegment(p, e, f Point) bool {
	if e == f {
		return p == e
	}
	dot := (p.X-e.X)*(f.X-e.X) + (p.Y-e.Y)*(f.Y-e.Y)
	len2 := (f.X-e.X)*(f.X-e.X) + (f.Y-e.Y)*(f.Y-e.Y)
	return cross(e, f, p) == 0 && 0 <= dot && dot <= len2
}

// meet is the parametric test with no division: p + t r = q + u s, 0 <= t, u <= 1, times r x s.
func meet(s, t Segment) bool {
	a, b, c, d := s.A, s.B, t.A, t.B
	rx, ry, qx, qy := b.X-a.X, b.Y-a.Y, d.X-c.X, d.Y-c.Y
	rxq := rx*qy - ry*qx
	if rxq != 0 {
		wx, wy := c.X-a.X, c.Y-a.Y
		tt := wx*qy - wy*qx
		u := wx*ry - wy*rx
		if rxq < 0 {
			rxq, tt, u = -rxq, -tt, -u
		}
		return 0 <= tt && tt <= rxq && 0 <= u && u <= rxq
	}
	return onSegment(a, c, d) || onSegment(b, c, d) || onSegment(c, a, b) || onSegment(d, a, b)
}

func bruteForcePairs(segs []Segment) [][2]int {
	var out [][2]int
	for i := range segs {
		for j := i + 1; j < len(segs); j++ {
			if meet(segs[i], segs[j]) {
				out = append(out, [2]int{i, j})
			}
		}
	}
	return out
}

// lcg is a small linear congruential generator, the same one the C++ test uses.
type lcg struct{ state uint64 }

func (r *lcg) next() uint64 {
	r.state = r.state*6364136223846793005 + 1442695040888963407
	return r.state >> 33
}

func (r *lcg) rangeOf(lo, hi int64) int64 { return lo + int64(r.next()%uint64(hi-lo+1)) }

// randomSegments: many degenerate ones (vertical, horizontal, of length 0, sharing an endpoint
// with an earlier one) and now and then a duplicate.
func randomSegments(r *lcg, n int, span int64) []Segment {
	var segs []Segment
	for k := 0; k < n; k++ {
		a := Point{r.rangeOf(-span, span), r.rangeOf(-span, span)}
		var b Point
		switch x := r.rangeOf(0, 99); {
		case x < 15:
			b = Point{a.X, r.rangeOf(-span, span)}
		case x < 25:
			b = a
		case x < 35:
			b = Point{r.rangeOf(-span, span), a.Y}
		case x < 45 && len(segs) > 0:
			s := segs[r.rangeOf(0, int64(len(segs))-1)]
			b = s.A
			if r.rangeOf(0, 1) == 1 {
				b = s.B
			}
		default:
			b = Point{r.rangeOf(-span, span), r.rangeOf(-span, span)}
		}
		if r.rangeOf(0, 1) == 1 {
			segs = append(segs, Segment{a, b})
		} else {
			segs = append(segs, Segment{b, a})
		}
	}
	if len(segs) > 0 && r.rangeOf(0, 9) == 0 {
		segs = append(segs, segs[r.rangeOf(0, int64(len(segs))-1)])
	}
	return segs
}

// shortSegments are spread out: often no two of them meet, so the sweep runs to the end.
func shortSegments(r *lcg, n int, span int64) []Segment {
	segs := make([]Segment, n)
	for k := range segs {
		a := Point{r.rangeOf(-span, span), r.rangeOf(-span, span)}
		if r.rangeOf(0, 9) < 3 {
			segs[k] = Segment{a, Point{a.X, a.Y + r.rangeOf(0, 3)}}
		} else {
			segs[k] = Segment{a, Point{a.X + r.rangeOf(0, 5), a.Y + r.rangeOf(-2, 2)}}
		}
	}
	return segs
}

// stackedSegments: n segments in their own horizontal bands with overlapping x ranges.
func stackedSegments(r *lcg, n int) []Segment {
	bands := make([]int64, n)
	for k := range bands {
		bands[k] = int64(k)
	}
	for k := n - 1; k > 0; k-- {
		j := r.rangeOf(0, int64(k))
		bands[k], bands[j] = bands[j], bands[k]
	}
	segs := make([]Segment, n)
	for k, b := range bands {
		x1 := r.rangeOf(0, 1_000_000)
		segs[k] = Segment{Point{x1, 3 * b}, Point{x1 + r.rangeOf(1, 1_000_000), 3*b + 1}}
	}
	return segs
}

func randomRectangles(r *lcg, n int, span int64) []Rectangle {
	rects := make([]Rectangle, n)
	for k := range rects {
		x1, x2 := r.rangeOf(-span, span), r.rangeOf(-span, span)
		y1, y2 := r.rangeOf(-span, span), r.rangeOf(-span, span)
		rects[k] = Rectangle{min(x1, x2), min(y1, y2), max(x1, x2), max(y1, y2)}
	}
	return rects
}

func distinct(vs []int64) []int64 {
	out := slices.Clone(vs)
	slices.Sort(out)
	return slices.Compact(out)
}

// gridArea sums the cells of the compressed grid that some rectangle covers: no sweep.
func gridArea(rects []Rectangle) int64 {
	var xv, yv []int64
	for _, r := range rects {
		xv = append(xv, r.X1, r.X2)
		yv = append(yv, r.Y1, r.Y2)
	}
	xs, ys := distinct(xv), distinct(yv)
	var total int64
	for i := 0; i+1 < len(xs); i++ {
		for j := 0; j+1 < len(ys); j++ {
			for _, r := range rects {
				if r.X1 <= xs[i] && xs[i+1] <= r.X2 && r.Y1 <= ys[j] && ys[j+1] <= r.Y2 {
					total += (xs[i+1] - xs[i]) * (ys[j+1] - ys[j])
					break
				}
			}
		}
	}
	return total
}

// inclusionExclusionArea is the alternating sum over every subset: 2^n terms, for small n.
func inclusionExclusionArea(rects []Rectangle) int64 {
	var total int64
	for mask := 1; mask < 1<<len(rects); mask++ {
		x1, y1, x2, y2 := int64(math.MinInt64), int64(math.MinInt64), int64(math.MaxInt64), int64(math.MaxInt64)
		k := 0
		for b, r := range rects {
			if mask>>b&1 == 0 {
				continue
			}
			k++
			x1, y1, x2, y2 = max(x1, r.X1), max(y1, r.Y1), min(x2, r.X2), min(y2, r.Y2)
		}
		if x1 < x2 && y1 < y2 {
			if k%2 == 1 {
				total += (x2 - x1) * (y2 - y1)
			} else {
				total -= (x2 - x1) * (y2 - y1)
			}
		}
	}
	return total
}

func unitSquareCount(rects []Rectangle) int64 {
	var count int64
	for x := int64(-8); x < 8; x++ {
		for y := int64(-8); y < 8; y++ {
			for _, r := range rects {
				if r.X1 <= x && x+1 <= r.X2 && r.Y1 <= y && y+1 <= r.Y2 {
					count++
					break
				}
			}
		}
	}
	return count
}

// exactHeight is the height of an oriented segment at x as a fraction (its lower end if vertical).
func exactHeight(s Segment, x int64) *big.Rat {
	if s.A.X == s.B.X {
		return new(big.Rat).SetInt64(s.A.Y)
	}
	num := new(big.Int).Mul(big.NewInt(s.B.Y-s.A.Y), big.NewInt(x-s.A.X))
	num.Add(num, new(big.Int).Mul(big.NewInt(s.A.Y), big.NewInt(s.B.X-s.A.X)))
	return new(big.Rat).SetFrac(num, big.NewInt(s.B.X-s.A.X))
}

func pairOf(t *testing.T, segs []Segment) [2]int {
	t.Helper()
	i, j, found, err := FindIntersectingPair(segs)
	if err != nil {
		t.Fatal(err)
	}
	if !found {
		return [2]int{-1, -1}
	}
	return [2]int{i, j}
}

func sweep(t *testing.T, segs []Segment) SweepResult {
	t.Helper()
	r, err := ShamosHoey(segs)
	if err != nil {
		t.Fatal(err)
	}
	return r
}

func unionOf(t *testing.T, rects []Rectangle) UnionResult {
	t.Helper()
	u, err := RectangleUnionSweep(rects)
	if err != nil {
		t.Fatal(err)
	}
	return u
}

func seg(x1, y1, x2, y2 int64) Segment { return Segment{Point{x1, y1}, Point{x2, y2}} }

var none = [2]int{-1, -1}

/* ---------- tests ---------- */

func TestPinnedCases(t *testing.T) {
	if len(pinnedSweeps)+len(pinnedUnions) != 44 {
		t.Fatalf("44 pinned cases, got %d", len(pinnedSweeps)+len(pinnedUnions))
	}
	for _, c := range pinnedSweeps {
		r := sweep(t, c.segments)
		got := [5]int{-1, -1, r.Events, r.Checks, r.Comparisons}
		if r.Found {
			got[0], got[1] = r.I, r.J
		}
		if want := [5]int{c.i, c.j, c.events, c.checks, c.comparisons}; got != want {
			t.Errorf("%v: got %v, want %v", c.segments, got, want)
		}
		if r.Found != (len(bruteForcePairs(c.segments)) > 0) {
			t.Errorf("%v: disagrees with the brute force", c.segments)
		}
	}
	for _, c := range pinnedUnions {
		if u := unionOf(t, c.rectangles); u != (UnionResult{c.area, c.events, c.visits}) {
			t.Errorf("%v: got %+v, want %d %d %d", c.rectangles, u, c.area, c.events, c.visits)
		}
	}
}

func TestPredicate(t *testing.T) {
	cases := []struct {
		s, u Segment
		want bool
	}{
		{seg(0, 0, 4, 4), seg(0, 4, 4, 0), true},  // a crossing
		{seg(0, 0, 4, 0), seg(2, 0, 2, 3), true},  // a T-junction
		{seg(0, 0, 1, 0), seg(1, 0, 1, 1), true},  // a shared end
		{seg(0, 0, 2, 0), seg(1, 0, 3, 0), true},  // collinear overlap
		{seg(0, 0, 1, 0), seg(2, 0, 3, 0), false}, // collinear, apart
		{seg(0, 0, 2, 0), seg(0, 1, 2, 1), false}, // parallel
		{seg(0, 0, 2, 0), seg(1, 0, 1, 0), true},  // a point on it
	}
	for _, c := range cases {
		if SegmentsIntersect(c.s, c.u) != c.want {
			t.Errorf("%v %v: want %v", c.s, c.u, c.want)
		}
	}
	if CrossProduct(Point{0, 0}, Point{4, 4}, Point{1, 2}) != 4 || CrossProduct(Point{0, 0}, Point{4, 4}, Point{2, 1}) != -4 {
		t.Error("cross product")
	}
	r := &lcg{1}
	for k := 0; k < 20000; k++ {
		two := randomSegments(r, 2, 2+r.rangeOf(0, 7))
		if SegmentsIntersect(two[0], two[1]) != meet(two[0], two[1]) || SegmentsIntersect(two[1], two[0]) != meet(two[0], two[1]) {
			t.Fatalf("%v: disagrees with the parametric test", two)
		}
	}
}

func TestWorkedExample(t *testing.T) {
	segs := []Segment{seg(0, 0, 8, 4), seg(0, 3, 3, 2), seg(1, 6, 8, 1)}
	if r := sweep(t, segs); r != (SweepResult{true, 0, 2, 4, 3, 5}) {
		t.Errorf("got %+v", r)
	}
	if meets, _ := AnySegmentsIntersect(segs); !meets || pairOf(t, segs[:2]) != none {
		t.Error("the first two do not meet")
	}
	o := []Segment{oriented(segs[0]), oriented(segs[1]), oriented(segs[2])}
	want := []event{{0, 0, 0, 0}, {0, 0, 3, 1}, {1, 0, 6, 2}, {3, 1, 2, 1}, {8, 1, 1, 2}, {8, 1, 4, 0}}
	if got := sweepEvents(o); !reflect.DeepEqual(got, want) {
		t.Errorf("events %v", got)
	}
}

func TestDegenerateCases(t *testing.T) {
	cases := []struct {
		name string
		segs []Segment
		want [2]int
	}{
		{"end to start", []Segment{seg(0, 0, 2, 0), seg(2, 0, 3, 1)}, [2]int{0, 1}},
		{"a corner", []Segment{seg(0, 0, 4, 2), seg(4, 2, 5, -3)}, [2]int{0, 1}},
		{"a valley", []Segment{seg(0, 4, 2, 0), seg(2, 0, 4, 4)}, [2]int{0, 1}},
		{"collinear, one inside the other", []Segment{seg(0, 0, 6, 3), seg(2, 1, 4, 2)}, [2]int{0, 1}},
		{"collinear, apart", []Segment{seg(0, 0, 2, 1), seg(4, 2, 6, 3)}, none},
		{"vertical, lower end on it", []Segment{seg(2, 1, 2, 3), seg(0, 1, 4, 1)}, [2]int{0, 1}},
		{"vertical, upper end on it", []Segment{seg(2, -2, 2, 1), seg(0, 1, 4, 1)}, [2]int{0, 1}},
		{"vertical, above it", []Segment{seg(2, 2, 2, 3), seg(0, 1, 4, 1)}, none},
		{"vertical, on one line, touching", []Segment{seg(1, 0, 1, 2), seg(1, 2, 1, 4)}, [2]int{0, 1}},
		{"vertical, parallel", []Segment{seg(1, 0, 1, 4), seg(2, 0, 2, 4)}, none},
		{"vertical, crossed after it", []Segment{seg(3, 0, 3, 6), seg(3, 2, 5, 2), seg(0, 9, 9, 9)}, [2]int{0, 1}},
		{"vertical, two around a third", []Segment{seg(3, 0, 3, 1), seg(3, 5, 3, 6), seg(3, 3, 6, 3)}, none},
		{"a point at an end", []Segment{seg(0, 0, 4, 4), seg(4, 4, 4, 4)}, [2]int{0, 1}},
		{"two points apart", []Segment{seg(3, 3, 3, 3), seg(3, 4, 3, 4)}, none},
		{"a reversed copy", []Segment{seg(0, 0, 2, 1), seg(2, 1, 0, 0)}, [2]int{0, 1}},
		{"one point", []Segment{seg(5, 5, 5, 5)}, none},
	}
	for _, c := range cases {
		if got := pairOf(t, c.segs); got != c.want {
			t.Errorf("%s: got %v, want %v", c.name, got, c.want)
		}
	}
	if r := sweep(t, nil); r != (SweepResult{}) {
		t.Errorf("no segments: %+v", r)
	}
}

func TestEventsAtTheSameX(t *testing.T) {
	segs := []Segment{seg(0, 2, 2, 2), seg(0, 0, 2, 0), seg(2, 1, 0, 1), seg(3, 0, 4, 3)}
	o := make([]Segment, len(segs))
	for k, s := range segs {
		o[k] = oriented(s)
	}
	want := []event{{0, 0, 0, 1}, {0, 0, 1, 2}, {0, 0, 2, 0}, {2, 1, 0, 1}, {2, 1, 1, 2}, {2, 1, 2, 0}}
	if got := sweepEvents(o)[:6]; !reflect.DeepEqual(got, want) {
		t.Errorf("events %v", got)
	}
	if pairOf(t, segs) != none {
		t.Error("no two meet")
	}
}

func TestTieRule(t *testing.T) {
	if pairOf(t, []Segment{seg(0, 0, 4, 4), seg(0, 4, 4, 0), seg(0, 2, 4, 2)}) != [2]int{0, 2} {
		t.Error("three through (2, 2): the neighbour below first")
	}
	if pairOf(t, []Segment{seg(0, 0, 6, 0), seg(0, 4, 6, 4), seg(9, 9, 9, 9), seg(3, 0, 3, 4)}) != [2]int{0, 3} {
		t.Error("between two it meets: below first")
	}
	if pairOf(t, []Segment{seg(3, 0, 3, 4), seg(0, 4, 6, 4), seg(9, 9, 9, 9), seg(0, 0, 6, 0)}) != [2]int{0, 3} {
		t.Error("the smaller index first")
	}
	o := []Segment{oriented(seg(0, 0, 4, 4)), oriented(seg(0, 0, 4, 0))}
	if compareSegments(o, 0, 1) != -1 || compareSegments(o, 1, 0) != 1 || compareSegments(o, 1, 1) != 0 {
		t.Error("equal heights: the lower index first")
	}
	if pairOf(t, []Segment{seg(0, 0, 20, 20), seg(0, 1, 20, 19), seg(4, 30, 6, 32), seg(4, 32, 6, 30)}) != [2]int{0, 1} {
		t.Error("not the leftmost intersection: 0 and 1, neighbours from the start")
	}
}

func TestAgainstBruteForce(t *testing.T) {
	r := &lcg{2}
	spans := []int64{2, 3, 4, 6, 10, 30}
	found := 0
	for k := 0; k < 6000; k++ {
		segs := randomSegments(r, int(r.rangeOf(0, 10)), spans[r.rangeOf(0, 5)])
		res := sweep(t, segs)
		pairs := bruteForcePairs(segs)
		if res.Found != (len(pairs) > 0) {
			t.Fatalf("%v: found %v, brute force %v", segs, res.Found, pairs)
		}
		if res.Found {
			found++
			if !slices.Contains(pairs, [2]int{res.I, res.J}) {
				t.Fatalf("%v: (%d, %d) is not an intersecting pair", segs, res.I, res.J)
			}
		}
		if res.Checks > 3*len(segs) {
			t.Fatalf("%v: %d pair tests", segs, res.Checks)
		}
	}
	if found < 2000 || found > 5800 {
		t.Errorf("found %d", found)
	}
	clear := 0
	for k := 0; k < 3000; k++ {
		n := int(r.rangeOf(2, 14))
		segs := shortSegments(r, n, spans[r.rangeOf(3, 5)])
		res := sweep(t, segs)
		meets := len(bruteForcePairs(segs)) > 0
		if res.Found != meets {
			t.Fatalf("%v: found %v", segs, res.Found)
		}
		if !meets {
			clear++
			if res.Events != 2*n {
				t.Fatalf("%v: %d events", segs, res.Events)
			}
		}
	}
	if clear < 800 {
		t.Errorf("only %d sets without an intersection", clear)
	}
}

func TestTheStatusIsOrderedByHeightAtTheLine(t *testing.T) {
	// Without an intersection, after every event the treap lists the segments by their exact
	// height at the sweep line, strictly increasing; and every node's priority is at least its
	// children's.
	r := &lcg{4}
	states := 0
	var heap func(n *treapNode) int
	heap = func(n *treapNode) int {
		if n == nil {
			return 0
		}
		for _, c := range []*treapNode{n.left, n.right} {
			if c != nil && c.priority > n.priority {
				t.Fatal("a child's priority above its parent's")
			}
		}
		return 1 + heap(n.left) + heap(n.right)
	}
	for k := 0; k < 1500; k++ {
		segs := shortSegments(r, int(r.rangeOf(2, 12)), 5+5*r.rangeOf(0, 1))
		if len(bruteForcePairs(segs)) > 0 {
			continue
		}
		o := make([]Segment, len(segs))
		for i, s := range segs {
			o[i] = oriented(s)
		}
		status := newStatusTreap(o)
		for _, e := range sweepEvents(o) {
			if e.kind == insertEvent {
				status.insert(e.index)
			} else {
				status.remove(e.index)
			}
			order := status.inOrder()
			for i := 0; i+1 < len(order); i++ {
				if exactHeight(o[order[i]], e.x).Cmp(exactHeight(o[order[i+1]], e.x)) >= 0 {
					t.Fatalf("%v at x = %d: order %v", segs, e.x, order)
				}
			}
			if heap(status.root) != len(order) || status.size != len(order) {
				t.Fatal("size")
			}
			states++
		}
	}
	if states < 3000 {
		t.Errorf("only %d states", states)
	}
}

func TestInvariance(t *testing.T) {
	r := &lcg{5}
	for k := 0; k < 1500; k++ {
		segs := randomSegments(r, int(r.rangeOf(2, 8)), 4)
		expected := len(bruteForcePairs(segs)) > 0
		dx, dy := r.rangeOf(-20, 20), r.rangeOf(-20, 20)
		var flipped, shifted, mirrored, swapped []Segment
		for _, s := range segs {
			flipped = append(flipped, Segment{s.B, s.A})
			shifted = append(shifted, seg(s.A.X+dx, s.A.Y+dy, s.B.X+dx, s.B.Y+dy))
			mirrored = append(mirrored, seg(-s.A.X, s.A.Y, -s.B.X, s.B.Y))
			swapped = append(swapped, seg(s.A.Y, s.A.X, s.B.Y, s.B.X))
		}
		reversedOrder := slices.Clone(segs)
		slices.Reverse(reversedOrder)
		for _, v := range [][]Segment{flipped, shifted, mirrored, swapped, reversedOrder} {
			p := pairOf(t, v)
			if (p != none) != expected {
				t.Fatalf("%v: got %v", v, p)
			}
			if p != none && !meet(v[p[0]], v[p[1]]) {
				t.Fatalf("%v: %v do not meet", v, p)
			}
		}
	}
}

func TestWork(t *testing.T) {
	// Without an intersection: 2n events and at most 3n pair tests; the treap makes about
	// 2.3 n log2(n) comparisons on these inputs, exactly as many as the Python version.
	r := &lcg{11}
	for _, n := range []int{10, 100, 1000} {
		res := sweep(t, stackedSegments(r, n))
		if res.Found || res.Events != 2*n || res.Checks > 3*n || res.Checks <= n {
			t.Errorf("n = %d: %+v", n, res)
		}
	}
	for _, n := range []int{500, 1000, 2000, 4000, 8000} {
		res := sweep(t, stackedSegments(r, n))
		ratio := float64(res.Comparisons) / (float64(n) * math.Log2(float64(n)))
		if ratio < 1.5 || ratio > 3.0 {
			t.Errorf("n = %d: %d comparisons, %.2f n log2 n", n, res.Comparisons, ratio)
		}
	}
	for _, n := range []int{10, 100, 1000, 4000} {
		rects := randomRectangles(r, n, 1_000_000)
		u := unionOf(t, rects)
		var yv []int64
		for _, q := range rects {
			yv = append(yv, q.Y1, q.Y2)
		}
		levels := math.Ceil(math.Log2(float64(len(distinct(yv))-1))) + 1
		if u.Events != 2*n || float64(u.Visits) > float64(2*n)*4*levels || float64(u.Visits) <= float64(2*n)*levels/2 {
			t.Errorf("n = %d: %+v, %v levels", n, u, levels)
		}
	}
}

func TestRectangles(t *testing.T) {
	tree := newCoverTree([]int64{0, 1, 2, 3, 4, 5})
	var lengths []int64
	for _, d := range [][3]int64{{0, 3, 1}, {2, 5, 1}, {1, 4, 1}, {2, 5, -1}, {0, 3, -1}, {1, 4, -1}} {
		tree.add(d[0], d[1], int(d[2]))
		lengths = append(lengths, tree.coveredLength())
	}
	if !slices.Equal(lengths, []int64{3, 5, 5, 4, 3, 0}) {
		t.Errorf("covered lengths %v", lengths)
	}
	named := []struct {
		rects []Rectangle
		area  int64
	}{
		{[]Rectangle{{0, 0, 4, 3}, {2, 1, 6, 4}, {1, 2, 3, 5}}, 23},
		{[]Rectangle{{0, 0, 4, 4}, {1, 1, 2, 2}}, 16},
		{[]Rectangle{{0, 0, 2, 2}, {2, 0, 4, 2}}, 8},
		{[]Rectangle{{0, 0, 1, 1}, {1, 1, 2, 2}}, 2},
		{[]Rectangle{{1, 0, 1, 5}}, 0},
		{[]Rectangle{{0, 3, 5, 3}}, 0},
		{[]Rectangle{{2, 2, 2, 2}}, 0},
		{[]Rectangle{{1, 0, 1, 5}, {0, 0, 2, 2}, {0, 1, 9, 1}}, 4},
		{[]Rectangle{{-5, 2, 7, 3}}, 12},
		{nil, 0},
	}
	for _, c := range named {
		if got := unionOf(t, c.rects).Area; got != c.area {
			t.Errorf("%v: area %d, want %d", c.rects, got, c.area)
		}
	}
	if u := unionOf(t, []Rectangle{{0, 3, 5, 3}}); u != (UnionResult{0, 2, 0}) {
		t.Errorf("height 0: %+v", u)
	}
	r := &lcg{8}
	spans := []int64{3, 5, 10, 100}
	for k := 0; k < 3000; k++ {
		rects := randomRectangles(r, int(r.rangeOf(0, 9)), spans[r.rangeOf(0, 3)])
		area := unionOf(t, rects).Area
		if area != gridArea(rects) || (len(rects) <= 6 && area != inclusionExclusionArea(rects)) {
			t.Fatalf("%v: area %d, grid %d", rects, area, gridArea(rects))
		}
	}
	for k := 0; k < 400; k++ {
		rects := randomRectangles(r, int(r.rangeOf(1, 7)), 6)
		if unionOf(t, rects).Area != unitSquareCount(rects) {
			t.Fatalf("%v: unit squares", rects)
		}
	}
}

func TestTheBound(t *testing.T) {
	// Coordinates up to 10^9 are accepted; every cross product and area then fits in 64 bits.
	if pairOf(t, []Segment{seg(-bound, -bound, bound, bound), seg(-bound, bound, bound, -bound)}) != [2]int{0, 1} {
		t.Error("the diagonals at the bound cross")
	}
	if pairOf(t, []Segment{seg(-bound, -bound, bound, -bound), seg(-bound, bound, bound, bound), seg(-bound+1, -bound+1, bound-1, bound-1)}) != none {
		t.Error("the diagonal just inside the square touches neither side")
	}
	if CrossProduct(Point{-bound, -bound}, Point{bound, -bound}, Point{bound, bound}) != 4_000_000_000_000_000_000 {
		t.Error("the cross product at the bound")
	}
	for _, rects := range [][]Rectangle{{{-bound, -bound, bound, bound}}, {{-bound, -bound, bound, bound}, {-bound, -bound, bound, bound}, {0, 0, bound, bound}}} {
		if unionOf(t, rects).Area != 4_000_000_000_000_000_000 {
			t.Error("the largest area")
		}
	}
	type errCheck struct {
		err  error
		is   error
		text string
	}
	var checks []errCheck
	_, err := ShamosHoey([]Segment{seg(0, 0, 1, 1), seg(0, 0, bound+1, 0)})
	checks = append(checks, errCheck{err, ErrCoordinateRange, "segment 1 ((0, 0), (1000000001, 0))"})
	_, err = AnySegmentsIntersect([]Segment{seg(0, -bound-1, 0, 0)})
	checks = append(checks, errCheck{err, ErrCoordinateRange, "outside -10^9..10^9"})
	_, _, _, err = FindIntersectingPair([]Segment{seg(bound+1, 0, 0, 0)})
	checks = append(checks, errCheck{err, ErrCoordinateRange, "segment 0"})
	_, err = RectangleUnionArea([]Rectangle{{0, 0, bound + 1, 1}})
	checks = append(checks, errCheck{err, ErrCoordinateRange, "rectangle 0 (0, 0, 1000000001, 1)"})
	_, err = RectangleUnionArea([]Rectangle{{0, 0, 1, 1}, {3, 0, 1, 4}})
	checks = append(checks, errCheck{err, ErrInvalidRectangle, "rectangle 1 (3, 0, 1, 4): x1 > x2 or y1 > y2"})
	_, err = RectangleUnionSweep([]Rectangle{{0, 4, 1, 0}})
	checks = append(checks, errCheck{err, ErrInvalidRectangle, "rectangle 0"})
	for _, c := range checks {
		if !errors.Is(c.err, c.is) || !strings.Contains(c.err.Error(), c.text) {
			t.Errorf("want %v mentioning %q, got %v", c.is, c.text, c.err)
		}
	}
}
