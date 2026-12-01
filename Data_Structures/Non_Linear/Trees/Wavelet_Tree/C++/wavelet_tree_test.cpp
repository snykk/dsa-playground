// Tests for wavelet_tree.cpp: the worked example level by level, ceil(log2 sigma) levels, the
// stable partition, every query against a brute force on seeded arrays with duplicates, the k-th
// smallest against the Persistent Segment Tree's RangeKthSmallest on the same inputs, the edge
// cases, the errors, the 64-bit extremes, and 7 level layouts and 6 query scripts pinned to the
// Python outputs.
#include <algorithm>
#include <cassert>
#include <climits>
#include <cmath>
#include <functional>
#include <iostream>
#include <numeric>
#include <random>
#include <stdexcept>
#include <string>
#include <vector>

#include "wavelet_tree.cpp"
#include "../../Persistent_Segment_Tree/C++/persistent_segment_tree.cpp"

using Values = std::vector<long long>;

// One level layout: the values, the number of levels and each level's bits, top first.
struct PinnedLevels {
    Values values;
    int height;
    std::vector<std::string> bits;
};

// One pinned query: 'k' kthSmallest(left, right, x), 'r' rank(x, right), 'e' countEqual(left,
// right, x), 'c' countRange(left, right, x, y), 'a' access(left); expected is the answer.
struct PinnedQuery {
    char kind;
    int left;
    int right;
    long long x;
    long long y;
    long long expected;
};

struct PinnedCase {
    Values values;
    std::vector<PinnedQuery> queries;
};

// Computed by the Python implementation (wavelet_tree.py); every k-th answer also equals
// RangeKthSmallest of the Python persistent segment tree.
const std::vector<PinnedLevels> kPinnedLevels = {
    {{3, 1, 4, 1, 5, 9, 2, 6}, 3, {"00001101", "10100010", "00101010"}},
    {{7, 7, 7, 7}, 0, {}},
    {{42}, 0, {}},
    {{}, 0, {}},
    {{5, -5, 5, 5, -5}, 1, {"10110"}},
    {{40, 10, 70, 30, 10, 80, 50, 20, 60, 70, 30, 40}, 3, {"001001101100", "101001111001", "001100101010"}},
    {{-9, 1000000, -9, 0, 3, 0, 1000000, 3, -9}, 2, {"010010110", "001101010"}},
};

const std::vector<PinnedCase> kPinnedCases = {
    {{3, 1, 4, 1, 5, 9, 2, 6},
     {{'k', 2, 6, 3, 0, 4}, {'r', 0, 4, 1, 0, 2}, {'e', 0, 7, 1, 0, 2}, {'c', 1, 6, 2, 5, 3}, {'c', 0, 7, 7, 8, 0}, {'c', 0, 7, 5, 2, 0}, {'a', 5, 5, 0, 0, 9}}},
    {{43, -38, 49, 49, 49, -38, -38, 43, 43, -38, 49, 43, -38},
     {{'k', 2, 11, 1, 0, -38}, {'k', 6, 10, 4, 0, 43}, {'r', 0, 13, 43, 0, 4}, {'e', 0, 11, 43, 0, 4}, {'c', 5, 12, -37, -29, 0}, {'c', 0, 9, 45, 45, 0}, {'a', 2, 2, 0, 0, 49}}},
    {{11, 26, 11, -16, 41, 41, 41, 26, -4, -16, 11, -4, 26},
     {{'k', 4, 10, 6, 0, 41}, {'k', 2, 9, 3, 0, -4}, {'r', 0, 13, 26, 0, 3}, {'e', 5, 6, -16, 0, 0}, {'c', 6, 6, 25, 56, 1}, {'c', 3, 6, 9, 19, 0}, {'a', 2, 2, 0, 0, 11}}},
    {{-27, -32, -32, -47, -47, -2, -2, -32, -27},
     {{'k', 3, 6, 2, 0, -47}, {'k', 0, 6, 7, 0, -2}, {'r', 0, 3, -32, 0, 2}, {'e', 4, 7, -27, 0, 0}, {'c', 0, 8, -33, -5, 5}, {'c', 0, 6, -29, -21, 1}, {'a', 0, 0, 0, 0, -27}}},
    {{-43, -43, -41, -21, -43, -43, -40, -43, -21, -41, -40},
     {{'k', 4, 10, 7, 0, -21}, {'k', 4, 5, 2, 0, -43}, {'r', 0, 6, -41, 0, 1}, {'e', 4, 9, -43, 0, 3}, {'c', 3, 5, -41, -31, 0}, {'c', 1, 6, -40, -29, 1}, {'a', 3, 3, 0, 0, -21}}},
    {{-22, -29, -22, -22, -29, 34, -22, -22, 34, -22, 34, 34, -9, -45},
     {{'k', 6, 13, 3, 0, -22}, {'k', 2, 9, 4, 0, -22}, {'r', 0, 9, -29, 0, 2}, {'e', 5, 7, 34, 0, 1}, {'c', 0, 13, -21, 4, 1}, {'c', 1, 11, -27, 7, 5}, {'a', 2, 2, 0, 0, -22}}},
};

