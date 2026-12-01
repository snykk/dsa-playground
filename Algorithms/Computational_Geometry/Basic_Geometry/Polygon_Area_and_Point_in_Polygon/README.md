# Polygon Area and Point in Polygon

Two questions about a polygon given as a list of integer vertices, answered exactly in O(n). How large is it, and which way do its vertices run? The shoelace formula adds one cross product per edge and returns twice the signed area, an integer whose sign is the orientation. Is a point inside, outside or on the boundary? A ray from the point to the right answers it: ray casting counts the edges it crosses (odd means inside, the even-odd rule), and the winding number adds +1 for each upward crossing and -1 for each downward one (not 0 means inside, the nonzero rule). A point on an edge or a vertex is found exactly first. The two rules agree on every simple polygon and disagree in the middle of a pentagram.

## Intuition

**The area.** Join the origin to both ends of an edge `a -> b`. The cross product `x_a * y_b - x_b * y_a` is twice the signed area of that triangle: positive when the edge runs counterclockwise around the origin, negative when it runs clockwise. Walking around the polygon, the edges on the far side add triangles and the edges on the near side take them away again, and what is left is the polygon itself, counted with a sign: positive for counterclockwise vertices, negative for clockwise ones. The point the triangles start from does not matter (a fan from a vertex gives the same sum; the tests check every vertex), so the origin is the cheapest choice.

**Inside or outside.** Walk from the point to the right, to infinity, which is outside. Each time the walk crosses the boundary it changes sides, so an odd number of crossings means the point started inside. The winding number counts the same crossings with a direction: the boundary going up across the ray, right of the point, is a counterclockwise turn around it (+1), going down is clockwise (-1). For a simple polygon every crossing count gives the same answer; when the boundary crosses itself, a region can be crossed twice in the same direction, so the even-odd rule says outside where the nonzero rule says inside.

**The half-open rule.** A ray through a vertex is the classic trap: the vertex belongs to two edges. The code counts an edge only when exactly one of its ends is strictly above the point (`y > p.y`). That is the same as moving the ray a hair upwards, where it can never pass through a vertex. Where the boundary passes through the ray at a vertex, one of the two edges counts; where it only touches the ray at a peak or a valley, both or neither count, which does not change the parity; and a horizontal edge never counts.

Invariant: after the edges `v0 -> v1, ..., v(k-1) -> vk`, `inside` is true exactly when an odd number of them met the ray lifted a hair above `p`, and the winding number is their signed count. A point on the boundary is reported before any of this matters, the moment the edge that holds it comes up.

## Visual

The diamond `(2,0) (4,2) (2,4) (0,2)` and four rays to the right, each through a vertex (`*`). The rays from `b` and `c` run along the same line, `y = 2`:

```text
4       a-----------*--------------->   a (-1,4): 0 crossings, outside
                /       \
2       b---*---c-----------*------->   b (-1,2): 2, outside; c (1,2): 1, inside
                \       /
0       d-----------*--------------->   d (-1,0): 2 crossings, outside
       -1   0   1   2   3   4   5   6
```

- `a` only touches the peak (2,4): neither edge there has an end strictly above `y = 4`, so neither counts.
- `b` passes through (0,2) and (4,2), where the boundary goes through the line: one edge counts at each, 2 crossings.
- `c` starts inside and passes through (4,2) only: 1 crossing.
- `d` only touches the valley (2,0): both edges there have their other end above `y = 0`, so both count, 2 crossings.

The pentagram `(0,5) (-3,-4) (5,1) (-5,1) (3,-4)`, drawn in one stroke, is where the rules part: the ray from its centre (0, 0) crosses the boundary twice, both times going up. Crossings 2 (even: outside), winding number +2 (nonzero: inside).

## How It Works

### Twice the signed area (`polygon_area2`, `polygon_orientation`)

