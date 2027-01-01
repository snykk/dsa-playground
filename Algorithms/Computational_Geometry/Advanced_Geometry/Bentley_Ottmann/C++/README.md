# Bentley-Ottmann -- C++ Implementation

Every intersection point of n closed segments with a sweep line, as exact fractions of `long long`, with all the segments through each point. See the [topic README](../README.md) for the idea, what is reported for overlaps, the trace and why 10^6 is the bound.

## Files

| File | Contents |
|------|----------|
| `bentley_ottmann.cpp` | `Point`, `Segment`, `Fraction`, `Intersection`, `SweepResult`, `kMaxCoordinate`, `bentleyOttmann`, `findIntersections`, the internal `EventPoint`, `crossing`, `sideOf` and `StatusTreap`, and a demo `main()` (compiled out with `-DIS_TEST_BUILD`) |
| `bentley_ottmann_test.cpp` | assert-based tests: the 42 segment sets and the 6 larger inputs the Python code computes, with every point and count; the degenerate rules; the sweep against an independent brute force over all pairs on 6,000 seeded random sets; any order of the input and of the ends; the order, the cut and the depth of the status; crossings of segments at the bound, checked in 128 bits; the error beyond it |

## API

| Function | Description |
|----------|-------------|
| `struct Point { long long x, y; }`, `struct Segment { Point a, b; }` | the input; `Point` has `==` and the (x, y) order `<` |
| `struct Fraction { long long num, den; }` | reduced, `den > 0` |
| `struct Intersection { Fraction x, y; std::vector<int> segments; }` | a point and the indices of all segments through it, increasing |
| `SweepResult bentleyOttmann(const std::vector<Segment>&)` | `intersections` by x, then y, and the counts `events`, `checks`, `comparisons`; `std::out_of_range` beyond the bound; O((n + k) log n) expected without overlaps |
| `std::vector<Intersection> findIntersections(const std::vector<Segment>&)` | the points alone |

## C++-Specific Notes

- **The queue is a `std::map<EventPoint, std::vector<int>>`**: ordered by the sweep order, without duplicates, and each waiting point carries the segments that start there. `queue[q]` adds a crossing unless it is waiting already.
- **The status is a treap, not a `std::set`.** The order of two segments changes where they cross, and a `std::set` comparator cannot see the line. `StatusTreap` is searched with the event point; its nodes are the segment indices themselves, in three arrays, so nothing is allocated during the sweep for it.
- **`__int128` for two comparisons only.** Every stored number fits in a `long long`; the products of a numerator and a denominator do not. `__int128` is an extension that GCC and Clang have on 64-bit targets.
- **No overflow on the way to a crossing.** The point is the weighted mean `a * (d - u) + b * u` with `0 <= u <= d`, whose terms and sum stay within `10^6 * d`. The form `a * d + (b - a) * u` has the same value, but its second term can reach `1.6 * 10^19`, beyond 64 bits.
- **The bound, `kMaxCoordinate = 10^6`**, is checked first, and the exception names the segment.

## How to Run

```bash
g++ -std=c++17 -O2 -Wall -DIS_TEST_BUILD bentley_ottmann_test.cpp -o test && ./test
g++ -std=c++17 -O2 bentley_ottmann.cpp -o demo && ./demo
```

## Key Takeaways

- A `std::map` keyed by the event point is a priority queue that drops duplicates.
- When the order of the elements changes over time, search the tree with the query point instead of a comparator between elements.
- Derive the bound from the largest product, and 64 and 128 bits are enough.
