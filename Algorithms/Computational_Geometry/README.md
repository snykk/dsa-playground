# Computational Geometry

Algorithms on points, lines and polygons in the plane. Basic Geometry supplies the primitives: orientation tests, segment intersection, and a polygon's area and inside test. Advanced Geometry uses them to find a convex hull, the diameter and width of a polygon, the closest pair of points, and whether any two segments intersect.

## Topics

Read them in this order.

| # | Section | What it covers | Level |
|---|---------|----------------|-------|
| 1 | [Basic Geometry](Basic_Geometry/) | The primitives. Distance, cross product, orientation, angles, containment, segment intersection, and a polygon's area and point-in-polygon test, with exact tests and no epsilon. | 3 topics |
| 2 | [Advanced Geometry](Advanced_Geometry/) | Algorithms on point sets and segments. Convex hull, rotating calipers for diameter and width, the closest pair, a sweep line for segment intersection and a union of rectangles, and Bentley-Ottmann for every intersection of n segments. | 5 topics |

One rule runs through both: comparisons are exact. The code tests signs and equalities directly and uses no epsilon. With integer coordinates this is exact in Python. In C++ and Go, the first five topics compute in `double` and are exact while the products stay below 2^53; Polygon Area and Point in Polygon and Sweep Line compute in 64-bit integers, with coordinates up to 10^9. Bentley-Ottmann keeps crossing points as fractions and compares in 128 bits, with coordinates up to 10^6.

## How They Compare

| Sub-area | Topics | Question it answers | Typical cost |
|----------|--------|---------------------|--------------|
| Basic Geometry | Point, Line and Circle; Line Intersection; Polygon Area and Point in Polygon | left or right, inside or outside, do two segments meet, how large is a polygon | O(1), or O(n) for a polygon |
| Advanced Geometry | Convex Hull; Rotating Calipers; Closest Pair of Points; Sweep Line; Bentley-Ottmann | outline, diameter and width, nearest two points, do any two segments meet, where do all of them meet | O(n log n), or O(n) on a given hull |

## Where to Start

1. Read Basic Geometry first. Point, Line and Circle introduces `cross_product` and `orientation`, Line Intersection applies them to segments, and Polygon Area and Point in Polygon to a whole polygon.
2. In Advanced Geometry, start with Convex Hull. It uses the cross product on every step.
3. Take Rotating Calipers next, because its input is a convex hull.
4. Then Closest Pair of Points, which is independent of the other two and uses divide and conquer.
5. Take Sweep Line after that. It calls the segment test of Line Intersection on neighbours only, and measures a union of rectangles with a segment tree.
6. Finish with Bentley-Ottmann, which continues that sweep past every crossing and reports all of them.

| If the problem says | Look at | Why |
|---------------------|---------|-----|
| which side of a line, or is this point inside | Basic Geometry | one cross product answers it |
| do these two segments cross or touch | Basic Geometry | exact orientation tests handle every degenerate case |
| the area of a polygon, or is a point inside it | Basic Geometry | the shoelace formula and a ray from the point, in O(n) |
| the smallest polygon around the points | Advanced Geometry | the convex hull, by Graham's scan or Jarvis march |
| the farthest two points, or the narrowest strip | Advanced Geometry | convex hull, then rotating calipers |
| the two nearest points | Advanced Geometry | closest pair in O(n log n) |
| do any two of n segments intersect | Advanced Geometry | a sweep line in O(n log n) instead of all pairs |
| every point where n segments intersect | Advanced Geometry | Bentley-Ottmann in O((n + k) log n) for k points |

## Related

- [Big O Notation](../../Complexity_Analysis/Time_Complexity/Big_O_Notation/): read first.
- [Divide and Conquer](../Divide_and_Conquer/): the method behind Closest Pair of Points.
- [Merge Sort](../Sorting/Merge_Sort/): divide and conquer on a simpler problem.
