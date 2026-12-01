package main

import (
	"errors"
	"math"
	"reflect"
	"sort"
	"strings"
	"testing"
)

// The pinned cases (between the PINNED markers) were computed by the Python implementation
// (polygon_area_and_point_in_polygon.py). The rest checks the area against triangle fans from
// every vertex and Pick's theorem, both point tests against a winding number summed from
// angles on seeded random polygons, the boundary on every vertex and edge point, the
// half-open rule, the pentagram, the degenerate polygons, and the 64-bit bound: coordinates
// up to 10^9, the 128-bit sum and its overflow.

const (
	IN  = Inside
	OUT = Outside
	ON  = Boundary
	// onBoundary marks a pinned query whose winding number is undefined.
	onBoundary = math.MinInt
	bound      = MaxCoordinate
)

type pinnedQuery struct {
	p       Point
	evenOdd Location
	winding int
	nonzero Location
}

type pinnedCase struct {
	polygon     []Point
	area2       int64
	orientation int
	queries     []pinnedQuery
}

// PINNED (generated from Python)
var pinned = []pinnedCase{
	{[]Point{{0, 0}, {4, 0}, {4, 4}, {0, 4}}, 32, 2, []pinnedQuery{{Point{2, 2}, IN, 1, IN}, {Point{4, 1}, ON, onBoundary, ON}, {Point{5, 2}, OUT, 0, OUT}, {Point{-1, 0}, OUT, 0, OUT}, {Point{-1, 4}, OUT, 0, OUT}, {Point{0, 0}, ON, onBoundary, ON}}},
	{[]Point{{0, 4}, {4, 4}, {4, 0}, {0, 0}}, -32, 1, []pinnedQuery{{Point{2, 2}, IN, -1, IN}, {Point{3, 4}, ON, onBoundary, ON}, {Point{2, 5}, OUT, 0, OUT}}},
	{[]Point{{0, 0}, {3, 1}, {1, 2}}, 5, 2, []pinnedQuery{{Point{1, 1}, IN, 1, IN}, {Point{3, 1}, ON, onBoundary, ON}, {Point{2, 1}, IN, 1, IN}, {Point{-1, 1}, OUT, 0, OUT}}},
	{[]Point{{2, 0}, {4, 2}, {2, 4}, {0, 2}}, 16, 2, []pinnedQuery{{Point{1, 2}, IN, 1, IN}, {Point{-1, 2}, OUT, 0, OUT}, {Point{-1, 0}, OUT, 0, OUT}, {Point{-1, 4}, OUT, 0, OUT}, {Point{3, 3}, ON, onBoundary, ON}, {Point{2, 2}, IN, 1, IN}}},
	{[]Point{{0, 0}, {4, 0}, {4, 2}, {2, 2}, {2, 4}, {0, 4}}, 24, 2, []pinnedQuery{{Point{1, 2}, IN, 1, IN}, {Point{-1, 2}, OUT, 0, OUT}, {Point{3, 2}, ON, onBoundary, ON}, {Point{5, 2}, OUT, 0, OUT}, {Point{3, 3}, OUT, 0, OUT}, {Point{1, 3}, IN, 1, IN}}},
	{[]Point{{0, 5}, {-3, -4}, {5, 1}, {-5, 1}, {3, -4}}, 74, 2, []pinnedQuery{{Point{0, 0}, OUT, 2, IN}, {Point{0, 4}, IN, 1, IN}, {Point{0, 1}, ON, onBoundary, ON}, {Point{0, 6}, OUT, 0, OUT}, {Point{-3, 0}, IN, 1, IN}, {Point{-1, -1}, OUT, 2, IN}}},
	{[]Point{{3, -4}, {-5, 1}, {5, 1}, {-3, -4}, {0, 5}}, -74, 1, []pinnedQuery{{Point{0, 0}, OUT, -2, IN}, {Point{0, 4}, IN, -1, IN}, {Point{0, -2}, OUT, -2, IN}}},
	{[]Point{{0, 0}, {4, 4}, {4, 0}, {0, 4}}, 0, 0, []pinnedQuery{{Point{1, 2}, IN, 1, IN}, {Point{3, 2}, IN, -1, IN}, {Point{2, 2}, ON, onBoundary, ON}, {Point{2, 1}, OUT, 0, OUT}, {Point{4, 2}, ON, onBoundary, ON}}},
	{[]Point{}, 0, 0, []pinnedQuery{{Point{0, 0}, OUT, 0, OUT}}},
	{[]Point{{3, 3}}, 0, 0, []pinnedQuery{{Point{3, 3}, ON, onBoundary, ON}, {Point{0, 0}, OUT, 0, OUT}, {Point{4, 3}, OUT, 0, OUT}}},
	{[]Point{{0, 0}, {4, 2}}, 0, 0, []pinnedQuery{{Point{2, 1}, ON, onBoundary, ON}, {Point{1, 1}, OUT, 0, OUT}, {Point{4, 2}, ON, onBoundary, ON}, {Point{6, 3}, OUT, 0, OUT}}},
	{[]Point{{0, 0}, {2, 0}, {4, 0}}, 0, 0, []pinnedQuery{{Point{3, 0}, ON, onBoundary, ON}, {Point{5, 0}, OUT, 0, OUT}, {Point{1, 1}, OUT, 0, OUT}, {Point{-1, 0}, OUT, 0, OUT}}},
	{[]Point{{0, 0}, {4, 0}, {4, 0}, {4, 4}, {0, 4}, {0, 0}}, 32, 2, []pinnedQuery{{Point{2, 2}, IN, 1, IN}, {Point{4, 0}, ON, onBoundary, ON}, {Point{-1, 0}, OUT, 0, OUT}}},
	{[]Point{{0, 0}, {2, 0}, {4, 0}, {4, 4}, {0, 4}}, 32, 2, []pinnedQuery{{Point{2, 0}, ON, onBoundary, ON}, {Point{2, 2}, IN, 1, IN}, {Point{-1, 0}, OUT, 0, OUT}}},
	{[]Point{{0, 0}, {4, 0}, {4, 2}, {6, 2}, {4, 2}, {4, 4}, {0, 4}}, 32, 2, []pinnedQuery{{Point{5, 2}, ON, onBoundary, ON}, {Point{6, 2}, ON, onBoundary, ON}, {Point{7, 2}, OUT, 0, OUT}, {Point{2, 2}, IN, 1, IN}, {Point{3, 2}, IN, 1, IN}}},
	{[]Point{{-bound, -bound}, {bound, -bound}, {bound, bound}, {-bound, bound}}, 8000000000000000000, 2, []pinnedQuery{{Point{0, 0}, IN, 1, IN}, {Point{bound, 0}, ON, onBoundary, ON}, {Point{bound - 1, bound - 1}, IN, 1, IN}, {Point{-bound, -bound}, ON, onBoundary, ON}, {Point{0, bound}, ON, onBoundary, ON}}},
	{[]Point{{-bound, -bound}, {bound, -bound}, {bound, bound}}, 4000000000000000000, 2, []pinnedQuery{{Point{0, 0}, ON, onBoundary, ON}, {Point{1, 0}, IN, 1, IN}, {Point{0, 1}, OUT, 0, OUT}, {Point{bound - 1, bound}, OUT, 0, OUT}, {Point{bound, bound - 1}, ON, onBoundary, ON}, {Point{bound - 1, bound - 2}, IN, 1, IN}}},
	{[]Point{{-6, 4}, {-5, 5}, {-1, 2}, {0, 0}, {6, -5}, {5, -6}}, -42, 1, []pinnedQuery{{Point{-1, 2}, ON, onBoundary, ON}, {Point{-6, 4}, ON, onBoundary, ON}, {Point{4, 1}, OUT, 0, OUT}, {Point{-3, 1}, OUT, 0, OUT}}},
	{[]Point{{-1, 5}, {3, -6}, {2, -5}, {-3, 4}, {0, 0}}, -19, 1, []pinnedQuery{{Point{-3, 4}, ON, onBoundary, ON}, {Point{3, -6}, ON, onBoundary, ON}, {Point{-2, -5}, OUT, 0, OUT}, {Point{2, -1}, OUT, 0, OUT}}},
	{[]Point{{-4, -4}, {0, -6}, {4, -3}, {5, -3}, {0, 0}, {-2, -2}, {-3, -3}}, 51, 2, []pinnedQuery{{Point{4, -3}, ON, onBoundary, ON}, {Point{-2, -5}, ON, onBoundary, ON}, {Point{1, 0}, OUT, 0, OUT}, {Point{-1, -6}, OUT, 0, OUT}}},
	{[]Point{{-3, -5}, {-5, -5}, {6, -5}, {3, -1}}, 36, 2, []pinnedQuery{{Point{-3, -5}, ON, onBoundary, ON}, {Point{-5, -5}, ON, onBoundary, ON}, {Point{-5, -2}, OUT, 0, OUT}, {Point{-5, -3}, OUT, 0, OUT}}},
	{[]Point{{-1, -4}, {2, -3}, {6, -5}, {2, -1}, {0, 3}, {-3, 6}, {-6, 4}}, 90, 2, []pinnedQuery{{Point{2, -3}, ON, onBoundary, ON}, {Point{2, -3}, ON, onBoundary, ON}, {Point{2, 4}, OUT, 0, OUT}, {Point{0, 4}, OUT, 0, OUT}}},
	{[]Point{{1, -6}, {-1, -1}, {5, -6}, {6, 2}, {0, 6}, {0, 1}}, 85, 2, []pinnedQuery{{Point{1, -6}, ON, onBoundary, ON}, {Point{1, -6}, ON, onBoundary, ON}, {Point{5, 1}, IN, 1, IN}, {Point{1, -6}, ON, onBoundary, ON}}},
	{[]Point{{-2, 6}, {1, 3}, {0, 6}, {3, 3}, {4, -2}, {6, -6}}, -30, 1, []pinnedQuery{{Point{3, 3}, ON, onBoundary, ON}, {Point{-2, 6}, ON, onBoundary, ON}, {Point{-2, -5}, OUT, 0, OUT}, {Point{0, 2}, OUT, 0, OUT}}},
	{[]Point{{-5, -6}, {-5, -3}, {-2, -1}, {1, -1}, {5, -4}, {5, -5}}, -72, 1, []pinnedQuery{{Point{-2, -1}, ON, onBoundary, ON}, {Point{-5, -3}, ON, onBoundary, ON}, {Point{3, -5}, IN, -1, IN}, {Point{2, -1}, OUT, 0, OUT}}},
	{[]Point{{1, -4}, {1, -5}, {3, -6}, {4, -1}, {4, 0}, {2, 5}, {-5, 2}}, 100, 2, []pinnedQuery{{Point{1, -5}, ON, onBoundary, ON}, {Point{1, -4}, ON, onBoundary, ON}, {Point{-5, 2}, ON, onBoundary, ON}, {Point{3, -5}, IN, 1, IN}}},
	{[]Point{{1, 2}, {0, 3}, {2, 3}, {6, 1}, {1, -5}, {0, -4}}, -50, 1, []pinnedQuery{{Point{0, 3}, ON, onBoundary, ON}, {Point{1, 2}, ON, onBoundary, ON}, {Point{6, -2}, OUT, 0, OUT}, {Point{4, 1}, IN, -1, IN}}},
	{[]Point{{-1, -2}, {5, -4}, {6, 6}, {1, 4}}, 88, 2, []pinnedQuery{{Point{5, -4}, ON, onBoundary, ON}, {Point{-1, -2}, ON, onBoundary, ON}, {Point{3, 6}, OUT, 0, OUT}, {Point{0, -4}, OUT, 0, OUT}}},
	{[]Point{{0, 1}, {-3, 2}, {-2, 3}, {3, -2}, {0, -1}, {-4, 3}, {2, 3}}, -30, 1, []pinnedQuery{{Point{-2, 3}, ON, onBoundary, ON}, {Point{-3, 2}, ON, onBoundary, ON}, {Point{-3, -1}, OUT, 0, OUT}, {Point{2, -1}, ON, onBoundary, ON}}},
	{[]Point{{-3, 2}, {-4, 6}, {2, 2}, {5, -2}, {2, -2}, {2, -5}, {-4, -2}}, -94, 1, []pinnedQuery{{Point{-4, -2}, ON, onBoundary, ON}, {Point{-3, 2}, ON, onBoundary, ON}, {Point{-2, 0}, IN, -1, IN}, {Point{-4, 2}, OUT, 0, OUT}}},
	{[]Point{{-2, -2}, {-5, -4}, {-1, -4}, {-2, 3}}, 13, 2, []pinnedQuery{{Point{-1, -4}, ON, onBoundary, ON}, {Point{-5, -4}, ON, onBoundary, ON}, {Point{-1, -1}, OUT, 0, OUT}, {Point{-1, 3}, OUT, 0, OUT}}},
	{[]Point{{-4, 5}, {-1, 1}, {0, 3}, {6, 1}, {-2, -4}, {-6, -6}, {-5, -3}}, -103, 1, []pinnedQuery{{Point{6, 1}, ON, onBoundary, ON}, {Point{-4, 5}, ON, onBoundary, ON}, {Point{-2, -1}, IN, -1, IN}, {Point{-6, 0}, OUT, 0, OUT}}},
	{[]Point{{-2, -2}, {4, -4}, {6, 1}, {3, 1}}, 43, 2, []pinnedQuery{{Point{-2, -2}, ON, onBoundary, ON}, {Point{4, -4}, ON, onBoundary, ON}, {Point{3, -4}, OUT, 0, OUT}, {Point{5, -2}, OUT, 0, OUT}}},
	{[]Point{{-6, -2}, {6, -3}, {2, -4}}, -16, 1, []pinnedQuery{{Point{-6, -2}, ON, onBoundary, ON}, {Point{-6, -2}, ON, onBoundary, ON}, {Point{1, -3}, IN, -1, IN}, {Point{-1, -3}, IN, -1, IN}}},
	{[]Point{{0, -2}, {-6, 0}, {0, 6}, {-4, 2}, {-2, -1}, {6, 2}, {-1, -3}}, -28, 1, []pinnedQuery{{Point{-6, 0}, ON, onBoundary, ON}, {Point{-6, 0}, ON, onBoundary, ON}, {Point{6, 6}, OUT, 0, OUT}, {Point{-6, -3}, OUT, 0, OUT}}},
	{[]Point{{-4, 3}, {3, 3}, {5, 0}, {-5, -3}}, -78, 1, []pinnedQuery{{Point{-4, 3}, ON, onBoundary, ON}, {Point{0, 3}, ON, onBoundary, ON}, {Point{-2, -3}, OUT, 0, OUT}, {Point{2, -1}, OUT, 0, OUT}}},
	{[]Point{{3, 2}, {3, -6}, {6, 1}, {1, 0}, {5, -4}, {0, -5}, {-6, -2}, {-3, -5}}, -12, 1, []pinnedQuery{{Point{-3, -5}, ON, onBoundary, ON}, {Point{3, -4}, ON, onBoundary, ON}, {Point{-3, 0}, OUT, 0, OUT}, {Point{-1, -1}, OUT, 0, OUT}}},
	{[]Point{{-3, -3}, {-1, -2}, {0, -4}, {4, -4}, {1, 6}, {-1, 4}}, 76, 2, []pinnedQuery{{Point{-3, -3}, ON, onBoundary, ON}, {Point{-3, -3}, ON, onBoundary, ON}, {Point{-1, 4}, ON, onBoundary, ON}, {Point{0, 6}, OUT, 0, OUT}}},
	{[]Point{{2, -6}, {-2, 6}, {3, 2}, {4, 4}, {0, -5}, {-3, 1}, {5, 5}, {-1, -6}}, -80, 1, []pinnedQuery{{Point{-3, 1}, ON, onBoundary, ON}, {Point{-1, 3}, ON, onBoundary, ON}, {Point{-2, 4}, OUT, 0, OUT}, {Point{-2, 5}, OUT, 0, OUT}}},
	{[]Point{{-5, 1}, {5, 3}, {-3, -6}}, -74, 1, []pinnedQuery{{Point{-5, 1}, ON, onBoundary, ON}, {Point{0, 2}, ON, onBoundary, ON}, {Point{-4, 3}, OUT, 0, OUT}, {Point{1, -6}, OUT, 0, OUT}}},
}

