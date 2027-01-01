# Bentley-Ottmann -- Python Implementation

Every intersection point of n closed segments with a sweep line, as exact fractions, with all the segments through each point. See the [topic README](../README.md) for the idea, what is reported for overlaps, the trace and the bound of the other two languages.

## Files

| File | Contents |
|------|----------|
| `bentley_ottmann.py` | `Point`, `Segment`, `Intersection`, `SweepResult`, `bentley_ottmann`, `find_intersections`, the module-level helpers `EventPoint`, `_crossing`, `_side`, `_order_after`, `_EventQueue` and `_StatusTreap`, and a demo `main()` |
| `bentley_ottmann_test.py` | 23 `unittest` tests: the sweep against an independent brute force over all pairs on 4,000 seeded random sets, which counts how often each degenerate case occurs; any order of the input and of the ends; the order of the status after every event against exact heights; each rule of the topic README; the wrong answer that rounded crossings give, and two points that a tolerance would merge; the bound of C++ and Go; the work on three families of inputs, and where all pairs does less; the 42 segment sets the C++ and Go tests pin |

## API

| Call | Result | Time |
|------|--------|------|
| `Point(x, y)`, `Segment(a, b)` | `NamedTuple`s of ints; plain tuples work wherever they do | O(1) |
| `bentley_ottmann(segments)` | `SweepResult(intersections, events, checks, comparisons)`: the points by x, then y, and the work | O((n + k) log n) expected, without overlaps |
| `find_intersections(segments)` | the list of `Intersection(x, y, segments)`: two `Fraction`s and a tuple of indices, increasing | the same |

```python
segs = [((0, 0), (8, 4)), ((0, 3), (3, 2)), ((1, 6), (8, 1)), ((2, 0), (7, 6))]
for p in find_intersections(segs):
    print(p.x, p.y, p.segments)
# 24/7 12/7 (0, 3)
# 319/67 222/67 (2, 3)
# 94/17 47/17 (0, 2)
bentley_ottmann(segs)[1:]                                  # (11, 7, 30)
find_intersections([((0, 0), (4, 2)), ((2, 1), (6, 3))])   # an overlap: (2, 1) and (4, 2)
```

## Python-Specific Notes

- **No bound.** Integers never overflow, so coordinates of any size work. A float raises `TypeError`, from `operator.index`.
- **Fractions only in the result.** Inside the sweep an event is an `EventPoint`, three ints with one common denominator. Its `__lt__` is the sweep order, so `heapq` works on it directly, and equality and hashing are those of a tuple, so it can be a dictionary key.
- **The queue is a heap and a dictionary.** `heapq` has no way to ask whether a point is waiting; the dictionary answers that and holds the segments that start at each point.
- **The status is a treap**, because the standard library has no balanced tree. The priorities come from a fixed generator, so a run is the same every time and makes exactly the comparisons of the C++ and Go versions.
- **Recursion.** Split and merge recurse to the depth of the treap, O(log n) expected, far below Python's default limit of 1000.
- The helpers are module-level names, so the tests replace them: one rounds `_crossing` to doubles and shows what goes wrong, another watches the status after every event.

## How to Run

```bash
cd "Algorithms/Computational_Geometry/Advanced_Geometry/Bentley_Ottmann/Python"
python3 -m unittest bentley_ottmann_test
python3 bentley_ottmann.py
```

## Key Takeaways

- Make the point the event, not the pair: one cut and one join of the status handle every case.
- A reduced integer triple is an exact point that can be compared, hashed and deduplicated.
- Convert to `Fraction` at the end, for the caller.
