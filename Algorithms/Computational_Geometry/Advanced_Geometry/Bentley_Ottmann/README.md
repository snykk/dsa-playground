# Bentley-Ottmann

Every point where at least two of n closed segments meet, in O((n + k) log n) time for k points, each with its exact coordinates as fractions and the list of all segments through it. The algorithm extends the Shamos-Hoey test of [Sweep Line](../Sweep_Line/), which stops at the first intersecting pair, and uses the same words: a vertical line moves from left to right and stops at events, and the status lists the segments it crosses, from bottom to top. What is new is that a crossing is an event too, and that the status changes its order there.

## Intuition

**Only neighbours are tested.** Two segments that cross are next to each other in the status just before the line reaches their crossing: a segment between them would have to end before that point or pass through it as well. So it is enough to test two segments when they become neighbours, and Sweep Line already does that.

**At a crossing the order swaps.** Left of their crossing, one segment is below the other; right of it, above. Shamos-Hoey never sees this, because it stops. To go on, the sweep must stop at the crossing and swap the two in the status. Each of them then has a new neighbour on its other side, and those pairs are tested next. So a crossing found between two neighbours becomes an event, to be handled when the line gets there.

**Events are points, not pairs.** Several things can happen at one point: segments start there, end there and pass through it, perhaps five of them at once. The version here (de Berg et al., *Computational Geometry*, chapter 2) handles the point once, with all its segments: take out of the status the segments that contain it, put back those that continue, in the order they have to the right of it. Shared ends, three segments through one point and vertical segments then need no case of their own.

Invariant: after the event at p, the status holds the segments that have started and not ended, in their order just past p; every two neighbours in it have been tested; and every crossing of two neighbours that lies ahead is in the queue.

## Visual

The four segments of the trace, drawn by their indices: `s0 = (0,0)-(8,4)`, `s1 = (0,3)-(3,2)`, `s2 = (1,6)-(8,1)` and `s3 = (2,0)-(7,6)`. The first three are the example of Sweep Line.

```text
 6       222                                33
            2222                          33
 5              2222                   333
                    2222             33
 4                      2222      333           0000
                            2222*3         00000
 3 11111                     333 222*000000
        111111111          33  00000 2222
 2               11111  ***0000          2222
                   000**                     2222
 1          0000000333                           222
       00000     33
 0 0000        33
   0     1     2     3     4     5     6     7     8
```

The status from top to bottom, once `s1` has ended, and what each of the three crossings does to it (`<` marks the two that swapped):

```text
 after x = 3    after (24/7, 12/7)    after (319/67, 222/67)    after (94/17, 47/17)
     s2                s2                     s3 <                      s3
     s0                s3 <                   s2 <                      s0 <
     s3                s0 <                   s0                        s2 <
```

`s0` and `s2` are neighbours, then `s3` comes between them at the first crossing, and they are neighbours again after the second.

## How It Works

### The sweep (`bentley_ottmann`)

1. Orient each segment from its smaller end in (x, y) order to its larger end, and put both ends in the event queue. Each waiting point keeps the list of the segments that **start** there.
2. Take the smallest event `p` from the queue, by x, then by y:
   - **Cut** the status at `p`: what is below `p`, the segments **through** `p`, and what is above. The segments that end at `p` are among those through it.
   - If the segments through `p` and those starting at `p` are at least two, **report** `p` with all their indices.
   - Drop those whose larger end is `p`, sort the rest by their direction, and **join** the status again with them in the middle.
   - **Test** the new neighbours: the lowest of the segments put back against the one below `p`, and the highest against the one above. If none was put back, test the one below against the one above. A crossing that comes after `p` goes into the queue, unless that point is waiting already.
3. Stop when the queue is empty.

There are at most two pair tests per event. A pair can be tested more than once: in the trace `s0` and `s2` are, each time they become neighbours. The queue drops the repeated point.

### The order just right of a point

Every segment that continues from `p` does so to the right, or straight up if it is vertical. Two of them are ordered by the sign of the cross product of their directions: the one that turns less steeply upward is lower, and a **vertical segment comes last**, above all the others. Segments on one line have the same direction, and the lower index goes first. For two segments that cross at `p` this is the swap.

### Vertical segments

Events at one x are handled by y, **from bottom to top**. The line behaves as if its top leaned a little to the left: it has passed what is below `p` at that x and not yet what is above. A vertical segment enters the status at its lower end, as the highest of the segments there, and is tested against the segment just above. That crossing is the next event on it, where the vertical segment is taken out with the others and put back above them, next to the segment that comes after. So it climbs to its upper end, one event at a time.

### What is reported