// END PINNED

var (
	square  = []Point{{0, 0}, {4, 0}, {4, 4}, {0, 4}}
	diamond = []Point{{2, 0}, {4, 2}, {2, 4}, {0, 2}}
	lShape  = []Point{{0, 0}, {4, 0}, {4, 2}, {2, 2}, {2, 4}, {0, 4}}
	star    = []Point{{0, 5}, {-3, -4}, {5, 1}, {-5, 1}, {3, -4}}
	bowtie  = []Point{{0, 0}, {4, 4}, {4, 0}, {0, 4}}
)

/* ---------- independent references ---------- */

func cross(o, a, b Point) int64 { return (a.X-o.X)*(b.Y-o.Y) - (a.Y-o.Y)*(b.X-o.X) }
func dot(o, a, b Point) int64   { return (a.X-o.X)*(b.X-o.X) + (a.Y-o.Y)*(b.Y-o.Y) }

// onSegmentByDot: p is collinear with ab, and a and b are not on the same side of p.
func onSegmentByDot(p, a, b Point) bool { return cross(a, b, p) == 0 && dot(p, a, b) <= 0 }

func onBoundaryRef(p Point, pts []Point) bool {
	for i := range pts {
		if onSegmentByDot(p, pts[i], pts[(i+1)%len(pts)]) {
			return true
		}
	}
	return false
}

