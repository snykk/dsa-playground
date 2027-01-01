"""
Unit tests for Pollard's rho: every n up to 200,000 against a sieve of smallest prime factors,
seeded numbers up to 2^64 of the kinds that are hard to split, the edge cases and errors, and the
values the C++ and Go tests pin. Other tests count the work: the steps against the square root of
the smallest prime factor, the gcds a batch saves, and the products against Floyd's search.
"""

import math
import random
import unittest

import pollards_rho as module
from pollards_rho import BATCH, factorize, is_prime, pollards_rho, prime_factors, rho_attempt

U64_MAX = 2**64 - 1
MILLER_RABIN_BOUND = 318665857834031151167461

# The values the C++ and Go tests pin, all computed by this module.
PINNED_RHO = [
    (4, 2),
    (9, 3),
    (15, 3),
    (25, 5),
    (35, 5),
    (49, 7),
    (121, 11),
    (1681, 41),
    (8051, 97),
    (6683, 163),
    (12533, 83),
    (10403, 101),
    (42319, 419),
    (56052361, 211),
    (9223372036854775808, 2),
    (3215031751, 151),
    (1000000016000000063, 1000000009),
    (18446743979220271189, 4294967291),
    (18446744030759878681, 4294967291),
    (3825123056546413051, 149491),
    (1152921515344265237, 1073741827),
    (95490941371103, 2152781779),
    (18446744073709551615, 3),
]
PINNED_ATTEMPTS = [  # n, c, batch, result
    (25, 1, 128, 25),
    (25, 2, 128, 5),
    (8051, 1, 4, 97),
    (6683, 1, 1, 163),
    (6683, 1, 128, 163),
    (12533, 1, 4, 12533),
    (12533, 2, 4, 83),
    (1309, 1, 1, 7),
    (1309, 1, 4, 77),
    (95490941371103, 1, 64, 52903),
    (97, 1, 128, 97),
    (2, 1, 1, 2),
    (3, 1, 1, 3),
    (15, 1, 128, 3),
    (104060401, 1, 128, 101),
    (18446744073709551615, 1, 128, 3),
    (18446744073709551615, 1, 1, 3),
    (18446744073709551615, 18446744073709551615, 128, 15),
    (18446744030759878681, 18446744073709551614, 64, 4294967291),
]
PINNED_FACTORS = [
    (1, []),
    (2, [2]),
    (97, [97]),
    (360, [2, 2, 2, 3, 3, 5]),
    (1681, [41, 41]),
    (8051, [83, 97]),
    (104060401, [101, 101, 101, 101]),
    (56052361, [211, 421, 631]),
    (1234567890, [2, 3, 3, 5, 3607, 3803]),
    (614889782588491410, [2, 3, 5, 7, 11, 13, 17, 19, 23, 29, 31, 37, 41, 43, 47]),
    (1721344, [2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 41, 41]),
    (550329031716248441, [41, 41, 41, 41, 41, 41, 41, 41, 41, 41, 41]),
    (3825123056546413051, [149491, 747451, 34233211]),
    (18446743979220271189, [4294967279, 4294967291]),
    (18446744030759878681, [4294967291, 4294967291]),
    (18446744073709551557, [18446744073709551557]),
    (18446744073709551615, [3, 5, 17, 257, 641, 65537, 6700417]),
]


def smallest_factors(limit):
    """The smallest prime factor of every number up to limit."""
    spf = list(range(limit + 1))
    for p in range(2, math.isqrt(limit) + 1):
        if spf[p] == p:
            for m in range(p * p, limit + 1, p):
                if spf[m] == m:
                    spf[m] = p
    return spf


def random_prime(rng, bits):
    """A random prime with exactly this many bits."""
    while True:
        p = rng.randrange(2 ** (bits - 1), 2**bits) | 1
        if is_prime(p):
            return p


class TestSmallNumbers(unittest.TestCase):
    def test_every_n_up_to_200000(self):
        limit = 200000
        spf = smallest_factors(limit)
        for n in range(1, limit + 1):
            want = []
            m = n
            while m > 1:
                want.append(spf[m])
                m //= spf[m]
            self.assertEqual(prime_factors(n), want, n)
            self.assertEqual(is_prime(n), len(want) == 1, n)
            if len(want) > 1:
                d = pollards_rho(n)
                self.assertTrue(1 < d < n and n % d == 0, (n, d))

    def test_worked_example(self):
        self.assertEqual(pollards_rho(8051), 97)
        self.assertEqual(prime_factors(8051), [83, 97])
        self.assertEqual(factorize(360), [(2, 3), (3, 2), (5, 1)])

    def test_the_factor_may_be_composite(self):
        self.assertEqual(rho_attempt(1309, 1, 4), 7 * 11)
        self.assertEqual(rho_attempt(1309, 1, 1), 7)
        self.assertEqual(prime_factors(1309), [7, 11, 17])