| Input | Reported |
|-------|----------|
| two segments that cross, touch at an end or form a T | the point, once, with every segment through it |
| three or more segments through one point | one point with all their indices |
| two collinear segments that overlap | **the two ends of the shared part**; they share infinitely many points, and every other one only if a third segment ends there or crosses there, listed with all three |
| collinear segments that touch at one point | that point |
| equal segments | both ends: the shared part is the whole segment |
| a segment of length 0 on another segment | that point |
| two equal segments of length 0 | that point, once |
| no segments, one segment | nothing |

The points come in sweep order, by x, then by y, and the indices of a point in increasing order. The answer does not depend on the order of the input (up to the numbering) or on which end of a segment is given first.

The rule for overlaps needs no code: the ends of a shared part are ends of segments, so they are events anyway, and the cut finds both segments there.

### Exact coordinates

Floating point does not work here, because the algorithm acts on equality: is this segment through `p`, or is it just below? Take `(3,0)-(1,2)`, `(2,3)-(3,1)` and `(0,0)-(3,2)`. The exact sweep finds (9/5, 6/5) on segments 0 and 2 and (21/8, 7/4) on segments 1 and 2. The same code with each crossing rounded to doubles comes to (1.8, 1.2), finds that no segment passes exactly through it, and swaps nothing. From then on the status is in the wrong order. Its whole answer is one point, (3, 2), on segments 0, 1 and 2: but only segment 2 contains it. Both real intersections are lost (a Python test pins this).

So an event point is a triple of integers `(x, y, w)`, the point `(x / w, y / w)` with `w > 0`, divided by the common factor of all three. Equal points are then equal triples, and everything else is the sign of an integer:

- **The crossing of `a`-`b` and `c`-`d`** (`_crossing`): with `d` the cross product of the two directions and `u / d` the position along the first segment, `0 <= u <= d`, the point is the weighted mean `(a (d - u) + b u) / d`.
- **Two events** are compared by cross multiplication: `x1 w2` against `x2 w1`, then the same for y.
- **An event and a segment** (`_side`): the sign of `dx y - dy x + (dy ax - dx ay) w`, the cross product of the segment's direction with the way from `a` to the point, multiplied by `w`. Positive means the point is above. It is 0 for a vertical segment in the status, which always contains the event.

### The event queue and the status

| Language | Event queue | Status |
|----------|-------------|--------|
| Python | `_EventQueue`: a `heapq` of points and a dictionary from each waiting point to the segments that start there | `_StatusTreap` |
| C++ | `std::map<EventPoint, std::vector<int>>`, ordered and without duplicates by itself | `StatusTreap`, in arrays indexed by segment |
| Go | `eventQueue`: a `container/heap` of points and a map, as in Python | `statusTreap` |

The status is the treap of Sweep Line in all three languages, with priorities from a fixed 64-bit generator. It is searched with the event point, never by comparing two segments: `cut` splits it twice, with one comparison per level, and `join` merges the pieces. With the same priorities the three languages build the same trees and make the same comparisons. C++ does not use `std::set` here, as it does in Sweep Line: there, two segments keep their order for as long as the sweep runs; here the order changes at a crossing, and a comparator would have to read the position of the line from outside.

### The bound (C++ and Go)

Python integers never overflow, so Python takes coordinates of any size. C++ and Go accept `|x|, |y| <= B = 10^6`:

- `w` is at most the largest cross product of two directions. Each has components of at most `2 B`, so `w <= 8 B^2 = 8 * 10^12`. The two diagonals of the square reach it, before the common factor is divided out.
- The crossing lies on a segment, so `|x / w| <= B` and `|x| <= 8 B^3 = 8 * 10^18 < 2^63 - 1 = 9.22 * 10^18`. Every number of a point, and of a reported fraction, fits in 64 bits. The weighted mean reaches it without a larger number on the way.
- Comparing two events multiplies `x` by `w`: at most `64 B^5 = 6.4 * 10^31`. Comparing an event with a segment adds three products of at most `32 B^4 = 3.2 * 10^25`. Both are far below `2^127 = 1.7 * 10^38`, so 128 bits hold them: `__int128` in C++, a small `int128` on `math/bits` in Go.

Sweep Line accepts coordinates up to 10^9, because it never computes a crossing.

### Errors

| Input | Python | C++ | Go |
|-------|--------|-----|----|
| a coordinate that is not an integer | `TypeError` (from `operator.index`) | not expressible (`long long`) | not expressible (`int64`) |
| a coordinate beyond `+-10^6` | accepted, exact | `std::out_of_range` | an error wrapping `ErrCoordinateRange` |

## Step-by-Step Trace

`s0 = (0,0)-(8,4)`, `s1 = (0,3)-(3,2)`, `s2 = (1,6)-(8,1)`, `s3 = (2,0)-(7,6)`. The queue starts with the 8 ends.

