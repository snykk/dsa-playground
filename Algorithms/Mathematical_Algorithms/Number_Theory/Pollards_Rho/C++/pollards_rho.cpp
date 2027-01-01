/**
 * Pollard's Rho (C++)
 *
 * A non-trivial factor of a composite n in about sqrt(p) steps, where p is its smallest prime
 * factor: about n^(1/4) at worst, against sqrt(n) for trial division. The sequence
 * x -> x^2 + c mod n repeats modulo the unknown p long before it repeats modulo n, and the gcd of
 * n and the difference of two values that are equal modulo p shows the factor.
 *
 * - rhoAttempt: one run with one constant c. Brent's search for the repeat, with the differences
 *   multiplied together so that one gcd covers a whole batch. Returns n when this c fails.
 * - pollardsRho: a factor of a composite n. Nothing is random: the start value is 2, c is
 *   1, 2, 3, ..., and a batch is 128 differences, so Python and Go return the same factor.
 * - isPrime: the Miller-Rabin test with the first twelve primes as bases, exact for every uint64_t.
 * - primeFactors and factorize: divide the small primes out, then split with pollardsRho until
 *   every part is prime.
 *
 * n is any uint64_t. Squares and products are taken in unsigned __int128 (a GCC and Clang
 * extension), and so is the sum x^2 + c: none of them can wrap around.
 *
 * Invalid input throws std::invalid_argument: no factor to find (n < 2 or n prime), nothing to
 * factorize (n = 0), a batch below 1.
 */

#include <algorithm>
#include <cstdint>
#include <iostream>
#include <numeric>
#include <stdexcept>
#include <string>
#include <utility>
#include <vector>

/** One prime factor and its exponent. */
using Factor = std::pair<uint64_t, int>;

constexpr uint64_t RHO_START = 2;    // the first value of every sequence
constexpr uint64_t RHO_BATCH = 128;  // differences multiplied together before one gcd
constexpr uint64_t SMALL_PRIMES[] = {2, 3, 5, 7, 11, 13, 17, 19, 23, 29, 31, 37};

/** a * b mod m for any 64-bit values, m >= 1: the product is taken in 128 bits. */
uint64_t mulMod(uint64_t a, uint64_t b, uint64_t m) {
    return static_cast<uint64_t>(static_cast<unsigned __int128>(a) * b % m);
}

/** base^exp mod m by square and multiply, m >= 1. */
uint64_t powMod(uint64_t base, uint64_t exp, uint64_t m) {
    uint64_t result = 1 % m;
    base %= m;
    while (exp > 0) {
        if (exp & 1) result = mulMod(result, base, m);
        base = mulMod(base, base, m);
        exp >>= 1;
    }
    return result;
}

/** The next value of the sequence, x^2 + c mod n. The sum is taken in 128 bits as well. */
uint64_t rhoStep(uint64_t x, uint64_t c, uint64_t n) {
    return static_cast<uint64_t>((static_cast<unsigned __int128>(x) * x + c) % n);
}

/** |a - b|, which unsigned subtraction alone does not give. */
static uint64_t distanceOf(uint64_t a, uint64_t b) { return a > b ? a - b : b - a; }

/** Whether base a proves n composite, for an odd n with n - 1 = d * 2^r and d odd. */
static bool isWitness(uint64_t a, uint64_t n, uint64_t d, int r) {
    uint64_t x = powMod(a, d, n);
    if (x == 1 || x == n - 1) return false;
    for (int i = 0; i < r - 1; i++) {
        x = mulMod(x, x, n);
        if (x == n - 1) return false;
    }
    return true;
}

/** Whether n is prime, exact for the whole 64-bit range. O(log n) multiplications. */
bool isPrime(uint64_t n) {
    if (n < 2) return false;
    for (uint64_t p : SMALL_PRIMES) {
        if (n % p == 0) return n == p;
    }
    uint64_t d = n - 1;
    int r = 0;
    while (d % 2 == 0) {
        d /= 2;
        r++;
    }
    for (uint64_t a : SMALL_PRIMES) {
        if (isWitness(a, n, d, r)) return false;
    }
    return true;
}

/**
 * One run of x -> x^2 + c mod n from RHO_START, until a gcd with n is not 1. Returns that gcd: a
 * non-trivial factor of n, or n itself when this c fails (always, for a prime n).
 * Throws std::invalid_argument for n < 2 or batch < 1.
 */