class TestEdgeCases(unittest.TestCase):
    def test_even_numbers_give_two(self):
        for n in (4, 6, 8, 10, 2**32, 2**63, 2 * 4294967291, U64_MAX - 1):
            self.assertEqual(pollards_rho(n), 2, n)

    def test_primes_are_refused_at_once(self):
        # Without the test first, the loop over c would never end.
        for p in (2, 3, 5, 37, 41, 97, 65537, 4294967291, 2**61 - 1, 2**64 - 59):
            with self.assertRaises(ValueError) as ctx:
                pollards_rho(p)
            self.assertIn(f"{p} is prime", str(ctx.exception))
            self.assertEqual(prime_factors(p), [p])
            self.assertEqual(factorize(p), [(p, 1)])

    def test_every_attempt_fails_for_a_prime(self):
        for p in (2, 3, 5, 7, 41, 97, 65537):
            for c in range(0, 12):
                self.assertEqual(rho_attempt(p, c), p, (p, c))

    def test_squares_and_prime_powers(self):
        for p in (3, 5, 7, 41, 43, 97, 101, 65537, 4294967291):
            k = 2
            while p**k <= U64_MAX:
                d = pollards_rho(p**k)
                self.assertTrue(1 < d < p**k and p**k % d == 0, (p, k))
                self.assertEqual(factorize(p**k), [(p, k)])
                k += 1

    def test_below_two(self):
        for n in (1, 0, -1, -8051):
            with self.assertRaises(ValueError) as ctx:
                pollards_rho(n)
            self.assertIn("at least 2", str(ctx.exception))
            with self.assertRaises(ValueError):
                rho_attempt(n, 1)
        self.assertEqual(prime_factors(1), [])
        self.assertEqual(factorize(1), [])
        for n in (0, -1, -360):
            with self.assertRaises(ValueError):
                prime_factors(n)
            with self.assertRaises(ValueError):
                factorize(n)

    def test_a_batch_below_one_is_refused(self):
        for batch in (0, -1):
            with self.assertRaises(ValueError) as ctx:
                rho_attempt(8051, 1, batch)
            self.assertIn("batch", str(ctx.exception))

    def test_is_prime_edge_cases(self):
        for n in (-7, -1, 0, 1, 4, 9, 561, 3215031751, 3825123056546413051, U64_MAX):
            self.assertFalse(is_prime(n), n)
        for n in (2, 3, 37, 41, 2**61 - 1, 2**64 - 59):
            self.assertTrue(is_prime(n), n)


class TestTheConstant(unittest.TestCase):
    def test_25_needs_a_second_constant(self):
        self.assertEqual(rho_attempt(25, 1), 25)
        self.assertEqual(rho_attempt(25, 2), 5)
        self.assertEqual(pollards_rho(25), 5)

    def test_some_constant_always_works(self):
        # Modulo p the constant p - 2 gives 2, 2, 2, ...: the first difference compared is
        # x2 - x0 = p(p + 5), a multiple of p and, except for n = 25, not of n.
        for n in range(9, 20001, 2):
            if is_prime(n) or n == 25:
                continue
            p = prime_factors(n)[0]
            self.assertNotEqual(rho_attempt(n, p - 2), n, n)

    def test_the_batch_never_decides_whether_a_constant_works(self):
        rng = random.Random(5)
        for _ in range(400):
            n = 2 * rng.randrange(4, 50000) + 1
            c = rng.randrange(1, 6)
            failed = {rho_attempt(n, c, batch) == n for batch in (1, 2, 5, 32, BATCH)}
            self.assertEqual(len(failed), 1, (n, c))


class TestLargeNumbers(unittest.TestCase):
    def check(self, n, primes):
        self.assertEqual(prime_factors(n), sorted(primes), n)
        d = pollards_rho(n)
        self.assertTrue(1 < d < n and n % d == 0, (n, d))

    def test_semiprimes_of_two_32_bit_primes(self):
        rng = random.Random(20270101)
        for _ in range(40):
            p, q = random_prime(rng, 32), random_prime(rng, 32)
            self.check(p * q, [p, q])

    def test_squares_and_neighbouring_primes(self):
        rng = random.Random(20270102)
        for _ in range(20):
            p = random_prime(rng, 31)
            self.check(p * p, [p, p])
            q = p + 2
            while not is_prime(q):
                q += 2
            self.check(p * q, [p, q])

    def test_carmichael_numbers(self):
        # (6k + 1)(12k + 1)(18k + 1) is a Carmichael number when all three are prime.
        found = 0
        for k in range(1, 3000):
            primes = [6 * k + 1, 12 * k + 1, 18 * k + 1]
            if all(is_prime(p) for p in primes):
                self.check(math.prod(primes), primes)
                found += 1
        self.assertGreater(found, 50)

    def test_random_64_bit_numbers(self):
        rng = random.Random(20270103)
        for _ in range(300):
            n = rng.randrange(2, 2**64)
            factors = prime_factors(n)
            self.assertEqual(math.prod(factors), n)
            self.assertEqual(factors, sorted(factors))
            self.assertTrue(all(is_prime(p) for p in factors), n)
            self.assertEqual(math.prod(p**k for p, k in factorize(n)), n)

    def test_largest_64_bit_numbers(self):
        self.assertEqual(factorize(U64_MAX), [(p, 1) for p in (3, 5, 17, 257, 641, 65537, 6700417)])
        self.assertEqual(prime_factors(2**64 - 59), [2**64 - 59])

    def test_past_64_bits(self):
        self.assertEqual(prime_factors(2**70 * 1000003), [2] * 70 + [1000003])
        self.assertEqual(prime_factors(1000003**4), [1000003] * 4)

    def test_the_limit_of_the_proof(self):
        # The first composite that the twelve bases miss. Up to here the answers are proven;
        # from here on they are only very probably right, and this one is wrong.
        self.assertTrue(is_prime(MILLER_RABIN_BOUND))
        self.assertEqual(prime_factors(MILLER_RABIN_BOUND), [MILLER_RABIN_BOUND])
        self.assertEqual(399165290221 * 798330580441, MILLER_RABIN_BOUND)


