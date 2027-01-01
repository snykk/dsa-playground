# Advanced Geometry

Five algorithms on point sets and segments, built on the cross product. Convex Hull wraps a polygon around the points, Rotating Calipers measures that polygon in linear time, Closest Pair finds the two nearest points by divide and conquer, Sweep Line moves a vertical line across the plane to find whether any two segments intersect and to measure a union of rectangles, and Bentley-Ottmann continues that sweep past every crossing to report all of them.

## Topics

Read them in this order.

| # | Topic | What it adds | Level |
|---|-------|--------------|-------|
| 1 | [Convex Hull](Convex_Hull/) | The smallest convex polygon around the points, by Graham's scan and Jarvis march. Collinear boundary points are left out. | Intermediate |
| 2 | [Rotating Calipers](Rotating_Calipers/) | Sweep two parallel lines once around a convex polygon for its diameter and width, in linear time. | Advanced |
| 3 | [Closest Pair of Points](Closest_Pair_of_Points/) | Split at a vertical line, solve both halves, then check a narrow strip. Duplicate points are legal input. | Advanced |
| 4 | [Sweep Line](Sweep_Line/) | Events sorted by x and an ordered status: whether any two segments intersect (Shamos-Hoey, touching counts), and the area of a union of rectangles with a segment tree. | Advanced |
| 5 | [Bentley-Ottmann](Bentley_Ottmann/) | Crossings become events and swap the order of the status: every intersection point of n segments, as exact fractions, with all the segments through it. | Advanced |

Convex Hull and Rotating Calipers belong together, because the hull is the input that calipers needs. Closest Pair is independent. Sweep Line calls the segment test of [Line Intersection](../Basic_Geometry/Line_Intersection/) on neighbours only, and its union of rectangles uses a segment tree. Bentley-Ottmann comes last, because it extends the sweep of Sweep Line. All five compare cross products and distances exactly, with no tolerance.

## How They Compare

| Algorithm | Input | Output | Time | Extra space |
|-----------|-------|--------|------|-------------|
| Graham's scan | any points | hull vertices, counterclockwise | O(n log n) | O(n) |
| Jarvis march | any points | the same hull | O(n h), O(n^2) if every point is on the hull | O(n) |
| Rotating calipers | a convex polygon in order | diameter and width | O(n) | O(n) |
| Closest pair | any points | smallest distance and the pair | O(n log n) | O(n) |
| Brute-force closest pair | any points | the same | O(n^2) | O(1) |
| Shamos-Hoey sweep | any segments | one intersecting pair, or none | O(n log n), at most 3n pair tests | O(n) |
| Bentley-Ottmann sweep | any segments | every intersection point, with its segments | O((n + k) log n), without overlapping segments | O(n + k) |
| Union of rectangles by a sweep | axis-parallel rectangles | the area covered | O(n log n) | O(n) |

`n` is the number of points, segments or rectangles, and `h` the number of hull vertices; `k` is the number of intersection points. Calipers takes O(n) time on a polygon that is already a hull; computing the hull costs O(n log n). It works on a cleaned copy of the vertices, so its extra space is O(n), not O(1). Jarvis march is O(n) extra space too, not O(h).

## Choosing One

| Situation | Use | Why |
|-----------|-----|-----|
| The outer boundary of many points | Graham's scan | O(n log n) on every input |
| Few hull vertices expected | Jarvis march | O(n h) is close to linear when h is small |
| The farthest pair of a point set | Convex Hull, then Rotating Calipers | the farthest pair is a pair of hull vertices, found in O(n) after the hull |
| The narrowest strip around a point set | Convex Hull, then Rotating Calipers | width is also found by the sweep |
| The two nearest points | Closest Pair of Points | O(n log n) instead of all pairs |
| A few points only | brute force | the setup of the faster methods is not worth it |
| Whether any two of many segments cross or touch | Sweep Line (Shamos-Hoey) | O(n log n) instead of all pairs, and one pair as a witness |
| Every intersection of many segments, few of which cross | Bentley-Ottmann | O((n + k) log n); with few segments or very many crossings, test all pairs |
| The area covered by overlapping rectangles | Sweep Line (union of rectangles) | the covered length at the line, slab by slab |

## Common Pitfalls

- Pop on `cross <= 0`. Popping on `< 0` keeps collinear points on the hull boundary.
- Calipers needs the vertices of a convex polygon in order, not a point set. Compute the hull first.
- Drive the calipers pointer by triangle area, not by distance, which can stop at a local maximum.
- In Closest Pair, split the y-sorted list by membership, not by x value, or repeated x values go to the wrong half.
- Equal points make a zero-length hull edge, and two copies of a point are a closest pair at distance 0.
- In a sweep over closed segments, process the inserts at an x before the removals, or two segments that only touch there are never compared.
- In Bentley-Ottmann, keep the crossings as fractions. A rounded crossing is beside its own segments, and the order of the status is wrong from there on.

## Related

- [Point, Line and Circle](../Basic_Geometry/Point_Line_Circle/): read first.
- [Divide and Conquer](../../Divide_and_Conquer/): read first, for Closest Pair.
- [Computational Geometry](../): the parent overview of both sub-areas.
- [Basic Geometry](../Basic_Geometry/): the primitives these algorithms call.
- [Line Intersection](../Basic_Geometry/Line_Intersection/): the other use of exact orientation tests.
- [Merge Sort](../../Sorting/Merge_Sort/): divide and conquer on a simpler problem.
- [Segment Tree](../../../Data_Structures/Non_Linear/Trees/Segment_Tree/): the status of the union of rectangles.
