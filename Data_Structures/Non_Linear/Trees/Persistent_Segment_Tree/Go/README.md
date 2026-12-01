# Persistent Segment Tree -- Go Implementation

Range sums on every version of an array, with point updates by path copying, and the k-th smallest of any range from one version per prefix, with errors instead of panics. See the [topic README](../README.md) for the node layout and the traces.

## Files

| File | Contents |
|------|----------|
| `main.go` | `PersistentSegmentTree`, `NewPersistentSegmentTree`, `RangeKthSmallest`, `NewRangeKthSmallest`, the errors `ErrVersion`, `ErrIndex`, `ErrRank` and `ErrOverflow`, and a demo in `main` |
| `main_test.go` | the README example node by node; every version against a brute-force copy of the array after each of 25 updates and adds, for 20 sizes, with exactly `Height() + 1` new nodes and no existing node written; the build's node count; the k-th smallest against a sorted slice, exhaustively on small arrays and on 40 random arrays with duplicates; the edge cases; the errors with `errors.Is`; overflow; and 5 snapshots, 12 scripts and 23 k-th queries computed by the Python code |
| `go.mod` | module file (Go 1.21) |

## API

| Function | Description |
|----------|-------------|
| `NewPersistentSegmentTree(values []int64) (*PersistentSegmentTree, error)` | version 0; `ErrOverflow` if a block total does not fit; O(n) |
| `(t) Update(version, index int, value int64) (int, error)` | a new version with `values[index] = value`; its number; O(log n) |
| `(t) Add(version, index int, delta int64) (int, error)` | a new version with `values[index] += delta`; its number; O(log n) |
| `(t) Query(version, left, right int) (int64, error)` | the sum of positions `left..right`, inclusive; O(log n) |
| `(t) Get(version, index int) (int64, error)` | one value; O(log n) |
| `(t) Values(version int) ([]int64, error)` | the whole array of that version; O(n) |
| `(t) Len()`, `Size()`, `Height()`, `Versions()`, `Nodes()` | `n`, the padded size, `log2(size)`, the versions and the nodes (node 0 included) |
| fields `Left`, `Right` (`[]int`), `Total` (`[]int64`), `Roots` (`[]int`) | the node slices; read them, do not write them |
| `NewRangeKthSmallest(arr []int64) *RangeKthSmallest` | one version per prefix over the ranks of the sorted distinct `Values`; O(n log n) |
| `(r) KthSmallest(left, right, k int) (int64, error)` | the k-th smallest of `arr[left..right]`; O(log n) |

## Go-Specific Notes

- **Errors, not panics.** Every error wraps one of the four sentinels, so callers test it with `errors.Is`; the message names the numbers, for example `k = 6: a[2..6] has 5 values: k out of range`.
- **Overflow.** `checkedAdd` compares with `math.MaxInt64 - b` or `math.MinInt64 - b` before adding. An update that overflows halfway re-slices `Left`, `Right` and `Total` back to their length before the call, so the tree is unchanged.
- `NewRangeKthSmallest` returns no error: counts are at most `n` and cannot overflow.
- `int` is 64 bits on 64-bit platforms, so a node takes 24 bytes here against 16 in C++.

## How to Run

```bash
go test ./...
go run .
```

## Key Takeaways

- An update appends `Height() + 1` nodes and one root; nothing else changes.
- `Roots[right+1]` minus `Roots[left]` describes `arr[left..right]`.
- Wrap sentinel errors so callers can tell a bad version from a bad index.
