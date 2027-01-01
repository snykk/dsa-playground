# Sweep Line

A vertical line moves across the plane from left to right and stops only at events: the x coordinates where something starts or ends, taken in sorted order. It carries a status, the objects it crosses at the moment, kept in a structure ordered along the line. Each event changes the status a little and asks it one cheap question, so a problem about all pairs becomes n log n work. This folder has two applications, both exact with integer coordinates. The Shamos-Hoey test decides whether any two of n segments intersect, and returns one intersecting pair, with at most 3n pair tests instead of n(n - 1) / 2. The union of axis-parallel rectangles measures the area covered by at least one of them, with a segment tree over the compressed y coordinates as the status. Reporting every intersection extends the first, and is the topic [Bentley-Ottmann](../Bentley_Ottmann/).

## Intuition

**Events and status.** Between two events nothing changes for the line: the segments it crosses keep their order along it (unless two of them cross, which is what the Shamos-Hoey test looks for), and the rectangles it crosses cover the same y intervals. So the sweep only works at events, and the status is the summary of everything left of the line that still matters.

**Shamos-Hoey: test only neighbours.** Two segments that intersect are next to each other along the line just before it reaches their crossing, unless another segment passes through the same point, and then two of those are next to each other. Neighbours change only at events: a new segment arrives between two, or a segment leaves and its two neighbours meet. So it is enough to test the new segment against the segments just below and above it, and, at a removal, the two segments that become neighbours. The test looks at the whole segments, not at the line, so a crossing far to the right is found as soon as the two become neighbours, and the sweep stops at the first success.

**Union of rectangles: the covered length times the width.** Between two event x coordinates, the line cuts the union in the same set of y intervals. The area of that slab is the total covered length times the slab's width. Only the distinct y coordinates of the edges matter, so the y axis is cut into the elementary intervals between consecutive ones (coordinate compression), and a segment tree over them counts how many open rectangles cover each node's range and keeps the covered length.

Invariant (Shamos-Hoey): while no test has succeeded, no two segments meet left of the line, so the status lists the segments that reach the line in the order of their heights there, and every two neighbours in it have been tested. Invariant (union): after the events at x, the tree's covered length is the length of the line at x + 0 covered by the open rectangles, and the area so far is the area of the union left of x.

## Visual

The three segments of the trace, `s0 = (0,0)-(8,4)`, `s1 = (0,3)-(3,2)` and `s2 = (1,6)-(8,1)`, drawn by their indices, with the sweep line (`:`) at x = 3, where `s1` ends:

```text
 6     22      :
         222   :
 5         2222:
               222
 4             : 222             000
               :    222      00000
 3 1111        :       2200000
       11111   :     0000022
 2          1111 00000      2222
             00000             222
 1       00000 :                  22
     00000     :
 0 000         :
   0   1   2   3   4   5   6   7   8
```

Until x = 3, `s1` lies between `s0` and `s2`, so they are not neighbours and are not tested. When `s1` is removed they become neighbours, and the test finds that they cross, at (94/17, 47/17), about (5.53, 2.76), before the line gets there.

The three rectangles of the second trace, `r0 = (0,0)-(4,3)`, `r1 = (2,1)-(6,4)` and `r2 = (1,2)-(3,5)`, as unit squares with the number of rectangles covering each (`.` for none):

```text
 4  .  1  1  .  .  .
 3  .  1  2  1  1  1
 2  1  2  3  2  1  1
 1  1  1  2  2  1  1
 0  1  1  1  1  .  .
    0  1  2  3  4  5
```

23 squares have a count of 1 or more: the union area is 23, although the three areas add up to 12 + 12 + 6 = 30. The segment tree keeps those counts per range of y, never per square.

## How It Works

### Events

Each segment is first oriented from its smaller end in (x, y) order to its larger end: left to right, or bottom to top if it is vertical. Its left end is an insert event and its right end a removal event. Events are sorted by x, then **inserts before removals**, then by the y of the end, then by the segment's index. Inserts come first because segments are closed: when one segment ends at x and another starts there, the two must be in the status together to be compared, or a pair that touches only at that x is missed (the tests show the other order missing `(0,0)-(2,0)` and `(2,0)-(3,1)`). The order among the inserts at one x, and among the removals, does not change whether an intersection is found, only which pair is reported.

For the rectangles, the left edge `x1` opens a rectangle and the right edge `x2` closes it; events are sorted by x, opens first, then by index. Here the order at one x does not change the area at all, because a slab of width 0 adds nothing; opens first only keeps every cover count at 0 or more.

