/**
 * HyperLogLog (C++)
 *
 * Estimates how many distinct items a stream holds, in m = 2^p one-byte registers. Each item is
 * hashed to 64 bits; the top p bits pick a register, and the register keeps the largest rank it
 * has seen, where the rank is the number of leading zeros of the other 64 - p bits, plus 1.
 *
 * - add(item): raise the item's register to its rank, if the rank is larger. Returns whether
 *   the register rose; an item already in the sketch never changes it.
 * - estimate(): alpha_m * m^2 / sum(2^-M[j]), and below 2.5 * m, while some register is still
 *   0, linear counting instead: m * ln(m / V), V = the registers at 0. The standard error is
 *   about 1.04 / sqrt(m).
 * - merge(other): the register-wise maximum, the sketch of the union of both streams.
 *
 * The hash is the Count-Min Sketch's, copied so that the topic stands alone, and the same in
 * the Python and Go versions, so the three give the same registers:
 *
 *     fnv1a64(data, s): h = 0xcbf29ce484222325 ^ s; for each byte b: h = (h ^ b) * 0x100000001b3
 *     mix64(z):         SplitMix64's finalizer
 *     hash64(data, s) = mix64(fnv1a64(data, s))
 *
 * An item is a byte string: text as its (UTF-8) bytes, an integer as intKey(value), its 8 bytes
 * least significant first. The raw estimate is computed in the order the Python code uses (the
 * sum from register 0 up, then ((alpha * m) * m) / sum), so it is the same double; linear
 * counting calls std::log, which may differ from Python's math.log in the last bit.
 *
 * Nothing can overflow: a register holds at most 65 - p <= 61, m is at most 2^16, and no count
 * is kept. A precision outside 4..16 and a merge of sketches with a different p or seed throw
 * std::invalid_argument.
 */

#include <cmath>
#include <cstddef>
#include <cstdint>
#include <iostream>
#include <stdexcept>
#include <string>
#include <vector>

constexpr uint64_t FNV_OFFSET = 0xcbf29ce484222325ULL;
constexpr uint64_t FNV_PRIME = 0x100000001b3ULL;
/** The precisions the constructor accepts: m = 16 to 65,536 registers. */
constexpr int MIN_P = 4;
constexpr int MAX_P = 16;

/** 64-bit FNV-1a of data, started at the offset basis XOR seed. seed = 0 is plain FNV-1a. */
uint64_t fnv1a64(const std::string& data, uint64_t seed = 0) {
    uint64_t h = FNV_OFFSET ^ seed;
    for (unsigned char byte : data) {
        h ^= byte;
        h *= FNV_PRIME;  // unsigned arithmetic wraps modulo 2^64, as FNV requires
    }
    return h;
}

/** SplitMix64's finalizer: a bijection in which every input bit moves every output bit. */
uint64_t mix64(uint64_t z) {
    z = (z ^ (z >> 30)) * 0xbf58476d1ce4e5b9ULL;
    z = (z ^ (z >> 27)) * 0x94d049bb133111ebULL;
    return z ^ (z >> 31);
}

/** The sketch's hash: FNV-1a over the bytes, then mix64. */
uint64_t hash64(const std::string& data, uint64_t seed = 0) { return mix64(fnv1a64(data, seed)); }

/**
 * The 8 bytes an integer item is hashed as: its two's complement, least significant byte
 * first. Built with shifts, so the result does not depend on the machine's byte order.
 */
std::string intKey(int64_t value) {
    uint64_t bits = static_cast<uint64_t>(value);
    std::string out(8, '\0');
    for (int i = 0; i < 8; i++) out[i] = static_cast<char>((bits >> (8 * i)) & 0xffU);
    return out;
}

struct Split {
    size_t index;
    int rank;
};

void checkPrecision(int p) {
    if (p < MIN_P || p > MAX_P) throw std::invalid_argument("p must be from 4 to 16");
}

/** splitHash without the check of p; p must be from MIN_P to MAX_P. */
Split splitUnchecked(uint64_t h, int p) {
    const int restBits = 64 - p;
    int rank = 1;
    for (uint64_t bit = uint64_t{1} << (restBits - 1); bit != 0 && (h & bit) == 0; bit >>= 1) rank++;
    return {static_cast<size_t>(h >> restBits), rank};
}

/**
 * The register index (the top p bits of h) and the rank (the leading zeros of the other 64 - p
 * bits, plus 1; 65 - p when they are all zero). Throws std::invalid_argument for p outside 4..16.
 */
Split splitHash(uint64_t h, int p) {
    checkPrecision(p);
    return splitUnchecked(h, p);
}

/** alpha_m: 0.673, 0.697, 0.709 for m = 16, 32, 64, then 0.7213 / (1 + 1.079 / m). */
double alpha(size_t m) {
    if (m == 16) return 0.673;
    if (m == 32) return 0.697;
    if (m == 64) return 0.709;
    return 0.7213 / (1.0 + 1.079 / static_cast<double>(m));
}

