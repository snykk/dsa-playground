/**
 * Unit tests for Pollard's rho. The pinned values (between the PINNED markers) were computed by
 * the Python implementation (pollards_rho.py); the rest checks every n up to 200,000 against a
 * sieve of smallest prime factors, seeded numbers up to 2^64 of the kinds that are hard to split,
 * the edge cases, the errors, and the steps at the 64-bit limit.
 */
#include <algorithm>
#include <cassert>
#include <cstdint>
#include <iostream>
#include <random>
#include <stdexcept>
#include <string>
#include <utility>
#include <vector>

#include "pollards_rho.cpp"

namespace {

struct Attempt {
    uint64_t n, c, batch, want;
};

struct Factored {
    uint64_t n;
    std::vector<uint64_t> want;
};

// PINNED (generated from Python)
const std::vector<std::pair<uint64_t, uint64_t>> PINNED_RHO = {
    {4, 2},
    {9, 3},
    {15, 3},
    {25, 5},
    {35, 5},
    {49, 7},
    {121, 11},
    {1681, 41},
    {8051, 97},
    {6683, 163},
    {12533, 83},
    {10403, 101},
    {42319, 419},
    {56052361, 211},
    {9223372036854775808ULL, 2},
    {3215031751ULL, 151},
    {1000000016000000063ULL, 1000000009},
    {18446743979220271189ULL, 4294967291ULL},
    {18446744030759878681ULL, 4294967291ULL},
    {3825123056546413051ULL, 149491},
    {1152921515344265237ULL, 1073741827},
    {95490941371103ULL, 2152781779ULL},
    {18446744073709551615ULL, 3},
};
const std::vector<Attempt> PINNED_ATTEMPTS = {
    {25, 1, 128, 25},
    {25, 2, 128, 5},
    {8051, 1, 4, 97},
    {6683, 1, 1, 163},
    {6683, 1, 128, 163},
    {12533, 1, 4, 12533},
    {12533, 2, 4, 83},
    {1309, 1, 1, 7},
    {1309, 1, 4, 77},
    {95490941371103ULL, 1, 64, 52903},
    {97, 1, 128, 97},
    {2, 1, 1, 2},
    {3, 1, 1, 3},
    {15, 1, 128, 3},
    {104060401, 1, 128, 101},
    {18446744073709551615ULL, 1, 128, 3},
    {18446744073709551615ULL, 1, 1, 3},
    {18446744073709551615ULL, 18446744073709551615ULL, 128, 15},
    {18446744030759878681ULL, 18446744073709551614ULL, 64, 4294967291ULL},
};
const std::vector<Factored> PINNED_FACTORS = {
    {1, {}},
    {2, {2}},
    {97, {97}},
    {360, {2, 2, 2, 3, 3, 5}},
    {1681, {41, 41}},
    {8051, {83, 97}},
    {104060401, {101, 101, 101, 101}},
    {56052361, {211, 421, 631}},
    {1234567890, {2, 3, 3, 5, 3607, 3803}},
    {614889782588491410ULL, {2, 3, 5, 7, 11, 13, 17, 19, 23, 29, 31, 37, 41, 43, 47}},
    {1721344, {2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 41, 41}},
    {550329031716248441ULL, {41, 41, 41, 41, 41, 41, 41, 41, 41, 41, 41}},
    {3825123056546413051ULL, {149491, 747451, 34233211}},
    {18446743979220271189ULL, {4294967279ULL, 4294967291ULL}},
    {18446744030759878681ULL, {4294967291ULL, 4294967291ULL}},
    {18446744073709551557ULL, {18446744073709551557ULL}},
    {18446744073709551615ULL, {3, 5, 17, 257, 641, 65537, 6700417}},
};
// END PINNED

/** The message of the std::invalid_argument that f throws, or "" when it throws nothing. */
template <class F>
std::string errorOf(F f) {
    try {
        f();
    } catch (const std::invalid_argument& error) {
        return error.what();
    }
    return "";
}

/** The reference primality test: trial division. */
bool isPrimeByDivision(uint64_t n) {
    if (n < 2) return false;
    for (uint64_t d = 2; d <= n / d; d++) {
        if (n % d == 0) return false;
    }
    return true;
}

/** A random prime with exactly this many bits (at most 32). */
uint64_t randomPrime(std::mt19937_64& rng, int bits) {
    const uint64_t low = uint64_t{1} << (bits - 1);
    while (true) {
        uint64_t p = (low + rng() % low) | 1;
        if (isPrimeByDivision(p)) return p;
    }
}

void checkFactors(uint64_t n, std::vector<uint64_t> want) {
    std::sort(want.begin(), want.end());
    assert(primeFactors(n) == want);
    uint64_t d = pollardsRho(n);
    assert(d > 1 && d < n && n % d == 0);
}

}  // namespace