### The status order, without dividing (`_compare`)

Two segments in the status are compared at the larger of their two left x coordinates, where both exist. The segment that starts there gives its height directly, its left end; the other one's height is compared with that point by the sign of a cross product: `cross(left, right, p) > 0` exactly when `p` is above the segment, because the segment runs left to right. A vertical segment's height is its lower end. Equal heights mean the two segments share that point; the lower index then goes first, so the order is total and the three languages agree.

Comparing at the common left x instead of at the sweep line is what keeps the comparison free of state and of division: two segments that do not cross keep their order, so the answer is the same as at the line, and the sweep stops at the first intersection before that could change.

### Shamos-Hoey (`shamos_hoey`)

1. Orient the segments and sort the events.
2. For each event in order:
   - **Insert** segment `s`: put it in the status and test it against its neighbour below, then against its neighbour above.
   - **Remove** segment `s`: take it out of the status; if it had neighbours on both sides, test them against each other.
3. Stop at the first test that succeeds and return the pair, smaller index first. If every event passes, no two segments intersect.

The pair test is the exact closed-segment test of [Line Intersection](../../Basic_Geometry/Line_Intersection/): four orientation signs, then the collinear cases by a bounding-box test.

**Why testing neighbours is enough.** Suppose some pair intersects, and let X be the smallest x of any intersection point. Left of X no two segments meet, so the status is ordered correctly and every pair of neighbours has been tested. Take a point p at x = X where segments meet. If two of them started left of X, the segments through p are consecutive in the status just before X; two consecutive ones became neighbours at an earlier event, which tested them. Otherwise one of them starts at X, and because inserts come first, every segment through p is in the status after the inserts at X; the last one of them inserted lands next to another one through p and is tested against it. A vertical segment at X sits at its lower end: when it is inserted, its neighbour above is the lowest segment at or above that end, which meets it if any segment there does, and a segment inserted after it at the same x with a height on it lands next to it. So some intersecting pair is tested no later than the events at X, and the sweep never needs a status order across a crossing.

### Degenerate cases

Segments are closed, as in Line Intersection: any shared point counts.

| Input | Result |
|-------|--------|
| no segments, or one | no pair; 0 or 2 events |
| two segments touching at an endpoint, end to start | a pair: inserts come before removals at that x |
| a T-junction, an endpoint in the middle of another segment | a pair |
| collinear segments that overlap or touch | a pair; apart on one line: none |
| a vertical segment | ordered at its lower end; a pair with every segment whose height at its x is between its ends, or a vertical one on the same line that overlaps or touches it |
| a segment of length 0 | a point: a pair with every segment through it, and with an equal point |
| a segment given right to left | the same as left to right: each segment is oriented first |
| duplicate segments | a pair, always |
| several events at one x | inserts, then removals; each group by y, then by index |

### The returned pair (the tie rule)

The pair is the first one the sweep finds: events in the order above; at an insert the neighbour below is tested before the neighbour above; at a removal the two neighbours. It is returned as `(i, j)` with `i < j`. It is not necessarily the pair with the leftmost intersection point: two segments that are neighbours from the start are found at once, however far right they cross (the tests pin such a case). The three languages pin the same pairs on 28 segment sets.

### Union of rectangles (`rectangle_union_sweep`)

1. Collect the distinct y coordinates of all edges, sorted: `ys`. The elementary intervals are `[ys[k], ys[k + 1])`.
2. Sort the events: `(x1, open, i)` and `(x2, close, i)` for each rectangle.
3. `area = 0`, `prev_x` = the first event's x. For each event: add `covered_length * (x - prev_x)`, the slab since the previous event; then add +1 (open) or -1 (close) to the cover count of the rectangle's interval `[y1, y2)` in the tree; `prev_x = x`.
4. Return the area. After the last event every rectangle is closed and the covered length is 0.

The tree (`_CoverTree`) has a node per range of elementary intervals, with `count`, how many open rectangles cover the whole range and were added at that node, and `covered`, the length of the range covered at least once: the whole range if `count > 0`, else the sum of its children's (0 at a leaf). An interval is added and later removed at exactly the same nodes, so a count is never pushed down to the children, and the root's `covered` is the covered length at the line. Rectangles of width 0 open and close at the same x and add no area; rectangles of height 0 change no elementary interval.

### The status structures in each language