// windingByAngles is the sum of the signed angles a -> p -> b over the edges, over 2 pi.
func windingByAngles(t *testing.T, p Point, pts []Point) int {
	total := 0.0
	for i := range pts {
		a, b := pts[i], pts[(i+1)%len(pts)]
		total += math.Atan2(float64(cross(p, a, b)), float64(dot(p, a, b)))
	}
	turns := total / (2 * math.Pi)
	rounded := math.Round(turns)
	if math.Abs(turns-rounded) > 1e-6 {
		t.Fatalf("angle sum %v is not a whole number of turns for %v in %v", turns, p, pts)
	}
	return int(rounded)
}

func fanArea2(pts []Point, k int) int64 {
	n := len(pts)
	var total int64
	for i := 1; i+1 < n; i++ {
		total += cross(pts[k], pts[(k+i)%n], pts[(k+i+1)%n])
	}
	return total
}

func sgn(v int64) int {
	switch {
	case v > 0:
		return 1
	case v < 0:
		return -1
	}
	return 0
}

func segmentsTouch(p1, p2, p3, p4 Point) bool {
	d1, d2 := cross(p3, p4, p1), cross(p3, p4, p2)
	d3, d4 := cross(p1, p2, p3), cross(p1, p2, p4)
	if sgn(d1)*sgn(d2) < 0 && sgn(d3)*sgn(d4) < 0 {
		return true
	}
	return (d1 == 0 && onSegmentByDot(p1, p3, p4)) || (d2 == 0 && onSegmentByDot(p2, p3, p4)) ||
		(d3 == 0 && onSegmentByDot(p3, p1, p2)) || (d4 == 0 && onSegmentByDot(p4, p1, p2))
}

