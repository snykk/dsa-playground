// Polygon Area and Point in Polygon
//
// A polygon is a list of vertices v0, ..., v(n-1) with integer coordinates; its edges are
// v0 -> v1, ..., v(n-1) -> v0. PolygonArea2 returns twice its signed area by the shoelace
// formula (positive counterclockwise, negative clockwise, 0 without area); the area itself is
// |area2| / 2, a whole number or a half. PointInPolygon (ray casting, the even-odd rule) and
// PointInPolygonNonzero (the winding number, the nonzero rule) send a ray from the point to
// the right and look at the edges that cross it, with the half-open rule: an edge counts only
// when exactly one endpoint is strictly above the point. A point on an edge or a vertex is
// found exactly first and reported as Boundary.
//
// The bound: every coordinate, of the vertices and of the query point, must satisfy
// |x|, |y| <= 10^9 (an error wrapping ErrCoordinateRange otherwise). Then every cross product
// the point tests form multiplies differences of at most 2 * 10^9: each product is at most
// 4 * 10^18 and their difference at most 8 * 10^18 < 2^63 - 1, so an int64 holds it exactly.
// Every shoelace term x_i * y_(i+1) - x_(i+1) * y_i stays within 2 * 10^18. The terms are
// added in 128 bits, two words joined with bits.Add64, because the running sum can leave 64
// bits even when the total fits. The total of a simple polygon fits (at most 8 * 10^18); one
// that winds around a region twice or more can exceed 2^63 - 1, and PolygonArea2 then returns
// an error wrapping ErrOverflow instead of wrapping around.
package main

import (
	"errors"
	"fmt"
	"math/bits"
)

// Point is a point with integer coordinates.
type Point struct {
	X, Y int64
}

// Location says where a point lies relative to a polygon.
type Location int

const (
	Outside Location = iota
	Boundary
	Inside
)

func (l Location) String() string {
	switch l {
	case Outside:
		return "outside"
	case Boundary:
		return "boundary"
	case Inside:
		return "inside"
	}
	return fmt.Sprintf("Location(%d)", int(l))
}

// MaxCoordinate is the largest coordinate the polygon functions accept, in absolute value.
const MaxCoordinate = 1_000_000_000

var (
	// ErrCoordinateRange: a vertex or the query point has a coordinate beyond MaxCoordinate.
	ErrCoordinateRange = errors.New("coordinate outside -10^9..10^9")
	// ErrOverflow: twice the area does not fit in an int64.
	ErrOverflow = errors.New("twice the area does not fit in 64 bits")
	// ErrOnBoundary: the winding number of a point on the boundary is undefined.
	ErrOnBoundary = errors.New("the point is on the boundary, where the winding number is undefined")
)

// CrossProduct of vectors OA and OB: twice the signed area of the triangle OAB. Positive if
// O -> A -> B turns counterclockwise, negative if clockwise, 0 if collinear. Exact for
// coordinates within the bound.
func CrossProduct(o, a, b Point) int64 {
	return (a.X-o.X)*(b.Y-o.Y) - (a.Y-o.Y)*(b.X-o.X)
}

// withinBox reports whether p lies in the bounding box of a and b.
func withinBox(a, b, p Point) bool {
	return min(a.X, b.X) <= p.X && p.X <= max(a.X, b.X) && min(a.Y, b.Y) <= p.Y && p.Y <= max(a.Y, b.Y)
}

// PointOnSegment reports whether p lies on the segment from a to b, ends included (exact; a
// zero-length segment is a single point). The box comes first, so a point far from the
// segment costs no cross product.
func PointOnSegment(p, a, b Point) bool {
	return withinBox(a, b, p) && CrossProduct(a, b, p) == 0
}

func inRange(p Point) bool {
	return -MaxCoordinate <= p.X && p.X <= MaxCoordinate && -MaxCoordinate <= p.Y && p.Y <= MaxCoordinate
}

func checkPolygon(polygon []Point) error {
	for i, v := range polygon {
		if !inRange(v) {
			return fmt.Errorf("vertex %d (%d, %d): %w", i, v.X, v.Y, ErrCoordinateRange)
		}
	}
	return nil
}

