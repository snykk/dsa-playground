# HyperLogLog -- Go Implementation

A HyperLogLog with one-byte registers, the raw estimate and linear counting, and merging, with the same FNV-1a plus SplitMix64 hash as the Python and C++ versions, so the three give the same registers and the same raw estimate. See the [topic README](../README.md) for the idea, a trace and the measured error.

## Files

| File | Contents |
|------|----------|
| `main.go` | `FNV1a64`, `Mix64`, `Hash64`, `IntKey`, `SplitHash`, `Alpha`, `HarmonicSum`, `LinearCounting`, the `HyperLogLog` type with `NewHyperLogLog` and its methods, `MinP` and `MaxP`, the errors `ErrInvalidPrecision` and `ErrMismatch`, and a demo in `main` |
| `main_test.go` | 11 tests. The values the Python code computes: 15 hashes with their register and rank at p = 4 and 14, 16 splits, `Alpha`, the standard error and the empty raw estimate for every p from 4 to 16, 8 linear counts, 26 sketches and 5 merges with a hash of their registers, the registers at 0, the raw estimate, exactly, and the estimate, within one unit in the last place for linear counting. Then the published FNV-1a values; `IntKey`'s bytes; `SplitHash` against the hash's bit string for every p; the empty sketch, one item, duplicates and the largest estimate; the registers against a direct computation; which branch the estimate takes; the error on seeded streams against `1.04 / sqrt(m)` and linear counting at small counts; merging, with mismatched and nil sketches; invalid precisions |
| `go.mod` | module file (Go 1.21) |

## API

| Function | Description |
|----------|-------------|
| `Hash64(data string, seed uint64) uint64` | `Mix64(FNV1a64(data, seed))`, the sketch's hash |
| `FNV1a64(data string, seed uint64) uint64`, `Mix64(z uint64) uint64` | 64-bit FNV-1a started at the offset basis XOR `seed`, and SplitMix64's finalizer |
| `IntKey(v int64) string` | the 8 bytes an integer item is hashed as: two's complement, least significant byte first |
| `SplitHash(h uint64, p int) (index, rank int, err error)` | the top `p` bits, and the leading zeros of the other `64 - p` bits plus 1 (`65 - p` when they are all 0); `ErrInvalidPrecision` for `p` outside 4..16 |
| `Alpha(m int) float64`, `HarmonicSum(registers []uint8) float64`, `LinearCounting(m, zeros int) float64` | `alpha_m`, `sum(2^-M[j])` from register 0 up, and `m * ln(m / zeros)` |
| `NewHyperLogLog(p int, seed uint64) (*HyperLogLog, error)` | an empty sketch of `2^p` registers; `ErrInvalidPrecision` for `p` outside `MinP..MaxP` (4 to 16) |
| `Add(item string) bool` | hash once and raise the item's register to its rank; reports whether it rose; O(1) plus the hash |
| `AddHash(h uint64) bool` | add by a hash computed with `Hash64` and this sketch's seed |
| `IndexAndRank(item string) (index, rank int)` | the item's register and rank, without adding it |
| `Estimate() float64` | linear counting when `RawEstimate() <= 2.5 * m` and a register is 0, `RawEstimate()` otherwise; 0 for an empty sketch; O(m) |
| `RawEstimate() float64`, `ZeroRegisters() int` | `((Alpha(m) * m) * m) / HarmonicSum`, and V, the registers at 0; O(m) |
| `Merge(other *HyperLogLog) error` | the register-wise maximum; `ErrMismatch` for a nil sketch or a different `p` or seed; O(m) |
| `P()`, `M()`, `Seed()`, `Registers()`, `StandardError()` | the precision, `2^p`, the seed, a copy of the registers and `1.04 / sqrt(m)` |

```go
s, _ := NewHyperLogLog(4, 0)
for _, item := range []string{"cat", "dog", "owl", "ant", "emu", "pig", "rat", "cat", "eel", "dog"} {
	s.Add(item)
}
s.Estimate()         // 7.520058067931769: 16 * ln(16 / 10), one unit below Python's 7.52005806793177
s.Add("cat")         // false: a duplicate
s.Add(IntKey(42))    // an integer item
SplitHash(0, 4)      // 0, 61, nil
```

## Go-Specific Notes

- **Items are strings.** A Go `string` holds any bytes, so a text is hashed as its UTF-8 bytes and a `[]byte` key is passed as `string(b)`. An integer is passed through `IntKey`, which writes it with `binary.LittleEndian.PutUint64`; `IntKey(1)` and `"1"` are different items.
- **The rank from `bits.LeadingZeros64`.** The rest of the hash, `h & (1<<(64-p) - 1)`, has `p` zeros above its `64 - p` bits, so its run of leading zeros is `bits.LeadingZeros64(rest) - p`, and `LeadingZeros64(0) = 64` gives the rank `65 - p` without a special case.
- **The same raw estimate as Python, and a logarithm that is not.** `RawEstimate` is `Alpha(m) * md * md / HarmonicSum(...)`, evaluated left to right, and `HarmonicSum` adds `math.Ldexp(1, -r)` from register 0 up. Go may fuse `x*y + z` into one multiply-add on arm64, but no expression here has that form, so the result is Python's double on arm64 and amd64 alike. `LinearCounting` calls `math.Log`, which is Go's own code, not the C library's: on the 131,056 inputs linear counting can take it differed from Python's `math.log` in the last bit for about 9,100 (macOS arm64) to 9,500 (Linux amd64), never by more, so the tests compare it within one unit in the last place. The trace of the topic README is one of them.
- **Errors, not panics.** An invalid precision returns an error wrapping `ErrInvalidPrecision`, from `NewHyperLogLog` and from `SplitHash`, and a refused merge one wrapping `ErrMismatch`; test them with `errors.Is`. The message names the numbers, for example `p must be from 4 to 16: got 17`.
- **Nothing to overflow.** A register is a `uint8` and holds at most 61; `m` is at most 2^16. `uint64` multiplication in the hash wraps modulo 2^64 by the language's definition, as FNV-1a and SplitMix64 expect. The built-in `max` needs Go 1.21, the version `go.mod` asks for.

## How to Run

```bash
go test ./...
go run .
```

## Key Takeaways

- `bits.LeadingZeros64` gives the rank in one call; mask off the index bits first.
- The register-wise maximum merges two sketches into the sketch of the union.
- Go's `math.Log` is not the C library's, so compare a logarithm across languages within one unit in the last place.
