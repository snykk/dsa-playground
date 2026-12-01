# Polygon Area and Point in Polygon -- Python Implementation

Twice the signed area of a polygon by the shoelace formula, its orientation, and whether a point is inside, outside or on the boundary, by ray casting (the even-odd rule) and by the winding number (the nonzero rule). Integer arithmetic only, so every answer is exact. See the [topic README](../README.md) for the idea, the half-open rule, a trace and the 64-bit bound of the other two languages.

## Files

| File | Contents |
|------|----------|
| `polygon_area_and_point_in_polygon.py` | `Point`, `Location`, `cross_product`, `point_on_segment`, `polygon_area2`, `polygon_orientation`, `point_in_polygon`, `winding_number`, `point_in_polygon_nonzero`, the module-level helpers `_shoelace_term` and `_edge_crossing`, and a demo `main()` |
| `polygon_area_and_point_in_polygon_test.py` | 33 `unittest` tests: the area against triangle fans from every vertex and Pick's theorem with a lattice count; both point tests against a winding number summed from angles at every lattice and half-lattice point of seeded random polygons, simple and self-intersecting; the boundary on every vertex and every lattice point of every edge; the half-open rule edge by edge on rays through vertices and along edges; the pentagram; the degenerate polygons; reversal, rotation and translation; the bound of C++ and Go; two counts of the work; the 17 named cases the C++ and Go tests pin |

## API

| Call | Result | Time |
|------|--------|------|
| `Point(x, y)` | a `NamedTuple` of two ints; a plain `(x, y)` tuple works wherever a `Point` does | O(1) |
| `Location` | an `Enum`: `OUTSIDE`, `BOUNDARY`, `INSIDE`, with the values `"outside"`, `"boundary"`, `"inside"` | |
| `cross_product(o, a, b)` | `(a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x)`: positive for a left turn | O(1) |
| `point_on_segment(p, a, b)` | `True` if `p` is on the segment `ab`, ends included; the box test first | O(1) |
| `polygon_area2(polygon)` | twice the signed area: positive counterclockwise, negative clockwise, 0 without area | O(n) |
| `polygon_orientation(polygon)` | 0 no area, 1 clockwise, 2 counterclockwise | O(n) |
| `point_in_polygon(p, polygon)` | `Location`, by ray casting and the even-odd rule | O(n) |
| `winding_number(p, polygon)` | an `int`, counterclockwise turns positive; `ValueError` if `p` is on the boundary | O(n) |
| `point_in_polygon_nonzero(p, polygon)` | `Location`, by the winding number and the nonzero rule | O(n) |

```python
square = [(0, 0), (4, 0), (4, 4), (0, 4)]
polygon_area2(square)                       # 32: the area is 16
polygon_area2([(0, 0), (3, 1), (1, 2)])     # 5: the area is 2.5
polygon_orientation(square[::-1])           # 1: clockwise
point_in_polygon((4, 1), square)            # Location.BOUNDARY
star = [(0, 5), (-3, -4), (5, 1), (-5, 1), (3, -4)]
point_in_polygon((0, 0), star)              # Location.OUTSIDE: crossed twice
winding_number((0, 0), star)                # 2
point_in_polygon_nonzero((0, 0), star)      # Location.INSIDE
```

## Python-Specific Notes

- **No bound.** Integers never overflow, so coordinates of any size work and `polygon_area2` returns the exact total, also where C++ and Go report an overflow (a square at their bound wound twice gives `16 * 10**18`).
- **Integers only.** Every function converts its input with `operator.index`, which raises `TypeError` for a float, and builds a list of `Point`s: O(n) extra space, where C++ and Go read the vector in place.
- **The area.** `abs(area2) // 2`, plus `".5"` when `area2` is odd, writes the area exactly; `abs(area2) / 2` is a float and rounds once `area2` passes 2^53.
- `_shoelace_term(a, b)` (one call per edge) and `_edge_crossing(p, a, b)` (one call per edge, at most one cross product) are module-level functions, so the tests replace them with counting wrappers. A test fails if `_edge_crossing` computes a cross product for an edge that neither straddles the line `y = p.y` nor holds `p` in its box.
- `_edge_crossing` returns `None` for a point on the edge, so both point tests share it; `winding_number` raises on `None`, `point_in_polygon_nonzero` returns `BOUNDARY`.

## How to Run

```bash
cd "Algorithms/Computational_Geometry/Basic_Geometry/Polygon_Area_and_Point_in_Polygon/Python"
python3 -m unittest polygon_area_and_point_in_polygon_test
python3 polygon_area_and_point_in_polygon.py
```

## Key Takeaways

- The shoelace sum is twice the signed area; its sign is the orientation, and the area is a whole number or a half.
- Count an edge only when exactly one end is strictly above the point: rays through vertices and along edges then count right.
- Ray casting and the winding number share one loop; they disagree only where the boundary winds twice in the same direction.
