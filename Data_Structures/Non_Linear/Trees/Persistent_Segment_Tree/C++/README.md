# Persistent Segment Tree -- C++ Implementation

Range sums on every version of an array, with point updates by path copying, and the k-th smallest of any range from one version per prefix, with 64-bit overflow checks. See the [topic README](../README.md) for the node layout and the traces.

## Files

| File | Contents |
|------|----------|
| `persistent_segment_tree.cpp` | the classes `PersistentSegmentTree` and `RangeKthSmallest`, `persistent_detail::kthRank`, and a demo `main()` (compiled out with `-DIS_TEST_BUILD`) |
| `persistent_segment_tree_test.cpp` | assert-based tests: the README example node by node; every version against a brute-force copy of the array after each of 25 updates and adds, for 20 sizes, with exactly `height + 1` new nodes and no existing node written; the build's node count; the k-th smallest against a sorted slice, exhaustively on small arrays and on 40 random arrays with duplicates; the edge cases; the exceptions and their messages; overflow; and 5 snapshots, 12 scripts and 23 k-th queries computed by the Python code |

## API

| Member | Description |
|--------|-------------|
| `explicit PersistentSegmentTree(const std::vector<long long>& values)` | version 0; throws `std::overflow_error` if a block total does not fit; O(n) |
| `int update(int version, int index, long long value)` | a new version with `values[index] = value`; returns its number; O(log n) |
| `int add(int version, int index, long long delta)` | a new version with `values[index] += delta`; returns its number; O(log n) |
| `long long query(int version, int left, int right) const` | the sum of positions `left..right`, inclusive; O(log n) |
| `long long get(int version, int index) const` | one value; O(log n) |
| `std::vector<long long> toVector(int version) const` | the whole array of that version; O(n) |
| `length()`, `size()`, `height()`, `versionCount()`, `nodeCount()` | `n`, the padded size, `log2(size)`, the versions and the nodes (node 0 included) |
| `left()`, `right()`, `total()`, `roots()` | const references to the node vectors |
| `explicit RangeKthSmallest(const std::vector<long long>& arr)` | one version per prefix over the ranks of the sorted distinct values; O(n log n) |
| `long long kthSmallest(int left, int right, long long k) const` | the k-th smallest of `arr[left..right]`; O(log n) |
| `values()`, `tree()`, `length()` | the sorted distinct values, the tree of counts, `n` |

A bad version, a bad index and `left > right` throw `std::out_of_range`; a bad `k` throws `std::invalid_argument`; a sum outside `long long` throws `std::overflow_error`.

## C++-Specific Notes

- **Overflow.** Every addition goes through `checkedAdd`, which uses `__builtin_add_overflow` (GCC and Clang). Block totals can fit while a range sum does not, so the query checks its additions too. An update that overflows halfway resizes the three vectors back to their length before the call, so the tree is unchanged.
- **Node size.** A node is two `int` children and a `long long` total, 16 bytes; `int` node numbers allow about 2 billion nodes.
- **The middle.** `mid = lo + (hi - lo) / 2`, which is Python's `(lo + hi) // 2` for the non-negative bounds used here.
- Recursion depth is `height + 1`: 18 calls for `10^5` positions.
- The sanitizer build in CI (`-fsanitize=address,undefined`) runs the same tests.

## How to Run

```bash
g++ -std=c++17 -O2 -Wall -DIS_TEST_BUILD persistent_segment_tree_test.cpp -o test && ./test
g++ -std=c++17 -O2 persistent_segment_tree.cpp -o demo && ./demo
```

## Key Takeaways

- Store children explicitly: several copies of a block coexist.
- Node 0 is every all-zero block, so the empty version costs no node.
- Check the query's additions for overflow, not only the stored totals.