func checkQuery(p Point) error {
	if !inRange(p) {
		return fmt.Errorf("point (%d, %d): %w", p.X, p.Y, ErrCoordinateRange)
	}
	return nil
}

// add128 adds the int64 t to the signed 128-bit number hi * 2^64 + lo. t >> 63 is t's high
// word (-1 for a negative t, else 0), and bits.Add64 carries out of the low word.
func add128(hi int64, lo uint64, t int64) (int64, uint64) {
	sum, carry := bits.Add64(lo, uint64(t), 0)
	return hi + t>>63 + int64(carry), sum
}

// shoelaceSum returns the shoelace sum as a 128-bit number (hi, lo). Each term is at most
// 2 * 10^18 in absolute value, so the high word cannot overflow.
func shoelaceSum(polygon []Point) (int64, uint64, error) {
	if err := checkPolygon(polygon); err != nil {
		return 0, 0, err
	}
	n := len(polygon)
	var hi int64
	var lo uint64
	for i := 0; i < n; i++ {
		a, b := polygon[i], polygon[(i+1)%n]
		hi, lo = add128(hi, lo, a.X*b.Y-b.X*a.Y) // each product <= 10^18: the term fits in 64 bits
	}
	return hi, lo, nil
}

// PolygonArea2 returns twice the signed area: positive if the vertices run counterclockwise,
// negative if clockwise, 0 without area (fewer than three vertices, all collinear, loops that
// cancel). Errors wrap ErrCoordinateRange beyond the bound and ErrOverflow when the result
// does not fit in an int64. O(n).
func PolygonArea2(polygon []Point) (int64, error) {
	hi, lo, err := shoelaceSum(polygon)
	if err != nil {
		return 0, err
	}
	// The 128-bit number fits in an int64 exactly when the high word is the sign of the low one.
	if hi != int64(lo)>>63 {
		return 0, fmt.Errorf("polygon of %d vertices: %w: the boundary winds around a region more than once", len(polygon), ErrOverflow)
	}
	return int64(lo), nil
}

// PolygonOrientation returns 0 without area, 1 clockwise, 2 counterclockwise (the codes of
// orientation() in Point, Line and Circle). It reads the sign of the 128-bit sum, so it never
// overflows. O(n).
func PolygonOrientation(polygon []Point) (int, error) {
	hi, lo, err := shoelaceSum(polygon)
	if err != nil {
		return 0, err
	}
	switch {
	case hi == 0 && lo == 0:
		return 0, nil
	case hi < 0:
		return 1, nil
	default:
		return 2, nil
	}
}

// edgeCrossing tells how the edge a -> b meets the ray from p to the right: on is true if p
// lies on the edge; otherwise crossing is +1 if the edge crosses the ray going up, -1 going
// down, 0 if it does not cross it. Half-open rule: the edge can cross only if exactly one
// endpoint is strictly above p. At most one cross product.
func edgeCrossing(p, a, b Point) (crossing int, on bool) {
	aAbove, bAbove := a.Y > p.Y, b.Y > p.Y
	if aAbove == bAbove {
		// The edge does not straddle the line y = p.Y: it cannot cross the ray, but p may lie on it.
		return 0, PointOnSegment(p, a, b)
	}
	side := CrossProduct(a, b, p) // > 0: p is left of the edge, seen from a
	switch {
	case side == 0:
		return 0, true // on the edge's line, between its ends in y
	case bAbove && side > 0:
		return 1, false // an upward edge crosses right of p when p is left of it
	case !bAbove && side < 0:
		return -1, false // a downward edge, when p is right of it
	}
	return 0, false
}