/** sum(2^-M[j]) from j = 0 up, one addition per register; each term is exact. */
double harmonicSum(const std::vector<uint8_t>& registers) {
    double total = 0.0;
    for (uint8_t r : registers) total += std::ldexp(1.0, -static_cast<int>(r));
    return total;
}

/** m * ln(m / V): the expected number of distinct items that leave V of m registers at 0. */
double linearCounting(size_t m, size_t zeros) {
    const double md = static_cast<double>(m);
    return md * std::log(md / static_cast<double>(zeros));
}

class HyperLogLog {
public:
    /** An empty sketch, every register 0. Throws std::invalid_argument for p outside 4..16. */
    explicit HyperLogLog(int p, uint64_t seed = 0) : p_(p), seed_(seed) {
        checkPrecision(p);
        registers_.assign(size_t{1} << p, 0);
    }

    int p() const { return p_; }
    /** m = 2^p, the number of registers. */
    size_t m() const { return registers_.size(); }
    uint64_t seed() const { return seed_; }
    /** The registers, each from 0 to 65 - p. */
    const std::vector<uint8_t>& registers() const { return registers_; }
    /** 1.04 / sqrt(m): the relative standard error for large counts. */
    double standardError() const { return 1.04 / std::sqrt(static_cast<double>(m())); }

    /** The item's register and rank: splitHash(hash64(item, seed), p). */
    Split indexAndRank(const std::string& item) const { return splitUnchecked(hash64(item, seed_), p_); }

    /**
     * Add an item by its hash, which the caller computed with hash64 and this sketch's seed (to
     * hash once for several sketches). Returns true if a register rose.
     */
    bool addHash(uint64_t h) {
        Split s = splitUnchecked(h, p_);
        if (s.rank <= registers_[s.index]) return false;
        registers_[s.index] = static_cast<uint8_t>(s.rank);
        return true;
    }

    /** Hash the item once and raise its register to its rank. O(1) plus the hash. */
    bool add(const std::string& item) { return addHash(hash64(item, seed_)); }

    /** V: the number of registers still at 0. */
    size_t zeroRegisters() const {
        size_t zeros = 0;
        for (uint8_t r : registers_) zeros += r == 0;
        return zeros;
    }

    /** alpha_m * m^2 / sum(2^-M[j]), as ((alpha_m * m) * m) / harmonicSum. O(m). */
    double rawEstimate() const {
        const double md = static_cast<double>(m());
        return alpha(m()) * md * md / harmonicSum(registers_);
    }

    /**
     * The estimated number of distinct items. Linear counting when the raw estimate is at most
     * 2.5 * m and some register is 0 (0.0 for an empty sketch), the raw estimate otherwise. No
     * large-range correction is needed with a 64-bit hash. O(m).
     */
    double estimate() const {
        const double raw = rawEstimate();
        if (raw <= 2.5 * static_cast<double>(m())) {
            const size_t zeros = zeroRegisters();
            if (zeros > 0) return linearCounting(m(), zeros);
        }
        return raw;
    }

    /**
     * Take the register-wise maximum with other: the sketch of the union of both streams. O(m),
     * no hashing. Throws std::invalid_argument, with this sketch unchanged, if p or the seed
     * differs. A sketch may merge itself, which changes nothing.
     */
    void merge(const HyperLogLog& other) {
        if (other.p_ != p_ || other.seed_ != seed_) throw std::invalid_argument("cannot merge sketches with a different p or seed");
        for (size_t j = 0; j < registers_.size(); j++) {
            if (other.registers_[j] > registers_[j]) registers_[j] = other.registers_[j];
        }
    }

private:
    int p_;
    uint64_t seed_;
    std::vector<uint8_t> registers_;
};

#ifndef IS_TEST_BUILD
int main() {
    HyperLogLog sketch(4);
    for (const std::string word : {"cat", "dog", "owl", "fox", "bee", "ant", "cat", "dog"}) {
        Split s = sketch.indexAndRank(word);
        bool rose = sketch.add(word);
        std::cout << "add(" << word << "): register " << s.index << ", rank " << s.rank << ", " << (rose ? "raised" : "unchanged") << "\n";
    }
    std::cout << "registers";
    for (uint8_t r : sketch.registers()) std::cout << " " << static_cast<int>(r);
    std::cout << "\nestimate " << sketch.estimate() << " for 6 distinct items\n";

    HyperLogLog big(12);
    for (int i = 0; i < 100000; i++) big.add("item-" + std::to_string(i));
    std::cout << "p = 12: estimate " << big.estimate() << " for 100000 distinct items, standard error " << big.standardError() << "\n";
    try {
        HyperLogLog wrong(17);
    } catch (const std::invalid_argument& e) {
        std::cout << "invalid_argument: " << e.what() << "\n";
    }
    return 0;
}
#endif
