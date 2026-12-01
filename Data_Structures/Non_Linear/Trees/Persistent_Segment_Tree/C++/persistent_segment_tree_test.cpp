// Tests for persistent_segment_tree.cpp: the worked example node by node, every version against a
// brute-force copy of the array at that time, the exact number of nodes each build and update
// makes, path copying that never writes an existing node, the k-th smallest against a sorted
// slice, the edge cases, the errors, overflow, and 5 snapshots, 12 scripts and 7 k-th arrays
// pinned to the Python outputs.
#include <algorithm>
#include <array>
#include <cassert>
#include <climits>
#include <cstddef>
#include <functional>
#include <iostream>
#include <random>
#include <set>
#include <stdexcept>
#include <string>
#include <vector>

#include "persistent_segment_tree.cpp"

using Values = std::vector<long long>;
using Nodes = std::vector<int>;

// One pinned operation: 'u' update(version, i, x), 'a' add(version, i, x), 'q' query(version, i,
// x), 'g' get(version, i); expected is the new version number or the value read.
struct PinnedOp {
    char kind;
    int version;
    int i;
    long long x;
    long long expected;
};

struct PinnedSnapshot {
    Values values;
    std::vector<PinnedOp> ops;
    Nodes left, right;
    Values total;
    Nodes roots;
};

struct PinnedScript {
    Values values;
    std::vector<PinnedOp> ops;
    int nodes;
};

// The array, then (left, right, k, the k-th smallest) per query, and the node count.
struct PinnedKth {
    Values arr;
    std::vector<std::array<long long, 4>> queries;
    int nodes;
};

// Computed by the Python implementation (persistent_segment_tree.py).
const std::vector<PinnedSnapshot> kPinnedSnapshots = {
    {{1, 3, 5, 7},
     {{'u', 0, 2, 10, 1}, {'u', 0, 0, 4, 2}, {'q', 1, 1, 2, 13}, {'q', 2, 1, 2, 8}},
     {0, 0, 0, 1, 0, 0, 4, 3, 0, 8, 3, 0, 11, 12},
     {0, 0, 0, 2, 0, 0, 5, 6, 0, 5, 9, 0, 2, 6},
     {0, 1, 3, 4, 5, 7, 12, 16, 10, 17, 21, 4, 7, 19},
     {7, 10, 13}},
    {{0, 5, 0, 0, 2},
     {{'u', 0, 4, 0, 1}, {'a', 1, 0, 3, 2}, {'u', 0, 1, 5, 3}, {'q', 2, 0, 4, 8}, {'g', 3, 4, 0, 2}},
     {0, 0, 0, 2, 0, 4, 5, 3, 0, 8, 9, 3, 0, 12, 13, 14, 0, 0, 17, 18},
     {0, 0, 1, 0, 0, 0, 0, 6, 0, 0, 0, 10, 0, 1, 0, 10, 0, 16, 0, 6},
     {0, 5, 5, 5, 2, 2, 2, 7, 0, 0, 0, 5, 3, 8, 8, 8, 5, 5, 5, 7},
     {7, 11, 15, 19}},
    {{5},
     {{'u', 0, 0, 10, 1}, {'a', 1, 0, -3, 2}, {'g', 2, 0, 0, 7}},
     {0, 0, 0, 0},
     {0, 0, 0, 0},
     {0, 5, 10, 7},
     {1, 2, 3}},
    {{},
     {},
     {0},
     {0},
     {0},
     {0}},
    {{4, -4, 0, 9, -1, 2},
     {{'a', 0, 3, -9, 1}, {'u', 1, 5, 7, 2}, {'q', 2, 0, 5, 6}, {'q', 0, 0, 5, 10}},
     {0, 0, 0, 1, 0, 0, 3, 0, 0, 7, 9, 6, 0, 0, 3, 14, 0, 7, 17, 14},
     {0, 0, 0, 2, 0, 4, 5, 0, 0, 8, 0, 10, 0, 12, 13, 10, 0, 16, 0, 18},
     {0, 4, -4, 0, 9, 9, 9, -1, 2, 1, 1, 10, 0, 0, 0, 1, 7, 6, 6, 6},
     {11, 15, 19}},
};