void testPinnedValues() {
    for (const auto& [n, want] : PINNED_RHO) assert(pollardsRho(n) == want);
    for (const Attempt& a : PINNED_ATTEMPTS) assert(rhoAttempt(a.n, a.c, a.batch) == a.want);
    for (const Factored& f : PINNED_FACTORS) assert(primeFactors(f.n) == f.want);
    assert(rhoAttempt(8051, 1) == rhoAttempt(8051, 1, RHO_BATCH));
}

void testEveryNUpTo200000() {
    const uint64_t limit = 200000;
    std::vector<uint64_t> spf(limit + 1, 0);
    for (uint64_t p = 2; p <= limit; p++) {
        if (spf[p] != 0) continue;
        for (uint64_t m = p; m <= limit; m += p) {
            if (spf[m] == 0) spf[m] = p;
        }
    }
    for (uint64_t n = 1; n <= limit; n++) {
        std::vector<uint64_t> want;
        for (uint64_t m = n; m > 1; m /= spf[m]) want.push_back(spf[m]);
        assert(primeFactors(n) == want);
        assert(isPrime(n) == (want.size() == 1));
        if (want.size() > 1) {
            uint64_t d = pollardsRho(n);
            assert(d > 1 && d < n && n % d == 0);
        }
    }
}

void testFactorize() {
    assert((factorize(360) == std::vector<Factor>{{2, 3}, {3, 2}, {5, 1}}));
    assert((factorize(UINT64_MAX) == std::vector<Factor>{{3, 1}, {5, 1}, {17, 1}, {257, 1}, {641, 1}, {65537, 1}, {6700417, 1}}));
    assert((factorize(uint64_t{1} << 63) == std::vector<Factor>{{2, 63}}));
    assert(factorize(1).empty());
}

void testEvenNumbers() {
    const std::vector<uint64_t> evens = {4, 6, 8, uint64_t{1} << 32, uint64_t{1} << 63, UINT64_MAX - 1};
    for (uint64_t n : evens) assert(pollardsRho(n) == 2);
}

void testPrimesAreRefused() {
    // Without the test first, the loop over c would never end.
    const std::vector<uint64_t> primes = {2, 3, 5, 37, 41, 97, 65537, 4294967291ULL, (uint64_t{1} << 61) - 1, UINT64_MAX - 58};
    for (uint64_t p : primes) {
        assert(errorOf([p] { pollardsRho(p); }) == std::to_string(p) + " is prime: it has no non-trivial factor");
        assert((primeFactors(p) == std::vector<uint64_t>{p}));
    }
    for (uint64_t p : {2, 3, 5, 7, 41, 97, 65537}) {
        for (uint64_t c = 0; c < 12; c++) assert(rhoAttempt(p, c) == p);
    }
}

void testPrimePowers() {
    const std::vector<uint64_t> primes = {3, 5, 7, 41, 43, 97, 101, 65537, 4294967291ULL};
    for (uint64_t p : primes) {
        uint64_t power = p;
        for (int k = 2; power <= UINT64_MAX / p; k++) {
            power *= p;
            uint64_t d = pollardsRho(power);
            assert(d > 1 && d < power && power % d == 0);
            assert((factorize(power) == std::vector<Factor>{{p, k}}));
        }
    }
}