class TestPinned(unittest.TestCase):
    def test_pinned_values(self):
        for n, want in PINNED_RHO:
            self.assertEqual(pollards_rho(n), want, n)
        for n, c, batch, want in PINNED_ATTEMPTS:
            self.assertEqual(rho_attempt(n, c, batch), want, (n, c, batch))
        for n, want in PINNED_FACTORS:
            self.assertEqual(prime_factors(n), want, n)


def floyd_products(n, c=1):
    """Modular products of Floyd's search with the same batches: two walkers, three steps a round."""
    slow = fast = 2
    product = g = 1
    products = 0
    while g == 1:
        for _ in range(BATCH):
            slow = (slow * slow + c) % n
            fast = (fast * fast + c) % n
            fast = (fast * fast + c) % n
            product = product * abs(slow - fast) % n
            products += 4
        g = math.gcd(product, n)
    return products


class TestWork(unittest.TestCase):
    """Counts the calls of the module-level helpers."""

    def setUp(self):
        self.calls = {"_step": 0, "_multiply": 0, "_gcd": 0}
        for name in self.calls:
            self.addCleanup(setattr, module, name, getattr(module, name))
            setattr(module, name, self.counted(name, getattr(module, name)))

    def counted(self, name, real):
        def wrapper(*args):
            self.calls[name] += 1
            return real(*args)

        return wrapper

    def work(self, n, batch=BATCH):
        for name in self.calls:
            self.calls[name] = 0
        rho_attempt(n, 1, batch)
        return self.calls["_step"], self.calls["_multiply"], self.calls["_gcd"]

    def test_8051_by_hand(self):
        self.assertEqual(self.work(8051, 4), (6, 3, 2))
        self.assertEqual(self.work(6683, 4), (16, 7, 5))  # the last batch is walked again

    def test_steps_grow_with_the_root_of_the_smallest_factor(self):
        rng = random.Random(7)
        for bits in (16, 20, 24, 28):
            ratios = []
            for _ in range(60):
                p, q = random_prime(rng, bits), random_prime(rng, bits)
                ratios.append(self.work(p * q)[0] / math.sqrt(min(p, q)))
            self.assertLess(sum(ratios) / len(ratios), 3, bits)
            self.assertLess(max(ratios), 12, bits)

    def test_a_batch_saves_gcds(self):
        rng = random.Random(8)
        for _ in range(30):
            n = random_prime(rng, 28) * random_prime(rng, 28)
            _, products, gcds = self.work(n)
            _, products_alone, gcds_alone = self.work(n, 1)
            self.assertEqual(gcds_alone, products_alone)  # one gcd per comparison
            # Each of the first rounds has its own gcd, and the last batch may be walked again.
            self.assertLessEqual(gcds, products / BATCH + products.bit_length() + BATCH + 1)
            self.assertLess(products - products_alone, BATCH + 1)  # the price: one batch too many

    def test_fewer_products_than_floyd(self):
        rng = random.Random(9)
        brent = floyd = 0
        for _ in range(60):
            n = random_prime(rng, 26) * random_prime(rng, 26)
            steps, products, _ = self.work(n)
            brent += steps + products
            floyd += floyd_products(n)
        self.assertLess(brent, 0.9 * floyd)

    def test_miller_rabin_runs_before_rho(self):
        asked = []
        real = module._find_factor

        def watched(n):
            asked.append(n)
            return real(n)

        module._find_factor = watched
        self.addCleanup(setattr, module, "_find_factor", real)
        for n in (U64_MAX, 97, 41**5, 8051, 4294967291):
            prime_factors(n)
        self.assertEqual([n for n in asked if is_prime(n)], [])
        self.assertEqual(len(asked), 3 + 0 + 4 + 1 + 0)  # one split fewer than primes above 37


if __name__ == "__main__":
    unittest.main()
