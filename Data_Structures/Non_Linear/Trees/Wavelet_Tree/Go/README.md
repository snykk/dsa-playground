# Wavelet Tree -- Go Implementation

The k-th smallest, the rank of a value and the count of a value range in any `values[left..right]` of a static array, each in O(log sigma), from `ceil(log2 sigma)` levels of bits with prefix counts, with errors instead of panics. See the [topic README](../README.md) for the layout and the traces.

## Files

| File | Contents |
|------|----------|
| `main.go` | `WaveletTree`, `NewWaveletTree`, the helpers `levelsFor`, `partition` and `toChild`, the errors `ErrIndex` and `ErrRank`, and a demo in `main` |
| `main_test.go` | the README example level by level; `ceil(log2 sigma)` levels for `sigma = 1..299`; every level a stable partition on 150 arrays; every query of small arrays, and 60 queries of each kind on 60 random arrays, against a brute force; the edge cases; the errors with `errors.Is`; the 64-bit extremes; and 7 level layouts and 42 queries computed by the Python code, whose k-th answers are also those of the Persistent Segment Tree |
| `go.mod` | module file (Go 1.21) |

## API

| Function | Description |
|----------|-------------|
| `NewWaveletTree(values []int64) *WaveletTree` | the alphabet and the levels; O(n log n) |
| `(t) Access(index int) (int64, error)` | `values[index]`; O(log sigma) |
| `(t) Values() []int64` | the whole array, read back from the bits; O(n log sigma) |
| `(t) Rank(value int64, end int) (int, error)` | how often `value` occurs in `values[0..end-1]`; O(log sigma) |
| `(t) CountEqual(left, right int, value int64) (int, error)` | how often `value` occurs in `values[left..right]`; O(log sigma) |
| `(t) CountRange(left, right int, lo, hi int64) (int, error)` | how many of `values[left..right]` lie in `lo..hi`, 0 when `lo > hi`; O(log sigma) |
| `(t) KthSmallest(left, right, k int) (int64, error)` | the k-th smallest of `values[left..right]`; O(log sigma) |
| `(t) Len()`, `Sigma()`, `Height()` | `n`, the number of distinct values, the number of levels |
| fields `Alphabet` (`[]int64`), `Bits` (`[][]uint8`), `Zeros` (`[][]int`) | the sorted distinct values and the levels; read them, do not write them |

## Go-Specific Notes

- **Errors, not panics.** Every error wraps `ErrIndex` or `ErrRank`, so callers test it with `errors.Is`; the message names the numbers, for example `k = 6: a[2..6] has 5 values: k out of range`.
- **No overflow.** The values are only compared, and `CountRange` finds the end of `lo..hi` with `sort.Search` for the first value above `hi`, never `hi + 1`, so `math.MaxInt64` and `math.MinInt64` work as values and as bounds.
- **The Persistent Segment Tree comparison.** Its Go code is another module's `package main`, which Go cannot import. The Python and C++ tests compare the two structures on random arrays; the Go test checks pinned k-th answers that the generator computed with both Python implementations.
- `int` is 64 bits on 64-bit platforms, so a count takes 8 bytes here against 4 in C++.

## How to Run

```bash
go test ./...
go run .
```

## Key Takeaways

- A level is a slice of bits and a slice of `n + 1` prefix counts; the next level is a stable partition of every node.
- Every query step reads a few counts and maps the range into one child.
- Return wrapped sentinel errors so callers can tell a bad index from a bad `k`.
