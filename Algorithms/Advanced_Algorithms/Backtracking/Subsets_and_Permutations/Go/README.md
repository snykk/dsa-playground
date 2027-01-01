# Subsets and Permutations -- Go Implementation

Every subset, combination and order of a slice with one recursive search, the versions that list equal elements once, and the next permutation in place. See the [topic README](../README.md) for the trees of choices, the order of the results and the counts.

## Files

| File | Contents |
|------|----------|
| `main.go` | `Subsets`, `UniqueSubsets`, `Combinations`, `Permutations`, `UniquePermutations`, `NextPermutation`, the error `ErrNegativeSize`, one helper per search, and a demo in `main` |
| `main_test.go` | 54 cases computed by the Python code; every slice of up to 5 elements over 3 values and of 6 over 2 values against bitmasks and sorted index lists; nil, empty and one-element input, `k` at and past the ends, a negative `k`; unchanged input; results that share no memory; 40 elements, which finish only with the cut and the skip rules; `NextPermutation` through all of `UniquePermutations`, also with the smallest and the largest `int` |
| `go.mod` | module file (Go 1.21) |

## API

| Function | Description |
|----------|-------------|
| `Subsets(items []int) [][]int` | all 2^n subsets, depth first by start index |
| `UniqueSubsets(items []int) [][]int` | every different multiset once, lexicographic |
| `Combinations(items []int, k int) ([][]int, error)` | the subsets of size `k`, lexicographic by position; one empty result for `k = 0`, none for `k > n`; an error wrapping `ErrNegativeSize` for `k < 0` |
| `Permutations(items []int) [][]int` | all n! orders, lexicographic by position |
| `UniquePermutations(items []int) [][]int` | every different order once, lexicographic |
| `NextPermutation(items []int) bool` | moves the slice to its next order and returns true; after the last one sorts it again and returns false |

## Go-Specific Notes

- **Save a clone of the path.** `append` reuses the array behind a slice while it has room, so two results that were saved without a copy can share memory. Without `clone`, `Combinations([1 2 3 4], 3)` returns `[[1 2 4] [1 2 4] [1 3 4] [2 3 4]]`: `[1 2 3]` is overwritten. A test writes to each result and checks that no later one changes.
- The slice header is passed by value, so `path = append(path, x)` in a call does not change the caller's `path`. The line `path = path[:len(path)-1]` undoes the choice within the loop.
- The unique versions sort a clone; the caller's slice is unchanged.
- **Errors, not panics.** `Combinations` with a negative `k` returns an error to test with `errors.Is(err, ErrNegativeSize)`; its message names `k`: `k = -1: a combination cannot have a negative size`.
- No result is an empty, non-nil slice, and a nil input counts as an empty one.

## How to Run

```bash
go test ./...
go run .
```

## Key Takeaways

- A saved slice needs its own array; `append` alone does not give it one.
- Undo exactly what the choice changed: the path, and for permutations the used mark.
- Results come in the same order as in Python and C++.