// Run fn and check that it throws E with a message containing part.
template <typename E>
void expectThrows(const std::function<void()>& fn, const std::string& part) {
    try {
        fn();
    } catch (const E& e) {
        if (std::string(e.what()).find(part) == std::string::npos) {
            std::cerr << "message \"" << e.what() << "\" lacks \"" << part << "\"\n";
            assert(false);
        }
        return;
    }
    std::cerr << "no exception for \"" << part << "\"\n";
    assert(false);
}

std::string bitString(const std::vector<unsigned char>& row) {
    std::string out;
    for (unsigned char b : row) out += static_cast<char>('0' + b);
    return out;
}

int bruteCount(const Values& v, int left, int right, long long lo, long long hi) {
    int count = 0;
    for (int i = left; i <= right; ++i) count += (lo <= v[i] && v[i] <= hi) ? 1 : 0;
    return count;
}

int bruteEqual(const Values& v, int left, int right, long long x) {
    return static_cast<int>(std::count(v.begin() + left, v.begin() + right + 1, x));
}

void testWorkedExample() {
    const WaveletTree tree({3, 1, 4, 1, 5, 9, 2, 6});
    assert(tree.alphabet() == Values({1, 2, 3, 4, 5, 6, 9}));
    assert(tree.length() == 8 && tree.sigma() == 7 && tree.height() == 3);
    assert(bitString(tree.bits()[0]) == "00001101");
    assert(bitString(tree.bits()[1]) == "10100010");
    assert(bitString(tree.bits()[2]) == "00101010");
    assert(tree.zeros()[0] == std::vector<int>({0, 1, 2, 3, 4, 4, 4, 5, 5}));
    assert(tree.zeros()[1] == std::vector<int>({0, 0, 1, 1, 2, 3, 4, 4, 5}));
    assert(tree.zeros()[2] == std::vector<int>({0, 1, 2, 2, 3, 3, 4, 4, 5}));
    assert(tree.toVector() == Values({3, 1, 4, 1, 5, 9, 2, 6}));
    assert(tree.kthSmallest(2, 6, 3) == 4);
    const Values sorted = {1, 1, 2, 3, 4, 5, 6, 9};
    for (int k = 1; k <= 8; ++k) assert(tree.kthSmallest(0, 7, k) == sorted[k - 1]);
    assert(tree.rank(1, 4) == 2 && tree.rank(1, 1) == 0 && tree.rank(9, 8) == 1);
    assert(tree.countEqual(0, 7, 1) == 2 && tree.countEqual(2, 7, 1) == 1);
    assert(tree.countRange(1, 6, 2, 5) == 3 && tree.countRange(0, 7, 7, 8) == 0 && tree.countRange(0, 7, 5, 2) == 0);
    assert(tree.access(5) == 9);
}