uint64_t rhoAttempt(uint64_t n, uint64_t c, uint64_t batch = RHO_BATCH) {
    if (n < 2) throw std::invalid_argument("n must be at least 2, got " + std::to_string(n));
    if (batch < 1) throw std::invalid_argument("the batch must be at least 1, got " + std::to_string(batch));
    uint64_t y = RHO_START % n, batchStart = y, saved = y;
    uint64_t product = 1, g = 1;
    for (uint64_t length = 1; g == 1; length *= 2) {
        saved = y;
        for (uint64_t i = 0; i < length; i++) y = rhoStep(y, c, n);  // distances that need no check
        for (uint64_t done = 0; done < length && g == 1;) {
            batchStart = y;
            const uint64_t size = std::min(batch, length - done);
            for (uint64_t i = 0; i < size; i++) {
                y = rhoStep(y, c, n);
                product = mulMod(product, distanceOf(saved, y), n);
            }
            g = std::gcd(product, n);
            done += size;
        }
    }
    if (g == n) {
        // The batch caught every prime of n at once. Walk it again with a gcd per step, which
        // stops at the first difference that shares anything with n.
        y = batchStart;
        do {
            y = rhoStep(y, c, n);
            g = std::gcd(distanceOf(saved, y), n);
        } while (g == 1);
    }
    return g;
}

/** A non-trivial factor of n, which must be composite: for a prime this would never end. */
static uint64_t findFactor(uint64_t n) {
    if (n % 2 == 0) return 2;
    for (uint64_t c = 1;; c++) {
        uint64_t g = rhoAttempt(n, c);
        if (g != n) return g;
    }
}

/**
 * A non-trivial factor d of a composite n, 1 < d < n; 2 for an even n. d need not be prime, nor
 * the smallest factor. Throws std::invalid_argument when there is none: n < 2, or n prime.
 */
uint64_t pollardsRho(uint64_t n) {
    if (n < 2) throw std::invalid_argument("n must be at least 2, got " + std::to_string(n));
    if (isPrime(n)) throw std::invalid_argument(std::to_string(n) + " is prime: it has no non-trivial factor");
    return findFactor(n);
}

/**
 * The prime factors of n >= 1 in increasing order, each as often as it divides n.
 * Throws std::invalid_argument for n = 0.
 */
std::vector<uint64_t> primeFactors(uint64_t n) {
    if (n < 1) throw std::invalid_argument("n must be at least 1, got " + std::to_string(n));
    std::vector<uint64_t> factors;
    for (uint64_t p : SMALL_PRIMES) {
        while (n % p == 0) {
            factors.push_back(p);
            n /= p;
        }
    }
    std::vector<uint64_t> pending;
    if (n > 1) pending.push_back(n);
    while (!pending.empty()) {
        uint64_t m = pending.back();
        pending.pop_back();
        if (isPrime(m)) {
            factors.push_back(m);
        } else {
            uint64_t d = findFactor(m);
            pending.push_back(d);
            pending.push_back(m / d);
        }
    }
    std::sort(factors.begin(), factors.end());
    return factors;
}

/** The factorization of n >= 1 as (prime, exponent) pairs, primes increasing; empty for 1. */
std::vector<Factor> factorize(uint64_t n) {
    std::vector<Factor> pairs;
    for (uint64_t p : primeFactors(n)) {
        if (!pairs.empty() && pairs.back().first == p) {
            pairs.back().second++;
        } else {
            pairs.emplace_back(p, 1);
        }
    }
    return pairs;
}

#ifndef IS_TEST_BUILD
static void printFactorization(uint64_t n) {
    std::cout << "factorize(" << n << "):";
    for (const Factor& f : factorize(n)) std::cout << ' ' << f.first << '^' << f.second;
    std::cout << '\n';
}

int main() {
    std::cout << "rhoAttempt(8051, 1) = " << rhoAttempt(8051, 1) << '\n';
    std::cout << "pollardsRho(8051) = " << pollardsRho(8051) << '\n';
    std::cout << "pollardsRho(25) = " << pollardsRho(25) << "  (c = 1 gives " << rhoAttempt(25, 1) << " and fails)\n";
    printFactorization(360);
    printFactorization(UINT64_MAX);
    printFactorization(18446743979220271189ULL);  // 4294967279 * 4294967291
    try {
        pollardsRho(97);
    } catch (const std::invalid_argument& error) {
        std::cout << "pollardsRho(97): " << error.what() << '\n';
    }
    return 0;
}
#endif