void testErrors() {
    for (uint64_t n : {0, 1}) {
        const std::string want = "n must be at least 2, got " + std::to_string(n);
        assert(errorOf([n] { pollardsRho(n); }) == want);
        assert(errorOf([n] { rhoAttempt(n, 1); }) == want);
    }
    assert(errorOf([] { rhoAttempt(8051, 1, 0); }) == "the batch must be at least 1, got 0");
    assert(errorOf([] { primeFactors(0); }) == "n must be at least 1, got 0");
    assert(errorOf([] { factorize(0); }) == "n must be at least 1, got 0");
    assert(primeFactors(1).empty());
}

void testIsPrime() {
    const std::vector<uint64_t> composites = {0, 1, 4, 9, 561, 3215031751ULL, 3825123056546413051ULL, UINT64_MAX};
    for (uint64_t n : composites) assert(!isPrime(n));
}

void testNothingWrapsAt64Bits() {
    const uint64_t n = UINT64_MAX;
    // (n - 1)^2 = 1 and (n - 1)^2 + (n - 1) = 0 modulo n; in 64 bits both would wrap modulo 2^64.
    assert(mulMod(n - 1, n - 1, n) == 1);
    assert(rhoStep(n - 1, n - 1, n) == 0);
    assert(rhoStep(n - 1, n, n) == 1);
    assert(rhoStep(0, n, n - 1) == 1);
    assert(powMod(2, 64, n) == 1);
    // A batch far beyond any round must not wrap the count of steps either.
    assert(rhoAttempt(8051, 1, UINT64_MAX) == 97);
}

void testSomeConstantAlwaysWorks() {
    // Modulo p the constant p - 2 gives 2, 2, 2, ...: see the README. 25 is the exception.
    assert(rhoAttempt(25, 1) == 25 && rhoAttempt(25, 2) == 5 && rhoAttempt(25, 3) == 25);
    for (uint64_t n = 9; n <= 20000; n += 2) {
        if (n == 25 || isPrime(n)) continue;
        assert(rhoAttempt(n, primeFactors(n)[0] - 2) != n);
    }
}

void testTwo32BitPrimes() {
    std::mt19937_64 rng(20270101);
    for (int t = 0; t < 120; t++) {
        uint64_t p = randomPrime(rng, 32), q = randomPrime(rng, 32);
        checkFactors(p * q, {p, q});
    }
    for (int t = 0; t < 40; t++) {
        uint64_t p = randomPrime(rng, 32);
        checkFactors(p * p, {p, p});
        p = randomPrime(rng, 31);
        uint64_t q = p + 2;
        while (!isPrime(q)) q += 2;
        checkFactors(p * q, {p, q});
    }
}

void testCarmichaelNumbers() {
    // (6k + 1)(12k + 1)(18k + 1) is a Carmichael number when all three are prime.
    int found = 0;
    for (uint64_t k = 1; k < 5000; k++) {
        const uint64_t a = 6 * k + 1, b = 12 * k + 1, c = 18 * k + 1;
        if (isPrimeByDivision(a) && isPrimeByDivision(b) && isPrimeByDivision(c)) {
            checkFactors(a * b * c, {a, b, c});
            found++;
        }
    }
    assert(found > 50);
}

void testRandom64BitNumbers() {
    std::mt19937_64 rng(20270103);
    for (int t = 0; t < 2000; t++) {
        const uint64_t n = std::max<uint64_t>(rng(), 2);
        uint64_t product = 1, last = 0;
        for (const Factor& f : factorize(n)) {
            assert(f.first > last && isPrime(f.first) && f.second >= 1);
            last = f.first;
            for (int k = 0; k < f.second; k++) {
                assert(product <= UINT64_MAX / f.first);
                product *= f.first;
            }
        }
        assert(product == n);
    }
}

int main() {
    testPinnedValues();
    testEveryNUpTo200000();
    testFactorize();
    testEvenNumbers();
    testPrimesAreRefused();
    testPrimePowers();
    testErrors();
    testIsPrime();
    testNothingWrapsAt64Bits();
    testSomeConstantAlwaysWorks();
    testTwo32BitPrimes();
    testCarmichaelNumbers();
    testRandom64BitNumbers();
    std::cout << "All tests passed!" << std::endl;
    return 0;
}