// PointInPolygon is ray casting with the even-odd rule: Boundary on an edge or a vertex, else
// Inside if the ray crosses the boundary an odd number of times. A polygon whose vertices all
// lie on one line has no inside; an empty one gives Outside. Errors wrap ErrCoordinateRange beyond the bound. O(n).
func PointInPolygon(p Point, polygon []Point) (Location, error) {
	if err := checkQuery(p); err != nil {
		return Outside, err
	}
	if err := checkPolygon(polygon); err != nil {
		return Outside, err
	}
	n := len(polygon)
	inside := false
	for i := 0; i < n; i++ {
		crossing, on := edgeCrossing(p, polygon[i], polygon[(i+1)%n])
		if on {
			return Boundary, nil
		}
		if crossing != 0 {
			inside = !inside
		}
	}
	if inside {
		return Inside, nil
	}
	return Outside, nil
}

// windingOrBoundary returns the sum of the signed crossings, or on = true if p is on the boundary.
func windingOrBoundary(p Point, polygon []Point) (winding int, on bool) {
	n := len(polygon)
	for i := 0; i < n; i++ {
		crossing, onEdge := edgeCrossing(p, polygon[i], polygon[(i+1)%n])
		if onEdge {
			return 0, true
		}
		winding += crossing
	}
	return winding, false
}

// WindingNumber returns how many times the boundary winds around p, counterclockwise turns
// positive. Errors wrap ErrOnBoundary if p is on the boundary (undefined there) and
// ErrCoordinateRange beyond the bound. O(n).
func WindingNumber(p Point, polygon []Point) (int, error) {
	if err := checkQuery(p); err != nil {
		return 0, err
	}
	if err := checkPolygon(polygon); err != nil {
		return 0, err
	}
	winding, on := windingOrBoundary(p, polygon)
	if on {
		return 0, fmt.Errorf("point (%d, %d): %w", p.X, p.Y, ErrOnBoundary)
	}
	return winding, nil
}

// PointInPolygonNonzero is the nonzero rule: Boundary on an edge or a vertex, else Inside if
// the winding number is not 0. Errors wrap ErrCoordinateRange beyond the bound. O(n).
func PointInPolygonNonzero(p Point, polygon []Point) (Location, error) {
	if err := checkQuery(p); err != nil {
		return Outside, err
	}
	if err := checkPolygon(polygon); err != nil {
		return Outside, err
	}
	winding, on := windingOrBoundary(p, polygon)
	switch {
	case on:
		return Boundary, nil
	case winding != 0:
		return Inside, nil
	}
	return Outside, nil
}

func areaText(area2 int64) string {
	if area2 < 0 {
		area2 = -area2
	}
	if area2%2 == 1 {
		return fmt.Sprintf("%d.5", area2/2)
	}
	return fmt.Sprintf("%d", area2/2)
}

func main() {
	square := []Point{{0, 0}, {4, 0}, {4, 4}, {0, 4}}
	area2, _ := PolygonArea2(square)
	orientation, _ := PolygonOrientation(square)
	fmt.Printf("Square: twice the signed area %d, area %s, orientation %d (2 = counterclockwise)\n", area2, areaText(area2), orientation)
	for _, q := range []Point{{2, 2}, {4, 1}, {5, 2}, {-1, 0}} {
		loc, _ := PointInPolygon(q, square)
		fmt.Printf("  (%d, %d): %v\n", q.X, q.Y, loc)
	}

	triangle := []Point{{0, 0}, {3, 1}, {1, 2}}
	area2, _ = PolygonArea2(triangle)
	fmt.Printf("Triangle: twice the area %d, area %s\n", area2, areaText(area2))

	// A pentagram drawn in one stroke: the even-odd and nonzero rules disagree on its centre.
	star := []Point{{0, 5}, {-3, -4}, {5, 1}, {-5, 1}, {3, -4}}
	centre := Point{0, 0}
	evenOdd, _ := PointInPolygon(centre, star)
	winding, _ := WindingNumber(centre, star)
	nonzero, _ := PointInPolygonNonzero(centre, star)
	fmt.Printf("Pentagram centre: even-odd %v, winding number %d, nonzero %v\n", evenOdd, winding, nonzero)

	const b = MaxCoordinate
	wound := []Point{{-b, -b}, {b, -b}, {b, b}, {-b, b}, {-b, -b}, {b, -b}, {b, b}, {-b, b}}
	if _, err := PolygonArea2(wound); err != nil {
		fmt.Println("The square at the bound, wound twice:", err)
	}
}