void testLevels() {
    assert(WaveletTree({}).height() == 0);
    for (int sigma = 1; sigma < 300; ++sigma) {
        Values values;
        for (int rep = 0; rep < 2; ++rep) {
            for (int v = 0; v < sigma; ++v) values.push_back(v);
        }
        const WaveletTree tree(values);
        assert(tree.height() == static_cast<int>(std::ceil(std::log2(sigma))));
        assert(static_cast<int>(tree.bits().size()) == tree.height() && static_cast<int>(tree.zeros().size()) == tree.height());
    }
    // Level d is the array stably sorted by the top d bits of the codes.
    std::mt19937 rng(20261128);
    auto pick = [&rng](int lo, int hi) { return std::uniform_int_distribution<int>(lo, hi)(rng); };
    for (int t = 0; t < 150; ++t) {
        const int n = pick(1, 40);
        Values values(n);
        for (auto& v : values) v = pick(-6, 6) * (pick(0, 1) ? 1 : 10);
        const WaveletTree tree(values);
        const Values& alphabet = tree.alphabet();
        std::vector<int> codes(n);
        for (int i = 0; i < n; ++i) codes[i] = static_cast<int>(std::lower_bound(alphabet.begin(), alphabet.end(), values[i]) - alphabet.begin());
        const int h = tree.height();
        for (int d = 0; d < h; ++d) {
            std::vector<int> order(n);
            std::iota(order.begin(), order.end(), 0);
            std::stable_sort(order.begin(), order.end(), [&](int a, int b) { return (codes[a] >> (h - d)) < (codes[b] >> (h - d)); });
            int zeros = 0;
            assert(tree.zeros()[d][0] == 0 && static_cast<int>(tree.zeros()[d].size()) == n + 1);
            for (int i = 0; i < n; ++i) {
                const int bit = (codes[order[i]] >> (h - 1 - d)) & 1;
                assert(tree.bits()[d][i] == bit);
                zeros += 1 - bit;
                assert(tree.zeros()[d][i + 1] == zeros);
            }
        }
    }
}

void testAgainstBruteForce() {
    std::mt19937 rng(1);
    auto pick = [&rng](int lo, int hi) { return std::uniform_int_distribution<int>(lo, hi)(rng); };
    // Every query of small arrays with many duplicates.
    for (int n = 1; n <= 10; ++n) {
        Values values(n);
        for (auto& v : values) v = pick(-3, 3);
        const WaveletTree tree(values);
        assert(tree.toVector() == values);
        for (int end = 0; end <= n; ++end) {
            for (long long v = -4; v <= 4; ++v) assert(tree.rank(v, end) == static_cast<int>(std::count(values.begin(), values.begin() + end, v)));
        }
        for (int left = 0; left < n; ++left) {
            for (int right = left; right < n; ++right) {
                Values slice(values.begin() + left, values.begin() + right + 1);
                std::sort(slice.begin(), slice.end());
                for (int k = 1; k <= right - left + 1; ++k) assert(tree.kthSmallest(left, right, k) == slice[k - 1]);
                for (long long v = -4; v <= 4; ++v) assert(tree.countEqual(left, right, v) == bruteEqual(values, left, right, v));
                for (long long lo = -4; lo <= 4; ++lo) {
                    for (long long hi = -4; hi <= 4; ++hi) assert(tree.countRange(left, right, lo, hi) == bruteCount(values, left, right, lo, hi));
                }
            }
        }
    }
    // Random arrays with duplicates.
    for (int t = 0; t < 60; ++t) {
        const int n = pick(1, 300);
        const int spread = std::vector<int>{1, 3, 10, 1000, 1000000000}[pick(0, 4)];
        Values values(n);
        for (auto& v : values) v = pick(-spread, spread);
        const WaveletTree tree(values);
        assert(tree.toVector() == values);
        for (int q = 0; q < 60; ++q) {
            const int left = pick(0, n - 1);
            const int right = pick(left, n - 1);
            const int k = pick(1, right - left + 1);
            Values slice(values.begin() + left, values.begin() + right + 1);
            std::nth_element(slice.begin(), slice.begin() + (k - 1), slice.end());
            assert(tree.kthSmallest(left, right, k) == slice[k - 1]);
            const long long v = pick(0, 4) ? values[pick(0, n - 1)] : pick(-spread, spread);
            assert(tree.countEqual(left, right, v) == bruteEqual(values, left, right, v));
            const int end = pick(0, n);
            assert(tree.rank(v, end) == static_cast<int>(std::count(values.begin(), values.begin() + end, v)));
            long long lo = values[pick(0, n - 1)] + pick(-1, 1);
            long long hi = values[pick(0, n - 1)] + pick(-1, 1);
            if (lo > hi) std::swap(lo, hi);
            assert(tree.countRange(left, right, lo, hi) == bruteCount(values, left, right, lo, hi));
        }
    }
}

