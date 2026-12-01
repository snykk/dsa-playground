# Wavelet Tree -- C++ Implementation

The k-th smallest, the rank of a value and the count of a value range in any `values[left..right]` of a static array, each in O(log sigma), from `ceil(log2 sigma)` levels of bits with prefix counts. See the [topic README](../README.md) for the layout and the traces.

## Files

| File | Contents |
|------|----------|
| `wavelet_tree.cpp` | the class `WaveletTree`, the helpers `wavelet_detail::levelsFor`, `partition` and `toChild`, and a demo `main()` (compiled out with `-DIS_TEST_BUILD`) |
| `wavelet_tree_test.cpp` | assert-based tests: the README example level by level; `ceil(log2 sigma)` levels for `sigma = 1..299`; every level a stable partition on 150 arrays; every query of small arrays, and 60 queries of each kind on 60 random arrays, against a brute force; the k-th smallest equal to the Persistent Segment Tree's `RangeKthSmallest` (it includes `../../Persistent_Segment_Tree/C++/persistent_segment_tree.cpp`) on 60 arrays; the edge cases; the exceptions and their messages; the 64-bit extremes; and 7 level layouts and 42 queries computed by the Python code |

## API

| Member | Description |
|--------|-------------|
| `explicit WaveletTree(const std::vector<long long>& values)` | the alphabet and the levels; O(n log n) |
| `long long access(int index) const` | `values[index]`; O(log sigma) |
| `std::vector<long long> toVector() const` | the whole array, read back from the bits; O(n log sigma) |
| `int rank(long long value, int end) const` | how often `value` occurs in `values[0..end-1]`; O(log sigma) |
| `int countEqual(int left, int right, long long value) const` | how often `value` occurs in `values[left..right]`; O(log sigma) |
| `int countRange(int left, int right, long long lo, long long hi) const` | how many of `values[left..right]` lie in `lo..hi`, 0 when `lo > hi`; O(log sigma) |
| `long long kthSmallest(int left, int right, long long k) const` | the k-th smallest of `values[left..right]`; O(log sigma) |
| `length()`, `sigma()`, `height()` | `n`, the number of distinct values, the number of levels |
| `alphabet()`, `bits()`, `zeros()` | const references to the sorted distinct values and to the levels |

A bad index, `left > right` and a bad `end` throw `std::out_of_range`; a bad `k` throws `std::invalid_argument`.

## C++-Specific Notes

- **No overflow.** The values are only compared, and `countRange` finds the end of `lo..hi` with `std::upper_bound`, never `hi + 1`, so `LLONG_MAX` and `LLONG_MIN` work as values and as bounds. Counts are `int`, at most `n`.
- **Memory.** A level is a `std::vector<unsigned char>` of bits and a `std::vector<int>` of `n + 1` counts: 5 bytes per value and level, 8.5 MB for `10^5` distinct values in 17 levels. A succinct version would pack the bits.
- **Shifts.** A code is below `sigma`, which fits in an `int`; the test for code `2^height` shifts a `long long`, so it stays defined at any height.
- **Speed.** On `10^5` random values a count took about 0.5 microseconds and a k-th query 0.24, against 0.75 and 7 for a merge sort tree and 0.54 for the persistent segment tree's k-th (the topic README has the table).
- The sanitizer build in CI (`-fsanitize=address,undefined`) runs the same tests.

## How to Run

```bash
g++ -std=c++17 -O2 -Wall -DIS_TEST_BUILD wavelet_tree_test.cpp -o test && ./test
g++ -std=c++17 -O2 wavelet_tree.cpp -o demo && ./demo
```

## Key Takeaways

- Store each level's bits with a prefix count, and every query step is a few array reads.
- Find value bounds with `lower_bound` and `upper_bound` on the alphabet, never with `hi + 1`.
- The levels hold codes, not values, so the values never take part in arithmetic.