| Language | Shamos-Hoey status | Cost per insert or removal | Union status |
|----------|--------------------|----------------------------|--------------|
| Python | `_StatusTreap`: a treap written here (split and merge), priorities from a fixed 64-bit linear congruential generator | O(log n) comparisons expected | `_CoverTree`, a segment tree in two lists |
| C++ | `std::set<int, StatusOrder>`, a red-black tree; each segment keeps its iterator, so a removal needs no search | O(log n) comparisons for an insert, none for a removal | `CoverTree`, two vectors |
| Go | `statusTreap`: the same treap as Python, the same generator and seed | O(log n) comparisons expected | `coverTree`, two slices |

Python and Go have no balanced tree in their standard libraries, so both use the treap, which keeps the algorithm O(n log n) in all three languages. With the same priorities, Python and Go build the same trees and make exactly the same comparisons (checked on 304 inputs up to 64,000 segments); the C++ counts differ because `std::set` is another tree.

### The 64-bit bound (C++ and Go)

Python integers never overflow, so Python takes coordinates of any size. C++ and Go take 64-bit coordinates and accept `|x|, |y| <= 10^9`, and report a larger one as an error:

- **Cross products.** Every comparison and pair test multiplies coordinate differences of at most `2 * 10^9`: each product is at most `4 * 10^18` and their difference at most `8 * 10^18 < 2^63 - 1 = 9.22 * 10^18`. A plain 64-bit integer holds it, and no comparison divides.
- **Areas.** A covered length and a slab width are each at most `2 * 10^9`, so a slab adds at most `4 * 10^18`. The running area only grows, up to the union's area, which is at most `(2 * 10^9)^2 = 4 * 10^18`: the square with corners at `+-10^9` reaches exactly that, and the tests check it.

### Errors

| Input | Python | C++ | Go |
|-------|--------|-----|----|
| a coordinate that is not an integer | `TypeError` (from `operator.index`) | not expressible (`long long`) | not expressible (`int64`) |
| a coordinate beyond `+-10^9` | accepted, exact | `std::out_of_range` | an error wrapping `ErrCoordinateRange` |
| a rectangle with `x1 > x2` or `y1 > y2` | `ValueError` | `std::invalid_argument` | an error wrapping `ErrInvalidRectangle` |

## Step-by-Step Trace

Shamos-Hoey on `s0 = (0,0)-(8,4)`, `s1 = (0,3)-(3,2)`, `s2 = (1,6)-(8,1)`. The events, sorted: insert s0 at (0,0), insert s1 at (0,3), insert s2 at (1,6), remove s1 at (3,2), remove s2 at (8,1), remove s0 at (8,4).

| Event | Where it goes | Status, bottom to top | Pair tested | Result |
|-------|------------|-----------------------|-------------|--------|
| insert s0 at x = 0 | none | s0 | none | |
| insert s1 at x = 0 | `cross(s0, (0,3)) = 24 > 0`: s1 is above s0 | s0, s1 | s0 and s1 (below) | no |
| insert s2 at x = 1 | `cross(s1, (1,6)) = 10 > 0` and `cross(s0, (1,6)) = 44 > 0`: above both | s0, s1, s2 | s1 and s2 (below) | no |
| remove s1 at x = 3 | none | s0, s2 | s0 and s2, now neighbours | yes |

`shamos_hoey` returns the pair (0, 2) after 4 events and 3 pair tests; the Python and Go treaps made 5 comparisons, the C++ `std::set` 7 with GCC's library and 8 with Clang's. The orientations of the successful test are 44 and -24 (the ends of s2 on opposite sides of s0) and -47 and 21 (the ends of s0 on opposite sides of s2): a proper crossing, at x = 94/17, right of the line.

The union of `r0 = (0,0)-(4,3)`, `r1 = (2,1)-(6,4)` and `r2 = (1,2)-(3,5)`, with `ys = 0, 1, 2, 3, 4, 5`:

| Event | Slab | Covered length in the slab | Area added | Area | Covered length after |
|-------|------|----------------------------|------------|------|----------------------|
| open r0 at x = 0 | | | 0 | 0 | 3: [0, 3) |
| open r2 at x = 1 | 0 to 1 | 3 | 3 | 3 | 5: [0, 5) |
| open r1 at x = 2 | 1 to 2 | 5 | 5 | 8 | 5 |
| close r2 at x = 3 | 2 to 3 | 5 | 5 | 13 | 4: [0, 4) |
| close r0 at x = 4 | 3 to 4 | 4 | 4 | 17 | 3: [1, 4) |
| close r1 at x = 6 | 4 to 6 | 3 | 6 | 23 | 0 |

The area is 23, after 6 events whose tree updates visited 5, 3, 9, 3, 5 and 9 nodes, 34 in all.

