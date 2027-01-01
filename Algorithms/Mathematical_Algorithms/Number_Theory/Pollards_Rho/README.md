# Pollard's Rho

Pollard's rho finds a non-trivial factor of a composite `n` in about `sqrt(p)` steps, where `p` is its smallest prime factor. That is about `n^(1/4)` steps at worst, against `n^(1/2)` for trial division, and it needs only a handful of variables. Together with [Miller-Rabin](../Miller_Rabin_Primality_Test/), which says when to stop, it gives the full factorization of any 64-bit number: two 32-bit primes come apart after about 80,000 steps, where trial division tries more than two billion candidates.

[Euler's Totient](../Eulers_Totient/) factors by trial division. This topic is the tool for the numbers that are too large for that.

## Intuition

Take the sequence `2, f(2), f(f(2)), ...` with `f(x) = x^2 + c mod n`. It looks random. Since it has only `n` values to choose from, it must repeat one day, and then it goes round in a loop forever.

Now look at the same sequence modulo a prime factor `p` of `n`. It is a sequence of its own, because `p` divides `n`: the next value modulo `p` depends only on the last value modulo `p`. It has only `p` values to choose from, so it repeats much earlier. By the **birthday argument**, a repeat among random draws from `p` values is expected after about `1.25 * sqrt(p)` draws, not after `p`: every new value can meet any of the ones before it.

Two values `a` and `b` that are equal modulo `p` differ by a multiple of `p`. So `gcd(|a - b|, n)` is a multiple of `p`, and unless the two are equal modulo `n` as well, it is smaller than `n`: a factor. We never learned `p` before this moment. We only had to compare the right two values.

Invariant of the search: as long as every gcd is 1, no compared pair has met modulo any prime factor of `n`.

## Visual

`n = 8051 = 83 * 97` with `c = 1`. Modulo 83 (left) and modulo 97 (right), a tail runs into a loop, in the shape of the Greek letter rho:

```text
    41 -----> 22               26 -----> 95
    ^          |                ^        /
    |          v                 \      v
    17        70                    5
     ^        /                     ^
      \      v                      |
         4                          2
         ^
         |
        13                  tail 1 (2), loop 3 (5, 26, 95)
         ^
         |
        26
         ^
         |
         5
         ^
         |
         2

tail 4 (2, 5, 26, 13), loop 5 (4, 17, 41, 22, 70)
```

The algorithm sees neither picture. It sees only the values modulo 8051, `2, 5, 26, 677, 7474, 2839, 871, 1848, ...`, whose first repeat comes at step 19. Modulo 97 the first repeat comes at step 4, and modulo 83 at step 9.

## How It Works

### One run: `rho_attempt(n, c, batch)`

**Brent's search.** Keeping every value and comparing all pairs would cost memory and time. It is enough to compare the moving value `y` with one saved value:

1. Start with `y = 2` and `length = 1`.
2. Save `y`. Walk `length` steps without comparing.
3. Walk `length` more steps, and compare each new `y` with the saved value.
4. Double `length` and go to 2.

The compared distances are `length + 1` to `2 * length`. Any loop of at most `2 * length` steps has a multiple in that range, so as soon as the saved value lies on the loop and `length` is large enough, the repeat shows. This is also why step 2 may skip its comparisons.

**Batches.** A gcd costs several times as much as a product (about six times, measured in C++). If `p` divides one of several differences, it divides their product too, so the run multiplies up to `batch = 128` differences together modulo `n` and takes one gcd for all of them.

**Walking a batch again.** A batch can catch too much. If the differences together hold every prime factor of `n`, the product is 0 modulo `n` and the gcd is `n`. Then the run goes back to where the batch began and takes one gcd per step, which stops at the first difference that shares anything with `n`.

**When `c` fails.** If that gcd is `n` as well, the sequence has repeated modulo every factor in the very same step, and `rho_attempt` returns `n`. Another `c` gives another sequence.

### A factor: `pollards_rho(n)`

1. Check that there is something to find: `n >= 2`, and not prime by Miller-Rabin. For a prime every gcd is 1 or `n`, so without this check the next step would never end.
2. An even `n` gives 2.
3. Run `rho_attempt(n, c)` for `c = 1, 2, 3, ...` and return the first result that is not `n`.

**Some `c` always works.** Let `p` be the smallest prime factor of an odd composite `n`, and take `c = p - 2`. Modulo `p` the sequence is `2, 2, 2, ...`, because `2^2 + p - 2 = p + 2`. Its first compared difference is `x2 - x0 = p(p + 5)`, a multiple of `p`. It is a multiple of `n` only for `n = 25`, which `c = 2` splits. So the loop ends at `c = p - 2` at the latest, and in practice it almost always ends at `c = 1`: among the 124,003 odd composites up to 300,000, `c = 1` was enough for 123,454, `c = 2` for 534 more and `c = 3` for the last 15.

### All factors: `prime_factors(n)` and `factorize(n)`

1. Divide out the twelve primes up to 37.
2. Put what is left on a stack. Pop a number: if it is prime, it is a factor; if not, split it with rho and push both parts.
3. Sort the factors. `factorize` groups them into (prime, exponent) pairs.

### What is fixed

Textbooks draw the start value and `c` at random. Here nothing is random, so the three languages return the same factor, and the tests pin it.

| Choice | Value |
|--------|-------|
| start value | 2 (modulo `n`) |
| constants | 1, 2, 3, ... in this order |
| batch | 128 differences, or the rest of the round if that is less |
| result | the first gcd between 1 and `n`; it need be neither prime nor the smallest factor |

The batch never decides whether a `c` works, but it can change which factor comes out: `rho_attempt(1309, 1, 1)` is 7, and with a batch of 4 it is 77.

### Edge cases and errors

| Input | `pollards_rho` | `prime_factors`, `factorize` |
|-------|----------------|------------------------------|
| even `n > 2` | 2 | the 2s first, like every prime up to 37 |
| square or power of a prime | a factor, like any other composite | the prime with its exponent |
| prime `n` | error: no non-trivial factor | `n` alone |
| `n = 1` | error | an empty list |
| `n = 0`, or negative in Python | error | error |

The errors are `ValueError` in Python, `std::invalid_argument` in C++, and in Go an error wrapping `ErrPrime` (a prime) or `ErrTooSmall`. `rho_attempt` refuses `n < 2` and a batch below 1 the same way (`ErrBatch` in Go). It accepts a prime `n` and returns `n`, after about `sqrt(n)` steps.

### Limits

C++ and Go take any unsigned 64-bit `n`, up to 2^64 - 1. Squares, products and the sum `x^2 + c` are taken in 128 bits, so nothing wraps.

Python takes integers of any size. The Miller-Rabin test with these twelve bases is proven only below 318,665,857,834,031,151,167,461. That number itself is composite and passes: `prime_factors` returns it as a prime. From there on, read "prime" as "very probably prime".

## Step-by-Step Trace

`rho_attempt(8051, 1)`. The first rounds are shorter than a batch, so each has one gcd.

| `length` | Step | `y` | saved | difference | product mod 8051 | gcd |
|----------|------|-----|-------|------------|------------------|-----|
| 1 | save `x0` | 2 | 2 | | 1 | |
| 1 | `x1`, not compared | 5 | 2 | | 1 | |
| 1 | `x2` | 26 | 2 | 24 | 24 | gcd(24, 8051) = 1 |
| 2 | save `x2` | 26 | 26 | | 24 | |
| 2 | `x3`, `x4`, not compared | 677, 7474 | 26 | | 24 | |
| 2 | `x5` | 2839 | 26 | 2813 = 29 * 97 | 3104 | |
| 2 | `x6` | 871 | 26 | 845 | 6305 | gcd(6305, 8051) = 97 |

`x2 = 26` and `x5 = 2839 = 29 * 97 + 26` are equal modulo 97. Six steps, three products and two gcds find 97, and `8051 / 97 = 83`.

## Complexity

| Operation | Time | Space |
|-----------|------|-------|
| `pollards_rho(n)` | about `sqrt(p)` steps expected, at most about `n^(1/4)` | O(1) |
| `prime_factors(n)` | dominated by the second largest prime factor `q`: about `sqrt(q)` steps | O(log n) for the factors |
| `is_prime(n)` | O(log n) multiplications | O(1) |

A step is one evaluation of `x^2 + c mod n`. The bound is an expectation that treats the sequence as random. Experiments agree with it, but there is no proof for `x^2 + c`.

Counted with the Python code on seeded products of two primes of the same size (300 numbers per row, 150 in the last two; `c = 1` failed for one of them):

| Bits of each prime | Steps, mean | Steps / `sqrt(p)` | Trial division's candidates, mean | gcds, batch 128 | gcds, batch 1 |
|--------------------|-------------|-------------------|-----------------------------------|-----------------|---------------|
| 16 | 409 | 1.99 | 43,272 | 15 | 133 |
| 20 | 1,485 | 1.78 | 706,308 | 14 | 551 |
| 24 | 5,354 | 1.60 | 11.3 million | 24 | 2,070 |
| 28 | 20,846 | 1.55 | 182 million | 71 | 8,240 |
| 32 | 80,490 | 1.53 | 2.85 billion | 249 | 31,001 |

So the measured constant is 1.5 to 2. When only one prime is small and the other much larger it is 2.2 to 2.6, because then only the small one can end the run. Single runs vary: the longest took almost 9 times `sqrt(p)`.

Floyd's tortoise and hare, with the same batches, needs three evaluations and one product per comparison. On the same numbers Brent's search made 21 to 34 percent fewer modular products in all.

## When to Use

- Factoring one number, or a few thousand, between about 10^10 and 2^64: divisor counts, `phi(n)`, orders modulo `n`.
- Splitting off a factor of moderate size from a larger number: the time follows the factor, not `n`.
- Not for many small numbers: a table of smallest prime factors from a [linear sieve](../Eulers_Totient/) answers each in O(log n).
- Not for a prime: ask Miller-Rabin first.
- Not for numbers built to resist it. An RSA modulus of 2048 bits has two primes of about 1024 bits, and rho would need about 2^512 steps; real key sizes are chosen against far faster methods than this one.

## Pollard's Rho vs. Alternatives

| Method | Time | Strong when | Notes |
|--------|------|-------------|-------|
| Trial division | O(sqrt n) | `n` is small, or its factors are | gives the smallest factor, and needs no primality test |
| Fermat's method | one try for 8051, 498,271 tries for 3 * 1000003 | two factors are close to each other | looks for `a^2 - n` that is a square: `8051 = 90^2 - 7^2` |
| Pollard's rho (here) | about `n^(1/4)` expected | 64-bit numbers | a few variables; any factor may come out |
| Quadratic sieve | grows slower than any power of `n` | numbers far beyond 64 bits | its time depends on `n`, not on the factor; much longer to write |

On 3 * 1000003 rho needs two steps, because modulo 3 the sequence repeats at once.

## Common Pitfalls

- **No primality test first.** For a prime `n` every `c` fails, and the loop never ends.
- **Overflow.** `x * x` needs 128 bits once `n` is above 2^32, and the sum `x * x + c` must be taken there too.
- **Giving up when the gcd is `n`.** Walk the batch again with one gcd per step, and only then try the next `c`.
- **Treating the result as prime.** `rho_attempt(1309, 1)` is 77. Split both parts until Miller-Rabin accepts them.
- **The constants 0 and -2.** `x^2` and `x^2 - 2` do not behave like random maps. With the start value 2, `c = -2` gives 2 forever, modulo every factor at once.
- **`|a - b|` with unsigned numbers.** `a - b` wraps when `b` is larger.

## Implementations

| Language | Folder | Main file | Notes |
|----------|--------|-----------|-------|
| Python | [Python](Python/) | `pollards_rho.py` | integers of any size; the helpers that the tests count are module-level functions |
| C++ | [C++](C++/) | `pollards_rho.cpp` | `uint64_t` input, `unsigned __int128` products |
| Go | [Go](Go/) | `main.go` | `uint64` input, `bits.Mul64`, `bits.Add64` and `bits.Rem64` |

The C++ and Go tests pin 59 results computed by the Python code: 23 factors, 19 single attempts and 17 factorizations.

## Practice Problems

- [Counting Divisors (CSES 1713)](https://cses.fi/problemset/task/1713)
- [Integer Factorization (15 digits) (SPOJ FACT0)](https://www.spoj.com/problems/FACT0/)
- [Happy New Year 2023 (AtCoder abc284_d)](https://atcoder.jp/contests/abc284/tasks/abc284_d)
- [Integer Factorization (20 digits) (SPOJ FACT1)](https://www.spoj.com/problems/FACT1/)
- Exercise: replace Brent's search by Floyd's tortoise and hare, and count the modular products of both.

## Related

- [Miller-Rabin Primality Test](../Miller_Rabin_Primality_Test/): decides when a part is prime.
- [Euclidean Algorithm](../Euclidean_Algorithm/): the gcd that turns a repeat into a factor.
- [Euler's Totient](../Eulers_Totient/): `phi(n)` from the factorization.
- [Modular Exponentiation](../Modular_Exponentiation/): the power inside Miller-Rabin, and products modulo `n`.