void testAgainstPersistentSegmentTree() {
    std::mt19937 rng(1128);
    auto pick = [&rng](int lo, int hi) { return std::uniform_int_distribution<int>(lo, hi)(rng); };
    for (int t = 0; t < 60; ++t) {
        const int n = pick(1, t % 2 ? 40 : 120);
        const int spread = std::vector<int>{2, 9, 500}[pick(0, 2)];
        Values values(n);
        for (auto& v : values) v = pick(-spread, 500);
        const WaveletTree tree(values);
        const RangeKthSmallest pst(values);
        assert(tree.alphabet() == pst.values());  // the same compression
        for (int q = 0; q < 300; ++q) {
            const int left = pick(0, n - 1);
            const int right = pick(left, n - 1);
            for (long long k : {1LL, static_cast<long long>(right - left + 1), static_cast<long long>(pick(1, right - left + 1))}) {
                assert(tree.kthSmallest(left, right, k) == pst.kthSmallest(left, right, k));
            }
        }
    }
}

void testEdgeCases() {
    const WaveletTree empty({});
    assert(empty.length() == 0 && empty.sigma() == 0 && empty.height() == 0 && empty.bits().empty() && empty.zeros().empty());
    assert(empty.toVector().empty() && empty.rank(5, 0) == 0);
    expectThrows<std::out_of_range>([&] { empty.rank(5, 1); }, "end 1 out of range 0..0");
    expectThrows<std::out_of_range>([&] { empty.access(0); }, "index 0 out of range for size 0");
    expectThrows<std::out_of_range>([&] { empty.kthSmallest(0, 0, 1); }, "index 0 out of range for size 0");
    expectThrows<std::out_of_range>([&] { empty.countEqual(0, 0, 5); }, "index 0 out of range for size 0");
    expectThrows<std::out_of_range>([&] { empty.countRange(0, 0, 0, 9); }, "index 0 out of range for size 0");

    const WaveletTree one({42});
    assert(one.sigma() == 1 && one.height() == 0 && one.bits().empty());
    assert(one.access(0) == 42 && one.kthSmallest(0, 0, 1) == 42);
    assert(one.rank(42, 0) == 0 && one.rank(42, 1) == 1 && one.rank(41, 1) == 0 && one.countEqual(0, 0, 42) == 1);
    assert(one.countRange(0, 0, 42, 42) == 1 && one.countRange(0, 0, 0, 100) == 1 && one.countRange(0, 0, 43, 50) == 0);
    assert(one.countRange(0, 0, 0, 41) == 0 && one.countRange(0, 0, 50, 0) == 0);
    expectThrows<std::invalid_argument>([&] { one.kthSmallest(0, 0, 2); }, "k = 2: a[0..0] has 1 values");

    const WaveletTree equal(Values(9, 7));
    assert(equal.sigma() == 1 && equal.height() == 0 && equal.zeros().empty());
    for (int k = 1; k <= 5; ++k) assert(equal.kthSmallest(2, 6, k) == 7);
    assert(equal.rank(7, 4) == 4 && equal.countEqual(3, 8, 7) == 6 && equal.countRange(0, 8, 7, 7) == 9 && equal.countRange(0, 8, 8, 9) == 0);

    const WaveletTree two({5, -5, 5, 5, -5});
    assert(two.height() == 1 && bitString(two.bits()[0]) == "10110" && two.zeros()[0] == std::vector<int>({0, 0, 1, 1, 1, 2}));
    const Values twoSorted = {-5, -5, 5, 5, 5};
    for (int k = 1; k <= 5; ++k) assert(two.kthSmallest(0, 4, k) == twoSorted[k - 1]);

    // Empty value ranges: between two values, below the minimum, above the maximum, and lo > hi.
    const WaveletTree tens({10, 20, 30, 20, 10});
    for (auto range : std::vector<std::pair<long long, long long>>{{11, 19}, {-5, 9}, {31, 99}, {25, 15}, {20, 19}, {30, 10}}) {
        assert(tens.countRange(0, 4, range.first, range.second) == 0);
    }
    assert(tens.countRange(0, 4, 20, 20) == 2 && tens.countRange(0, 4, 10, 30) == 5);
}