const std::vector<PinnedScript> kPinnedScripts = {
    {{0, -20, 4, 0, -6, -14, -8, -3}, {{'u', 0, 3, 6, 1}, {'q', 1, 5, 5, -14}, {'u', 1, 3, -8, 2}, {'q', 0, 2, 3, 4}, {'q', 1, 4, 6, -28}, {'g', 0, 3, 0, 0}, {'q', 2, 4, 7, -31}}, 22},
    {{0, 0, 0, 0, 18, 0}, {{'u', 0, 4, 5, 1}, {'q', 1, 2, 3, 0}, {'u', 0, 0, 14, 2}, {'u', 2, 4, -7, 3}, {'q', 3, 4, 5, -7}, {'q', 0, 2, 4, 18}}, 17},
    {{15}, {{'q', 0, 0, 0, 15}, {'q', 0, 0, 0, 15}, {'q', 0, 0, 0, 15}, {'q', 0, 0, 0, 15}, {'g', 0, 0, 0, 15}, {'u', 0, 0, -14, 1}}, 3},
    {{0}, {{'a', 0, 0, -11, 1}, {'g', 0, 0, 0, 0}, {'g', 1, 0, 0, -11}, {'q', 1, 0, 0, -11}, {'q', 1, 0, 0, -11}}, 2},
    {{0, 0}, {{'q', 0, 1, 1, 0}, {'q', 0, 1, 1, 0}, {'u', 0, 0, -7, 1}}, 3},
    {{-5, -6, 0}, {{'a', 0, 0, 17, 1}, {'a', 0, 2, -19, 2}, {'q', 1, 1, 1, -6}, {'q', 1, 2, 2, 0}, {'q', 1, 0, 2, 6}}, 11},
    {{18, 0, -8, 0, 0, 12, 0, 14, -7}, {{'u', 0, 0, 10, 1}, {'u', 1, 4, -13, 2}, {'u', 1, 2, -3, 3}}, 32},
    {{0, 0, 14, 15, 6, -11, 0, 0, 0, 0}, {{'u', 0, 5, -20, 1}, {'q', 0, 4, 6, -5}, {'g', 0, 7, 0, 0}, {'q', 1, 1, 6, 15}, {'u', 1, 5, -13, 2}, {'q', 0, 3, 3, 15}}, 21},
    {{0, -5, 7, 11, 0}, {{'q', 0, 4, 4, 0}, {'a', 0, 1, -8, 1}, {'g', 0, 0, 0, 0}, {'u', 1, 0, -8, 2}, {'u', 2, 1, -13, 3}, {'a', 1, 0, 11, 4}}, 24},
    {{0, 9, 0, 0, -17}, {{'u', 0, 3, -7, 1}, {'q', 1, 2, 3, -7}, {'q', 0, 1, 2, 9}, {'a', 1, 3, 0, 2}}, 16},
    {{-12, 0, 0, 0, 0, -1, 0}, {{'g', 0, 0, 0, -12}, {'a', 0, 0, 20, 1}, {'u', 0, 1, -18, 2}, {'g', 2, 0, 0, -12}, {'q', 1, 4, 4, 0}, {'q', 0, 4, 5, -1}}, 16},
    {{0}, {{'u', 0, 0, 18, 1}, {'u', 0, 0, 1, 2}, {'u', 1, 0, -2, 3}, {'q', 2, 0, 0, 1}, {'a', 1, 0, -1, 4}, {'u', 2, 0, -2, 5}}, 6},
};

