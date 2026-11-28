# Hamming Code -- Go Implementation

The Hamming code with `r` parity bits, plain or extended (SECDED): `Encode`, `Syndrome` and `Decode` in one pass each, with errors instead of exceptions. See the [topic README](../README.md) for the bit convention, a trace and the edge cases.

## Files

| File | Contents |
|------|----------|
| `main.go` | `MinR`, `MaxR`, the errors `ErrR`, `ErrLength` and `ErrNotBit`, `Status` with its `String` method, `DecodeResult`, `HammingCode` with `NewHammingCode` and its methods, and a demo in `main` |
| `main_test.go` | the 44 cases the Python code computes (codewords and decode results for `r` from 2 to 5); the bit convention for every `r`; `Encode` against a reference built group by group; failing groups that add up to the syndrome; every single, double and triple flip on every codeword of Hamming(7, 4) and of the (8, 4) code, and the four-flip patterns of one (8, 4) codeword; every codeword and single flip for `r` up to 4; every single flip for each `r` from 2 to 12; the minimum distance by brute force; the rates; the errors |
| `go.mod` | module file (Go 1.21) |

## API

| Function | Description |
|----------|-------------|
| `NewHammingCode(r int, extended bool) (*HammingCode, error)` | the code; an error wrapping `ErrR` for `r` outside 2 to 12 |
| `R()`, `N()`, `K()`, `Length()`, `Extended()`, `Name()` | the parameters; `Length()` is `n` or `n + 1`, `Name()` is `"Hamming(7, 4)"` or `"extended Hamming(8, 4)"` |
| `Rate() float64` | `k / length` |
| `ParityPositions() []int`, `DataPositions() []int` | copies of `1, 2, 4, ...` and of the other positions, increasing |
| `Encode(data []int) ([]int, error)` | the codeword; an error wrapping `ErrLength` or `ErrNotBit`; O(n) |
| `Syndrome(word []int) (int, error)` | the XOR of the positions 1 to `n` holding a 1; O(n) |
| `Decode(word []int) (DecodeResult, error)` | `Status`, `Position` (-1 when none), `Data` (nil for a double error), `Syndrome`, `Overall`; the input is not changed; O(n) |
| `Status.String()` | `"no error"`, `"corrected"` or `"double error"` |

## Go-Specific Notes

- **Errors, not panics.** Invalid input returns an error that wraps one of the three exported sentinels, so callers test it with `errors.Is`. The message starts like the Python one: `data has 3 bits, but Hamming(7, 4) takes 4: wrong number of bits`.
- **Shifts.** A shift by 64 or more gives 0 in Go and a negative count panics, so `r` is checked before `1<<r`; the tests pass `math.MinInt` and `math.MaxInt`.
- `Decode` reads the word once and builds `Data` without copying the word; a nil `Data` means a detected double error.
- `DecodeResult` is a plain struct, so the tests compare whole results with `reflect.DeepEqual`.

## How to Run

```bash
go test ./...
go run .
```

## Key Takeaways

- The XOR of the positions holding a 1 is the whole decoder.
- `errors.Is(err, ErrNotBit)` and friends tell the three kinds of bad input apart.
- A nil `Data` is SECDED saying "two flips: I will not guess".