void testErrors() {
    const WaveletTree tree({5, 2, 8, 2});
    for (long long k : {0LL, -1LL, 4LL, 100LL}) {
        expectThrows<std::invalid_argument>([&] { tree.kthSmallest(1, 3, k); }, "k = " + std::to_string(k) + ": a[1..3] has 3 values");
    }
    for (int index : {-1, 4, 10}) {
        expectThrows<std::out_of_range>([&] { tree.access(index); }, "index " + std::to_string(index) + " out of range for size 4");
    }
    for (auto range : std::vector<std::pair<int, int>>{{-1, 2}, {0, 4}, {4, 4}}) {
        expectThrows<std::out_of_range>([&] { tree.kthSmallest(range.first, range.second, 1); }, "out of range for size 4");
        expectThrows<std::out_of_range>([&] { tree.countRange(range.first, range.second, 0, 9); }, "out of range for size 4");
        expectThrows<std::out_of_range>([&] { tree.countEqual(range.first, range.second, 2); }, "out of range for size 4");
    }
    expectThrows<std::out_of_range>([&] { tree.kthSmallest(3, 2, 1); }, "left 3 is greater than right 2");
    expectThrows<std::out_of_range>([&] { tree.countRange(3, 2, 0, 9); }, "left 3 is greater than right 2");
    expectThrows<std::out_of_range>([&] { tree.countEqual(3, 2, 2); }, "left 3 is greater than right 2");
    // An index error comes before a bad k and before an empty value range.
    expectThrows<std::out_of_range>([&] { tree.kthSmallest(3, 2, 0); }, "left 3 is greater than right 2");
    expectThrows<std::out_of_range>([&] { tree.countRange(3, 2, 9, 0); }, "left 3 is greater than right 2");
    expectThrows<std::out_of_range>([&] { tree.rank(2, -1); }, "end -1 out of range 0..4");
    expectThrows<std::out_of_range>([&] { tree.rank(2, 5); }, "end 5 out of range 0..4");
}

void testExtremes() {
    // The values are only compared, so the 64-bit extremes are ordinary values and lo..hi may span them.
    const WaveletTree tree({LLONG_MAX, LLONG_MIN, 0, LLONG_MAX, -1});
    assert(tree.kthSmallest(0, 4, 1) == LLONG_MIN && tree.kthSmallest(0, 4, 5) == LLONG_MAX);
    assert(tree.countRange(0, 4, LLONG_MIN, LLONG_MAX) == 5 && tree.countRange(0, 4, LLONG_MAX, LLONG_MAX) == 2);
    assert(tree.countRange(0, 4, LLONG_MAX, LLONG_MIN) == 0 && tree.countRange(1, 3, LLONG_MIN + 1, LLONG_MAX - 1) == 1);
    assert(tree.rank(LLONG_MAX, 5) == 2 && tree.countEqual(0, 4, LLONG_MIN) == 1 && tree.access(3) == LLONG_MAX);
}

void testAgreementWithPython() {
    for (const PinnedLevels& p : kPinnedLevels) {
        const WaveletTree tree(p.values);
        assert(tree.height() == p.height && tree.bits().size() == p.bits.size());
        for (std::size_t d = 0; d < p.bits.size(); ++d) assert(bitString(tree.bits()[d]) == p.bits[d]);
        assert(tree.toVector() == p.values);
    }
    for (const PinnedCase& c : kPinnedCases) {
        const WaveletTree tree(c.values);
        const RangeKthSmallest pst(c.values);
        for (const PinnedQuery& q : c.queries) {
            long long got = 0;
            if (q.kind == 'k') {
                got = tree.kthSmallest(q.left, q.right, q.x);
                assert(pst.kthSmallest(q.left, q.right, q.x) == q.expected);
            } else if (q.kind == 'r') {
                got = tree.rank(q.x, q.right);
            } else if (q.kind == 'e') {
                got = tree.countEqual(q.left, q.right, q.x);
            } else if (q.kind == 'c') {
                got = tree.countRange(q.left, q.right, q.x, q.y);
            } else {
                got = tree.access(q.left);
            }
            assert(got == q.expected);
        }
    }
}

int main() {
    testWorkedExample();
    testLevels();
    testAgainstBruteForce();
    testAgainstPersistentSegmentTree();
    testEdgeCases();
    testErrors();
    testExtremes();
    testAgreementWithPython();
    std::cout << "All wavelet tree tests passed.\n";
    return 0;
}
