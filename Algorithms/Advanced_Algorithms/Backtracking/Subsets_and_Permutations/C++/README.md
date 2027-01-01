# Subsets and Permutations -- C++ Implementation

Every subset, combination and order of a vector with one recursive search, the versions that list equal elements once, and the next permutation in place. See the [topic README](../README.md) for the trees of choices, the order of the results and the counts.

## Files

| File | Contents |
|------|----------|
| `subsets_and_permutations.cpp` | the six functions, one helper per search (`extendSubsets`, `extendUniqueSubsets`, `extendCombinations`, `extendPermutations`, `extendUniquePermutations`) and a demo `main()` (compiled out with `-DIS_TEST_BUILD`) |
| `subsets_and_permutations_test.cpp` | assert-based tests: 54 cases computed by the Python code; every vector of up to 5 elements over 3 values and of 6 over 2 values against bitmasks and `std::next_permutation`; empty input, one element, `k` at and past the ends, a negative `k`; unchanged input; 40 elements, which finish only with the cut and the skip rules; `nextPermutation` against `std::next_permutation`, also with `INT_MIN` and `INT_MAX` |

## API

`Path` is `std::vector<int>` and `Results` is `std::vector<Path>`.

| Function | Description |
|----------|-------------|
| `Results subsets(const std::vector<int>& items)` | all 2^n subsets, depth first by start index |
| `Results uniqueSubsets(std::vector<int> items)` | every different multiset once, lexicographic; sorts its own copy |
| `Results combinations(const std::vector<int>& items, int k)` | the subsets of size `k`, lexicographic by position; one empty result for `k = 0`, none for `k > n`; throws `std::invalid_argument` for `k < 0` |
| `Results permutations(const std::vector<int>& items)` | all n! orders, lexicographic by position |
| `Results uniquePermutations(std::vector<int> items)` | every different order once, lexicographic; sorts its own copy |
| `bool nextPermutation(std::vector<int>& items)` | moves `items` to its next order and returns `true`; after the last one sorts it again and returns `false` |

## C++-Specific Notes

- `results.push_back(path)` copies the vector, so the live path cannot end up in the results by accident.
- The unique versions take the vector by value and sort that copy; the caller's vector is unchanged.
- **Unsigned sizes.** The cut is written `i + missing <= items.size()`. The version with a subtraction, `i <= items.size() - missing`, wraps around when `k > n` and would read past the end.
- `nextPermutation` does what `std::next_permutation(items.begin(), items.end())` does, and the tests compare the two on every small input. Use the library version in real code.
- Elements are compared and never subtracted, so `INT_MIN` and `INT_MAX` are safe.
- The results are stored: `subsets` of 24 elements took 1.6 s and up to 1.6 GB, while `nextPermutation` went through all 479,001,600 orders of 12 elements in 1.6 s and 1 MB (`-O2`, one laptop).

## How to Run

```bash
g++ -std=c++17 -O2 -Wall -DIS_TEST_BUILD subsets_and_permutations_test.cpp -o test && ./test
g++ -std=c++17 -O2 subsets_and_permutations.cpp -o demo && ./demo
```

## Key Takeaways

- Pass the path by reference and undo each change; only the saved result is a copy.
- Write a bound on unsigned sizes as a sum, not as a difference.
- To visit every order without storing them, sort once and call `nextPermutation` until it returns `false`.