1. `total = 0`.
2. For each edge `a -> b`, the closing edge `v(n-1) -> v0` included, add the shoelace term `a.x * b.y - b.x * a.y`.
3. Return `total`: twice the signed area. The area is `abs(total) / 2`, a whole number or a whole number and a half (Pick's theorem: `2 * area = 2I + B - 2` for a simple lattice polygon). Write it exactly as `abs(total) // 2` followed by `.5` when `total` is odd; a float would round once `total` passes 2^53.

`polygon_orientation` returns the codes of `orientation()` in [Point, Line and Circle](../Point_Line_Circle/): 0 when the total is 0, 1 when it is negative (clockwise), 2 when it is positive (counterclockwise). For a self-intersecting polygon the total weighs each region by how many times the boundary winds around it, so a figure eight with loops of equal area running opposite ways has total 0.

### Where the ray meets an edge (`_edge_crossing`)

For the edge `a -> b` and the ray from `p` to the right:

1. `a_above = a.y > p.y`, `b_above = b.y > p.y`.
2. If they are equal, the edge does not straddle the line `y = p.y` and cannot cross the ray. Return "on the edge" if `point_on_segment(p, a, b)` (box test first, then a cross product of 0), else 0.
3. Otherwise compute `side = cross_product(a, b, p)`, positive when `p` is left of the edge seen from `a`. If `side == 0`, `p` is on the edge's line with its `y` between the ends': return "on the edge".
4. An upward edge (`b_above`) crosses the line right of `p` exactly when `p` is left of it: return +1 if `side > 0`, else 0. A downward edge crosses right of `p` when `p` is right of it: return -1 if `side < 0`, else 0.

No division: the side of the crossing comes from the sign of one cross product, never from computing its x. An edge far from `p` (not straddling, `p` outside its box) costs two comparisons and the box test, and no cross product.

### Even-odd and nonzero (`point_in_polygon`, `winding_number`, `point_in_polygon_nonzero`)

- `point_in_polygon`: for each edge in order, return `BOUNDARY` if `p` is on it, flip `inside` if it crosses the ray. Return `INSIDE` or `OUTSIDE` from `inside`.
- `winding_number`: the same loop adds the crossings (+1, -1 or 0). It raises on the boundary, where the winding number is undefined.
- `point_in_polygon_nonzero`: `BOUNDARY` on the boundary, else `INSIDE` when the winding number is not 0.

The crossing count and the winding number differ by twice the number of downward crossings, so they always have the same parity: the even-odd rule is "the winding number is odd".

### Degenerate polygons

Nothing is an error. Every polygon is a closed path, and these follow from the same loops:

| Input | Area (twice) | Points |
|-------|--------------|--------|
| no vertices | 0 | every point `OUTSIDE` |
| one vertex | 0 | the vertex `BOUNDARY`, every other point `OUTSIDE` |
| two vertices | 0 | the segment there and back: its points `BOUNDARY`, the rest of its line `OUTSIDE` |
| all vertices collinear | 0 | the path `BOUNDARY`, every other point `OUTSIDE` |
| a repeated vertex, or the first repeated at the end | unchanged | unchanged: a zero-length edge adds 0 and never straddles |
| a vertex in the middle of an edge | unchanged | unchanged |
| a figure eight, loops of equal area | 0 | the loops `INSIDE` (winding +1 and -1): zero area does not mean no inside |

### The 64-bit bound (C++ and Go)

Python integers never overflow, so Python takes coordinates of any size. C++ and Go take 64-bit coordinates and accept `|x|, |y| <= 10^9` for every vertex and the query point:

- **The point tests.** A cross product multiplies coordinate differences of at most `2 * 10^9`, so each product is at most `4 * 10^18` and their difference at most `8 * 10^18 < 2^63 - 1 = 9.22 * 10^18`. A plain 64-bit integer holds it exactly.
- **The shoelace terms.** Each product is at most `10^18`, each term at most `2 * 10^18`.
- **The sum.** The terms are added in 128 bits (`__int128` in C++, two words joined with `bits.Add64` in Go), because the running sum can pass `2^63 - 1` even when the total fits: around a square at the bound twice and back twice, it climbs to `16 * 10^18` and returns to 0.
- **The result.** A simple polygon inside the bound has twice the area at most `2 * (2 * 10^9)^2 = 8 * 10^18`, which fits; the square with corners at `+-10^9` reaches exactly that. A polygon that winds around a region twice or more can exceed `2^63 - 1` (the same square wound twice: `16 * 10^18`), and `polygonArea2` reports the overflow instead of wrapping. `polygonOrientation` reads the sign of the 128-bit sum and never overflows.

### Errors

| Input | Python | C++ | Go |
|-------|--------|-----|----|
| a coordinate that is not an integer | `TypeError` (from `operator.index`) | not expressible (`long long`) | not expressible (`int64`) |
| a coordinate beyond `+-10^9` | accepted, exact | `std::out_of_range` | an error wrapping `ErrCoordinateRange` |
| twice the area beyond 64 bits | returned, exact | `std::overflow_error` | an error wrapping `ErrOverflow` |
| `winding_number` of a point on the boundary | `ValueError` | `std::invalid_argument` | an error wrapping `ErrOnBoundary` |

## Step-by-Step Trace

The L-shape `(0,0) (4,0) (4,2) (2,2) (2,4) (0,4)`, area first:

| Edge | Term `x_a * y_b - x_b * y_a` | Sum |
|------|------------------------------|-----|
| (0,0) -> (4,0) | 0 * 0 - 4 * 0 = 0 | 0 |
| (4,0) -> (4,2) | 4 * 2 - 4 * 0 = 8 | 8 |
| (4,2) -> (2,2) | 4 * 2 - 2 * 2 = 4 | 12 |
| (2,2) -> (2,4) | 2 * 4 - 2 * 2 = 4 | 16 |
| (2,4) -> (0,4) | 2 * 4 - 0 * 4 = 8 | 24 |
| (0,4) -> (0,0) | 0 * 0 - 0 * 4 = 0 | 24 |

Twice the area is 24, positive, so the vertices run counterclockwise and the area is 12 (a 4 x 2 bar plus a 2 x 2 square).

The point (1, 2), whose ray runs along the edge `(4,2) -> (2,2)`:

| Edge | Ends above y = 2? | In the box? | Cross product | Crossing |
|------|-------------------|-------------|---------------|----------|
| (0,0) -> (4,0) | no, no | no | not computed | 0 |
| (4,0) -> (4,2) | no, no | no | not computed | 0 |
| (4,2) -> (2,2) | no, no | no (x = 1 < 2) | not computed | 0 |
| (2,2) -> (2,4) | no, yes: up | | 2 > 0, p is left | +1 |
| (2,4) -> (0,4) | yes, yes | no | not computed | 0 |
| (0,4) -> (0,0) | yes, no: down | | 4 > 0, p is left | 0, the crossing is left of p |

One crossing, so `INSIDE`, and the winding number is +1. Two cross products for six edges.

The pentagram's centre (0, 0): the edges `(-3,-4) -> (5,1)` (cross product 17) and `(3,-4) -> (0,5)` (15) both go up across the ray right of the centre, and `(0,5) -> (-3,-4)` and `(-5,1) -> (3,-4)` go down across it left of the centre. Two crossings: `point_in_polygon` says `OUTSIDE`; the winding number is +2 and `point_in_polygon_nonzero` says `INSIDE`. Its shoelace terms are 15, 17, 10, 17, 15: twice the signed area is 74, the five tips once and the inner pentagon twice.

## Complexity

| Operation | Time | Space |
|-----------|------|-------|
| `polygon_area2`, `polygon_orientation` | O(n): one term per edge | O(1) in C++ and Go; O(n) in Python for the checked copy of the vertices |
| `point_in_polygon`, `winding_number`, `point_in_polygon_nonzero` | O(n): one edge test per edge, stopping early on the boundary | the same |
| `cross_product`, `point_on_segment` | O(1) | O(1) |

Counted with the Python code: `polygon_area2` calls the term function exactly n times for every n tested, 0 to 10^6. The point tests call the edge test once per edge and compute a cross product only for the edges that straddle the line `y = p.y` or hold `p` in their box, at most one per edge: 2 cross products for a point inside a 10^6-gon around it. On the machine these numbers were measured on, Python took 0.83 s for the area of a 10^6-gon and 1.1 s for one point test on it. Many points against one polygon cost O(n) each.

## When to Use

- The area of a polygon given by its vertices, exactly, with integer coordinates: lattice polygons, grid maps, contest geometry.
- The orientation of a polygon: whether its vertices run clockwise or counterclockwise, before an algorithm that needs one of them.
- A few points against one polygon, convex or not, simple or not, with the boundary reported separately.
- Self-intersecting outlines, as fonts and vector graphics draw them: choose the rule the format uses (SVG's `fill-rule` is `nonzero` by default, `evenodd` on request).
- Not for many points against a big polygon: a convex polygon answers in O(log n) per point by binary search over a fan from one vertex, and point-location structures do it for any polygon; neither is in this repository. Not for checking that a polygon is simple: that means testing pairs of edges for crossings, O(n^2) with [Line Intersection](../Line_Intersection/), or O(n log n) with a sweep over the edges like the one in [Sweep Line](../../Advanced_Geometry/Sweep_Line/), where adjacent edges must be allowed to share their vertex.

## Polygon Area and Point in Polygon vs. Alternatives

| Method | Time | Exact on integers | Notes |
|--------|------|-------------------|-------|
| Shoelace from the origin (here) | O(n) | yes | one term per edge; the sign is the orientation |
| Triangle fan from a vertex | O(n) | yes | the same sum, translation-invariant terms; the tests use it |
| Pick's theorem | counting lattice points | yes | `2 * area = 2I + B - 2`; turns the area into a lattice count, or back; the tests use it |
| Ray casting, even-odd (here) | O(n) | yes, with the half-open rule | no division: one cross product per straddling edge |
| Winding number (here) | O(n) | yes | the same ray with signs; the nonzero rule |
| Summing angles | O(n) | no: `atan2` per edge | the winding number geometrically; slow and needs a tolerance; the tests use it as a reference |
| Binary search on a convex polygon | O(log n) per point | yes | only for a convex polygon; not in this repository |

## Common Pitfalls

- **Forgetting the closing edge.** The loop must include `v(n-1) -> v0`; `(i + 1) % n` does it.
- **Halving or `abs` too early.** `area2 / 2` in integers drops the half of an odd `area2`; in floats it loses exactness past 2^53; `abs` throws away the orientation.
- **Counting a vertex on the ray twice, or not at all.** Test `a.y > p.y` against `b.y > p.y` (exactly one strictly above). Closed tests on both ends (`>=` and `<=`) count a vertex the boundary passes through twice.
- **Special-casing horizontal edges.** With the half-open rule they never straddle and never count; extra code for them is where bugs come from.
- **Computing where the ray crosses.** `x = a.x + (p.y - a.y) * (b.x - a.x) / (b.y - a.y)` divides and rounds; the sign of `cross_product(a, b, p)` decides the same question exactly.
- **Ignoring the boundary.** Without the on-segment test first, a point on an edge gets whichever answer the crossing count happens to give.
- **Overflow.** With coordinates up to 10^9 the products reach 10^18 and the running sum can pass 2^63 - 1; add in 128 bits and check the result.
- **Assuming the polygon is simple.** For a self-intersecting polygon `area2` is not the area covered, and the two rules can disagree; decide which rule you mean.

## Implementations

| Language | Folder | Main file | Notes |
|----------|--------|-----------|-------|
| Python | [Python/](Python/) | `polygon_area_and_point_in_polygon.py` | `Point`, `Location`, `cross_product`, `point_on_segment`, `polygon_area2`, `polygon_orientation`, `point_in_polygon`, `winding_number`, `point_in_polygon_nonzero`; any integer size; the helpers `_shoelace_term` and `_edge_crossing` sit at module level so the tests can count the work |
| C++ | [C++/](C++/) | `polygon_area_and_point_in_polygon.cpp` | `polygonArea2`, `polygonOrientation`, `pointInPolygon`, `windingNumber`, `pointInPolygonNonzero`; `long long` coordinates up to 10^9; the sum in `__int128`; exceptions |
| Go | [Go/](Go/) | `main.go` | `PolygonArea2`, `PolygonOrientation`, `PointInPolygon`, `WindingNumber`, `PointInPolygonNonzero`; `int64` coordinates up to 10^9; the sum in two words with `math/bits`; errors |

The three give the same answers: the edges are visited in the same order, from `v0 -> v1` to the closing edge, with the same half-open rule. The C++ and Go tests pin 40 polygons (17 named, 23 random from a fixed seed) with their area, orientation and 165 query points, all computed by the Python code.

## Practice Problems

- [Polygon Area (Kattis polygonarea)](https://open.kattis.com/problems/polygonarea): the area with one decimal and `CW` or `CCW` from the sign of the shoelace sum.
- [Polygon Area (CSES 2191)](https://cses.fi/problemset/task/2191): twice the area as an integer, with coordinates up to 10^9.
- [Point in Polygon (CSES 2192)](https://cses.fi/problemset/task/2192): `INSIDE`, `OUTSIDE` or `BOUNDARY` for 1000 points, with coordinates up to 10^9.
- [Polygon Lattice Points (CSES 2193)](https://cses.fi/problemset/task/2193): Pick's theorem, with the boundary points of each edge from a gcd.
- [Polygons (Codeforces 166B)](https://codeforces.com/problemset/problem/166/B): is one polygon strictly inside a strictly convex one; too many points for O(n) each, so binary search over a fan.

## Related

- [Point, Line and Circle](../Point_Line_Circle/): the cross product, orientation codes and point in triangle; read first.
- [Line Intersection](../Line_Intersection/): `point_on_segment` and segment tests, the same exact conventions.
- [Convex Hull](../../Advanced_Geometry/Convex_Hull/): builds a counterclockwise polygon this code can measure.
- [Rotating Calipers](../../Advanced_Geometry/Rotating_Calipers/): its `area` is the shoelace formula on a hull.
- [Euclidean Algorithm](../../../Mathematical_Algorithms/Number_Theory/Euclidean_Algorithm/): the gcd that counts the lattice points on an edge, for Pick's theorem.
- [Basic Geometry](../)
