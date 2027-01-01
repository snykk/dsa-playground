# Pollard's Rho -- Go Implementation

A factor of any composite `uint64` with Brent's search and batched gcds, an exact 64-bit Miller-Rabin test, and the full factorization. See the [topic README](../README.md) for the idea, a trace and the measurements.

## Files

| File | Contents |
|------|----------|
| `main.go` | `MulMod`, `PowMod`, `Step`, `IsPrime`, `RhoAttempt`, `PollardsRho`, `PrimeFactors`, `Factorize`, the type `Factor`, the constants `Start` and `Batch`, the errors `ErrTooSmall`, `ErrPrime` and `ErrBatch`, and a demo in `main` |
| `main_test.go` | 59 results computed by the Python code; every `n` up to 200,000 against a sieve; prime powers up to 2^64; the errors; `IsPrime` and `Step` against `math/big`; seeded products of two 32-bit primes, squares, neighbouring primes, Carmichael numbers and 2,000 random 64-bit numbers |
| `go.mod` | module file (Go 1.21) |

## API

| Function | Description |
|----------|-------------|
| `PollardsRho(n uint64) (uint64, error)` | a factor `d` with `1 < d < n`, 2 for an even `n`; an error wrapping `ErrTooSmall` for `n < 2`, `ErrPrime` for a prime |
| `RhoAttempt(n, c, batch uint64) (uint64, error)` | one run with `x^2 + c`: a non-trivial factor, or `n` when this `c` fails; an error wrapping `ErrTooSmall` for `n < 2`, `ErrBatch` for a batch of 0 |
| `PrimeFactors(n uint64) ([]uint64, error)` | the prime factors in increasing order, repeated by multiplicity; empty for 1; an error wrapping `ErrTooSmall` for 0 |
| `Factorize(n uint64) ([]Factor, error)` | the same as `Factor{Prime, Exp}` |
| `IsPrime(n uint64) bool` | exact for every `uint64`; false for 0 and 1 |
| `Step(x, c, n uint64) uint64` | `x^2 + c mod n`, the sum in 128 bits; `x < n` |
| `MulMod(a, b, m uint64) uint64`, `PowMod(base, exp, m uint64) uint64` | product and power modulo `m >= 1` |

## Go-Specific Notes

- **128 bits** come from `bits.Mul64` (high and low word), `bits.Add64` (the sum `x^2 + c`, whose carry goes into the high word) and `bits.Rem64`. The tests compare `Step` with `math/big` on 5,000 values near the limit.
- **No default arguments.** `RhoAttempt` takes the batch explicitly; pass `Batch` for the value that `PollardsRho` uses.
- **Errors, not panics.** Every error wraps one of the three exported sentinels, so test it with `errors.Is`.
- `PrimeFactors(1)` and `Factorize(1)` return an empty, non-nil slice.
- The code uses the built-in `min` and the package `slices`, which need Go 1.21.

## How to Run

```bash
go test ./...
go run .
```

## Key Takeaways

- `bits.Mul64`, `bits.Add64` and `bits.Rem64` give `(x*x + c) % n` without overflow.
- One gcd per batch; walk the batch again when the gcd is `n`.
- `IsPrime` before every search, or a prime loops forever.