| # | Event | What happens there | Status after, bottom to top | Pairs tested |
|---|-------|--------------------|-----------------------------|--------------|
| 1 | (0, 0) | s0 starts | s0 | none |
| 2 | (0, 3) | s1 starts | s0, s1 | s0 and s1: no crossing |
| 3 | (1, 6) | s2 starts | s0, s1, s2 | s1 and s2: no crossing |
| 4 | (2, 0) | s3 starts | s3, s0, s1, s2 | s3 and s0: (24/7, 12/7), a new event |
| 5 | (3, 2) | s1 ends | s3, s0, s2 | s0 and s2: (94/17, 47/17), a new event |
| 6 | (24/7, 12/7) | s0 and s3 cross: **reported** | s0, s3, s2 | s3 and s2: (319/67, 222/67), a new event |
| 7 | (319/67, 222/67) | s2 and s3 cross: **reported** | s0, s2, s3 | s0 and s2: (94/17, 47/17), waiting already |
| 8 | (94/17, 47/17) | s0 and s2 cross: **reported** | s2, s0, s3 | s0 and s3: (24/7, 12/7), behind the line |
| 9 | (7, 6) | s3 ends | s2, s0 | none |
| 10 | (8, 1) | s2 ends | s0 | none |
| 11 | (8, 4) | s0 ends | empty | none |

11 events, 7 pair tests and 30 comparisons of an event with a segment. All pairs would take 6 tests here: for four segments the sweep is the slower way.

## Complexity

| Operation | Time | Space |
|-----------|------|-------|
| `bentley_ottmann`, `find_intersections`, no two segments overlapping | O((n + k) log n) expected | O(n + k) |
| the same, with overlaps | O((n + m) log n) expected, `m` the total length of the reported index lists | O(n + m) |
| All pairs of segments, for comparison | O(n^2) pair tests, then the points must be sorted and merged | O(k) |

There are at most 2n + k events. Each costs O(log n) in the queue (it never holds more than 2n + k points, and k < n^2), two splits of the treap, and a merge for each segment put back. Without overlaps, the total number of segments over all events is O(n + k): the events and the pieces of segments between them form a planar graph, which has fewer than three edges per point. With overlaps it can be larger: 20 copies of one segment crossed by 20 others give 22 points whose lists have 460 entries.

Counted with the code, on three families of random segments with coordinates up to 10^6. The work of the sweep is its comparisons plus its pair tests; all pairs makes n(n - 1) / 2 tests.

| Input | n | k | Events | Pair tests | Comparisons | per event | All pairs |
|-------|---|---|--------|------------|-------------|-----------|-----------|
| no crossing | 64 | 0 | 128 | 171 | 982 | 7.7 | 2,016 |
| | 1,024 | 0 | 2,048 | 3,044 | 32,110 | 15.7 | 523,776 |
| | 4,096 | 0 | 8,192 | 12,251 | 169,602 | 20.7 | 8,386,560 |
| k about n | 64 | 41 | 169 | 228 | 1,037 | 6.1 | 2,016 |
| | 1,024 | 1,110 | 3,158 | 5,159 | 34,570 | 10.9 | 523,776 |
| | 4,096 | 5,007 | 13,199 | 21,989 | 171,264 | 13.0 | 8,386,560 |
| k = n^2 / 4 | 16 | 64 | 96 | 127 | 568 | 5.9 | 120 |
| | 64 | 1,024 | 1,152 | 2,047 | 11,785 | 10.2 | 2,016 |
| | 256 | 16,384 | 16,896 | 32,767 | 249,162 | 14.7 | 32,640 |

**Where all pairs does less.** Averaged over 20 inputs of each even size, the sweep's count first falls below n(n - 1) / 2 at n = 32 with no crossing and at n = 44 with k about n. With k = n^2 / 4 it never does: it is 5.9 times the count of all pairs at n = 16 and 7.9 times at n = 128, and the factor grows, because there are as many events as there are crossings and each costs a logarithm. In time, for the C++ code on one machine, the sweep was the faster from somewhere between n = 64 and 128 with no crossing and between 128 and 256 with k about n; with k = n^2 / 4, all pairs was about twice as fast at every size up to 1,024.

## When to Use

- Every intersection of many segments with few crossings: roads, rivers and borders on a map, wires on a layout, the edges of two drawings laid over each other.
- As the first step of **map overlay** and of **polygon clipping** (the union, intersection or difference of polygons): both need every crossing of the edges, with all the edges that meet there.
- Not to know only whether any two segments meet: Shamos-Hoey in [Sweep Line](../Sweep_Line/) answers that in O(n log n) whatever k is, with less code and no fractions.
- Not for a few dozen segments, and not when a large part of all pairs cross: test all pairs with [Line Intersection](../../Basic_Geometry/Line_Intersection/).
- Not to count the crossings of horizontal and vertical segments: a sweep with a Fenwick tree counts them in O(n log n) without visiting each.

