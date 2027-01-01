# Pollard's Rho -- C++ Implementation

A factor of any composite `uint64_t` with Brent's search and batched gcds, an exact 64-bit Miller-Rabin test, and the full factorization. See the [topic README](../README.md) for the idea, a trace and the measurements.

## Files

| File | Contents |
|------|----------|
| `pollards_rho.cpp` | `mulMod`, `powMod`, `rhoStep`, `isPrime`, `rhoAttempt`, `pollardsRho`, `primeFactors`, `factorize`, the type `Factor`, the constants `RHO_START`, `RHO_BATCH` and `SMALL_PRIMES`, and a demo `main()` (compiled out with `-DIS_TEST_BUILD`) |
| `pollards_rho_test.cpp` | assert-based tests: 59 results computed by the Python code; every `n` up to 200,000 against a sieve; prime powers up to 2^64; the error messages; products and sums at the 64-bit limit; seeded products of two 32-bit primes, squares, neighbouring primes, Carmichael numbers and 2,000 random 64-bit numbers |

## API

| Function | Description |
|----------|-------------|
| `uint64_t pollardsRho(uint64_t n)` | a factor `d` with `1 < d < n`, 2 for an even `n`; throws `std::invalid_argument` for `n < 2` or a prime `n` |
| `uint64_t rhoAttempt(uint64_t n, uint64_t c, uint64_t batch = 128)` | one run with `x^2 + c`: a non-trivial factor, or `n` when this `c` fails; throws `std::invalid_argument` for `n < 2` or `batch < 1` |
| `std::vector<uint64_t> primeFactors(uint64_t n)` | the prime factors in increasing order, repeated by multiplicity; empty for 1; throws `std::invalid_argument` for 0 |
| `std::vector<Factor> factorize(uint64_t n)` | the same as `std::pair<uint64_t, int>`, the prime and its exponent |
| `bool isPrime(uint64_t n)` | exact for every `uint64_t`; false for 0 and 1 |
| `uint64_t rhoStep(uint64_t x, uint64_t c, uint64_t n)` | `x^2 + c mod n`, the sum in 128 bits |
| `uint64_t mulMod(uint64_t a, uint64_t b, uint64_t m)`, `uint64_t powMod(uint64_t base, uint64_t exp, uint64_t m)` | product and power modulo `m >= 1` |

## C++-Specific Notes

- **128 bits.** `unsigned __int128` is a GCC and Clang extension. `rhoStep` adds `c` before the cast back, so neither the square nor the sum wraps: `(2^64 - 1)^2 + 2^64 - 1` still fits.
- **Unsigned differences.** `saved - y` wraps when `y` is larger, so the code subtracts the smaller from the larger.
- **The count of steps.** `size = min(batch, length - done)` is added to `done`, not `batch` itself, so even a batch of 2^64 - 1 cannot wrap the counter. The tests run that case.
- **Time.** A product of two 32-bit primes took about 3 ms at `-O2`. Trial division on a number of that size took 15 s on the same machine.
- A negative argument would be converted to a huge unsigned value, so check the sign before calling.

## How to Run

```bash
g++ -std=c++17 -O2 -Wall -DIS_TEST_BUILD pollards_rho_test.cpp -o test && ./test
g++ -std=c++17 -O2 pollards_rho.cpp -o demo && ./demo
```

## Key Takeaways

- Take the square, the product and the sum in 128 bits.
- One gcd per batch; walk the batch again when the gcd is `n`.
- `isPrime` before every search, or a prime loops forever.
