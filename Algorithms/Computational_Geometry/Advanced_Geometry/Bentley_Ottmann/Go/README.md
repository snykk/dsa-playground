# Bentley-Ottmann -- Go Implementation

Every intersection point of n closed segments with a sweep line, as exact fractions of `int64`, with all the segments through each point. See the [topic README](../README.md) for the idea, what is reported for overlaps, the trace and why 10^6 is the bound.

## Files

| File | Contents |
|------|----------|
| `main.go` | `Point`, `Segment`, `Fraction`, `Intersection`, `SweepResult`, `MaxCoordinate`, `ErrCoordinateRange`, `BentleyOttmann`, `FindIntersections`, the internal `int128`, `eventPoint`, `crossing`, `sideOf`, `eventQueue` and `statusTreap`, and a demo `main` |
| `main_test.go` | 9 tests: the 42 segment sets and the 6 larger inputs the Python code computes, with every point and count; the degenerate rules; the sweep against an independent brute force over all pairs (`math/big` fractions), on 4,000 seeded random sets and on 200 sets at the bound; any order of the input and of the ends; the order, the cut and the depth of the status; the 128-bit arithmetic against `math/big`; the errors |
| `go.mod` | module `bentley_ottmann`, Go 1.22 |

## API

| Function | Description |
|----------|-------------|
| `Point{X, Y}`, `Segment{A, B}` | the input, `int64` coordinates |
| `Fraction{Num, Den}` | reduced, `Den > 0`; prints as `24/7`, or `2` for a whole number |
| `Intersection{X, Y, Segments}` | a point and the indices of all segments through it, increasing |
| `BentleyOttmann(segments []Segment) (SweepResult, error)` | `Intersections` by x, then y, and the counts `Events`, `Checks`, `Comparisons`; an error wrapping `ErrCoordinateRange` beyond the bound; O((n + k) log n) expected without overlaps |
| `FindIntersections(segments []Segment) ([]Intersection, error)` | the points alone; `nil` if there is none |

## Go-Specific Notes

- **A 128-bit integer on `math/bits`.** Go has no `int128`, and `math/big` allocates. `mul` takes the 128-bit product from `bits.Mul64` and corrects the high half for negative factors; `add`, `sub` and `sign` are all the sweep needs besides. The tests compare them with `math/big`.
- **The queue is a `container/heap` and a map.** `eventPoint` is a struct of three `int64`, so it is comparable and can be a map key: the map tells whether a point is waiting, and which segments start there.
- **The status is a treap** (`statusTreap`), because the standard library has no balanced tree. The generator and the seed 20270101 are those of the Python and C++ versions, so the three make the same comparisons, which the tests pin.
- **Errors, not panics.** A coordinate beyond the bound gives an error that wraps `ErrCoordinateRange` and names the segment; test with `errors.Is`.

## How to Run

```bash
cd "Algorithms/Computational_Geometry/Advanced_Geometry/Bentley_Ottmann/Go"
go test ./...
go run .
```

## Key Takeaways

- Two words and `math/bits` give exact 128-bit comparisons without allocation.
- A comparable struct in lowest terms is a ready map key for a point with fractional coordinates.
- Check the input once at the start, and the arithmetic after it needs no check.
