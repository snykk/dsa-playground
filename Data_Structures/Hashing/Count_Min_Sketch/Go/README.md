# Count-Min Sketch -- Go Implementation

The sketch with plain and conservative updates, merging, and the same FNV-1a plus SplitMix64 hash as the Python and C++ versions, so the three give the same counters. Counters and the total are `uint64`, and an operation that would push the total past 2^64 - 1 returns an error instead of wrapping. See the [topic README](../README.md) for the idea, the hash, a trace and the measured error bound.

## Files

| File | Contents |
|------|----------|
| `main.go` | `FNV1a64`, `Mix64`, `Hash64`, `RowSeeds`, `IntKey`, `SketchSize`, the `CountMinSketch` type with its constructors and methods, `MaxCells`, the errors `ErrInvalidSize`, `ErrInvalidAccuracy`, `ErrMismatch` and `ErrOverflow`, and a demo in `main` |
| `main_test.go` | 20 tests. The values the Python code computes: 15 hashes, 4 row-seed sequences, 16 sizes (2 of them errors), the counters, total and estimates of 18 sketches after scripted plain and conservative updates, and 5 merges. Then the published FNV-1a and SplitMix64 values; `IntKey`'s bytes; an empty sketch, one item, width 1, a count of 0; columns in range; no estimate below the true count on seeded uniform and Zipf-like streams; conservative counters never above the plain ones after every update; a merge equal to the sketch of the whole stream, self-merge, mismatched and nil merges; the size and accuracy errors; the 64-bit overflow of the total; `Counter` out of range |
| `go.mod` | module file (Go 1.21) |

## API

| Function | Description |
|----------|-------------|
| `FNV1a64(data string, seed uint64) uint64` | 64-bit FNV-1a, started at the offset basis XOR `seed` |
| `Mix64(z uint64) uint64` | SplitMix64's finalizer |
| `Hash64(data string, seed uint64) uint64` | `Mix64(FNV1a64(data, seed))`, the sketch's hash |
| `RowSeeds(seed uint64, depth int) []uint64` | the first `depth` outputs of SplitMix64 started at `seed` |
| `IntKey(v int64) string` | the 8 bytes an integer item is hashed as: two's complement, least significant byte first |
| `SketchSize(epsilon, delta float64) (width, depth int, err error)` | `ceil(e / epsilon)` and `ceil(ln(1 / delta))`; `ErrInvalidAccuracy` unless both are in (0, 1), `ErrInvalidSize` above `MaxCells` counters |
| `NewCountMinSketch(width, depth int, seed uint64) (*CountMinSketch, error)` | an empty sketch; `ErrInvalidSize` if `width` or `depth` is below 1 or `width * depth > MaxCells` (2^30) |
| `NewFromError(epsilon, delta float64, seed uint64) (*CountMinSketch, error)` | the sketch `SketchSize` gives, with its errors |
| `Width()`, `Depth()`, `Seed()`, `Total()`, `RowSeeds()` | the sizes, the seed, N (every count added, merges included) and a copy of the row seeds |
| `Epsilon()`, `Delta()` | `e / width` and `e^(-depth)`: the error bound `Epsilon() * Total()` holds with probability at least `1 - Delta()` |
| `Columns(item string) []int` | the item's column in each row: `Hash64(item, row seed) % width` |
| `Add(item string, count uint64) error` | plain update, O(depth); `ErrOverflow` if the total would pass 2^64 - 1 |
| `AddConservative(item string, count uint64) error` | raise each of the item's counters only up to `Estimate(item) + count`; same error |
| `Estimate(item string) uint64` | the smallest of the item's counters, never below its true count; 0 on an empty sketch |
| `Merge(other *CountMinSketch) error` | add `other`'s counters and total, O(width * depth); `ErrMismatch` for a nil sketch or a different width, depth or seed, `ErrOverflow` for the total |
| `Counter(row, col int) uint64` | one counter; panics out of range, as a slice index would |
| `Table() [][]uint64` | a copy of the counters, one slice per row |

```go
s, _ := NewCountMinSketch(8, 3, 0)
s.Add("cat", 3)
s.Add("dog", 2)
s.Add(IntKey(42), 1)
s.Estimate("cat")  // 3
s.Columns("cat")   // [7 5 3]
SketchSize(0.01, 0.01) // 272, 5, nil
```

## Go-Specific Notes

- **Items are strings.** A Go `string` holds any bytes, so a text is hashed as its UTF-8 bytes and a `[]byte` key is passed as `string(b)`. An integer is passed through `IntKey`, which writes it with `binary.LittleEndian.PutUint64`; `IntKey(1)` and `"1"` are different items, and an 8-byte string with the same bytes as `IntKey(v)` is the same item as `v`.
- **The hash wraps on purpose, the counters do not.** `uint64` multiplication in `FNV1a64` and `Mix64` wraps modulo 2^64 by the language's definition, which is what FNV and SplitMix64 expect. The counters and the total are checked instead: `Add`, `AddConservative` and `Merge` return an error wrapping `ErrOverflow` before they write anything if the total would pass 2^64 - 1. Every counter is at most the total, so a total that fits means no counter wraps. `Add(x, 2^64 - 1)` is allowed and `Estimate(x)` is then 2^64 - 1; one more count is refused.
- **Counts are unsigned.** A negative count cannot be passed (Python raises `ValueError` for one). A count of 0 is allowed and changes nothing.
- **Errors, not panics.** Invalid sizes, accuracies, merges and overflows return an error wrapping one of the four exported sentinels, so callers test it with `errors.Is`; the message names the numbers, for example `invalid sketch size: 1048576 x 2048 counters is more than 1073741824`. A size that would need more than `MaxCells` counters is `ErrInvalidSize` from both `SketchSize` and `NewCountMinSketch`. Only `Counter` panics, for an index out of range.
- **The same numbers as Python.** `SketchSize` computes `math.E / epsilon` (an IEEE division, the same double as Python's) and `math.Log(1.0 / delta)`; Go's `math.Log` is its own code, not the C library's, but it gave Python's depth for all 200,699 deltas compared (every `exp(-k)` for k up to 699 and 200,000 random ones). `Delta()` uses `math.Exp`, which differs from Python's `math.exp` by one unit in the last place for 65 of the depths 1 to 691 (the first is 10), so compare `Delta()` with a tolerance.
- **One slice of counters.** The table is a single `[]uint64` of `width * depth` counters, row by row; `Table()` and `RowSeeds()` return copies. `width > MaxCells/depth` tests the size without forming a product that could overflow `int`. The built-in `min` and `max` need Go 1.21, the version `go.mod` asks for.

## How to Run

```bash
go test ./...
go run .
```

## Key Takeaways

- The sketch only overestimates: every counter holds the item's count plus the counts of the items that collide with it.
- Check the total once before an update: no counter can exceed it, so no counter can wrap.
- Fix the hash and the seeds, and the three languages give the same table.
