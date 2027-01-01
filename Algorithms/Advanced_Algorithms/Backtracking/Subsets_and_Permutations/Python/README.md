# Subsets and Permutations -- Python Implementation

Every subset, combination and order of a list with one recursive search, the versions that list equal elements once, and the next permutation in place. See the [topic README](../README.md) for the trees of choices, the order of the results and the counts.

## Files

| File | Contents |
|------|----------|
| `subsets_and_permutations.py` | the six functions, one module-level helper per search (`_extend_subsets`, `_extend_unique_subsets`, `_extend_combinations`, `_extend_permutations`, `_extend_unique_permutations`), `_swap` and `_reverse_from`, and a demo `main()` |
| `subsets_and_permutations_test.py` | 30 `unittest` tests: every list of up to 5 elements over 3 values and of 6 over 2 values against `itertools`, in order and by count; empty input, one element, `k` at and past the ends, a negative `k`; copies and unchanged input; the nodes each search visits, which fail if the cut or a skip rule is lost; the walk of `next_permutation` through `unique_permutations`, its swaps and its comparisons; the 54 cases the C++ and Go tests pin |

## API

| Call | Result | Time |
|------|--------|------|
| `subsets(items)` | all 2^n subsets, depth first by start index | O(n * 2^n) |
| `unique_subsets(items)` | every different multiset once, lexicographic | O(n) per result |
| `combinations(items, k)` | the subsets of size `k`, lexicographic by position; `[[]]` for `k = 0`, `[]` for `k > n`; `ValueError` for `k < 0` | O(k * C(n, k)) |
| `permutations(items)` | all n! orders, lexicographic by position | O(n * n!) |
| `unique_permutations(items)` | every different order once, lexicographic | O(n) per node visited |
| `next_permutation(items)` | `True` after moving the list to its next order, in place; `False` after the last one, with the list sorted again | O(n) |

```python
subsets([1, 2, 3])               # [[], [1], [1, 2], [1, 2, 3], [1, 3], [2], [2, 3], [3]]
unique_subsets([2, 1, 2])        # [[], [1], [1, 2], [1, 2, 2], [2], [2, 2]]
combinations([1, 2, 3, 4], 2)    # [[1, 2], [1, 3], [1, 4], [2, 3], [2, 4], [3, 4]]
unique_permutations([1, 2, 1])   # [[1, 1, 2], [1, 2, 1], [2, 1, 1]]
items = [1, 3, 5, 4, 2]
next_permutation(items)          # True, and items is [1, 4, 2, 3, 5]
```

## Python-Specific Notes

- `path[:]` makes the copy that is saved. `results.append(path)` would store the one list that goes on changing, and every result would end up empty; a test shows it.
- The searches accept any sequence, so a tuple or a `range` works too. `next_permutation` needs a list, because it changes it.
- `itertools.combinations` and `itertools.permutations` give the same results in the same order, as tuples and one at a time; use them in real code. They treat equal elements as different, as `combinations` and `permutations` do here.
- The recursion is one level deeper per element on the path. With the default limit of 1,000, a path of about 1,000 elements raises `RecursionError`; only inputs with few results, such as `combinations(items, len(items))`, get that far.
- The helpers are module-level functions, so the tests replace them with counting wrappers.

## How to Run

```bash
cd "Algorithms/Advanced_Algorithms/Backtracking/Subsets_and_Permutations/Python"
python3 -m unittest subsets_and_permutations_test
python3 subsets_and_permutations.py
```

## Key Takeaways

- Subsets need to know where to start next, permutations which elements are still unused.
- Save a copy of the path, and undo exactly what the choice changed.
- Sort, then skip an equal element at the same node: `i > start` for subsets, an unused left neighbour for permutations.