## Bentley-Ottmann vs. Alternatives

| Method | Time | Answers | Notes |
|--------|------|---------|-------|
| Bentley-Ottmann (here) | O((n + k) log n) | every point, with all its segments | needs exact crossing points |
| Shamos-Hoey, in Sweep Line | O(n log n) | whether any two meet, and one pair | integers only, never a crossing point |
| All pairs, with Line Intersection | O(n^2) | every pair that meets | simplest; less work for few segments or very many crossings |
| A sweep with a Fenwick tree | O(n log n) | the number of crossings | only horizontal against vertical segments |

## Common Pitfalls

- **Rounded crossings.** With doubles the crossing is beside its own segments, the swap does not happen, and the order is wrong from there on. Keep the coordinates as fractions.
- **A tolerance instead.** It moves the problem: with coordinates up to 10^6, the segment `(0,0)-(1,0)` is crossed by `(0,-1)-(1,1)` at x = 1/2 and by `(0,-1000000)-(1,999999)` at x = 1000000/1999999. These two points are 2.5 * 10^-7 apart, and a tolerance of 10^-6 merges them.
- **One event per pair.** Three segments through one point are then three events at the same place, and the point is reported three times with two segments each. Handle the point once.
- **The same crossing twice in the queue.** Two segments can become neighbours, be separated and meet again, so their crossing is found twice. Look the point up before adding it.
- **Forgetting the pair left by a removal.** When a segment ends, its two neighbours become neighbours of each other. Test them.
- **Going back.** Two neighbours may have crossed already, left of the line. Add a crossing only if it comes after the current event.
- **Vertical segments in the wrong place.** Just past an event they are above every other segment through it, and the events at one x go from bottom to top.
- **Expecting a speedup on dense input.** With k near n^2 / 4, O((n + k) log n) is worse than O(n^2).

## Implementations

| Language | Folder | Main file | Notes |
|----------|--------|-----------|-------|
| Python | [Python/](Python/) | `bentley_ottmann.py` | `bentley_ottmann`, `find_intersections`; `Point`, `Segment`, `Intersection`, `SweepResult`; coordinates as `fractions.Fraction`; any integer size; the helpers `_crossing`, `_side`, `_order_after`, `_EventQueue` and `_StatusTreap` sit at module level so the tests can replace them |
| C++ | [C++/](C++/) | `bentley_ottmann.cpp` | `bentleyOttmann`, `findIntersections`; `Fraction` with two `long long`; coordinates up to 10^6, `__int128` for the comparisons; exceptions |
| Go | [Go/](Go/) | `main.go` | `BentleyOttmann`, `FindIntersections`; `Fraction` with two `int64`; coordinates up to 10^6, 128-bit products from `math/bits`; errors |

The three give the same points, index lists and counts. The C++ and Go tests pin 42 segment sets (25 named, 17 random from a fixed seed, three of these with coordinates near the bound) with every point, its list, the events, the pair tests and the comparisons, and the counts of six larger inputs, all computed by the Python code. All three languages also test the sweep against all pairs on thousands of random sets.

## Practice Problems

- [Line Segment Intersection (Kattis segmentintersection)](https://open.kattis.com/problems/segmentintersection): one pair at a time: nothing, the point, or the two ends of an overlap, which is the rule of this topic.
- [Counting Triangles (Kattis countingtriangles)](https://open.kattis.com/problems/countingtriangles): triangles formed by up to 50 segments; find which pairs cross, where all pairs is the right tool.
- [Intersection Points (CSES 1740)](https://cses.fi/problemset/task/1740): count the crossings of 10^5 horizontal and vertical segments. There can be 2.5 * 10^9 of them, too many to visit: the same events, with a Fenwick tree as the status.
- [Covered Points (Codeforces 1036E)](https://codeforces.com/problemset/problem/1036/E): count the lattice points on up to 1,000 segments: a crossing at a lattice point counts once, however many segments pass through it.

## Related

- [Sweep Line](../Sweep_Line/): events, status and neighbours, and the Shamos-Hoey test; read first.
- [Line Intersection](../../Basic_Geometry/Line_Intersection/): the exact test of two segments and their common point.
- [Treap](../../../../Data_Structures/Non_Linear/Trees/Treap/): the balanced tree behind the status, with split and merge.
- [Polygon Area and Point in Polygon](../../Basic_Geometry/Polygon_Area_and_Point_in_Polygon/): what clipping and overlay compute next, on the pieces.
- [Advanced Geometry](../)
