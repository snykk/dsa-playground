/**
 * Count-Min Sketch (C++)
 *
 * A table of `depth` rows of `width` counters that estimates how often each item occurs in a
 * stream. Each row has its own hash, which sends an item to one counter of that row.
 *
 * - add(item, count): add count to the item's counter in every row.
 * - estimate(item): the smallest of the item's counters. A counter holds the item's own count
 *   plus the counts of the items that share its column, so the estimate never falls below the
 *   true count. With width = ceil(e / epsilon) and depth = ceil(ln(1 / delta)) it exceeds the
 *   true count by at most epsilon * N (N = total()) with probability at least 1 - delta.
 * - addConservative(item, count): raise each of the item's counters only up to estimate + count.
 * - merge(other): add the counters of a sketch with the same width, depth and seed.
 *
 * The hash is the one the Python and Go versions use, so the three give the same counters:
 *
 *     fnv1a64(data, s): h = 0xcbf29ce484222325 ^ s; for each byte b: h = (h ^ b) * 0x100000001b3
 *     mix64(z):         SplitMix64's finalizer
 *     hash64(data, s) = mix64(fnv1a64(data, s))
 *
 * Row r uses rowSeeds(seed, depth)[r], the r-th output of SplitMix64 started at seed, and the
 * item's column in row r is hash64(item, row seed) % width. An item is a byte string: text as
 * its (UTF-8) bytes, an integer as intKey(value), its 8 bytes least significant first.
 *
 * Counters and the total are uint64_t. An add or a merge that would push the total past
 * 2^64 - 1 throws std::overflow_error and leaves the sketch unchanged. Invalid sizes, epsilon
 * or delta, and a merge of sketches with different parameters throw std::invalid_argument.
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
constexpr uint64_t GOLDEN_GAMMA = 0x9e3779b97f4a7c15ULL;
/** The largest table the constructor accepts, in counters: 2^30, 8 GiB of uint64_t. */
constexpr uint64_t MAX_CELLS = uint64_t{1} << 30;
/** e as a double: the same value as Python's math.e and Go's math.E. */
constexpr double E_CONST = 2.718281828459045;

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

/** The first `depth` outputs of SplitMix64 started at seed: one seed per row. */
std::vector<uint64_t> rowSeeds(uint64_t seed, size_t depth) {
    std::vector<uint64_t> seeds;
    seeds.reserve(depth);
    uint64_t state = seed;
    for (size_t r = 0; r < depth; r++) {
        state += GOLDEN_GAMMA;
        seeds.push_back(mix64(state));
    }
    return seeds;
}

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

struct SketchSize {
    size_t width;
    size_t depth;
};

/**
 * width = ceil(e / epsilon), depth = ceil(ln(1 / delta)). Throws std::invalid_argument unless
 * 0 < epsilon < 1 and 0 < delta < 1, or when the table would have more than MAX_CELLS
 * counters. The sizes are compared as doubles before they are rounded and converted, so an
 * infinite e / epsilon or ln(1 / delta) is refused instead of overflowing the conversion.
 */
SketchSize sketchSize(double epsilon, double delta) {
    if (!(epsilon > 0 && epsilon < 1)) throw std::invalid_argument("epsilon must be strictly between 0 and 1");
    if (!(delta > 0 && delta < 1)) throw std::invalid_argument("delta must be strictly between 0 and 1");
    double widthReal = E_CONST / epsilon;
    double depthReal = std::log(1.0 / delta);
    const double maxCells = static_cast<double>(MAX_CELLS);
    if (widthReal > maxCells || depthReal > maxCells) {
        throw std::invalid_argument("epsilon and delta need more than 2^30 counters");
    }
    uint64_t width = static_cast<uint64_t>(std::ceil(widthReal));
    uint64_t depth = static_cast<uint64_t>(std::ceil(depthReal));
    if (width * depth > MAX_CELLS) {  // both are at most 2^30, so the product fits
        throw std::invalid_argument("epsilon and delta need more than 2^30 counters");
    }
    return {static_cast<size_t>(width), static_cast<size_t>(depth)};
}

class CountMinSketch {
public:
    /**
     * An empty sketch. Throws std::invalid_argument if width or depth is 0, or if
     * width * depth is above MAX_CELLS.
     */
    CountMinSketch(size_t width, size_t depth, uint64_t seed = 0) : width_(width), depth_(depth), seed_(seed) {
        if (width == 0) throw std::invalid_argument("width must be at least 1");
        if (depth == 0) throw std::invalid_argument("depth must be at least 1");
        // width > MAX_CELLS / depth is width * depth > MAX_CELLS without forming the product.
        if (width > MAX_CELLS / depth) throw std::invalid_argument("width * depth is more than 2^30 counters");
        rowSeeds_ = ::rowSeeds(seed, depth);
        cells_.assign(width * depth, 0);
    }

    /** The sketch sized by sketchSize(epsilon, delta). */
    static CountMinSketch fromError(double epsilon, double delta, uint64_t seed = 0) {
        SketchSize size = sketchSize(epsilon, delta);
        return CountMinSketch(size.width, size.depth, seed);
    }

    size_t width() const { return width_; }
    size_t depth() const { return depth_; }
    uint64_t seed() const { return seed_; }
    /** N: the sum of every count added, merges included. */
    uint64_t total() const { return total_; }
    const std::vector<uint64_t>& rowSeeds() const { return rowSeeds_; }
    /** e / width: the error stays within epsilon() * total() with probability >= 1 - delta(). */
    double epsilon() const { return E_CONST / static_cast<double>(width_); }
    /** e^(-depth): the chance that one query misses the bound is at most this. */
    double delta() const { return std::exp(-static_cast<double>(depth_)); }