func isSimple(pts []Point) bool {
	n := len(pts)
	if n < 3 {
		return false
	}
	seen := map[Point]bool{}
	for _, p := range pts {
		seen[p] = true
	}
	if len(seen) != n {
		return false
	}
	for i := 0; i < n; i++ {
		for j := i + 1; j < n; j++ {
			a, b, c, d := pts[i], pts[(i+1)%n], pts[j], pts[(j+1)%n]
			switch {
			case j == i+1:
				if cross(a, b, d) == 0 && dot(b, a, d) > 0 {
					return false // folds back at b
				}
			case i == 0 && j == n-1:
				if cross(b, a, c) == 0 && dot(a, b, c) > 0 {
					return false // folds back at a
				}
			case segmentsTouch(a, b, c, d):
				return false
			}
		}
	}
	return true
}

// lcg is a small linear congruential generator, the same one the C++ test uses.
type lcg struct{ state uint64 }

func (r *lcg) next() uint64 {
	r.state = r.state*6364136223846793005 + 1442695040888963407
	return r.state >> 33
}

func (r *lcg) rangeOf(lo, hi int64) int64 { return lo + int64(r.next()%uint64(hi-lo+1)) }

func randomPolygon(r *lcg, n int, span int64) []Point {
	pts := make([]Point, n)
	for i := range pts {
		pts[i] = Point{r.rangeOf(-span, span), r.rangeOf(-span, span)}
	}
	return pts
}

// randomSimplePolygon sorts distinct points by angle around their mean (star-shaped) and
// keeps the result if it is simple.
func randomSimplePolygon(r *lcg, n int, span int64) []Point {
	for {
		chosen := map[Point]bool{}
		var pts []Point
		for len(pts) < n {
			p := Point{r.rangeOf(-span, span), r.rangeOf(-span, span)}
			if !chosen[p] {
				chosen[p] = true
				pts = append(pts, p)
			}
		}
		var cx, cy float64
		for _, p := range pts {
			cx += float64(p.X)
			cy += float64(p.Y)
		}
		cx /= float64(n)
		cy /= float64(n)
		sort.Slice(pts, func(i, j int) bool {
			ti := math.Atan2(float64(pts[i].Y)-cy, float64(pts[i].X)-cx)
			tj := math.Atan2(float64(pts[j].Y)-cy, float64(pts[j].X)-cx)
			if ti != tj {
				return ti < tj
			}
			return math.Hypot(float64(pts[i].X)-cx, float64(pts[i].Y)-cy) < math.Hypot(float64(pts[j].X)-cx, float64(pts[j].Y)-cy)
		})
		if r.rangeOf(0, 1) == 1 {
			pts = reversed(pts)
		}
		if isSimple(pts) {
			return pts
		}
	}
}