## Complexity

| Operation | Time | Space |
|-----------|------|-------|
| `shamos_hoey`, `find_intersecting_pair`, `any_segments_intersect` | O(n log n): the sort, then 2n status operations of O(log n) comparisons each (expected for the treap) and at most 3n pair tests | O(n) |
| `rectangle_union_sweep`, `rectangle_union_area` | O(n log n): the sort, then 2n tree updates of O(log n) nodes each | O(n) |
| `segments_intersect`, `cross_product` | O(1) | O(1) |
| All pairs of segments, for comparison | O(n^2): n(n - 1) / 2 tests | O(1) |

Counted on n segments in their own horizontal bands with overlapping x ranges, so that no two meet, all 2n events run and the status holds many segments at once:

| n | Pair tests | Comparisons, Python and Go (treap) | per event | C++ `std::set`, GCC | per event | C++ `std::set`, Clang | per event |
|---|------------|------------------------------------|-----------|---------------------|-----------|-----------------------|-----------|
| 1,000 | 2,969 | 20,707 | 10.4 | 10,775 | 5.4 | 14,415 | 7.2 |
| 4,000 | 11,966 | 107,016 | 13.4 | 51,282 | 6.4 | 70,051 | 8.8 |
| 16,000 | 47,957 | 514,956 | 16.1 | 238,296 | 7.4 | 331,404 | 10.4 |
| 64,000 | 191,945 | 2,335,615 | 18.2 | 1,082,759 | 8.5 | 1,517,080 | 11.9 |

The comparisons per event grow by a constant each time n is multiplied by 4, as `log n` does: between 2.1 and 2.3 n log2(n) comparisons in all for the treap, about 1.1 n log2(n) for `std::set` in GCC's library (libstdc++, the one CI uses) and 1.5 n log2(n) in Clang's (libc++, on macOS). The two libraries balance and search the same red-black tree differently, so the C++ counts are not pinned. The pair tests stay below 3n, where all pairs would be 2 * 10^9 for n = 64,000. On the machine these numbers come from, Python took 0.04 s for 1,000 segments and 3.9 s for 64,000; C++ 0.3 ms and 39 ms.

For the union, on n random rectangles with coordinates up to 10^6, the updates visited 36.9 nodes each for n = 1,000 and 60.8 for n = 64,000: about 3.5 times log2 of the number of elementary intervals, within the bound of 4 per level of the tree.

## When to Use

- Checking that a set of segments has no crossing, touching or overlap at all: the edges of a polygon that should be simple, wires on a circuit layout, roads or boundaries on a map. One answer and a witness pair, in O(n log n).
- The area, or with the same tree the perimeter, of the union of axis-parallel rectangles: overlapping windows, map tiles, bounding boxes.
- Any problem about pairs of intervals or boxes where only neighbours at a moving line can interact: the skyline, intersecting horizontal and vertical segments, the closest pair of points by a sweep.
- Not for reporting every intersection: [Bentley-Ottmann](../Bentley_Ottmann/) extends this sweep with crossing events, in O((n + k) log n) for k intersections; with few segments, testing all pairs is simpler.
- Not for a handful of segments: n(n - 1) / 2 tests with Line Intersection are fewer lines of code and fast enough below a few hundred.

## Sweep Line vs. Alternatives

| Method | Time | Exact on integers | Notes |
|--------|------|-------------------|-------|
| Shamos-Hoey sweep (here) | O(n log n) | yes | one pair or none; at most 3n pair tests |
| All pairs with Line Intersection | O(n^2) | yes | every pair, simplest; the tests use it as the reference |
| [Bentley-Ottmann](../Bentley_Ottmann/) sweep | O((n + k) log n) | yes, with rational crossing points | every intersection, with all the segments through it |
| Union by a sweep with a segment tree (here) | O(n log n) | yes | the covered length at the line, never per square |
| Union over the compressed grid | O(n^3) | yes | every grid cell against every rectangle; the tests use it |
| Inclusion-exclusion | O(2^n n) | yes | the alternating sum over every subset; the tests use it for n <= 6 |

## Common Pitfalls

