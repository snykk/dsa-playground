# Sweep Line -- Go Implementation

The Shamos-Hoey test with a treap as the status, the same as the Python version's, and the area of a union of rectangles with a segment tree, on `int64` coordinates up to 10^9. See the [topic README](../README.md) for the idea, why testing neighbours is enough, the traces and why 10^9 is the bound.

## Files

| File | Contents |
|------|----------|
| `main.go` | `Point`, `Segment`, `Rectangle`, `SweepResult`, `UnionResult`, `MaxCoordinate`, `ErrCoordinateRange`, `ErrInvalidRectangle`, `CrossProduct`, `SegmentsIntersect`, `ShamosHoey`, `FindIntersectingPair`, `AnySegmentsIntersect`, `RectangleUnionSweep`, `RectangleUnionArea`, the internal `sweepEvents`, `compareSegments`, `statusTreap` and `coverTree`, and a demo `main` |
| `main_test.go` | 12 tests: the 28 segment sets (with Python's comparison counts) and 16 rectangle sets the Python code computes; the predicate against a parametric test; Shamos-Hoey against a brute force over all pairs on seeded random degenerate sets; the treap's order against exact heights (`math/big` fractions) and its heap after every event; the degenerate rules, the event order and the tie rule; invariance; the union against the compressed grid, inclusion-exclusion and unit squares; the work; the bound and the errors |
| `go.mod` | module `sweep_line`, Go 1.22 (for `cmp.Or`) |

## API

| Function | Description |
|----------|-------------|
| `Point{X, Y}`, `Segment{A, B}`, `Rectangle{X1, Y1, X2, Y2}` | the input, `int64` coordinates |
| `CrossProduct(o, a, b Point) int64` | positive when `b` is left of `o -> a`; exact within the bound |
| `SegmentsIntersect(s, t Segment) bool` | the closed segments share a point |
| `ShamosHoey(segments []Segment) (SweepResult, error)` | `Found`, `I < J`, `Events`, `Checks`, `Comparisons`; an error wrapping `ErrCoordinateRange` beyond the bound; O(n log n) expected |
| `FindIntersectingPair(segments []Segment) (i, j int, found bool, err error)` | the pair |
| `AnySegmentsIntersect(segments []Segment) (bool, error)` | whether two segments share a point |
| `RectangleUnionSweep(rectangles []Rectangle) (UnionResult, error)` | `Area`, `Events`, `Visits`; an error wrapping `ErrCoordinateRange` or `ErrInvalidRectangle`; O(n log n) |
| `RectangleUnionArea(rectangles []Rectangle) (int64, error)` | the area covered by at least one rectangle |

## Go-Specific Notes

- **The status is a treap** (`statusTreap`), because the standard library has no balanced tree: split and merge on nodes with a segment index and a priority. The priorities come from `state = state*6364136223846793005 + 1442695040888963407`, shifted right by 33, from the seed 20261128: the Python version's generator, so the two build the same trees and make the same comparisons, which the tests pin (`Comparisons` in every pinned case; also checked on 304 inputs up to 64,000 segments).
- **Errors, not panics.** Every function that takes coordinates checks the bound first and returns an error that wraps `ErrCoordinateRange` or `ErrInvalidRectangle` and names the segment or rectangle; test with `errors.Is`.
- **`uint64` arithmetic wraps by definition**, which is what the generator needs; every geometric value is an `int64` that the bound keeps below `8 * 10^18`.
- `sweepEvents` sorts with `slices.SortFunc` and `cmp.Or` on (x, kind, y, index), the order Python gets from sorting tuples.

## How to Run

```bash
cd "Algorithms/Computational_Geometry/Advanced_Geometry/Sweep_Line/Go"
go test ./...
go run .
```

## Key Takeaways

- A treap is a short balanced tree to write when the standard library has none: split, merge and random priorities.
- A fixed generator makes the tree, and every count, reproducible across languages.
- Return an error that wraps a sentinel, so callers can tell a bad coordinate from a bad rectangle.