func gcd(a, b int64) int64 {
	if a < 0 {
		a = -a
	}
	if b < 0 {
		b = -b
	}
	for b != 0 {
		a, b = b, a%b
	}
	return a
}

func edgeLatticePoints(a, b Point) []Point {
	g := gcd(b.X-a.X, b.Y-a.Y)
	if g == 0 {
		return []Point{a}
	}
	var out []Point
	for k := int64(0); k <= g; k++ {
		out = append(out, Point{a.X + k*(b.X-a.X)/g, a.Y + k*(b.Y-a.Y)/g})
	}
	return out
}

func boxPoints(pts []Point, margin int64) []Point {
	x0, x1, y0, y1 := pts[0].X, pts[0].X, pts[0].Y, pts[0].Y
	for _, p := range pts {
		x0, x1, y0, y1 = min(x0, p.X), max(x1, p.X), min(y0, p.Y), max(y1, p.Y)
	}
	var out []Point
	for x := x0 - margin; x <= x1+margin; x++ {
		for y := y0 - margin; y <= y1+margin; y++ {
			out = append(out, Point{x, y})
		}
	}
	return out
}

func doubled(pts []Point) []Point {
	out := make([]Point, len(pts))
	for i, p := range pts {
		out[i] = Point{2 * p.X, 2 * p.Y}
	}
	return out
}

func reversed(pts []Point) []Point {
	out := make([]Point, len(pts))
	for i, p := range pts {
		out[len(pts)-1-i] = p
	}
	return out
}

// Helpers that fail the test on an unexpected error.

func area2Of(t *testing.T, poly []Point) int64 {
	t.Helper()
	v, err := PolygonArea2(poly)
	if err != nil {
		t.Fatalf("PolygonArea2(%v): %v", poly, err)
	}
	return v
}

func orientationOf(t *testing.T, poly []Point) int {
	t.Helper()
	v, err := PolygonOrientation(poly)
	if err != nil {
		t.Fatalf("PolygonOrientation(%v): %v", poly, err)
	}
	return v
}

func evenOdd(t *testing.T, p Point, poly []Point) Location {
	t.Helper()
	v, err := PointInPolygon(p, poly)
	if err != nil {
		t.Fatalf("PointInPolygon(%v, %v): %v", p, poly, err)
	}
	return v
}

func nonzero(t *testing.T, p Point, poly []Point) Location {
	t.Helper()
	v, err := PointInPolygonNonzero(p, poly)
	if err != nil {
		t.Fatalf("PointInPolygonNonzero(%v, %v): %v", p, poly, err)
	}
	return v
}

// windingOr returns the winding number, or onBoundary when it is undefined.
func windingOr(t *testing.T, p Point, poly []Point) int {
	t.Helper()
	v, err := WindingNumber(p, poly)
	if errors.Is(err, ErrOnBoundary) {
		return onBoundary
	}
	if err != nil {
		t.Fatalf("WindingNumber(%v, %v): %v", p, poly, err)
	}
	return v
}

func crossingsOf(p Point, pts []Point) []int {
	out := make([]int, len(pts))
	for i := range pts {
		c, on := edgeCrossing(p, pts[i], pts[(i+1)%len(pts)])
		if on {
			c = 99
		}
		out[i] = c
	}
	return out
}

/* ---------- tests ---------- */

func TestPinnedCases(t *testing.T) {
	if len(pinned) != 40 {
		t.Fatalf("%d pinned cases, want 40", len(pinned))
	}
	for _, c := range pinned {
		if got := area2Of(t, c.polygon); got != c.area2 {
			t.Errorf("PolygonArea2(%v) = %d, want %d", c.polygon, got, c.area2)
		}
		if got := orientationOf(t, c.polygon); got != c.orientation {
			t.Errorf("PolygonOrientation(%v) = %d, want %d", c.polygon, got, c.orientation)
		}
		for _, q := range c.queries {
			if got := evenOdd(t, q.p, c.polygon); got != q.evenOdd {
				t.Errorf("PointInPolygon(%v, %v) = %v, want %v", q.p, c.polygon, got, q.evenOdd)
			}
			if got := nonzero(t, q.p, c.polygon); got != q.nonzero {
				t.Errorf("PointInPolygonNonzero(%v, %v) = %v, want %v", q.p, c.polygon, got, q.nonzero)
			}
			if got := windingOr(t, q.p, c.polygon); got != q.winding {
				t.Errorf("WindingNumber(%v, %v) = %d, want %d", q.p, c.polygon, got, q.winding)
			}
		}
	}
}

func TestSquareAndTriangle(t *testing.T) {
	if area2Of(t, square) != 32 || orientationOf(t, square) != 2 {
		t.Error("the square has twice the area 32 and runs counterclockwise")
	}
	if area2Of(t, []Point{{0, 0}, {3, 1}, {1, 2}}) != 5 {
		t.Error("the triangle has area 2.5")
	}
	if evenOdd(t, Point{2, 2}, square) != IN || evenOdd(t, Point{5, 2}, square) != OUT || evenOdd(t, Point{4, 1}, square) != ON {
		t.Error("square: inside, outside, boundary")
	}
	if windingOr(t, Point{2, 2}, square) != 1 || windingOr(t, Point{2, 2}, reversed(square)) != -1 {
		t.Error("winding numbers 1 and -1")
	}
	if Inside.String() != "inside" || Boundary.String() != "boundary" || Outside.String() != "outside" {
		t.Error("Location names")
	}
}