- **Removals before inserts at one x.** Two segments that only touch where one ends and the other starts are then never in the status together. With closed segments, inserts come first.
- **Computing heights by division.** `y1 + (y2 - y1) * (x - x1) / (x2 - x1)` rounds in floats and is not an integer otherwise; the sign of a cross product at a segment's left end compares two heights exactly.
- **Comparing at the sweep x with a stateless comparator.** A `std::set` comparator cannot see the line. Comparing at the larger left x gives the same answer while nothing has crossed, and needs no global state.
- **An order that is not total.** Without the index on equal heights, a `std::set` takes a duplicate segment for one already there and drops it. Break ties.
- **Vertical segments.** Their height at their x is an interval; pick one end (the lower one here) and test both neighbours.
- **Expecting the leftmost intersection.** The sweep returns the first pair it tests successfully, which may cross far to the right of another pair.
- **Pushing cover counts down the tree.** For the union, a count stays at the nodes where its interval was added, and the matching removal finds the same nodes, so no lazy propagation is needed; the covered length is read at the root.
- **Areas in 32 bits.** With coordinates up to 10^9 a slab reaches 4 * 10^18: use 64-bit integers and keep the coordinates within the bound.

## Implementations

| Language | Folder | Main file | Notes |
|----------|--------|-----------|-------|
| Python | [Python/](Python/) | `sweep_line.py` | `Point`, `Segment`, `Rectangle`, `SweepResult`, `UnionResult`, `cross_product`, `segments_intersect`, `shamos_hoey`, `find_intersecting_pair`, `any_segments_intersect`, `rectangle_union_sweep`, `rectangle_union_area`; any integer size; the helpers `_events`, `_compare`, `_StatusTreap` and `_CoverTree` sit at module level so the tests can count the work |
| C++ | [C++/](C++/) | `sweep_line.cpp` | `crossProduct`, `segmentsIntersect`, `shamosHoey`, `findIntersectingPair`, `anySegmentsIntersect`, `rectangleUnionSweep`, `rectangleUnionArea`; `long long` coordinates up to 10^9; the status is a `std::set`; exceptions |
| Go | [Go/](Go/) | `main.go` | `CrossProduct`, `SegmentsIntersect`, `ShamosHoey`, `FindIntersectingPair`, `AnySegmentsIntersect`, `RectangleUnionSweep`, `RectangleUnionArea`; `int64` coordinates up to 10^9; the status is the treap of the Python version; errors |

The three give the same answers: the same events in the same order, the same comparison and the same tie rule, so the same pair. The C++ and Go tests pin 28 segment sets (22 named, 6 random from a fixed seed) with their pair, events and pair tests, and 16 rectangle sets (13 named, 3 random) with their area, events and tree visits, all computed by the Python code; Go also pins Python's comparison counts.

## Practice Problems

- [Rectangle Area II (LeetCode 850)](https://leetcode.com/problems/rectangle-area-ii/): the union area of up to 200 rectangles, modulo 10^9 + 7; the sweep and the tree of this folder, or even the compressed grid.
- [Area of Rectangles (CSES 1741)](https://cses.fi/problemset/task/1741): the union area of 10^5 rectangles: too many for the grid, the segment tree is needed.
- [Intersection Points (CSES 1740)](https://cses.fi/problemset/task/1740): count the crossings of horizontal and vertical segments; events by x and a Fenwick tree over y as the status.
- [The Skyline Problem (LeetCode 218)](https://leetcode.com/problems/the-skyline-problem/): events at the buildings' edges and an ordered multiset of heights; the outline changes where its maximum does.
- [Intersecting Rectangles (Kattis intersectingrectangles)](https://open.kattis.com/problems/intersectingrectangles): do the borders of any two of 10^5 rectangles cross; a sweep over x with an ordered status over y, as in Shamos-Hoey.

## Related

- [Line Intersection](../../Basic_Geometry/Line_Intersection/): the exact test of two closed segments that the sweep calls on neighbours; read first.
- [Bentley-Ottmann](../Bentley_Ottmann/): the same sweep, continued past every crossing, to report all of them; read next.
- [Polygon Area and Point in Polygon](../../Basic_Geometry/Polygon_Area_and_Point_in_Polygon/): whether a polygon is simple is a sweep over its edges like this one, with adjacent edges allowed to share their vertex (a variant not implemented here).
- [Closest Pair of Points](../Closest_Pair_of_Points/): the same problem shape, all pairs made n log n; its sweep-line version keeps the points near the line ordered by y.
- [Segment Tree](../../../../Data_Structures/Non_Linear/Trees/Segment_Tree/): the structure behind the union's covered length.
- [Coordinate Compression](../../../../Problem_Patterns/Coordinate_Compression/): the elementary intervals between the distinct y coordinates.
- [Treap](../../../../Data_Structures/Non_Linear/Trees/Treap/): the balanced tree the Python and Go status is built on.
- [Advanced Geometry](../)