    /** The item's column in each row: hash64(item, row seed) % width. */
    std::vector<size_t> columns(const std::string& item) const {
        std::vector<size_t> cols(depth_);
        for (size_t r = 0; r < depth_; r++) cols[r] = static_cast<size_t>(hash64(item, rowSeeds_[r]) % width_);
        return cols;
    }

    /**
     * Plain update: add count to the item's counter in every row. O(depth). count = 0 changes
     * nothing; count is unsigned, so a negative count cannot be passed. Throws
     * std::overflow_error, with the sketch unchanged, if the total would pass 2^64 - 1.
     */
    void add(const std::string& item, uint64_t count = 1) {
        checkRoom(count);
        std::vector<size_t> cols = columns(item);
        for (size_t r = 0; r < depth_; r++) cells_[r * width_ + cols[r]] += count;
        total_ += count;
    }

    /**
     * Conservative update: raise each of the item's counters only up to estimate + count; a
     * counter already at or above that value keeps it. The columns are hashed once and serve
     * both the minimum and the update. Same overflow rule as add.
     */
    void addConservative(const std::string& item, uint64_t count = 1) {
        checkRoom(count);
        std::vector<size_t> cols = columns(item);
        uint64_t smallest = cells_[cols[0]];
        for (size_t r = 1; r < depth_; r++) {
            uint64_t c = cells_[r * width_ + cols[r]];
            if (c < smallest) smallest = c;
        }
        uint64_t target = smallest + count;  // smallest <= total, so this cannot wrap either
        for (size_t r = 0; r < depth_; r++) {
            uint64_t& c = cells_[r * width_ + cols[r]];
            if (c < target) c = target;
        }
        total_ += count;
    }

    /** The smallest of the item's counters: never below its true count; 0 on an empty sketch. */
    uint64_t estimate(const std::string& item) const {
        std::vector<size_t> cols = columns(item);
        uint64_t smallest = cells_[cols[0]];
        for (size_t r = 1; r < depth_; r++) {
            uint64_t c = cells_[r * width_ + cols[r]];
            if (c < smallest) smallest = c;
        }
        return smallest;
    }

    /**
     * Add other's counters and total into this sketch: O(width * depth), no hashing. Throws
     * std::invalid_argument if the width, depth or seed differs (its columns would mean other
     * items) and std::overflow_error if the total would pass 2^64 - 1; either way the sketch is
     * unchanged. A sketch may merge itself, which doubles every counter.
     */
    void merge(const CountMinSketch& other) {
        if (other.width_ != width_ || other.depth_ != depth_ || other.seed_ != seed_) {
            throw std::invalid_argument("cannot merge sketches with a different width, depth or seed");
        }
        checkRoom(other.total_);
        for (size_t i = 0; i < cells_.size(); i++) cells_[i] += other.cells_[i];
        total_ += other.total_;
    }

    /** One counter; throws std::out_of_range outside the table. */
    uint64_t counter(size_t row, size_t col) const {
        if (row >= depth_ || col >= width_) throw std::out_of_range("counter index outside the table");
        return cells_[row * width_ + col];
    }

    /** A copy of the counters, one vector per row. */
    std::vector<std::vector<uint64_t>> table() const {
        std::vector<std::vector<uint64_t>> rows(depth_);
        for (size_t r = 0; r < depth_; r++) rows[r].assign(cells_.begin() + r * width_, cells_.begin() + (r + 1) * width_);
        return rows;
    }

private:
    size_t width_;
    size_t depth_;
    uint64_t seed_;
    std::vector<uint64_t> rowSeeds_;
    std::vector<uint64_t> cells_;  // row-major: row r, column c is cells_[r * width_ + c]
    uint64_t total_ = 0;

    /**
     * Throws std::overflow_error if total_ + count would pass 2^64 - 1. Checking the total is
     * enough: a plain counter is the sum of some of the counts added, and a conservative one is
     * at most the previous total plus the count, so no counter is ever above total_.
     */
    void checkRoom(uint64_t count) const {
        if (count > UINT64_MAX - total_) throw std::overflow_error("the total count would pass 2^64 - 1");
    }
};

#ifndef IS_TEST_BUILD
int main() {
    CountMinSketch sketch(8, 3);
    const std::vector<std::pair<std::string, uint64_t>> stream = {{"cat", 3}, {"dog", 2}, {"owl", 1}, {"cat", 1}};
    for (const auto& entry : stream) sketch.add(entry.first, entry.second);
    std::cout << "width 8, depth 3, seed 0, total " << sketch.total() << "\n";
    for (const auto& row : sketch.table()) {
        std::cout << " ";
        for (uint64_t c : row) std::cout << " " << c;
        std::cout << "\n";
    }
    for (const std::string item : {"cat", "dog", "owl", "fox"}) {
        std::cout << "estimate(" << item << ") = " << sketch.estimate(item) << ", columns";
        for (size_t c : sketch.columns(item)) std::cout << " " << c;
        std::cout << "\n";
    }
    std::cout << "estimate(intKey(42)) = " << sketch.estimate(intKey(42)) << "\n";
    SketchSize size = sketchSize(0.01, 0.01);
    std::cout << "sketchSize(0.01, 0.01) = " << size.width << " x " << size.depth << "\n";
    try {
        CountMinSketch full(4, 2);
        full.add("x", UINT64_MAX);
        full.add("y", 1);
    } catch (const std::overflow_error& e) {
        std::cout << "overflow_error: " << e.what() << "\n";
    }
    return 0;
}
#endif