func TestClockwiseRotationAndTranslation(t *testing.T) {
	r := &lcg{1}
	for k := 0; k < 200; k++ {
		poly := randomPolygon(r, int(r.rangeOf(0, 9)), 8)
		area2 := area2Of(t, poly)
		if area2Of(t, reversed(poly)) != -area2 {
			t.Fatalf("reversing %v does not negate %d", poly, area2)
		}
		for s := range poly {
			rotated := append(append([]Point{}, poly[s:]...), poly[:s]...)
			if area2Of(t, rotated) != area2 {
				t.Fatalf("rotating %v changes the area", poly)
			}
		}
		shifted := make([]Point, len(poly))
		for i, p := range poly {
			shifted[i] = Point{p.X + 37, p.Y - 21}
		}
		if area2Of(t, shifted) != area2 {
			t.Fatalf("translating %v changes the area", poly)
		}
		want := 0
		if area2 > 0 {
			want = 2
		} else if area2 < 0 {
			want = 1
		}
		if orientationOf(t, poly) != want {
			t.Fatalf("orientation of %v", poly)
		}
	}
}

func TestFanFromEveryVertex(t *testing.T) {
	r := &lcg{3}
	for k := 0; k < 300; k++ {
		n := int(r.rangeOf(3, 10))
		var poly []Point
		if k%2 == 1 {
			poly = randomSimplePolygon(r, n, 8)
		} else {
			poly = randomPolygon(r, n, 8)
		}
		area2 := area2Of(t, poly)
		for v := range poly {
			if fanArea2(poly, v) != area2 {
				t.Fatalf("fan from vertex %d of %v: %d, want %d", v, poly, fanArea2(poly, v), area2)
			}
		}
	}
}

func TestPicksTheorem(t *testing.T) {
	// 2 * area = 2I + B - 2 for a simple lattice polygon, I and B counted point by point.
	r := &lcg{4}
	for k := 0; k < 150; k++ {
		poly := randomSimplePolygon(r, int(r.rangeOf(3, 9)), 7)
		var interior, boundary int64
		for _, p := range boxPoints(poly, 0) {
			if !onBoundaryRef(p, poly) && windingByAngles(t, p, poly) != 0 {
				interior++
			}
		}
		for i := range poly {
			boundary += gcd(poly[(i+1)%len(poly)].X-poly[i].X, poly[(i+1)%len(poly)].Y-poly[i].Y)
		}
		area2 := area2Of(t, poly)
		if area2 < 0 {
			area2 = -area2
		}
		if area2 != 2*interior+boundary-2 {
			t.Fatalf("Pick's theorem fails for %v: %d != 2 * %d + %d - 2", poly, area2, interior, boundary)
		}
	}
}

func TestDegeneratePolygons(t *testing.T) {
	for _, poly := range [][]Point{{}, {{3, 3}}, {{0, 0}, {4, 2}}, {{0, 0}, {2, 0}, {4, 0}}, {{0, 0}, {2, 2}, {5, 5}, {1, 1}}} {
		if area2Of(t, poly) != 0 || orientationOf(t, poly) != 0 {
			t.Errorf("%v has no area", poly)
		}
	}
	if evenOdd(t, Point{0, 0}, nil) != OUT || windingOr(t, Point{0, 0}, nil) != 0 {
		t.Error("the empty polygon has no inside")
	}
	if evenOdd(t, Point{3, 3}, []Point{{3, 3}}) != ON || evenOdd(t, Point{3, 4}, []Point{{3, 3}}) != OUT {
		t.Error("one vertex")
	}
	segment := []Point{{0, 0}, {4, 2}}
	if evenOdd(t, Point{2, 1}, segment) != ON || evenOdd(t, Point{6, 3}, segment) != OUT {
		t.Error("two vertices: the segment is the boundary, the line beyond it is not")
	}
	for _, poly := range [][]Point{{{5, 5}}, segment, {{0, 0}, {2, 0}, {4, 0}}, {{0, 0}, {2, 2}, {5, 5}, {1, 1}}, {{1, 1}, {1, 1}, {1, 1}}} {
		big := doubled(poly)
		for _, p := range boxPoints(big, 1) {
			want := OUT
			if onBoundaryRef(p, big) {
				want = ON
			}
			if evenOdd(t, p, big) != want || nonzero(t, p, big) != want {
				t.Fatalf("%v in %v: want %v", p, big, want)
			}
		}
	}
}

func TestRepeatedAndCollinearVerticesChangeNothing(t *testing.T) {
	variants := [][]Point{
		{{0, 0}, {4, 0}, {4, 0}, {4, 4}, {0, 4}},
		{{0, 0}, {4, 0}, {4, 4}, {0, 4}, {0, 0}},
		{{0, 0}, {2, 0}, {4, 0}, {4, 4}, {0, 4}},
		{{0, 0}, {4, 0}, {4, 2}, {4, 4}, {2, 4}, {0, 4}, {0, 2}},
	}
	for _, poly := range variants {
		if area2Of(t, poly) != 32 {
			t.Errorf("%v: area changed", poly)
		}
		for _, p := range boxPoints(square, 2) {
			if evenOdd(t, p, poly) != evenOdd(t, p, square) || windingOr(t, p, poly) != windingOr(t, p, square) {
				t.Fatalf("%v in %v differs from the plain square", p, poly)
			}
		}
	}
	if area2Of(t, []Point{{0, 0}, {4, 0}, {4, 2}, {6, 2}, {4, 2}, {4, 4}, {0, 4}}) != 32 {
		t.Error("a spike of no width adds no area")
	}
}

