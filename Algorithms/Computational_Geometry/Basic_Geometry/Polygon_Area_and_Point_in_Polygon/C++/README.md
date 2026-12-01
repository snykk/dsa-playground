# Polygon Area and Point in Polygon -- C++ Implementation

Twice the signed area by the shoelace formula, the orientation, and point in polygon by ray casting and by the winding number, on `long long` coordinates up to 10^9 with the area summed in `__int128`. See the [topic README](../README.md) for the idea, the half-open rule, a trace and why 10^9 is the bound.

## Files

| File | Contents |
|------|----------|
| `polygon_area_and_point_in_polygon.cpp` | `Point`, `Location`, `locationName`, `kMaxCoordinate`, `crossProduct`, `pointOnSegment`, `polygonArea2`, `polygonOrientation`, `pointInPolygon`, `windingNumber`, `pointInPolygonNonzero`, the internal `edgeCrossing`, and a demo `main()` (compiled out with `-DIS_TEST_BUILD`) |
| `polygon_area_and_point_in_polygon_test.cpp` | assert-based tests: the 40 polygons and 165 query points the Python code computes; the area against triangle fans and Pick's theorem; both point tests against a winding number summed from angles on seeded random polygons; the boundary on every vertex and edge point; the half-open rule edge by edge; the pentagram and the figure eight; the degenerate polygons; the bound (10^9 accepted, 10^9 + 1 rejected, the 128-bit sum, the overflow); the errors |

## API

| Function | Description |
|----------|-------------|
| `struct Point { long long x, y; }` | a point; `==` compares both coordinates |
| `enum class Location { Outside, Boundary, Inside }` | where a point lies; `locationName` gives `"outside"`, `"boundary"`, `"inside"` |
| `long long crossProduct(const Point& o, const Point& a, const Point& b)` | positive for a left turn; exact within the bound |
| `bool pointOnSegment(const Point& p, const Point& a, const Point& b)` | `p` on the segment `ab`, ends included |
| `long long polygonArea2(const std::vector<Point>& polygon)` | twice the signed area; `std::out_of_range` beyond the bound, `std::overflow_error` if it does not fit in a `long long`; O(n) |
| `int polygonOrientation(const std::vector<Point>& polygon)` | 0 no area, 1 clockwise, 2 counterclockwise; never overflows; O(n) |
| `Location pointInPolygon(const Point& p, const std::vector<Point>& polygon)` | ray casting, the even-odd rule; O(n) |
| `long long windingNumber(const Point& p, const std::vector<Point>& polygon)` | counterclockwise turns positive; `std::invalid_argument` if `p` is on the boundary; O(n) |
| `Location pointInPolygonNonzero(const Point& p, const std::vector<Point>& polygon)` | the winding number, the nonzero rule; O(n) |

## C++-Specific Notes

- **The bound, `kMaxCoordinate = 10^9`.** Every vertex and the query point are checked first; a coordinate beyond it throws `std::out_of_range` naming the vertex. Within it, a cross product multiplies differences of at most `2 * 10^9`, so it stays below `8 * 10^18 < 2^63 - 1` and needs no wider type.
- **The sum in `__int128`**, a GCC and Clang extension. Each shoelace term fits in a `long long`, but the running sum can pass `2^63 - 1` and come back: the test that goes around a square at the bound twice and back twice would overflow a `long long` accumulator, which the sanitizer build (`-fsanitize=undefined`) reports. The result is then checked against the `long long` range: a simple polygon always fits (at most `8 * 10^18`), the square wound twice throws.
- **Exceptions**, as the other C++ topics: `std::out_of_range`, `std::overflow_error`, and `std::invalid_argument` for the winding number on the boundary. The message names the point.
- `edgeCrossing` returns `std::optional<int>`: empty when the point is on the edge. It is `static`; the test reaches it because it includes the `.cpp` file.

## How to Run

```bash
g++ -std=c++17 -O2 -Wall -DIS_TEST_BUILD polygon_area_and_point_in_polygon_test.cpp -o test && ./test
g++ -std=c++17 -O2 polygon_area_and_point_in_polygon.cpp -o demo && ./demo
```

## Key Takeaways

- Bound the coordinates, then every cross product fits in 64 bits.
- Add the shoelace terms in 128 bits and check the total; never let a signed sum wrap.
- One `std::optional` per edge carries both answers: on the edge, or the signed crossing.
