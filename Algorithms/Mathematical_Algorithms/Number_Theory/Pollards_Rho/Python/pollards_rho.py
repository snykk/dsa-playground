"""
Pollard's Rho

A non-trivial factor of a composite n in about sqrt(p) steps, where p is its smallest prime
factor: about n^(1/4) at worst, against sqrt(n) for trial division.

The sequence x -> x^2 + c mod n looks random. Modulo the unknown p it has only p values to
choose from, so it repeats after about sqrt(p) steps, long before it repeats modulo n. Two
values that are equal modulo p differ by a multiple of p, and the gcd of that difference and n
shows the factor, although nobody knew p.

- rho_attempt: one run with one constant c. Brent's search for the repeat compares the moving
  value with a saved one, and multiplies the differences together so that one gcd covers a
  whole batch. It returns n when this c fails.
- pollards_rho: a factor of a composite n. Nothing is random: the start value is 2, c is
  1, 2, 3, ..., and a batch is 128 differences, so the C++ and Go versions return the same factor.
- is_prime: the Miller-Rabin test with the first twelve primes as bases. Exact below
  318,665,857,834,031,151,167,461, which covers every 64-bit number.
- prime_factors and factorize: divide the small primes out, then split with pollards_rho until
  every part is prime.

Python accepts integers of any size. At and above the bound of is_prime a "prime" is only very
probably one, and everything here that relies on is_prime inherits that.
"""

import math
from itertools import count

START = 2  # the first value of every sequence
BATCH = 128  # differences multiplied together before one gcd
SMALL_PRIMES = (2, 3, 5, 7, 11, 13, 17, 19, 23, 29, 31, 37)


def _step(x, c, n):
    """The next value of the sequence: x^2 + c mod n."""
    return (x * x + c) % n


def _multiply(q, difference, n):
    """The product of a batch with one more difference in it, mod n."""
    return q * difference % n


def _gcd(a, b):
    """math.gcd, behind a name of this module so that the tests can count the calls."""
    return math.gcd(a, b)


def _is_witness(a, n, d, r):
    """Whether base a proves n composite, for an odd n with n - 1 = d * 2^r and d odd."""
    x = pow(a, d, n)
    if x in (1, n - 1):
        return False
    for _ in range(r - 1):
        x = x * x % n
        if x == n - 1:
            return False
    return True


def is_prime(n):
    """Whether n is prime. Exact for n < 318665857834031151167461. O(log n) multiplications."""
    if n < 2:
        return False
    for p in SMALL_PRIMES:
        if n % p == 0:
            return n == p
    d, r = n - 1, 0
    while d % 2 == 0:
        d //= 2
        r += 1
    return not any(_is_witness(a, n, d, r) for a in SMALL_PRIMES)


def rho_attempt(n, c, batch=BATCH):
    """
    One run of x -> x^2 + c mod n from START, until a gcd with n is not 1.

    Returns that gcd: a non-trivial factor of n, or n itself when this c fails (always, for a
    prime n). Raises ValueError for n < 2 or batch < 1.
    """
    if n < 2:
        raise ValueError(f"n must be at least 2, got {n}")
    if batch < 1:
        raise ValueError(f"the batch must be at least 1, got {batch}")
    y = START % n
    product, g, length = 1, 1, 1
    while g == 1:
        saved = y
        for _ in range(length):  # these distances from saved need no check: see the README
            y = _step(y, c, n)
        done = 0
        while done < length and g == 1:
            batch_start = y
            size = min(batch, length - done)
            for _ in range(size):
                y = _step(y, c, n)
                product = _multiply(product, abs(saved - y), n)
            g = _gcd(product, n)
            done += size
        length *= 2
    if g == n:
        # The batch caught every prime of n at once. Walk it again with a gcd per step, which
        # stops at the first difference that shares anything with n.
        y, g = batch_start, 1
        while g == 1:
            y = _step(y, c, n)
            g = _gcd(abs(saved - y), n)
    return g


def _find_factor(n):
    """A non-trivial factor of n, which must be composite: for a prime this would never end."""
    if n % 2 == 0:
        return 2
    for c in count(1):
        g = rho_attempt(n, c)
        if g != n:
            return g


def pollards_rho(n):
    """
    A non-trivial factor d of a composite n, 1 < d < n; 2 for an even n. d need not be prime,
    nor the smallest factor. Raises ValueError when there is none: n < 2, or n prime.

    Expected time: about sqrt(p) steps for the smallest prime factor p of n.
    """
    if n < 2:
        raise ValueError(f"n must be at least 2, got {n}")
    if is_prime(n):
        raise ValueError(f"{n} is prime: it has no non-trivial factor")
    return _find_factor(n)


def prime_factors(n):
    """The prime factors of n >= 1 in increasing order, each as often as it divides n."""
    if n < 1:
        raise ValueError(f"n must be at least 1, got {n}")
    factors = []
    for p in SMALL_PRIMES:
        while n % p == 0:
            factors.append(p)
            n //= p
    pending = [n] if n > 1 else []
    while pending:
        m = pending.pop()
        if is_prime(m):
            factors.append(m)
        else:
            d = _find_factor(m)
            pending += [d, m // d]
    return sorted(factors)


def factorize(n):
    """The factorization of n >= 1 as (prime, exponent) pairs, primes increasing; [] for 1."""
    pairs = []
    for p in prime_factors(n):
        if pairs and pairs[-1][0] == p:
            pairs[-1] = (p, pairs[-1][1] + 1)
        else:
            pairs.append((p, 1))
    return pairs


def main():
    print("rho_attempt(8051, 1) =", rho_attempt(8051, 1))
    print("pollards_rho(8051) =", pollards_rho(8051))
    print("pollards_rho(25) =", pollards_rho(25), " (c = 1 gives", rho_attempt(25, 1), "and fails)")
    print("factorize(360) =", factorize(360))
    print("factorize(2^64 - 1) =", factorize(2**64 - 1))
    n = 4294967291 * 4294967279
    print(f"factorize({n}) =", factorize(n))
    try:
        pollards_rho(97)
    except ValueError as error:
        print("pollards_rho(97):", error)


if __name__ == "__main__":
    main()
