# Sweep Line -- C++ Implementation

The Shamos-Hoey test with a `std::set` as the status, and the area of a union of rectangles with a segment tree, on `long long` coordinates up to 10^9. See the [topic README](../README.md) for the idea, why testing neighbours is enough, the traces and why 10^9 is the bound.

## Files

| File | Contents |
|------|----------|
| `sweep_line.cpp` | `Point`, `Segment`, `Rectangle`, `SweepResult`, `UnionResult`, `kMaxCoordinate`, `crossProduct`, `segmentsIntersect`, `compareSegments`, `shamosHoey`, `findIntersectingPair`, `anySegmentsIntersect`, `CoverTree`, `rectangleUnionSweep`, `rectangleUnionArea`, the internal `sweepEvents`, and a demo `main()` (compiled out with `-DIS_TEST_BUILD`) |
| `sweep_line_test.cpp` | assert-based tests: the 28 segment sets and 16 rectangle sets the Python code computes; the predicate against a parametric test; Shamos-Hoey against a brute force over all pairs on seeded random degenerate sets; `compareSegments` against exact heights (fractions in `__int128`) at every event; the degenerate rules, the event order and the tie rule; invariance; the union against the compressed grid, inclusion-exclusion and unit squares; the work; the bound (10^9 accepted, 10^9 + 1 rejected) and the errors |

## API

| Function | Description |
|----------|-------------|
| `struct Point { long long x, y; }`, `struct Segment { Point a, b; }`, `struct Rectangle { long long x1, y1, x2, y2; }` | the input; `Point` has `==` and the (x, y) order `<` |
| `long long crossProduct(const Point& o, const Point& a, const Point& b)` | positive when `b` is left of `o -> a`; exact within the bound |
| `bool segmentsIntersect(const Segment& s, const Segment& t)` | the closed segments share a point |
| `SweepResult shamosHoey(const std::vector<Segment>&)` | `pair` (`std::optional<std::pair<int, int>>`, smaller index first), `events`, `checks`, `comparisons`; `std::out_of_range` beyond the bound; O(n log n) |
| `std::optional<std::pair<int, int>> findIntersectingPair(const std::vector<Segment>&)` | the pair, or `std::nullopt` |
| `bool anySegmentsIntersect(const std::vector<Segment>&)` | whether two segments share a point |
| `UnionResult rectangleUnionSweep(const std::vector<Rectangle>&)` | `area`, `events`, `visits`; `std::out_of_range` beyond the bound, `std::invalid_argument` for `x1 > x2` or `y1 > y2`; O(n log n) |
| `long long rectangleUnionArea(const std::vector<Rectangle>&)` | the area covered by at least one rectangle |

## C++-Specific Notes

- **The status is a `std::set<int, StatusOrder>`**, a red-black tree of segment indices whose comparator calls `compareSegments` and counts the calls. An insert finds its place with `lower_bound`, reads the neighbours there and inserts with that position as the hint; each segment keeps the iterator, so a removal reads its neighbours and erases it with no comparison. The comparator needs no sweep position: it compares at the two segments' common left x.
- **The order must be total.** Two segments with equal heights at that x are ordered by index; without it, `std::set` would take a duplicate segment for one already there and not insert it.
- **The comparison counts depend on the library.** GCC's libstdc++ (CI) made about 1.1 n log2(n) comparisons on the topic README's inputs and Clang's libc++ (macOS) about 1.5 n log2(n); the trace's three segments take 7 and 8. So the tests pin the pair, the events and the pair tests, and only bound the comparisons.
- **The bound, `kMaxCoordinate = 10^9`.** Every coordinate is checked first. Within it a cross product stays below `8 * 10^18 < 2^63 - 1` and an area below `4 * 10^18`, so no wider type is needed; the test of the square at the bound checks `4000000000000000000`.
- **Exceptions**, as the other C++ topics: `std::out_of_range` names the segment or rectangle, `std::invalid_argument` the rectangle whose corners are swapped.

## How to Run

```bash
g++ -std=c++17 -O2 -Wall -DIS_TEST_BUILD sweep_line_test.cpp -o test && ./test
g++ -std=c++17 -O2 sweep_line.cpp -o demo && ./demo
```

## Key Takeaways

- A `std::set` with a comparator that needs no global state is a ready status structure.
- Keep each element's iterator: a removal then costs no comparison and finds both neighbours at once.
- Bound the coordinates, and every product and area fits in 64 bits.