func TestHalfOpenRule(t *testing.T) {
	// The diamond's edges: (2,0)->(4,2), (4,2)->(2,4), (2,4)->(0,2), (0,2)->(2,0).
	cases := []struct {
		p    Point
		want []int
		loc  Location
	}{
		{Point{1, 2}, []int{0, 1, 0, 0}, IN},    // through a vertex: once
		{Point{-1, 2}, []int{0, 1, -1, 0}, OUT}, // through two vertices
		{Point{-1, 0}, []int{1, 0, 0, -1}, OUT}, // through a valley: twice
		{Point{-1, 4}, []int{0, 0, 0, 0}, OUT},  // through a peak: never
	}
	for _, c := range cases {
		if got := crossingsOf(c.p, diamond); !reflect.DeepEqual(got, c.want) {
			t.Errorf("crossings of the ray from %v: %v, want %v", c.p, got, c.want)
		}
		if evenOdd(t, c.p, diamond) != c.loc {
			t.Errorf("%v in the diamond: want %v", c.p, c.loc)
		}
	}
	// Along horizontal edges.
	if evenOdd(t, Point{-1, 0}, square) != OUT || evenOdd(t, Point{-1, 4}, square) != OUT {
		t.Error("rays along the square's horizontal edges")
	}
	for p, want := range map[Point]Location{{1, 2}: IN, {-1, 2}: OUT, {3, 2}: ON, {5, 2}: OUT, {3, 3}: OUT} {
		if evenOdd(t, p, lShape) != want {
			t.Errorf("%v in the L-shape: want %v", p, want)
		}
	}
}

func TestBoundaryOnEveryVertexAndEdgePoint(t *testing.T) {
	r := &lcg{5}
	polygons := [][]Point{square, diamond, lShape, star, bowtie}
	for k := 0; k < 60; k++ {
		polygons = append(polygons, randomSimplePolygon(r, int(r.rangeOf(3, 9)), 7))
	}
	for k := 0; k < 60; k++ {
		polygons = append(polygons, randomPolygon(r, int(r.rangeOf(1, 9)), 7))
	}
	for _, poly := range polygons {
		for _, target := range [][]Point{poly, doubled(poly)} {
			for i := range target {
				for _, p := range edgeLatticePoints(target[i], target[(i+1)%len(target)]) {
					if evenOdd(t, p, target) != ON || nonzero(t, p, target) != ON || windingOr(t, p, target) != onBoundary {
						t.Fatalf("%v is on the boundary of %v", p, target)
					}
				}
			}
		}
	}
}

func TestAgainstAngleSum(t *testing.T) {
	r := &lcg{6}
	for k := 0; k < 120; k++ {
		poly := doubled(randomSimplePolygon(r, int(r.rangeOf(3, 9)), 6))
		inner := 1
		if orientationOf(t, poly) == 1 {
			inner = -1
		}
		for _, p := range boxPoints(poly, 1) {
			if onBoundaryRef(p, poly) {
				if evenOdd(t, p, poly) != ON || nonzero(t, p, poly) != ON {
					t.Fatalf("%v is on the boundary of %v", p, poly)
				}
				continue
			}
			w := windingByAngles(t, p, poly)
			want := OUT
			if w != 0 {
				want = IN
			}
			if (w != 0 && w != inner) || windingOr(t, p, poly) != w || evenOdd(t, p, poly) != want || nonzero(t, p, poly) != want {
				t.Fatalf("%v in the simple polygon %v: angle sum %d", p, poly, w)
			}
		}
	}
	disagreements := 0
	for k := 0; k < 150; k++ {
		poly := doubled(randomPolygon(r, int(r.rangeOf(3, 9)), 5))
		for _, p := range boxPoints(poly, 1) {
			if onBoundaryRef(p, poly) {
				if evenOdd(t, p, poly) != ON || nonzero(t, p, poly) != ON {
					t.Fatalf("%v is on the boundary of %v", p, poly)
				}
				continue
			}
			w := windingByAngles(t, p, poly)
			wantEvenOdd, wantNonzero := OUT, OUT
			if w%2 != 0 {
				wantEvenOdd = IN
			}
			if w != 0 {
				wantNonzero = IN
			}
			if windingOr(t, p, poly) != w || evenOdd(t, p, poly) != wantEvenOdd || nonzero(t, p, poly) != wantNonzero {
				t.Fatalf("%v in %v: angle sum %d", p, poly, w)
			}
			if wantEvenOdd != wantNonzero {
				disagreements++
			}
		}
	}
	if disagreements == 0 {
		t.Error("the two rules should disagree somewhere on self-intersecting polygons")
	}
}

