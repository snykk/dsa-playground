// Tests for johnson.cpp. The pinned cases (between the PINNED markers) were computed by the
// Python implementation (johnson.py): the potentials, distances and predecessors, or the
// negative cycle, of 41 graphs, some at the ends of the 64-bit range. The rest: small graphs
// and invalid input; 3,600 random graphs against a Floyd-Warshall written here, with every path
// walked, every new weight >= 0, every negative cycle added up and the predecessors checked
// against the tie rule; the counted work; one overflow test per place where a sum can leave
// 64 bits; and random graphs of huge weights against the same Floyd-Warshall in 128 bits.
#include <algorithm>
#include <cassert>
#include <cstddef>
#include <cstdint>
#include <iostream>
#include <map>
#include <optional>
#include <set>
#include <stdexcept>
#include <utility>
#include <vector>

#include "johnson.cpp"

namespace {

using Edges = std::vector<Edge>;
using Ints = std::vector<int>;
using Longs = std::vector<long long>;
using Wide = __int128;
using WideMatrix = std::vector<std::vector<Wide>>;

constexpr long long U = kUnreachable;
constexpr long long kMin = std::numeric_limits<long long>::min();
constexpr long long kHalf = 1LL << 62;

struct PythonCase {
    int n;
    Edges edges;
    Longs h;          // empty when there is a negative cycle
    Distances dist;
    Parents parent;
    Ints cycle;       // empty when there is none
};

// PINNED (generated from Python)
const std::vector<PythonCase> kPythonCases = {
    {5, {{0, 1, 5}, {0, 3, 3}, {1, 3, 6}, {1, 4, 1}, {2, 1, -4}, {3, 2, 4}, {3, 4, 2}, {4, 0, -2}}, {-5, -4, 0, -2, -3}, {{0, 3, 7, 3, 4}, {-1, 0, 6, 2, 1}, {-5, -4, 0, -2, -3}, {-1, 0, 4, 0, 1}, {-2, 1, 5, 1, 0}}, {{-1, 2, 3, 0, 1}, {4, -1, 3, 0, 1}, {4, 2, -1, 0, 1}, {4, 2, 3, -1, 1}, {4, 2, 3, 0, -1}}, {}},
    {5, {{0, 1, 5}, {0, 3, 3}, {1, 3, 6}, {1, 4, 1}, {2, 1, -4}, {3, 2, 4}, {3, 4, 2}, {4, 0, -6}}, {}, {}, {}, {0, 3, 4}},
    {0, {}, {}, {}, {}, {}},
    {1, {}, {0}, {{0}}, {{-1}}, {}},
    {3, {}, {0, 0, 0}, {{0, U, U}, {U, 0, U}, {U, U, 0}}, {{-1, -1, -1}, {-1, -1, -1}, {-1, -1, -1}}, {}},
    {1, {{0, 0, 7}, {0, 0, 0}}, {0}, {{0}}, {{-1}}, {}},
    {1, {{0, 0, -1}}, {}, {}, {}, {0}},
    {4, {{0, 1, 4}, {1, 2, -3}, {0, 2, 2}, {3, 2, 1}}, {0, 0, -3, 0}, {{0, 4, 1, U}, {U, 0, -3, U}, {U, U, 0, U}, {U, U, 1, 0}}, {{-1, 0, 1, -1}, {-1, -1, 1, -1}, {-1, -1, -1, -1}, {-1, -1, 3, -1}}, {}},
    {2, {{0, 1, 7}, {0, 1, 3}, {0, 1, 5}, {1, 1, 0}, {0, 0, 2}, {1, 0, -3}}, {-3, 0}, {{0, 3}, {-3, 0}}, {{-1, 0}, {1, -1}}, {}},
    {2, {{0, 1, 7}, {0, 1, 3}, {1, 0, -3}, {0, 1, 2}}, {}, {}, {}, {0, 1}},
    {3, {{0, 1, 2}, {1, 2, -5}, {2, 0, 3}}, {-2, 0, -5}, {{0, 2, -3}, {-2, 0, -5}, {3, 5, 0}}, {{-1, 0, 1}, {2, -1, 1}, {2, 0, -1}}, {}},
    {4, {{0, 2, 1}, {2, 3, 1}, {0, 1, 1}, {1, 3, 1}}, {0, 0, 0, 0}, {{0, 1, 1, 2}, {U, 0, U, 1}, {U, U, 0, 1}, {U, U, U, 0}}, {{-1, 0, 0, 1}, {-1, -1, -1, 1}, {-1, -1, -1, 2}, {-1, -1, -1, -1}}, {}},
    {4, {{0, 1, 2}, {1, 3, 2}, {0, 2, 1}, {2, 3, 3}}, {0, 0, 0, 0}, {{0, 2, 1, 4}, {U, 0, U, 2}, {U, U, 0, 3}, {U, U, U, 0}}, {{-1, 0, 0, 2}, {-1, -1, -1, 1}, {-1, -1, -1, 2}, {-1, -1, -1, -1}}, {}},
    {5, {{0, 1, 0}, {1, 2, 0}, {2, 3, 3}, {0, 4, 1}, {4, 3, 2}}, {0, 0, 0, 0, 0}, {{0, 0, 0, 3, 1}, {U, 0, 0, 3, U}, {U, U, 0, 3, U}, {U, U, U, 0, U}, {U, U, U, 2, 0}}, {{-1, 0, 1, 2, 0}, {-1, -1, 1, 2, -1}, {-1, -1, -1, 2, -1}, {-1, -1, -1, -1, -1}, {-1, -1, -1, 4, -1}}, {}},
    {4, {{0, 1, 1}, {1, 0, -2}, {2, 3, 1}, {3, 2, -2}}, {}, {}, {}, {0, 1}},
    {4, {{2, 3, 1}, {3, 2, -2}, {0, 1, 1}, {1, 0, -2}}, {}, {}, {}, {2, 3}},
    {4, {{3, 2, -1}, {2, 1, 0}, {1, 3, 0}}, {}, {}, {}, {1, 3, 2}},
    {4, {{0, 1, -1}, {1, 0, 0}, {1, 2, -5}, {2, 3, -5}}, {}, {}, {}, {0, 1}},
    {2, {{0, 1, 9223372036854775806LL}}, {0, 0}, {{0, 9223372036854775806LL}, {U, 0}}, {{-1, 0}, {-1, -1}}, {}},
    {3, {{0, 1, -4611686018427387904LL}, {1, 2, -4611686018427387904LL}}, {0, -4611686018427387904LL, kMin}, {{0, -4611686018427387904LL, kMin}, {U, 0, -4611686018427387904LL}, {U, U, 0}}, {{-1, 0, 1}, {-1, -1, 1}, {-1, -1, -1}}, {}},
    {3, {{0, 1, 4611686018427387904LL}, {1, 2, 4611686018427387902LL}, {2, 0, -4611686018427387904LL}}, {-4611686018427387904LL, 0, 0}, {{0, 4611686018427387904LL, 9223372036854775806LL}, {-2, 0, 4611686018427387902LL}, {-4611686018427387904LL, 0, 0}}, {{-1, 0, 1}, {2, -1, 1}, {2, 0, -1}}, {}},
    {6, {{4, 3, 1}, {2, 0, 7}, {3, 3, 1}, {3, 0, 4}, {2, 1, 0}, {1, 1, 4}, {5, 5, 9}, {1, 4, 9}}, {0, 0, 0, 0, 0, 0}, {{0, U, U, U, U, U}, {14, 0, U, 10, 9, U}, {7, 0, 0, 10, 9, U}, {4, U, U, 0, U, U}, {5, U, U, 1, 0, U}, {U, U, U, U, U, 0}}, {{-1, -1, -1, -1, -1, -1}, {3, -1, -1, 4, 1, -1}, {2, 2, -1, 4, 1, -1}, {3, -1, -1, -1, -1, -1}, {3, -1, -1, 4, -1, -1}, {-1, -1, -1, -1, -1, -1}}, {}},
    {3, {{1, 0, 1}, {0, 1, 5}, {0, 1, 2}, {1, 0, 11}, {1, 2, 10}, {0, 1, 11}, {1, 1, 4}, {2, 1, 1}, {0, 1, 11}, {2, 0, 1}, {1, 1, 2}, {2, 1, 0}, {2, 0, 2}, {0, 2, 4}, {1, 1, 8}, {0, 1, 11}}, {0, 0, 0}, {{0, 2, 4}, {1, 0, 5}, {1, 0, 0}}, {{-1, 0, 0}, {1, -1, 0}, {2, 2, -1}}, {}},
    {3, {{2, 2, 3}, {2, 2, -8}, {2, 2, -7}, {0, 1, -7}, {2, 0, -1}, {2, 2, -1}, {2, 0, 2}, {1, 1, -3}, {1, 2, 4}}, {}, {}, {}, {2}},
    {5, {{1, 0, -1}, {0, 2, -1}, {1, 2, 0}, {4, 2, 1}, {4, 3, 0}, {1, 4, 1}, {1, 2, -1}}, {-1, 0, -2, 0, 0}, {{0, U, -1, U, U}, {-1, 0, -2, 1, 1}, {U, U, 0, U, U}, {U, U, U, 0, U}, {U, U, 1, 0, 0}}, {{-1, -1, 0, -1, -1}, {1, -1, 0, 4, 1}, {-1, -1, -1, -1, -1}, {-1, -1, -1, -1, -1}, {-1, -1, 4, 4, -1}}, {}},
    {6, {{4, 5, 1}, {5, 3, -1}, {1, 4, 1}, {3, 4, 1}, {1, 3, -1}, {1, 2, 0}, {0, 4, -1}, {1, 0, -1}, {5, 1, -1}, {5, 2, 0}, {2, 4, 0}, {1, 4, 1}, {1, 3, 0}, {1, 2, -1}, {4, 3, 0}}, {}, {}, {}, {0, 4, 5, 1}},
    {3, {{2, 0, 24}, {2, 2, 0}, {2, 1, 5}, {1, 2, -4}, {0, 0, 2}, {2, 0, 22}}, {0, 0, -4}, {{0, U, U}, {18, 0, -4}, {22, 5, 0}}, {{-1, -1, -1}, {2, -1, 1}, {2, 2, -1}}, {}},
    {5, {{3, 0, -1}, {2, 1, -2}, {3, 2, 7}, {0, 2, 6}, {0, 3, 0}, {0, 1, -1}, {4, 4, 3}, {4, 4, 4}}, {}, {}, {}, {0, 3}},
    {4, {{1, 3, -2}, {2, 1, 4}, {0, 0, -3}, {2, 2, -1}}, {}, {}, {}, {0}},
    {4, {{3, 1, 9}, {1, 3, -8}, {1, 1, 0}, {3, 1, 10}, {0, 1, -3}}, {0, -3, 0, -11}, {{0, -3, U, -11}, {U, 0, U, -8}, {U, U, 0, U}, {U, 9, U, 0}}, {{-1, 0, -1, 1}, {-1, -1, -1, 1}, {-1, -1, -1, -1}, {-1, 3, -1, -1}}, {}},
    {6, {{3, 5, 8}, {2, 5, 2}, {1, 3, -1}, {5, 2, 7}, {3, 2, 7}, {0, 3, -1}, {0, 2, 5}}, {0, 0, 0, -1, 0, 0}, {{0, U, 5, -1, U, 7}, {U, 0, 6, -1, U, 7}, {U, U, 0, U, U, 2}, {U, U, 7, 0, U, 8}, {U, U, U, U, 0, U}, {U, U, 7, U, U, 0}}, {{-1, -1, 0, 0, -1, 3}, {-1, -1, 3, 1, -1, 3}, {-1, -1, -1, -1, -1, 2}, {-1, -1, 3, -1, -1, 3}, {-1, -1, -1, -1, -1, -1}, {-1, -1, 5, -1, -1, -1}}, {}},
    {6, {{3, 5, 4}, {2, 5, -1}, {2, 3, 3}, {0, 1, 7}, {3, 4, 8}, {0, 4, 1}, {5, 5, -2}, {4, 0, 5}, {0, 1, 8}, {5, 5, 5}, {3, 5, 8}, {3, 4, 3}}, {}, {}, {}, {5}},
    {4, {{2, 1, 2}, {3, 0, 0}, {2, 1, 5}, {3, 3, 3}, {1, 3, 8}, {0, 0, 1}}, {0, 0, 0, 0}, {{0, U, U, U}, {8, 0, U, 8}, {10, 2, 0, 10}, {0, U, U, 0}}, {{-1, -1, -1, -1}, {3, -1, -1, 1}, {3, 2, -1, 1}, {3, -1, -1, -1}}, {}},
    {6, {{0, 0, -2}, {0, 0, -2}, {1, 3, 5}, {1, 4, 6}, {3, 4, 2}, {4, 3, 1}, {3, 3, 7}, {2, 1, 8}}, {}, {}, {}, {0}},
    {6, {{4, 2, -30}, {3, 0, -10}, {3, 0, -10}, {2, 0, 13}, {0, 2, -10}, {5, 3, 26}, {4, 3, -5}, {5, 5, 7}, {3, 2, -16}, {1, 1, 7}, {3, 3, 2}, {5, 3, 26}, {2, 5, -3}, {3, 3, 0}, {3, 4, 14}}, {-17, 0, -30, -7, 0, -33}, {{0, U, -10, 13, 27, -13}, {U, 0, U, U, U, U}, {13, U, 0, 23, 37, -3}, {-10, U, -20, 0, 14, -23}, {-17, U, -30, -7, 0, -33}, {16, U, 6, 26, 40, 0}}, {{-1, -1, 0, 5, 3, 2}, {-1, -1, -1, -1, -1, -1}, {2, -1, -1, 5, 3, 2}, {3, -1, 0, -1, 3, 2}, {2, -1, 4, 5, -1, 2}, {3, -1, 0, 5, 3, -1}}, {}},
    {6, {{5, 2, 4}, {4, 4, 3}, {4, 5, -4}, {5, 2, 4}, {4, 3, -8}, {4, 2, -8}, {3, 5, -5}, {1, 4, 1}, {3, 0, -7}, {0, 0, 4}, {1, 2, -1}, {4, 2, -5}, {5, 2, 3}}, {-15, 0, -10, -8, 0, -13}, {{0, U, U, U, U, U}, {-14, 0, -9, -7, 1, -12}, {U, U, 0, U, U, U}, {-7, U, -2, 0, U, -5}, {-15, U, -10, -8, 0, -13}, {U, U, 3, U, U, 0}}, {{-1, -1, -1, -1, -1, -1}, {3, -1, 5, 4, 1, 3}, {-1, -1, -1, -1, -1, -1}, {3, -1, 5, -1, -1, 3}, {3, -1, 5, 4, -1, 3}, {-1, -1, 5, -1, -1, -1}}, {}},
    {5, {{3, 3, 0}, {0, 3, -1}, {3, 0, 1}, {0, 0, 1}}, {0, 0, 0, -1, 0}, {{0, U, U, -1, U}, {U, 0, U, U, U}, {U, U, 0, U, U}, {1, U, U, 0, U}, {U, U, U, U, 0}}, {{-1, -1, -1, 0, -1}, {-1, -1, -1, -1, -1}, {-1, -1, -1, -1, -1}, {3, -1, -1, -1, -1}, {-1, -1, -1, -1, -1}}, {}},
    {5, {{0, 2, -8}, {4, 0, 1}, {0, 3, -15}, {0, 2, -7}, {0, 0, 0}, {3, 0, 15}}, {0, 0, -8, -15, 0}, {{0, U, -8, -15, U}, {U, 0, U, U, U}, {U, U, 0, U, U}, {15, U, 7, 0, U}, {1, U, -7, -14, 0}}, {{-1, -1, 0, 0, -1}, {-1, -1, -1, -1, -1}, {-1, -1, -1, -1, -1}, {3, -1, 0, -1, -1}, {4, -1, 0, 0, -1}}, {}},
    {3, {{0, 0, 1}, {2, 1, -17}, {1, 1, 7}, {1, 2, 19}, {2, 0, -13}, {2, 1, -16}, {2, 2, 7}, {0, 2, 14}}, {-13, -17, 0}, {{0, -3, 14}, {6, 0, 19}, {-13, -17, 0}}, {{-1, 2, 0}, {2, -1, 1}, {2, 2, -1}}, {}},
    {4, {{3, 2, -5}, {1, 0, 4}, {1, 2, -7}, {1, 1, 4}, {2, 0, 4}}, {-3, 0, -7, 0}, {{0, U, U, U}, {-3, 0, -7, U}, {4, U, 0, U}, {-1, U, -5, 0}}, {{-1, -1, -1, -1}, {2, -1, 1, -1}, {2, -1, -1, -1}, {2, -1, 3, -1}}, {}},
    {3, {{1, 2, -4}, {1, 0, -8}, {2, 0, -3}, {2, 1, 8}, {2, 2, 0}, {0, 2, 11}, {2, 1, 7}, {1, 2, -6}, {2, 0, -2}, {2, 0, 3}, {0, 1, 12}}, {-9, 0, -6}, {{0, 12, 6}, {-9, 0, -6}, {-3, 7, 0}}, {{-1, 0, 1}, {2, -1, 1}, {2, 2, -1}}, {}},
};
// END PINNED

const Edges kExample = {{0, 1, 5}, {0, 3, 3}, {1, 3, 6}, {1, 4, 1}, {2, 1, -4}, {3, 2, 4}, {3, 4, 2}, {4, 0, -2}};

template <typename Exception, typename F>
bool throws(F f) {
    try {
        f();
    } catch (const Exception&) {
        return true;
    }
    return false;
}

Longs weightsOf(const Edges& edges) {
    Longs weights;
    for (const Edge& e : edges) weights.push_back(e.weight);
    return weights;
}

/* ---------- references ---------- */

const Wide kWideInfinity = static_cast<Wide>(1) << 100;

// Floyd-Warshall in 128 bits. std::nullopt when the graph has a negative cycle.
std::optional<WideMatrix> floydWarshall(const Edges& edges, int n) {
    WideMatrix dist(n, std::vector<Wide>(n, kWideInfinity));
    for (int i = 0; i < n; ++i) dist[i][i] = 0;
    for (const Edge& e : edges) dist[e.u][e.v] = std::min(dist[e.u][e.v], static_cast<Wide>(e.weight));
    for (int k = 0; k < n; ++k) {
        for (int i = 0; i < n; ++i) {
            for (int j = 0; j < n; ++j) {
                if (dist[i][k] == kWideInfinity || dist[k][j] == kWideInfinity) continue;
                dist[i][j] = std::min(dist[i][j], dist[i][k] + dist[k][j]);
            }
        }
        for (int i = 0; i < n; ++i) {
            if (dist[i][i] < 0) return std::nullopt;
        }
    }
    return dist;
}

bool sameDistances(const Distances& dist, const WideMatrix& want) {
    for (std::size_t i = 0; i < want.size(); ++i) {
        for (std::size_t j = 0; j < want.size(); ++j) {
            if (want[i][j] == kWideInfinity ? dist[i][j] != U : static_cast<Wide>(dist[i][j]) != want[i][j]) return false;
        }
    }
    return dist.size() == want.size();
}

using Cheapest = std::map<std::pair<int, int>, long long>;

Cheapest cheapest(const Edges& edges) {
    Cheapest best;
    for (const Edge& e : edges) {
        const auto [it, added] = best.insert({{e.u, e.v}, e.weight});
        if (!added) it->second = std::min(it->second, e.weight);
    }
    return best;
}

long long pathLength(const Ints& path, const Cheapest& best) {
    long long sum = 0;
    for (std::size_t i = 0; i + 1 < path.size(); ++i) sum += best.at({path[i], path[i + 1]});
    return sum;
}

// The tie rule written out: settle the vertex with the smallest (distance, number), found by a
// scan, and let the first settled vertex that offers a distance keep it.
Ints scanParents(const Cheapest& best, int n, int start) {
    Longs dist(n, U);
    Ints parent(n, -1);
    std::vector<bool> settled(n, false);
    dist[start] = 0;
    for (;;) {
        int u = -1;
        for (int v = 0; v < n; ++v) {
            if (!settled[v] && dist[v] != U && (u == -1 || dist[v] < dist[u])) u = v;
        }
        if (u == -1) return parent;
        settled[u] = true;
        for (int v = 0; v < n; ++v) {
            const auto it = best.find({u, v});
            if (it != best.end() && !settled[v] && dist[u] + it->second < dist[v]) {
                dist[v] = dist[u] + it->second;
                parent[v] = u;
            }
        }
    }
}

// A small linear congruential generator, so the random graphs are the same on every platform.
struct Lcg {
    std::uint64_t state;
    explicit Lcg(std::uint64_t seed) : state(seed) {}
    std::uint64_t next() {
        state = state * 6364136223846793005ULL + 1442695040888963407ULL;
        return state >> 33;
    }
    int below(int n) { return static_cast<int>(next() % static_cast<std::uint64_t>(n)); }
    long long between(long long lo, long long hi) {  // any range up to 2^63
        const std::uint64_t wide = (next() << 33) ^ (next() << 11) ^ next();
        return lo + static_cast<long long>(wide % (static_cast<std::uint64_t>(hi - lo) + 1));
    }
};

// kind 0: any weights; 1: mostly positive; 2: weights p[v] - p[u] + extra for a hidden p, so
// that there are many negative edges, cycles of weight 0 and never a negative cycle.
Edges randomEdges(Lcg& rng, int n, int kind) {
    Longs p(n);
    for (long long& x : p) x = rng.between(-20, 20);
    Edges edges;
    for (int m = rng.below(4 * n + 1); m > 0; --m) {
        const int u = rng.below(n), v = rng.below(n);
        const long long extra = rng.below(2) ? 0 : rng.below(8);
        const long long weight = kind == 0 ? rng.between(-6, 9) : kind == 1 ? rng.between(-1, 9) : p[v] - p[u] + extra;
        edges.push_back({u, v, weight});
    }
    return edges;
}

/* ---------- the example and small graphs ---------- */

void testExample() {
    const std::optional<Longs> h = potentials(kExample, 5);
    assert((h == Longs{-5, -4, 0, -2, -3}));
    assert((weightsOf(reweight(kExample, *h)) == Longs{4, 0, 4, 0, 0, 2, 3, 0}));
    const std::optional<AllPairs> all = johnsonWithPath(kExample, 5);
    assert((all->dist[0] == Longs{0, 3, 7, 3, 4}));
    assert(johnson(kExample, 5) == all->dist);
    assert((reconstructPath(all->parent, 0, 1) == Ints{0, 3, 2, 1}));
    assert((reconstructPath(all->parent, 2, 2) == Ints{2}));
    assert(!negativeCycle(kExample, 5));
    std::cout << "OK testExample" << std::endl;
}

void testSmallGraphs() {
    // No vertices: an empty matrix, which is not the same as a negative cycle.
    assert(potentials({}, 0) == Longs{});
    assert(reweight({}, {}).empty());
    assert(johnson({}, 0).has_value() && johnson({}, 0)->empty());
    assert(!negativeCycle({}, 0));
    for (const Edges& edges : {Edges{}, Edges{{0, 0, 0}}, Edges{{0, 0, 7}, {0, 0, 0}}}) {
        assert((johnson(edges, 1) == Distances{{0}}));
    }
    assert(!johnson({{0, 0, -1}}, 1));
    assert((negativeCycle({{0, 0, -1}}, 1) == Ints{0}));
    assert((johnson({}, 2) == Distances{{0, U}, {U, 0}}));
    const AllPairs apart = *johnsonWithPath({{0, 1, 4}, {1, 2, -3}, {0, 2, 2}, {3, 2, 1}}, 4);
    assert(apart.dist[2][0] == U && apart.parent[2][0] == -1);
    assert(!reconstructPath(apart.parent, 2, 0));
    assert((johnson({{0, 1, 7}, {0, 1, 3}, {0, 1, 5}}, 2)->at(0) == Longs{0, 3}));  // the cheapest parallel edge
    std::cout << "OK testSmallGraphs" << std::endl;
}

void testInvalidInput() {
    using Bad = std::invalid_argument;
    for (const Edge& bad : Edges{{0, 2, 1}, {2, 0, 1}, {-1, 0, 1}, {0, -1, 1}}) {
        const Edges edges = {{0, 1, 1}, bad};
        assert(throws<Bad>([&] { potentials(edges, 2); }));
        assert(throws<Bad>([&] { reweight(edges, {0, 0}); }));
        assert(throws<Bad>([&] { johnson(edges, 2); }));
        assert(throws<Bad>([&] { johnsonWithPath(edges, 2); }));
        assert(throws<Bad>([&] { negativeCycle(edges, 2); }));
    }
    assert(throws<Bad>([] { johnson({{0, 0, 1}}, 0); }));
    assert(throws<Bad>([] { potentials({}, -1); }));
    assert(throws<Bad>([] { johnson({}, -1); }));
    assert(throws<Bad>([] { negativeCycle({}, -1); }));
    const Parents parent = johnsonWithPath(kExample, 5)->parent;
    for (const auto& [start, end] : std::vector<std::pair<int, int>>{{5, 0}, {0, 5}, {-1, 0}, {0, -1}}) {
        assert(throws<Bad>([&, s = start, e = end] { reconstructPath(parent, s, e); }));
    }
    assert(throws<Bad>([] { reconstructPath({}, 0, 0); }));
    assert(!reconstructPath({{-1, 2, 1}, {-1, -1, -1}, {-1, -1, -1}}, 0, 1));  // never reaches the start
    std::cout << "OK testInvalidInput" << std::endl;
}

/* ---------- random graphs ---------- */

// Checks one graph against Floyd-Warshall and returns whether it has a negative cycle.
bool checkGraph(const Edges& edges, int n) {
    const std::optional<WideMatrix> want = floydWarshall(edges, n);
    const std::optional<AllPairs> got = johnsonWithPath(edges, n);
    const std::optional<Longs> h = potentials(edges, n);
    const std::optional<Ints> cycle = negativeCycle(edges, n);
    const Cheapest best = cheapest(edges);
    assert(got.has_value() == want.has_value() && h.has_value() == want.has_value() && cycle.has_value() != want.has_value());
    if (!want) {
        Ints ring = *cycle;
        assert(std::set<int>(ring.begin(), ring.end()).size() == ring.size());
        assert(ring[0] == *std::min_element(ring.begin(), ring.end()));
        ring.push_back(ring[0]);
        assert(pathLength(ring, best) < 0);  // throws if an edge of the cycle does not exist
        return true;
    }
    assert(sameDistances(got->dist, *want));
    const Edges changed = reweight(edges, *h);
    for (const Edge& e : changed) assert(e.weight >= 0);
    const Cheapest changedBest = cheapest(changed);
    for (int s = 0; s < n; ++s) {
        assert(got->parent[s] == scanParents(changedBest, n, s));
        for (int t = 0; t < n; ++t) {
            const std::optional<Ints> path = reconstructPath(got->parent, s, t);
            assert(path.has_value() == (got->dist[s][t] != U));
            if (!path) continue;
            assert(path->front() == s && path->back() == t);
            assert(pathLength(*path, best) == got->dist[s][t]);
            assert(pathLength(*path, changedBest) == got->dist[s][t] + (*h)[s] - (*h)[t]);
        }
    }
    return false;
}

void testRandomGraphs() {
    Lcg rng(20270101);
    int negative = 0;
    for (int i = 0; i < 3600; ++i) {
        const int n = 1 + rng.below(9);
        negative += checkGraph(randomEdges(rng, n, i % 3), n);
    }
    assert(negative > 500 && negative < 2400);
    std::cout << "OK testRandomGraphs (" << negative << " of 3600 with a negative cycle)" << std::endl;
}

void testLargerGraph() {
    Lcg rng(7);
    const int n = 120;
    Edges edges;
    for (int k = 0; k < 2000; ++k) {
        const int u = rng.below(n), v = rng.below(n);
        edges.push_back({u, v, static_cast<long long>(v * 37 % 101) - u * 37 % 101 + rng.below(50)});
    }
    assert(!checkGraph(edges, n));
    std::cout << "OK testLargerGraph" << std::endl;
}

/* ---------- work ---------- */

void testWork() {
    const int n = 100;
    Edges forward;
    for (int u = 0; u + 1 < n; ++u) forward.push_back({u, u + 1, -1});
    Edges backward(forward.rbegin(), forward.rend());
    const auto rounds = [&](const Edges& edges) {
        johnson_detail::Counters c;
        johnsonWithPath(edges, n, &c);
        return c.rounds;
    };
    // One round when nothing is negative, two for a chain in order, one per vertex in reverse.
    assert(rounds({{0, 1, 1}, {1, 2, 1}}) == 1);
    assert(rounds(forward) == 2);
    assert(rounds(backward) == n);

    // Every vertex improves all the later ones, so the heap fills with stale entries; only the
    // entry with the final distance may read the edges of its vertex.
    const int k = 40;
    Edges dense;
    for (int i = 0; i < k; ++i) {
        for (int j = i + 1; j < k; ++j) dense.push_back({i, j, 2 * (j - i) - 1});
    }
    johnson_detail::Counters c;
    johnsonWithPath(dense, k, &c);
    long long reads = 0;  // vertex i leads to all the later ones, so its run reads their edges
    for (int i = 0; i < k; ++i) reads += static_cast<long long>(k - i) * (k - i - 1) / 2;
    assert(c.edgeReads == reads);
    assert(c.pushes > 5LL * k * k);
    std::cout << "OK testWork" << std::endl;
}

/* ---------- 64 bits ---------- */

void testOverflowIsReported() {
    using Over = std::overflow_error;
    // In the potentials: -2^62 - 2^62 = -2^63 still fits, one less does not.
    assert((potentials({{0, 1, -kHalf}, {1, 2, -kHalf}}, 3) == Longs{0, -kHalf, kMin}));
    const Edges tooLow = {{0, 1, -kHalf}, {1, 2, -kHalf - 1}};
    assert(throws<Over>([&] { potentials(tooLow, 3); }));
    assert(throws<Over>([&] { johnson(tooLow, 3); }));
    assert(throws<Over>([&] { negativeCycle(tooLow, 3); }));
    // In the new weights: 2^62 + 0 - (-2^62) = 2^63.
    const Edges steep = {{0, 1, -kHalf}, {2, 1, kHalf}};
    assert(potentials(steep, 3).has_value());
    assert(throws<Over>([&] { reweight(steep, *potentials(steep, 3)); }));
    assert(throws<Over>([&] { johnson(steep, 3); }));
    assert(throws<Over>([] { reweight({{0, 1, -2}}, {kMin + 1, 0}); }));
    // In Dijkstra: 2^62 + 2^62 = 2^63, with every potential 0.
    const Edges far = {{0, 1, kHalf}, {1, 2, kHalf}};
    assert((weightsOf(reweight(far, *potentials(far, 3))) == Longs{kHalf, kHalf}));
    assert(throws<Over>([&] { johnson(far, 3); }));
    // When the potentials are taken out: the new distance from 1 to 3 is 2^62, the real one 2^63.
    const Edges hidden = {{0, 1, -kHalf}, {1, 2, kHalf}, {2, 3, kHalf}};
    assert((potentials(hidden, 4) == Longs{0, -kHalf, 0, 0}));
    assert((weightsOf(reweight(hidden, *potentials(hidden, 4))) == Longs{0, 0, kHalf}));
    assert(throws<Over>([&] { johnson(hidden, 4); }));
    // 2^63 - 1 is the mark for "unreachable", so it is no distance; 2^63 - 2 is the largest.
    assert(throws<Over>([] { johnson({{0, 1, U}}, 2); }));
    assert(johnson({{0, 1, U - 1}}, 2)->at(0)[1] == U - 1);
    // A negative cycle of huge weights leaves the range before round V can find it.
    assert(throws<Over>([] { negativeCycle({{0, 1, -kHalf}, {1, 2, -kHalf}, {2, 0, -kHalf}}, 3); }));
    std::cout << "OK testOverflowIsReported" << std::endl;
}

void testHugeWeights() {
    // Weights up to the bound (2 V - 1) * |weight| < 2^63 - 1 never throw and are exact; above
    // it the result is exact or std::overflow_error, never a wrong number.
    Lcg rng(62);
    int exact = 0, reported = 0, negative = 0;
    for (int i = 0; i < 3000; ++i) {
        const int n = 2 + rng.below(5);
        const bool within = i % 2 == 0;
        const long long most = within ? (U - 1) / (2 * n - 1) : U - 1;
        Longs p(n);
        for (long long& x : p) x = rng.between(-most / 4, most / 4);
        Edges edges;
        for (int m = rng.below(3 * n) + 1; m > 0; --m) {
            const int u = rng.below(n), v = rng.below(n);
            edges.push_back({u, v, p[v] - p[u] + (rng.below(2) ? 0 : rng.between(0, most / 2))});
        }
        if (i % 10 == 1) edges.push_back({rng.below(n), rng.below(n), rng.between(-most, 0)});
        const std::optional<WideMatrix> want = floydWarshall(edges, n);
        try {
            const std::optional<Distances> got = johnson(edges, n);
            assert(got.has_value() == want.has_value());
            assert(!want || sameDistances(*got, *want));
            ++(want ? exact : negative);
        } catch (const std::overflow_error&) {
            assert(!within);
            ++reported;
        }
    }
    assert(exact > 2000 && reported > 150 && negative > 20);
    std::cout << "OK testHugeWeights (" << exact << " exact, " << reported << " reported, " << negative << " negative cycles)" << std::endl;
}

/* ---------- agreement with Python ---------- */

void testAgreementWithPython() {
    for (std::size_t i = 0; i < kPythonCases.size(); ++i) {
        const PythonCase& c = kPythonCases[i];
        const std::optional<AllPairs> all = johnsonWithPath(c.edges, c.n);
        const std::optional<Longs> h = potentials(c.edges, c.n);
        const std::optional<Ints> cycle = negativeCycle(c.edges, c.n);
        const bool same = c.cycle.empty() ? h == c.h && all && all->dist == c.dist && all->parent == c.parent && !cycle
                                          : !h && !all && cycle == c.cycle;
        if (!same) std::cerr << "case " << i << " differs from Python\n";
        assert(same);
    }
    std::cout << "OK testAgreementWithPython (" << kPythonCases.size() << " cases)" << std::endl;
}

}  // namespace

int main() {
    testExample();
    testSmallGraphs();
    testInvalidInput();
    testRandomGraphs();
    testLargerGraph();
    testWork();
    testOverflowIsReported();
    testHugeWeights();
    testAgreementWithPython();
    std::cout << "All Johnson tests passed!" << std::endl;
    return 0;
}
