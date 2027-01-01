# Pollard's Rho -- Python Implementation

A factor of a composite `n` with Brent's search and batched gcds, the twelve-base Miller-Rabin test, and the full factorization, for integers of any size. See the [topic README](../README.md) for the idea, a trace and the measurements.

## Files

| File | Contents |
|------|----------|
| `pollards_rho.py` | `is_prime`, `rho_attempt`, `pollards_rho`, `prime_factors`, `factorize`, the constants `START`, `BATCH` and `SMALL_PRIMES`, the module-level helpers `_step`, `_multiply`, `_gcd`, `_is_witness` and `_find_factor`, and a demo `main()` |
| `pollards_rho_test.py` | 26 `unittest` tests: every `n` up to 200,000 against a sieve; edge cases and errors; the constant `c`; seeded products of two 32-bit primes, squares, neighbouring primes, Carmichael and random 64-bit numbers; counts of steps, products and gcds; the values the C++ and Go tests pin |

## API

| Call | Result | Time |
|------|--------|------|
| `pollards_rho(n)` | a factor `d` with `1 < d < n`, 2 for an even `n`; `ValueError` for `n < 2` or a prime `n` | about `sqrt(p)` steps expected |
| `rho_attempt(n, c, batch=128)` | the result of one run with `x^2 + c`: a non-trivial factor, or `n` when this `c` fails; `ValueError` for `n < 2` or `batch < 1` | about `sqrt(p)` steps expected |
| `prime_factors(n)` | the prime factors in increasing order, repeated by multiplicity; `[]` for 1; `ValueError` for `n < 1` | about `sqrt(q)` steps, `q` the second largest factor |
| `factorize(n)` | the same as `(prime, exponent)` pairs | as `prime_factors` |
| `is_prime(n)` | `True` or `False`, exact below 318665857834031151167461; `False` for `n < 2` | O(log n) multiplications |

```python
pollards_rho(8051)            # 97
rho_attempt(25, 1)            # 25: c = 1 fails
pollards_rho(25)              # 5, found with c = 2
prime_factors(360)            # [2, 2, 2, 3, 3, 5]
factorize(2**64 - 1)          # [(3, 1), (5, 1), (17, 1), (257, 1), (641, 1), (65537, 1), (6700417, 1)]
```

## Python-Specific Notes

- Integers never overflow, so `n` may be larger than 64 bits. At and above 318665857834031151167461 the primality test is no longer a proof, and a composite that passes it would be returned as a prime. That number is the first one.
- `_step`, `_multiply` and `_gcd` are module-level functions, so the tests replace them with counting wrappers. Calling them costs time: a product of two 32-bit primes took 30 to 50 ms, against about 3 ms in C++ and Go.
- The modular power is the built-in three-argument `pow`.
- `_find_factor` is `pollards_rho` without the primality test. `prime_factors` has just made that test, so it calls the helper directly.

## How to Run

```bash
cd "Algorithms/Mathematical_Algorithms/Number_Theory/Pollards_Rho/Python"
python3 -m unittest pollards_rho_test
python3 pollards_rho.py
```

## Key Takeaways

- A repeat modulo the unknown `p` comes after about `sqrt(p)` steps, and one gcd turns it into a factor.
- Multiply the differences together and take one gcd per batch.
- Test for a prime before every search.
