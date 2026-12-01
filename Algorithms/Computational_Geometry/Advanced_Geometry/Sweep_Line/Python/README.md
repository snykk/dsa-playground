# Sweep Line -- Python Implementation

The Shamos-Hoey test, whether any two of n closed segments intersect and which pair, and the area of a union of axis-parallel rectangles, both by a sweep over x. Integer arithmetic only, so every answer is exact. See the [topic README](../README.md) for the idea, why testing neighbours is enough, the traces and the 64-bit bound of the other two languages.

## Files

| File | Contents |
|------|----------|
| `sweep_line.py` | `Point`, `Segment`, `Rectangle`, `SweepResult`, `UnionResult`, `cross_product`, `segments_intersect`, `shamos_hoey`, `find_intersecting_pair`, `any_segments_intersect`, `rectangle_union_sweep`, `rectangle_union_area`, the module-level helpers `_events`, `_compare`, `_StatusTreap` and `_CoverTree`, and a demo `main()` |
| `sweep_line_test.py` | 38 `unittest` tests: Shamos-Hoey against a brute force over all pairs, with an independent parametric test, on seeded random sets full of vertical, zero-length, touching, collinear and repeated segments; the status order against exact heights (fractions) after every event; each degenerate rule, the event order (and the pair the other order misses), the tie rule, and invariance under reversal, translation, mirroring and reordering; the union against the compressed grid, inclusion-exclusion and a count of unit squares; nested, touching, empty and flat rectangles; the bound of C++ and Go; counts of events, pair tests, comparisons and tree visits that fail if the work stops growing like n log n; the 35 named cases the C++ and Go tests pin |

## API

| Call | Result | Time |
|------|--------|------|
| `Point(x, y)`, `Segment(a, b)`, `Rectangle(x1, y1, x2, y2)` | `NamedTuple`s of ints; plain tuples work wherever they do | O(1) |
| `cross_product(o, a, b)` | `(a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x)`: positive when `b` is left of `o -> a` | O(1) |
| `segments_intersect(s, t)` | `True` if the closed segments share a point (Line Intersection's test) | O(1) |
| `shamos_hoey(segments)` | `SweepResult(pair, events, checks, comparisons)`: the first intersecting pair `(i, j)` with `i < j`, or `None`, and the work | O(n log n) expected |
| `find_intersecting_pair(segments)` | that pair, or `None` | O(n log n) expected |
| `any_segments_intersect(segments)` | `True` if two segments share a point | O(n log n) expected |
| `rectangle_union_sweep(rectangles)` | `UnionResult(area, events, visits)` | O(n log n) |
| `rectangle_union_area(rectangles)` | the area covered by at least one rectangle | O(n log n) |

```python
segs = [((0, 0), (8, 4)), ((0, 3), (3, 2)), ((1, 6), (8, 1))]
shamos_hoey(segs)              # SweepResult(pair=(0, 2), events=4, checks=3, comparisons=5)
find_intersecting_pair(segs[:2])                              # None
any_segments_intersect([((0, 0), (2, 0)), ((2, 0), (3, 1))])  # True: touching counts
rectangle_union_area([(0, 0, 4, 3), (2, 1, 6, 4), (1, 2, 3, 5)])  # 23
rectangle_union_sweep([(0, 3, 5, 3)])  # UnionResult(area=0, events=2, visits=0): height 0
```

## Python-Specific Notes

- **No bound.** Integers never overflow, so coordinates of any size work: `rectangle_union_area([(0, 0, 10**12, 10**12)])` is exactly `10**24`.
- **Integers only.** Every function converts its input with `operator.index`, which raises `TypeError` for a float. A rectangle with `x1 > x2` or `y1 > y2` raises `ValueError` naming it.
- **The status is a treap** (`_StatusTreap`), because the standard library has no balanced tree: `split` and `merge` on nodes that hold a segment index, with one call of `_compare` per level of a split. The priorities come from a fixed 64-bit linear congruential generator, so a run is the same every time and makes exactly the comparisons of the Go version. A sorted list with `bisect` would make fewer comparisons (a binary search), but every insert and removal would shift O(n) elements, O(n^2) in the worst case.
- **Recursion.** `split`, `merge` and the segment tree recurse to the depth of their tree: about 40 levels for the treap in a run on 64,000 segments, with up to 32,014 of them in the status, and about log2 of the number of distinct y values for the union, far below Python's default limit of 1000.
- `_events`, `_compare` and `segments_intersect` are module-level names, so the tests replace them with counting or reordering wrappers; a test fails if the comparisons grow faster than about 3 n log2(n).

## How to Run

```bash
cd "Algorithms/Computational_Geometry/Advanced_Geometry/Sweep_Line/Python"
python3 -m unittest sweep_line_test
python3 sweep_line.py
```

## Key Takeaways

- Sort the events once, then let each event touch the status a few times: n log n instead of all pairs.
- Test only neighbours, at inserts and at removals; with closed segments, insert before removing at one x.
- Compare heights at the common left x by a cross product: exact, stateless, no division.