const std::vector<PinnedKth> kPinnedKth = {
    {{3, 1, 4, 1, 5, 9, 2, 6}, {{0, 7, 1, 1}, {0, 7, 8, 9}, {2, 6, 3, 4}, {1, 3, 2, 1}}, 33},
    {{7, 7, 7, 7}, {{0, 2, 1, 7}, {2, 2, 1, 7}}, 5},
    {{42}, {{0, 0, 1, 42}}, 2},
    {{-34, 4, -36, 24, 5, -36}, {{1, 2, 1, -36}, {1, 1, 1, 4}, {0, 0, 1, -34}, {0, 4, 5, 24}}, 25},
    {{-1, 9, 2, 4, -2, 0, -9, 0, 1}, {{3, 5, 3, 4}, {6, 8, 2, 0}, {6, 6, 1, -9}, {8, 8, 1, 1}}, 37},
    {{-50, 5, -9, -4, -48, 15, -6, -47, 41, 24, 34, 15}, {{8, 9, 1, 24}, {1, 5, 5, 15}, {11, 11, 1, 15}, {0, 2, 3, 5}}, 61},
    {{-3, 3, -1, 0, -1, -2, -1, 1, 0, 0}, {{4, 5, 2, -1}, {0, 2, 3, 3}, {0, 8, 4, -1}, {9, 9, 1, 0}}, 41},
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

long long sumOf(const Values& v, int lo, int hi) {
    long long s = 0;
    for (int i = lo; i <= hi; ++i) s += v[i];
    return s;
}

// How many blocks of the perfect tree over size positions hold a nonzero value.
int blocksWithNonzero(const Values& values, int size) {
    Values padded = values;
    padded.resize(size, 0);
    int count = 0;
    for (int width = 1; width <= size; width *= 2) {
        for (int lo = 0; lo < size; lo += width) {
            if (std::any_of(padded.begin() + lo, padded.begin() + lo + width, [](long long v) { return v != 0; })) ++count;
        }
    }
    return count;
}

std::set<int> reachable(const PersistentSegmentTree& tree, int root) {
    std::set<int> seen;
    std::vector<int> stack = {root};
    while (!stack.empty()) {
        const int node = stack.back();
        stack.pop_back();
        if (!seen.insert(node).second || node == 0) continue;
        stack.push_back(tree.left()[node]);
        stack.push_back(tree.right()[node]);
    }
    return seen;
}

void testWorkedExample() {
    PersistentSegmentTree tree({1, 3, 5, 7});
    assert(tree.update(0, 2, 10) == 1);
    assert(tree.update(0, 0, 4) == 2);
    assert(tree.toVector(0) == Values({1, 3, 5, 7}));
    assert(tree.toVector(1) == Values({1, 3, 10, 7}));
    assert(tree.toVector(2) == Values({4, 3, 5, 7}));
    assert(tree.query(0, 0, 3) == 16 && tree.query(1, 0, 3) == 21 && tree.query(2, 0, 3) == 19);
    assert(tree.get(1, 2) == 10 && tree.get(0, 2) == 5);
    assert(tree.left() == Nodes({0, 0, 0, 1, 0, 0, 4, 3, 0, 8, 3, 0, 11, 12}));
    assert(tree.right() == Nodes({0, 0, 0, 2, 0, 0, 5, 6, 0, 5, 9, 0, 2, 6}));
    assert(tree.total() == Values({0, 1, 3, 4, 5, 7, 12, 16, 10, 17, 21, 4, 7, 19}));
    assert(tree.roots() == Nodes({7, 10, 13}));
    assert(tree.size() == 4 && tree.height() == 2 && tree.nodeCount() == 14);
    assert(reachable(tree, 10) == std::set<int>({0, 1, 2, 3, 5, 8, 9, 10}));
    assert(reachable(tree, 13) == std::set<int>({0, 2, 4, 5, 6, 11, 12, 13}));
}

void testEveryVersionAgainstBruteForce() {
    std::mt19937 rng(20261128);
    auto pick = [&rng](int lo, int hi) { return std::uniform_int_distribution<int>(lo, hi)(rng); };
    for (int n = 1; n <= 20; ++n) {
        Values arr(n);
        for (auto& v : arr) v = pick(-20, 20);
        PersistentSegmentTree tree(arr);
        std::vector<Values> copies = {arr};
        const int build = blocksWithNonzero(arr, tree.size());
        assert(tree.nodeCount() == 1 + build);
        for (int u = 1; u <= 25; ++u) {
            const int version = pick(0, static_cast<int>(copies.size()) - 1);
            const int index = pick(0, n - 1);
            const auto before = tree.total();
            const auto leftBefore = tree.left();
            Values copy = copies[version];
            int made;
            if (u % 2) {
                const long long value = pick(-20, 20);
                made = tree.update(version, index, value);
                copy[index] = value;
            } else {
                const long long delta = pick(-5, 5);
                made = tree.add(version, index, delta);
                copy[index] += delta;
            }
            copies.push_back(copy);
            assert(made == static_cast<int>(copies.size()) - 1);
            // Exactly height + 1 new nodes, and no existing node was written.
            assert(tree.nodeCount() == 1 + build + u * (tree.height() + 1));
            assert(std::equal(before.begin(), before.end(), tree.total().begin()));
            assert(std::equal(leftBefore.begin(), leftBefore.end(), tree.left().begin()));
            for (int v = 0; v < static_cast<int>(copies.size()); ++v) {
                assert(tree.toVector(v) == copies[v]);
                const int lo = pick(0, n - 1);
                const int hi = pick(lo, n - 1);
                assert(tree.query(v, lo, hi) == sumOf(copies[v], lo, hi));
                const int i = pick(0, n - 1);
                assert(tree.get(v, i) == copies[v][i]);
            }
        }
    }
}

void testNodeCounts() {
    for (int n = 1; n < 70; ++n) {
        PersistentSegmentTree tree(Values(n, 1));
        int expected = 0;
        for (int j = 0; j <= tree.height(); ++j) expected += (n + (1 << j) - 1) >> j;  // ceil(n / 2^j)
        assert(tree.nodeCount() - 1 == expected);
        if ((n & (n - 1)) == 0) assert(tree.nodeCount() - 1 == 2 * n - 1);
    }
    PersistentSegmentTree zeros(Values(5, 0));
    assert(zeros.roots() == Nodes({0}) && zeros.nodeCount() == 1);
    assert(zeros.toVector(0) == Values(5, 0) && zeros.query(0, 0, 4) == 0);
    PersistentSegmentTree sparse({0, 5, 0, 0});
    assert(sparse.nodeCount() == 4 && sparse.left()[2] == 0);
    sparse.update(0, 1, 0);
    sparse.update(0, 1, 5);
    assert(sparse.nodeCount() == 4 + 2 * (sparse.height() + 1));
    assert(sparse.toVector(1) == Values({0, 0, 0, 0}) && sparse.toVector(2) == Values({0, 5, 0, 0}));
}

void testKthSmallest() {
    const RangeKthSmallest example({3, 1, 4, 1, 5, 9, 2, 6});
    assert(example.values() == Values({1, 2, 3, 4, 5, 6, 9}));
    assert(example.kthSmallest(0, 7, 1) == 1 && example.kthSmallest(0, 7, 2) == 1);
    assert(example.kthSmallest(0, 7, 8) == 9 && example.kthSmallest(2, 6, 3) == 4 && example.kthSmallest(1, 3, 2) == 1);

    std::mt19937 rng(1);
    auto pick = [&rng](int lo, int hi) { return std::uniform_int_distribution<int>(lo, hi)(rng); };
    // Every query of small arrays with many duplicates.
    for (int n = 1; n <= 12; ++n) {
        Values arr(n);
        for (auto& v : arr) v = pick(-4, 4);
        const RangeKthSmallest kth(arr);
        for (int lo = 0; lo < n; ++lo) {
            for (int hi = lo; hi < n; ++hi) {
                Values slice(arr.begin() + lo, arr.begin() + hi + 1);
                std::sort(slice.begin(), slice.end());
                for (int k = 1; k <= hi - lo + 1; ++k) assert(kth.kthSmallest(lo, hi, k) == slice[k - 1]);
            }
        }
    }
    // Random arrays with duplicates, and the node count of the build.
    for (int t = 0; t < 40; ++t) {
        const int n = pick(1, 200);
        const int spread = std::array<int, 4>{1, 3, 10, 1000}[pick(0, 3)];
        Values arr(n);
        for (auto& v : arr) v = pick(-spread, spread);
        const RangeKthSmallest kth(arr);
        const int height = kth.tree().height();
        assert(kth.tree().size() >= static_cast<int>(kth.values().size()));
        assert(kth.tree().nodeCount() == 1 + n * (height + 1));
        assert(kth.tree().roots()[0] == 0 && kth.tree().versionCount() == n + 1);
        for (int q = 0; q < 60; ++q) {
            const int lo = pick(0, n - 1);
            const int hi = pick(lo, n - 1);
            const int k = pick(1, hi - lo + 1);
            Values slice(arr.begin() + lo, arr.begin() + hi + 1);
            std::nth_element(slice.begin(), slice.begin() + (k - 1), slice.end());
            assert(kth.kthSmallest(lo, hi, k) == slice[k - 1]);
        }
    }
    const RangeKthSmallest equal(Values(9, 7));
    assert(equal.tree().size() == 1 && equal.tree().height() == 0 && equal.tree().nodeCount() == 10);
    for (int k = 1; k <= 5; ++k) assert(equal.kthSmallest(2, 6, k) == 7);
    const RangeKthSmallest extremes({LLONG_MAX, LLONG_MIN, 0});
    assert(extremes.kthSmallest(0, 2, 1) == LLONG_MIN && extremes.kthSmallest(0, 2, 3) == LLONG_MAX);
}

void testEdgeCases() {
    PersistentSegmentTree empty({});
    assert(empty.length() == 0 && empty.size() == 1 && empty.height() == 0);
    assert(empty.roots() == Nodes({0}) && empty.nodeCount() == 1 && empty.toVector(0).empty());
    expectThrows<std::out_of_range>([&] { empty.query(0, 0, 0); }, "index 0 out of range for size 0");
    expectThrows<std::out_of_range>([&] { empty.update(0, 0, 1); }, "index 0 out of range for size 0");
    assert(empty.nodeCount() == 1);

    PersistentSegmentTree one({5});
    assert(one.size() == 1 && one.height() == 0 && one.nodeCount() == 2 && one.roots() == Nodes({1}));
    assert(one.update(0, 0, 10) == 1 && one.add(1, 0, -3) == 2);
    assert(one.get(0, 0) == 5 && one.get(1, 0) == 10 && one.get(2, 0) == 7 && one.query(2, 0, 0) == 7);
    assert(one.nodeCount() == 4);

    const RangeKthSmallest single({42});
    assert(single.kthSmallest(0, 0, 1) == 42);
    expectThrows<std::invalid_argument>([&] { single.kthSmallest(0, 0, 2); }, "k = 2: a[0..0] has 1 values");
    const RangeKthSmallest none({});
    assert(none.values().empty() && none.tree().nodeCount() == 1);
    expectThrows<std::out_of_range>([&] { none.kthSmallest(0, 0, 1); }, "index 0 out of range for size 0");
}

void testErrors() {
    PersistentSegmentTree tree({1, 2, 3});
    tree.update(0, 1, 5);
    for (int version : {-1, 2, 99}) {
        const std::string text = "version " + std::to_string(version) + " does not exist (versions 0..1)";
        expectThrows<std::out_of_range>([&] { tree.query(version, 0, 2); }, text);
        expectThrows<std::out_of_range>([&] { tree.get(version, 0); }, text);
        expectThrows<std::out_of_range>([&] { tree.update(version, 0, 1); }, text);
        expectThrows<std::out_of_range>([&] { tree.add(version, 0, 1); }, text);
        expectThrows<std::out_of_range>([&] { tree.toVector(version); }, text);
    }
    for (int index : {-1, 3, 10}) {
        const std::string text = "index " + std::to_string(index) + " out of range for size 3";
        expectThrows<std::out_of_range>([&] { tree.get(0, index); }, text);
        expectThrows<std::out_of_range>([&] { tree.update(0, index, 1); }, text);
        expectThrows<std::out_of_range>([&] { tree.query(0, index, 2); }, text);
    }
    expectThrows<std::out_of_range>([&] { tree.query(0, 2, 1); }, "left 2 is greater than right 1");
    assert(tree.versionCount() == 2 && tree.nodeCount() == 1 + 6 + 3);

    const RangeKthSmallest kth({5, 2, 8, 2});
    for (long long k : {0LL, -1LL, 4LL, 100LL}) {
        expectThrows<std::invalid_argument>([&] { kth.kthSmallest(1, 3, k); }, "k = " + std::to_string(k) + ": a[1..3] has 3 values");
    }
    expectThrows<std::out_of_range>([&] { kth.kthSmallest(-1, 2, 1); }, "index -1 out of range for size 4");
    expectThrows<std::out_of_range>([&] { kth.kthSmallest(0, 4, 1); }, "index 4 out of range for size 4");
    expectThrows<std::out_of_range>([&] { kth.kthSmallest(3, 2, 1); }, "left 3 is greater than right 2");
}

void testOverflow() {
    const long long big = 1LL << 62;
    // Building: two blocks of 2^62 make 2^63, one above LLONG_MAX.
    expectThrows<std::overflow_error>([&] { PersistentSegmentTree({big, big}); }, "does not fit in long long");
    // Every block fits, but positions 1..2 add up to 2^63.
    PersistentSegmentTree tree({-big, big, big, -big});
    assert(tree.query(0, 0, 3) == 0 && tree.query(0, 0, 1) == 0 && tree.query(0, 1, 1) == big);
    expectThrows<std::overflow_error>([&] { tree.query(0, 1, 2); }, "does not fit in long long");
    // An update whose path overflows leaves the tree as it was.
    const int nodes = tree.nodeCount();
    const auto total = tree.total();
    expectThrows<std::overflow_error>([&] { tree.update(0, 0, big); }, "does not fit in long long");
    assert(tree.nodeCount() == nodes && tree.versionCount() == 1 && tree.total() == total);
    expectThrows<std::overflow_error>([&] { tree.add(0, 1, big); }, "does not fit in long long");
    assert(tree.nodeCount() == nodes && tree.versionCount() == 1);
    // The extremes fit when every sum does.
    PersistentSegmentTree edges({LLONG_MAX, LLONG_MIN});
    assert(edges.query(0, 0, 1) == -1 && edges.get(0, 0) == LLONG_MAX && edges.get(0, 1) == LLONG_MIN);
    assert(edges.update(0, 1, -LLONG_MAX) == 1 && edges.query(1, 0, 1) == 0);
    expectThrows<std::overflow_error>([&] { edges.add(0, 0, 1); }, "does not fit in long long");
}

void runOps(PersistentSegmentTree& tree, const std::vector<PinnedOp>& ops) {
    for (const PinnedOp& op : ops) {
        long long got = 0;
        if (op.kind == 'u') got = tree.update(op.version, op.i, op.x);
        else if (op.kind == 'a') got = tree.add(op.version, op.i, op.x);
        else if (op.kind == 'q') got = tree.query(op.version, op.i, static_cast<int>(op.x));
        else got = tree.get(op.version, op.i);
        assert(got == op.expected);
    }
}

void testAgreementWithPython() {
    for (const PinnedSnapshot& s : kPinnedSnapshots) {
        PersistentSegmentTree tree(s.values);
        runOps(tree, s.ops);
        assert(tree.left() == s.left && tree.right() == s.right && tree.total() == s.total && tree.roots() == s.roots);
    }
    for (const PinnedScript& s : kPinnedScripts) {
        PersistentSegmentTree tree(s.values);
        runOps(tree, s.ops);
        assert(tree.nodeCount() == s.nodes);
    }
    for (const PinnedKth& c : kPinnedKth) {
        const RangeKthSmallest kth(c.arr);
        assert(kth.tree().nodeCount() == c.nodes);
        for (const auto& q : c.queries) {
            assert(kth.kthSmallest(static_cast<int>(q[0]), static_cast<int>(q[1]), q[2]) == q[3]);
        }
    }
}

int main() {
    testWorkedExample();
    testEveryVersionAgainstBruteForce();
    testNodeCounts();
    testKthSmallest();
    testEdgeCases();
    testErrors();
    testOverflow();
    testAgreementWithPython();
    std::cout << "All persistent segment tree tests passed.\n";
    return 0;
}