func TestPentagramAndFigureEight(t *testing.T) {
	centre := Point{0, 0}
	if area2Of(t, star) != 74 || evenOdd(t, centre, star) != OUT || windingOr(t, centre, star) != 2 || nonzero(t, centre, star) != IN {
		t.Error("the pentagram's centre: crossed twice (outside), wound around twice (inside)")
	}
	if windingOr(t, centre, reversed(star)) != -2 {
		t.Error("the reversed pentagram winds -2 times")
	}
	for _, tip := range []Point{{0, 4}, {-3, 0}, {2, -3}} {
		if evenOdd(t, tip, star) != IN || windingOr(t, tip, star) != 1 {
			t.Errorf("tip %v", tip)
		}
	}
	if area2Of(t, bowtie) != 0 || orientationOf(t, bowtie) != 0 {
		t.Error("the figure eight's loops cancel")
	}
	if windingOr(t, Point{1, 2}, bowtie) != 1 || windingOr(t, Point{3, 2}, bowtie) != -1 || evenOdd(t, Point{2, 2}, bowtie) != ON {
		t.Error("the figure eight's loops wind +1 and -1, and cross at (2, 2)")
	}
}

func TestTheBound(t *testing.T) {
	sq := []Point{{-bound, -bound}, {bound, -bound}, {bound, bound}, {-bound, bound}}
	if area2Of(t, sq) != 8_000_000_000_000_000_000 {
		t.Error("the largest simple polygon fits")
	}
	twice := append(append([]Point{}, sq...), sq...)
	for _, poly := range [][]Point{twice, reversed(twice)} {
		if _, err := PolygonArea2(poly); !errors.Is(err, ErrOverflow) || !strings.Contains(err.Error(), "polygon of 8 vertices") {
			t.Errorf("wound twice: want ErrOverflow, got %v", err)
		}
	}
	if orientationOf(t, twice) != 2 || orientationOf(t, reversed(twice)) != 1 {
		t.Error("the sign of the 128-bit sum is still known")
	}
	// Around twice and back twice: the running sum reaches 16 * 10^18, past 2^63 - 1, and
	// returns to 0. The 128-bit sum gets it exactly.
	backwards := []Point{sq[0], sq[3], sq[2], sq[1]}
	thereAndBack := append(append(append([]Point{}, twice...), backwards...), backwards...)
	if area2Of(t, thereAndBack) != 0 || orientationOf(t, thereAndBack) != 0 {
		t.Error("there and back: 0")
	}
	if CrossProduct(Point{-bound, -bound}, Point{bound, -bound}, Point{bound, bound}) != 4_000_000_000_000_000_000 {
		t.Error("the cross product at the bound")
	}
	if evenOdd(t, Point{bound - 1, -bound + 1}, sq) != IN || evenOdd(t, Point{bound, bound}, sq) != ON {
		t.Error("the square at the bound")
	}
	triangle := []Point{{-bound, -bound}, {bound, -bound}, {bound, bound}}
	if evenOdd(t, Point{bound - 1, bound - 2}, triangle) != IN || evenOdd(t, Point{bound - 2, bound - 1}, triangle) != OUT || evenOdd(t, Point{bound - 1, bound - 1}, triangle) != ON {
		t.Error("the triangle at the bound")
	}
	// One past the bound, in a vertex or in the query point.
	type errCheck struct {
		err  error
		text string
	}
	var checks []errCheck
	_, err := PolygonArea2([]Point{{0, 0}, {bound + 1, 0}, {0, 1}})
	checks = append(checks, errCheck{err, "vertex 1 (1000000001, 0)"})
	_, err = PolygonOrientation([]Point{{0, -bound - 1}})
	checks = append(checks, errCheck{err, "vertex 0"})
	_, err = PointInPolygon(Point{0, bound + 1}, sq)
	checks = append(checks, errCheck{err, "point (0, 1000000001)"})
	_, err = WindingNumber(Point{-bound - 1, 0}, sq)
	checks = append(checks, errCheck{err, "outside -10^9..10^9"})
	_, err = PointInPolygonNonzero(Point{0, 0}, []Point{{0, 0}, {bound + 1, bound + 1}})
	checks = append(checks, errCheck{err, "vertex 1"})
	for _, c := range checks {
		if !errors.Is(c.err, ErrCoordinateRange) || !strings.Contains(c.err.Error(), c.text) {
			t.Errorf("want ErrCoordinateRange mentioning %q, got %v", c.text, c.err)
		}
	}
}

func TestWindingNumberErrors(t *testing.T) {
	_, err := WindingNumber(Point{4, 1}, square)
	if !errors.Is(err, ErrOnBoundary) || !strings.Contains(err.Error(), "point (4, 1)") {
		t.Errorf("want ErrOnBoundary for (4, 1), got %v", err)
	}
	if _, err := WindingNumber(Point{3, 3}, []Point{{3, 3}}); !errors.Is(err, ErrOnBoundary) {
		t.Errorf("want ErrOnBoundary on the single vertex, got %v", err)
	}
}

func TestPointOnSegment(t *testing.T) {
	if !PointOnSegment(Point{1, 0}, Point{0, 0}, Point{2, 0}) || PointOnSegment(Point{3, 0}, Point{0, 0}, Point{2, 0}) ||
		PointOnSegment(Point{1, 1}, Point{0, 0}, Point{2, 0}) || !PointOnSegment(Point{2, 2}, Point{2, 2}, Point{2, 2}) {
		t.Error("PointOnSegment on the named cases")
	}
	r := &lcg{9}
	for k := 0; k < 2000; k++ {
		p := Point{r.rangeOf(-4, 4), r.rangeOf(-4, 4)}
		a := Point{r.rangeOf(-4, 4), r.rangeOf(-4, 4)}
		b := Point{r.rangeOf(-4, 4), r.rangeOf(-4, 4)}
		if PointOnSegment(p, a, b) != onSegmentByDot(p, a, b) {
			t.Fatalf("PointOnSegment(%v, %v, %v)", p, a, b)
		}
	}
}
