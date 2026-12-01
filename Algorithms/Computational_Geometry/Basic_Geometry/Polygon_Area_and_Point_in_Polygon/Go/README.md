# Polygon Area and Point in Polygon -- Go Implementation

Twice the signed area by the shoelace formula, the orientation, and point in polygon by ray casting and by the winding number, on `int64` coordinates up to 10^9 with the area summed in 128 bits from `math/bits`. See the [topic README](../README.md) for the idea, the half-open rule, a trace and why 10^9 is the bound.

## Files

| File | Contents |
|------|----------|
| `main.go` | `Point`, `Location` (with `String`), `MaxCoordinate`, `CrossProduct`, `PointOnSegment`, `PolygonArea2`, `PolygonOrientation`, `PointInPolygon`, `WindingNumber`, `PointInPolygonNonzero`, the errors `ErrCoordinateRange`, `ErrOverflow` and `ErrOnBoundary`, the internal `add128` and `edgeCrossing`, and a demo in `main` |
| `main_test.go` | the 40 polygons and 165 query points the Python code computes; the area against triangle fans and Pick's theorem; both point tests against a winding number summed from angles on seeded random polygons; the boundary on every vertex and edge point; the half-open rule edge by edge; the pentagram and the figure eight; the degenerate polygons; the bound (10^9 accepted, 10^9 + 1 rejected, the 128-bit sum, the overflow); the errors |
| `go.mod` | module file (Go 1.21, for the built-in `min` and `max`) |

## API

| Function | Description |
|----------|-------------|
| `type Point struct{ X, Y int64 }` | a point |
| `type Location int` | `Outside`, `Boundary`, `Inside`; `String()` gives `"outside"`, `"boundary"`, `"inside"` |
| `CrossProduct(o, a, b Point) int64` | positive for a left turn; exact within the bound |
| `PointOnSegment(p, a, b Point) bool` | `p` on the segment `ab`, ends included |
| `PolygonArea2(polygon []Point) (int64, error)` | twice the signed area; an error wrapping `ErrCoordinateRange` or `ErrOverflow`; O(n) |
| `PolygonOrientation(polygon []Point) (int, error)` | 0 no area, 1 clockwise, 2 counterclockwise; never overflows; O(n) |
| `PointInPolygon(p Point, polygon []Point) (Location, error)` | ray casting, the even-odd rule; O(n) |
| `WindingNumber(p Point, polygon []Point) (int, error)` | counterclockwise turns positive; an error wrapping `ErrOnBoundary` if `p` is on the boundary; O(n) |
| `PointInPolygonNonzero(p Point, polygon []Point) (Location, error)` | the winding number, the nonzero rule; O(n) |

## Go-Specific Notes

- **The bound, `MaxCoordinate = 1_000_000_000`.** Every vertex and the query point are checked first; beyond it the error wraps `ErrCoordinateRange` and names the vertex: `vertex 1 (1000000001, 0): coordinate outside -10^9..10^9`. Within it, a cross product stays below `8 * 10^18 < 2^63 - 1`.
- **128 bits from two words.** `add128` keeps the sum as a signed high word and an unsigned low word: `bits.Add64` adds the term to the low word and returns the carry, and the term's own high word is `t >> 63` (-1 for a negative term, else 0). The total fits in an `int64` exactly when the high word equals `int64(lo) >> 63`, the sign of the low word; otherwise `PolygonArea2` returns `ErrOverflow`. Go's integers wrap silently on overflow, so without the high word an overflow would go unnoticed.
- **Errors, not panics**, as the other Go topics: callers test them with `errors.Is`. A failed call returns `Outside` or 0 with the error.
- `edgeCrossing` returns `(crossing int, on bool)`; the tests are in package `main`, so they call it directly.

## How to Run

```bash
go test ./...
go run .
```

## Key Takeaways

- Bound the coordinates, then every cross product fits in an `int64`.
- `bits.Add64` and a sign-extended high word make a 128-bit sum in two lines.
- Report the overflow: Go would wrap it without a word.
