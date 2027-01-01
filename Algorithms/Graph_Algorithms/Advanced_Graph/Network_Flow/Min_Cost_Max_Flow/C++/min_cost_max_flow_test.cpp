// Tests for min_cost_max_flow.cpp. The pinned cases (between the PINNED markers) were computed by
// the Python implementation (min_cost_max_flow.py): the flow, the cost, the flow on every edge, the
// rounds and the potentials of 42 networks, some at the ends of the 64-bit range. The rest: small
// networks and invalid input; 3,000 random networks against a cycle-cancelling solver written here,
// with the capacities, the conservation and the sign of every reduced cost checked; the counted
// work; one overflow test per place where a result can leave 64 bits; and random networks with huge
// costs and capacities against the same solver on the small numbers they are multiples of.
#include <algorithm>
#include <cassert>
#include <cstddef>
#include <cstdint>
#include <iostream>
#include <limits>
#include <optional>
#include <stdexcept>
#include <utility>
#include <vector>

#include "min_cost_max_flow.cpp"

namespace {

using Edges = std::vector<Edge>;
using Ints = std::vector<int>;
using Longs = std::vector<long long>;
using Wide = __int128;
using min_cost_flow_detail::Counters;

constexpr long long kMax = std::numeric_limits<long long>::max();
constexpr long long kMin = std::numeric_limits<long long>::min();
constexpr long long kHalf = 1LL << 62;

enum Outcome { kFlow, kTooLarge, kCycle };

struct PythonCase {
    int n, source, sink;
    long long amount;  // -1: the largest flow
    Edges edges;
    Outcome outcome;
    FlowResult result;  // empty unless outcome is kFlow
};

// PINNED (generated from Python)
const std::vector<PythonCase> kPythonCases = {
    {4, 0, 3, -1, {{0, 1, 3, 1}, {0, 2, 2, 4}, {1, 2, 2, 1}, {1, 3, 3, 5}, {2, 3, 3, 1}, {2, 3, 1, 9}}, kFlow, {5, 25, {3, 2, 1, 2, 3, 0}, {{{0, 1, 2, 3}, 2, 3}, {{0, 2, 3}, 1, 5}, {{0, 1, 3}, 1, 6}, {{0, 2, 1, 3}, 1, 8}}, {0, 3, 4, 8}}},
    {4, 0, 3, 4, {{0, 1, 3, 1}, {0, 2, 2, 4}, {1, 2, 2, 1}, {1, 3, 3, 5}, {2, 3, 3, 1}, {2, 3, 1, 9}}, kFlow, {4, 17, {3, 1, 2, 1, 3, 0}, {{{0, 1, 2, 3}, 2, 3}, {{0, 2, 3}, 1, 5}, {{0, 1, 3}, 1, 6}}, {0, 1, 4, 6}}},
    {4, 0, 3, 0, {{0, 1, 3, 1}, {0, 2, 2, 4}, {1, 2, 2, 1}, {1, 3, 3, 5}, {2, 3, 3, 1}, {2, 3, 1, 9}}, kFlow, {0, 0, {0, 0, 0, 0, 0, 0}, {}, {0, 0, 0, 0}}},
    {4, 0, 3, 6, {{0, 1, 3, 1}, {0, 2, 2, 4}, {1, 2, 2, 1}, {1, 3, 3, 5}, {2, 3, 3, 1}, {2, 3, 1, 9}}, kTooLarge, {0, 0, {}, {}, {}}},
    {4, 0, 3, -1, {{0, 1, 2, 4}, {0, 2, 3, 2}, {1, 2, 2, -3}, {1, 3, 1, 1}, {2, 3, 4, 2}}, kFlow, {5, 20, {2, 3, 1, 1, 4}, {{{0, 1, 2, 3}, 2, 3}, {{0, 2, 3}, 2, 4}, {{0, 2, 1, 3}, 1, 6}}, {0, 5, 2, 6}}},
    {4, 0, 3, 3, {{0, 1, 2, 4}, {0, 2, 3, 2}, {1, 2, 2, -3}, {1, 3, 1, 1}, {2, 3, 4, 2}}, kFlow, {3, 10, {2, 1, 2, 0, 3}, {{{0, 1, 2, 3}, 2, 3}, {{0, 2, 3}, 1, 4}}, {0, 5, 2, 4}}},
    {5, 0, 4, -1, {{0, 1, 2, 2}, {1, 2, 3, -4}, {2, 3, 3, 1}, {3, 1, 1, 2}, {3, 4, 2, 1}}, kCycle, {0, 0, {}, {}, {}}},
    {6, 0, 5, -1, {{0, 1, 1, 0}, {0, 2, 1, 0}, {1, 3, 1, 1}, {1, 4, 1, 2}, {2, 3, 1, 2}, {2, 4, 1, 9}, {3, 5, 1, 0}, {4, 5, 1, 0}}, kFlow, {2, 4, {1, 1, 0, 1, 1, 0, 1, 1}, {{{0, 1, 3, 5}, 1, 1}, {{0, 2, 3, 1, 4, 5}, 1, 3}}, {0, 1, 0, 2, 3, 3}}},
    {2, 0, 1, -1, {}, kFlow, {0, 0, {}, {}, {0, 0}}},
    {4, 0, 3, -1, {{0, 1, 5, 1}, {3, 2, 5, 1}}, kFlow, {0, 0, {0, 0}, {}, {0, 0, 0, 0}}},
    {2, 0, 0, -1, {{0, 1, 2, 3}, {1, 0, 2, -3}}, kFlow, {0, 0, {0, 0}, {}, {-3, 0}}},
    {2, 0, 1, -1, {{0, 0, 4, 2}, {0, 1, 3, 5}, {1, 1, 2, 0}, {0, 1, 0, -50}, {1, 1, 0, -1}}, kFlow, {3, 15, {0, 3, 0, 0, 0}, {{{0, 1}, 3, 5}}, {0, 5}}},
    {2, 0, 1, -1, {{0, 1, 2, 7}, {0, 1, 3, 2}, {0, 1, 1, 7}}, kFlow, {6, 27, {2, 3, 1}, {{{0, 1}, 3, 2}, {{0, 1}, 2, 7}, {{0, 1}, 1, 7}}, {0, 7}}},
    {2, 0, 1, -1, {{0, 1, 2, 7}, {1, 0, 5, -7}}, kFlow, {2, 14, {2, 0}, {{{0, 1}, 2, 7}}, {-7, 0}}},
    {4, 0, 3, -1, {{0, 2, 1, 1}, {2, 3, 1, 1}, {0, 1, 1, 1}, {1, 3, 1, 1}}, kFlow, {2, 4, {1, 1, 1, 1}, {{{0, 1, 3}, 1, 2}, {{0, 2, 3}, 1, 2}}, {0, 1, 1, 2}}},
    {4, 0, 3, -1, {{0, 1, 2, 5}, {1, 3, 2, 4}, {0, 3, 2, 3}, {2, 3, 1, 0}, {2, 1, 2, 1}, {1, 2, 2, 3}}, kFlow, {4, 23, {2, 1, 2, 1, 0, 1}, {{{0, 3}, 2, 3}, {{0, 1, 2, 3}, 1, 8}, {{0, 1, 3}, 1, 9}}, {0, 5, 8, 9}}},
    {3, 0, 2, -1, {{0, 2, 1, 2}, {1, 2, 1, 0}}, kFlow, {1, 2, {1, 0}, {{{0, 2}, 1, 2}}, {0, 2, 2}}},
    {8, 6, 7, -1, {{0, 1, 1, 0}, {2, 0, 1, 0}, {1, 3, 1, 0}, {2, 1, 1, 1}, {0, 3, 1, 1}, {4, 2, 2, 0}, {3, 5, 2, 0}, {4, 3, 2, 3}, {2, 5, 2, 3}, {6, 4, 4, 0}, {5, 7, 4, 0}, {6, 5, 4, 7}, {4, 7, 4, 7}}, kFlow, {8, 56, {0, 0, 0, 0, 0, 0, 0, 0, 0, 4, 4, 4, 4}, {{{6, 4, 2, 0, 1, 3, 5, 7}, 1, 0}, {{6, 4, 2, 1, 0, 3, 5, 7}, 1, 2}, {{6, 4, 3, 0, 1, 2, 5, 7}, 1, 4}, {{6, 4, 3, 1, 0, 2, 5, 7}, 1, 6}, {{6, 5, 2, 0, 1, 3, 4, 7}, 1, 8}, {{6, 5, 2, 1, 0, 3, 4, 7}, 1, 10}, {{6, 5, 3, 0, 1, 2, 4, 7}, 1, 12}, {{6, 5, 3, 1, 0, 2, 4, 7}, 1, 14}}, {7, 7, 7, 7, 7, 7, 0, 14}}},
    {2, 0, 1, -1, {{0, 1, 9223372036854775806LL, 1}}, kFlow, {9223372036854775806LL, 9223372036854775806LL, {9223372036854775806LL}, {{{0, 1}, 9223372036854775806LL, 1}}, {0, 1}}},
    {2, 0, 1, 7, {{0, 1, 9223372036854775807LL, 1}}, kFlow, {7, 7, {7}, {{{0, 1}, 7, 1}}, {0, 1}}},
    {3, 0, 2, -1, {{0, 1, 2, -4611686018427387904LL}, {1, 2, 1, 4611686018427387904LL}}, kFlow, {1, 0, {1, 1}, {{{0, 1, 2}, 1, 0}}, {0, -4611686018427387904LL, 0}}},
    {7, 6, 3, -1, {{2, 3, 4, 9}, {0, 3, 4, 5}, {2, 1, 4, 0}, {1, 1, 0, 9}, {1, 3, 5, 1}, {5, 5, 0, 8}, {6, 1, 3, 9}, {4, 6, 2, 8}, {6, 3, 4, 4}, {2, 4, 0, 3}, {4, 3, 0, 8}, {5, 4, 5, 4}, {3, 6, 3, 4}, {4, 6, 3, 4}, {3, 4, 4, 9}, {6, 1, 0, 2}}, kFlow, {7, 46, {0, 0, 0, 0, 3, 0, 3, 0, 4, 0, 0, 0, 0, 0, 0, 0}, {{{6, 3}, 4, 4}, {{6, 1, 3}, 3, 10}}, {10, 9, 10, 10, 10, 10, 0}}},
    {5, 2, 1, -1, {{3, 1, 2, 7}, {4, 0, 4, 3}, {0, 1, 3, 2}, {0, 3, 5, 3}, {0, 2, 3, 0}, {3, 2, 0, 1}, {3, 3, 3, 8}, {0, 4, 4, 8}, {3, 2, 0, 5}, {3, 3, 5, 0}, {4, 2, 4, 1}, {0, 1, 1, 3}, {2, 1, 1, 9}, {0, 3, 5, 9}, {1, 0, 0, 9}}, kFlow, {1, 9, {0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0}, {{{2, 1}, 1, 9}}, {9, 9, 0, 9, 9}}},
    {6, 5, 2, -1, {{2, 3, 0, 1}, {5, 3, 1, 5}, {0, 5, 4, 8}, {0, 3, 0, 6}, {1, 3, 1, 0}, {1, 2, 3, 2}}, kFlow, {0, 0, {0, 0, 0, 0, 0, 0}, {}, {0, 0, 0, 0, 0, 0}}},
    {3, 0, 1, -1, {{2, 1, 2, 8}, {2, 2, 0, 6}, {1, 0, 4, 7}, {2, 0, 3, 12}, {2, 1, 2, 6}, {0, 2, 5, -5}, {0, 0, 1, 0}, {1, 2, 1, -4}}, kFlow, {4, 8, {2, 0, 0, 0, 2, 4, 0, 0}, {{{0, 2, 1}, 2, 1}, {{0, 2, 1}, 2, 3}}, {0, 3, -5}}},
    {5, 4, 0, -1, {{0, 0, 4, 1}, {2, 2, 5, 6}, {1, 0, 1, 1}, {0, 3, 5, 0}, {4, 3, 0, -4}, {4, 2, 5, -1}, {1, 4, 4, 6}, {3, 4, 3, 6}, {4, 3, 0, -4}, {3, 0, 5, 6}}, kFlow, {0, 0, {0, 0, 0, 0, 0, 0, 0, 0, 0, 0}, {}, {0, 0, -1, 0, 0}}},
    {4, 3, 1, -1, {{0, 0, 1, 6}, {3, 1, 5, 0}, {1, 2, 2, -4}, {0, 2, 0, 2}, {0, 0, 5, 6}, {1, 3, 1, 8}, {2, 1, 5, 5}, {0, 3, 0, 10}}, kFlow, {5, 0, {0, 5, 0, 0, 0, 0, 0, 0}, {{{3, 1}, 5, 0}}, {0, 0, -4, 0}}},
    {4, 1, 3, -1, {{1, 2, 1, 0}, {3, 3, 2, 0}, {2, 3, 0, 0}, {1, 1, 3, 1}, {2, 0, 2, 0}, {1, 3, 0, 1}, {3, 1, 3, 0}, {2, 0, 3, 1}, {0, 1, 3, 1}, {0, 2, 1, 1}, {3, 2, 0, 0}, {0, 3, 2, 1}}, kFlow, {1, 1, {1, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 1}, {{{1, 2, 0, 3}, 1, 1}}, {0, 0, 0, 1}}},
    {6, 0, 1, -1, {{0, 3, 3, 0}, {3, 3, 0, 1}, {5, 2, 1, 0}, {2, 4, 3, 0}, {4, 3, 0, 1}, {4, 2, 1, 1}, {3, 4, 2, 1}, {4, 1, 0, 0}, {1, 1, 0, 1}}, kFlow, {0, 0, {0, 0, 0, 0, 0, 0, 0, 0, 0}, {}, {0, 0, 0, 0, 0, 0}}},
    {6, 2, 4, -1, {{5, 2, 1, 0}, {0, 2, 2, 1}, {5, 5, 0, 1}, {0, 1, 2, 0}, {0, 2, 3, 0}, {2, 1, 1, 1}, {5, 4, 2, 0}, {5, 1, 2, 1}, {4, 5, 3, 0}, {3, 3, 2, 0}, {4, 4, 0, 0}, {3, 0, 1, 0}}, kFlow, {0, 0, {0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0}, {}, {0, 0, 0, 0, 0, 0}}},
    {3, 2, 1, 3, {{2, 1, 1, 3}, {2, 1, 4, 6}, {1, 1, 1, 5}, {2, 1, 4, 9}, {1, 0, 2, 4}, {1, 1, 1, 0}, {2, 1, 4, 2}, {0, 2, 4, 1}, {2, 1, 1, 8}}, kFlow, {3, 6, {0, 0, 0, 0, 0, 0, 3, 0, 0}, {{{2, 1}, 3, 2}}, {2, 2, 0}}},
    {5, 3, 0, -1, {{4, 3, 3, 2}, {2, 1, 4, 8}, {2, 4, 3, 6}, {2, 1, 2, 2}, {2, 1, 4, 7}, {2, 4, 3, 4}, {4, 2, 3, 6}, {4, 2, 2, 3}, {1, 1, 1, 0}, {4, 2, 3, 8}, {1, 1, 4, 2}}, kFlow, {0, 0, {0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0}, {}, {0, 0, 0, 0, 0}}},
    {6, 4, 2, -1, {{1, 1, 3, 0}, {1, 1, 3, 8}, {5, 3, 4, 4}, {0, 3, 4, 4}}, kFlow, {0, 0, {0, 0, 0, 0}, {}, {0, 0, 0, 0, 0, 0}}},
    {6, 0, 5, -1, {{3, 5, 1, 0}, {1, 3, 1, 7}, {1, 4, 1, 6}, {4, 5, 1, 0}, {0, 1, 1, 0}, {0, 2, 1, 0}, {2, 3, 1, 3}}, kFlow, {2, 9, {1, 0, 1, 1, 1, 1, 1}, {{{0, 2, 3, 5}, 1, 3}, {{0, 1, 4, 5}, 1, 6}}, {0, 0, 3, 6, 6, 6}}},
    {8, 0, 7, -1, {{0, 3, 1, 0}, {0, 1, 1, 0}, {1, 6, 1, 6}, {2, 4, 1, 1}, {3, 4, 1, 8}, {2, 6, 1, 4}, {1, 5, 1, 6}, {1, 4, 1, 9}, {2, 5, 1, 3}, {3, 5, 1, 3}, {6, 7, 1, 0}, {4, 7, 1, 0}, {3, 6, 1, 3}, {5, 7, 1, 0}, {0, 2, 1, 0}}, kFlow, {3, 10, {1, 1, 1, 1, 0, 0, 0, 0, 0, 1, 1, 1, 0, 1, 1}, {{{0, 2, 4, 7}, 1, 1}, {{0, 3, 5, 7}, 1, 3}, {{0, 1, 6, 7}, 1, 6}}, {0, 0, 5, 3, 6, 6, 6, 6}}},
    {10, 0, 9, -1, {{3, 8, 1, 7}, {0, 3, 1, 0}, {0, 2, 1, 0}, {2, 7, 1, 6}, {1, 8, 1, 8}, {0, 1, 1, 0}, {6, 9, 1, 0}, {1, 6, 1, 6}, {8, 9, 1, 0}, {4, 5, 1, 4}, {3, 5, 1, 4}, {1, 7, 1, 5}, {4, 7, 1, 0}, {0, 4, 1, 0}, {5, 9, 1, 0}, {4, 8, 1, 5}, {7, 9, 1, 0}}, kFlow, {4, 21, {0, 1, 1, 1, 0, 1, 1, 1, 1, 0, 1, 0, 0, 1, 1, 1, 1}, {{{0, 4, 7, 9}, 1, 0}, {{0, 3, 5, 9}, 1, 4}, {{0, 1, 6, 9}, 1, 6}, {{0, 2, 7, 4, 8, 9}, 1, 11}}, {0, 5, 0, 6, 6, 10, 11, 6, 11, 11}}},
    {3, 0, 2, -1, {{2, 2, 4, 4}, {2, 1, 4, 4}, {2, 0, 4, 7}, {1, 2, 5, 1}}, kFlow, {0, 0, {0, 0, 0, 0}, {}, {0, 0, 0}}},
    {7, 4, 3, -1, {{2, 0, 5, 7}, {1, 6, 1, 0}, {1, 4, 5, 3}, {3, 2, 1, 3}, {6, 6, 3, 6}, {2, 1, 2, 4}, {1, 2, 3, 4}, {3, 1, 5, 8}, {3, 6, 2, 4}, {5, 1, 3, 5}, {5, 0, 2, 2}, {5, 6, 4, 5}, {5, 1, 1, 6}, {5, 0, 3, 2}}, kFlow, {0, 0, {0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0}, {}, {0, 0, 0, 0, 0, 0, 0}}},
    {6, 5, 0, -1, {{5, 1, 2, 9}, {0, 0, 5, 9}, {0, 0, 5, 6}, {1, 1, 5, 3}, {0, 1, 4, 4}, {3, 4, 1, 0}, {2, 4, 3, 5}, {1, 1, 3, 1}}, kFlow, {0, 0, {0, 0, 0, 0, 0, 0, 0, 0}, {}, {0, 0, 0, 0, 0, 0}}},
    {6, 4, 3, -1, {{5, 3, 1, -3}, {0, 3, 1, 5}, {1, 3, 0, 4}, {5, 0, 2, 1}, {2, 1, 3, 3}, {2, 3, 3, -3}, {0, 5, 0, 2}, {0, 2, 1, -3}, {3, 5, 3, 2}, {3, 5, 0, 1}, {0, 1, 0, 4}, {1, 2, 1, -2}, {1, 3, 1, -2}, {3, 3, 2, 5}, {5, 1, 1, 5}, {3, 4, 0, 2}, {0, 2, 0, 6}}, kCycle, {0, 0, {}, {}, {}}},
    {7, 2, 3, -1, {{0, 1, 1, -3}, {4, 3, 2, -1}, {5, 2, 1, -2}, {3, 6, 2, 0}, {1, 2, 3, 5}, {4, 1, 3, 1}, {3, 0, 2, 2}, {3, 2, 1, 5}, {4, 0, 2, -1}, {6, 5, 3, 0}, {1, 3, 2, 4}, {3, 6, 0, 3}, {5, 0, 0, 0}, {5, 2, 1, 1}, {4, 4, 2, 1}, {3, 5, 2, 5}, {6, 4, 3, -2}, {5, 3, 0, 0}, {1, 5, 1, -3}}, kCycle, {0, 0, {}, {}, {}}},
    {7, 4, 0, -1, {{1, 1, 3, 6}, {6, 3, 2, 4}, {4, 4, 1, 3}, {2, 0, 3, -1}, {6, 5, 2, 1}, {2, 5, 0, 5}, {3, 5, 0, 6}, {3, 1, 1, -2}, {5, 0, 2, -3}, {5, 0, 1, 2}, {5, 3, 2, 4}, {4, 4, 1, 6}, {1, 5, 2, -1}, {0, 0, 2, 6}, {2, 2, 2, 3}, {2, 2, 0, -1}, {3, 4, 3, 6}, {3, 4, 1, 3}, {5, 0, 3, 6}}, kFlow, {0, 0, {0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0}, {}, {-6, -2, 0, 0, 0, -3, 0}}},
};
// END PINNED

const Edges kExample = {{0, 1, 3, 1}, {0, 2, 2, 4}, {1, 2, 2, 1}, {1, 3, 3, 5}, {2, 3, 3, 1}, {2, 3, 1, 9}};
const Edges kCycleEdges = {{0, 1, 2, 2}, {1, 2, 3, -4}, {2, 3, 3, 1}, {3, 1, 1, 2}, {3, 4, 2, 1}};

template <typename Exception, typename F>
bool throws(F f) {
    try {
        f();
    } catch (const Exception&) {
        return true;
    }
    return false;
}

bool same(const Round& a, const Round& b) { return a.path == b.path && a.amount == b.amount && a.unitCost == b.unitCost; }

bool same(const FlowResult& a, const FlowResult& b) {
    return a.flow == b.flow && a.cost == b.cost && a.edgeFlows == b.edgeFlows && a.potentials == b.potentials &&
           a.rounds.size() == b.rounds.size() &&
           std::equal(a.rounds.begin(), a.rounds.end(), b.rounds.begin(), [](const Round& x, const Round& y) { return same(x, y); });
}

/* ---------- references ---------- */

struct Arc {
    int u, v;
    long long cost;
    int edge, sign;
};

// The edges with room, and against them the edges that carry flow.
std::vector<Arc> residual(const Edges& edges, const Longs& used) {
    std::vector<Arc> arcs;
    for (int i = 0; i < static_cast<int>(edges.size()); ++i) {
        const Edge& e = edges[i];
        if (used[i] < e.capacity) arcs.push_back({e.u, e.v, e.cost, i, 1});
        if (used[i] > 0) arcs.push_back({e.v, e.u, -e.cost, i, -1});
    }
    return arcs;
}

// The indexes of the arcs of one negative cycle, or none.
Ints findCycle(const std::vector<Arc>& arcs, int n) {
    Longs dist(n, 0);
    Ints before(n, -1);
    int last = -1;
    for (int round = 0; round < n; ++round) {
        last = -1;
        for (int a = 0; a < static_cast<int>(arcs.size()); ++a) {
            if (dist[arcs[a].u] + arcs[a].cost < dist[arcs[a].v]) {
                last = arcs[a].v;
                dist[last] = dist[arcs[a].u] + arcs[a].cost;
                before[last] = a;
            }
        }
        if (last == -1) return {};
    }
    for (int step = 0; step < n; ++step) last = arcs[before[last]].u;
    Ints cycle;
    int v = last;
    do {
        cycle.push_back(before[v]);
        v = arcs[before[v]].u;
    } while (v != last);
    return cycle;
}

// (flow, cost) of the cheapest flow of amount units (-1: of the largest flow): take any flow, unit
// by unit, and cancel negative cycles until none is left. std::nullopt when amount is too large.
std::optional<std::pair<long long, long long>> cancelCycles(const Edges& edges, int n, int source, int sink, long long amount) {
    Longs used(edges.size(), 0);
    long long flow = 0;
    while (source != sink && flow != amount) {
        const std::vector<Arc> arcs = residual(edges, used);
        Ints by(n, -1);
        std::vector<bool> reached(n, false);
        reached[source] = true;
        for (bool grown = true; grown;) {
            grown = false;
            for (int a = 0; a < static_cast<int>(arcs.size()); ++a) {
                if (!reached[arcs[a].u] || reached[arcs[a].v]) continue;
                reached[arcs[a].v] = grown = true;
                by[arcs[a].v] = a;
            }
        }
        if (!reached[sink]) break;
        for (int v = sink; v != source; v = arcs[by[v]].u) used[arcs[by[v]].edge] += arcs[by[v]].sign;
        ++flow;
    }
    if (amount != -1 && flow != amount) return std::nullopt;
    for (;;) {
        const std::vector<Arc> arcs = residual(edges, used);
        const Ints cycle = findCycle(arcs, n);
        if (cycle.empty()) break;
        for (int a : cycle) used[arcs[a].edge] += arcs[a].sign;
    }
    long long cost = 0;
    for (std::size_t i = 0; i < edges.size(); ++i) cost += used[i] * edges[i].cost;
    return std::make_pair(flow, cost);
}

bool hasNegativeCycle(const Edges& edges, int n) { return !findCycle(residual(edges, Longs(edges.size(), 0)), n).empty(); }

// Everything that can be checked on a result without another solver.
void checkResult(const FlowResult& r, const Edges& edges, int n, int source, int sink) {
    assert(r.edgeFlows.size() == edges.size() && static_cast<int>(r.potentials.size()) == n);
    std::vector<Wide> net(n, 0);
    Wide cost = 0;
    for (std::size_t i = 0; i < edges.size(); ++i) {
        const Edge& e = edges[i];
        const long long f = r.edgeFlows[i];
        assert(0 <= f && f <= e.capacity);
        net[e.u] += f;
        net[e.v] -= f;
        cost += static_cast<Wide>(f) * e.cost;
        const Wide reduced = static_cast<Wide>(e.cost) + r.potentials[e.u] - r.potentials[e.v];
        assert(f == e.capacity || reduced >= 0);
        assert(f == 0 || reduced <= 0);
    }
    assert(cost == r.cost);
    net[source] -= r.flow;
    net[sink] += r.flow;
    for (Wide x : net) assert(x == 0);
    Wide flow = 0;
    for (std::size_t k = 0; k < r.rounds.size(); ++k) {
        const Round& round = r.rounds[k];
        assert(round.path.front() == source && round.path.back() == sink && round.amount > 0);
        assert(k == 0 || r.rounds[k - 1].unitCost <= round.unitCost);
        flow += round.amount;
        cost -= static_cast<Wide>(round.amount) * round.unitCost;
    }
    assert(flow == r.flow && cost == 0);
}

// A small linear congruential generator, so the random networks are the same on every platform.
struct Lcg {
    std::uint64_t state;
    explicit Lcg(std::uint64_t seed) : state(seed) {}
    std::uint64_t next() {
        state = state * 6364136223846793005ULL + 1442695040888963407ULL;
        return state >> 33;
    }
    int below(int n) { return static_cast<int>(next() % static_cast<std::uint64_t>(n)); }
};

struct Case {
    Edges edges;
    int n, source, sink;
};

// kind 0: costs from 0; 1: costs p[v] - p[u] + extra for a hidden p, so many are negative and no
// cycle is; 2: an assignment of k workers to k jobs, where later rounds often take flow back.
Case randomNetwork(Lcg& rng, int kind) {
    if (kind == 2) {
        const int k = 2 + rng.below(3);
        Case c{{}, 2 * k + 2, 0, 2 * k + 1};
        for (int i = 1; i <= k; ++i) {
            c.edges.push_back({0, i, 1, 0});
            c.edges.push_back({k + i, c.sink, 1, 0});
            for (int j = 1; j <= k; ++j) {
                if (rng.below(5)) c.edges.push_back({i, k + j, 1, rng.below(10)});
            }
        }
        return c;
    }
    const int n = 2 + rng.below(6);
    Case c{{}, n, rng.below(n), 0};
    c.sink = (c.source + 1 + rng.below(n - 1)) % n;
    Ints p(n);
    for (int& x : p) x = rng.below(19) - 9;
    for (int m = 1 + rng.below(3 * n); m > 0; --m) {
        const int u = rng.below(n), v = rng.below(n);
        const int extra = rng.below(2) ? 0 : rng.below(8);
        c.edges.push_back({u, v, rng.below(6), kind == 0 ? rng.below(10) : p[v] - p[u] + extra});
    }
    return c;
}

// A network with 2k + 2 vertices and 4k + 1 edges that takes 2^k rounds (after Zadeh, 1973).
Case doubling(int k) {
    Case c{{{0, 1, 1, 0}}, 2, 0, 1};
    long long flow = 1, dearest = 0;
    for (; k > 0; --k) {
        const long long price = dearest + 1;
        for (const Edge& e : Edges{{c.n, c.source, flow, 0}, {c.sink, c.n + 1, flow, 0}, {c.n, c.sink, flow, price}, {c.source, c.n + 1, flow, price}}) {
            c.edges.push_back(e);
        }
        c.source = c.n;
        c.sink = c.n + 1;
        c.n += 2;
        flow *= 2;
        dearest = 2 * price;
    }
    return c;
}

/* ---------- the example and small networks ---------- */

void testExample() {
    const FlowResult r = minCostMaxFlow(kExample, 4, 0, 3);
    assert(r.flow == 5 && r.cost == 25);
    assert((r.edgeFlows == Longs{3, 2, 1, 2, 3, 0}) && (r.potentials == Longs{0, 3, 4, 8}));
    assert(r.rounds.size() == 4);
    assert(same(r.rounds[0], {{0, 1, 2, 3}, 2, 3}) && same(r.rounds[1], {{0, 2, 3}, 1, 5}));
    assert(same(r.rounds[2], {{0, 1, 3}, 1, 6}) && same(r.rounds[3], {{0, 2, 1, 3}, 1, 8}));
    checkResult(r, kExample, 4, 0, 3);
    Longs costs;
    for (int k = 0; k <= 5; ++k) costs.push_back(minCostFlow(kExample, 4, 0, 3, k)->cost);
    assert((costs == Longs{0, 3, 6, 11, 17, 25}));
    assert(!minCostFlow(kExample, 4, 0, 3, 6));
    std::cout << "OK testExample" << std::endl;
}

void testSmallNetworks() {
    // Nothing to send: no edges, a sink out of reach, a source that is the sink.
    assert(same(minCostMaxFlow({}, 2, 0, 1), {0, 0, {}, {}, {0, 0}}));
    assert(minCostFlow({}, 2, 0, 1, 0).has_value() && !minCostFlow({}, 2, 0, 1, 1));
    assert(same(minCostMaxFlow({{0, 1, 5, 1}, {3, 2, 5, 1}}, 4, 0, 3), {0, 0, {0, 0}, {}, {0, 0, 0, 0}}));
    assert(same(minCostMaxFlow({{0, 1, 2, 3}, {1, 0, 2, -3}}, 2, 0, 0), {0, 0, {0, 0}, {}, {-3, 0}}));
    assert(same(minCostMaxFlow({}, 1, 0, 0), {0, 0, {}, {}, {0}}));
    assert(minCostFlow({}, 1, 0, 0, 0).has_value() && !minCostFlow({}, 1, 0, 0, 1));
    // A loop never carries flow, and an edge of capacity 0 does not exist, whatever its cost.
    const Edges loops = {{0, 0, 4, 2}, {0, 1, 3, 5}, {1, 1, 2, 0}, {0, 1, 0, -50}, {1, 1, 0, -1}};
    assert(same(minCostMaxFlow(loops, 2, 0, 1), {3, 15, {0, 3, 0, 0, 0}, {{{0, 1}, 3, 5}}, {0, 5}}));
    // Parallel edges fill from the cheapest, and on a tie from the first one given.
    const Edges parallel = {{0, 1, 2, 7}, {0, 1, 3, 2}, {0, 1, 1, 7}};
    assert((minCostMaxFlow(parallel, 2, 0, 1).edgeFlows == Longs{2, 3, 1}));
    assert((minCostFlow(parallel, 2, 0, 1, 4)->edgeFlows == Longs{1, 3, 0}));
    assert((minCostMaxFlow({{0, 1, 2, 7}, {1, 0, 5, -7}}, 2, 0, 1).edgeFlows == Longs{2, 0}));  // opposite edges
    std::cout << "OK testSmallNetworks" << std::endl;
}

void testInvalidInput() {
    using Bad = std::invalid_argument;
    const auto refused = [](const Edges& edges, int n, int source, int sink) {
        return throws<Bad>([&] { minCostMaxFlow(edges, n, source, sink); }) && throws<Bad>([&] { minCostFlow(edges, n, source, sink, 1); });
    };
    for (const Edge& bad : Edges{{0, 2, 1, 1}, {2, 0, 1, 1}, {-1, 0, 1, 1}, {0, -1, 1, 1}, {0, 2, 0, 1}, {0, 1, -1, 1}}) {
        assert(refused({{0, 1, 1, 1}, bad}, 2, 0, 1));
    }
    for (const auto& [source, sink] : std::vector<std::pair<int, int>>{{2, 0}, {0, 2}, {-1, 0}, {0, -1}}) {
        assert(refused({{0, 1, 1, 1}}, 2, source, sink));
    }
    assert(refused({}, 0, 0, 0) && refused({}, -1, 0, 0));
    assert(throws<Bad>([] { minCostFlow(kExample, 4, 0, 3, -1); }));
    std::cout << "OK testInvalidInput" << std::endl;
}

void testNegativeCycle() {
    const auto refused = [](const Edges& edges, int n, int source, int sink) {
        return throws<NegativeCycleError>([&] { minCostMaxFlow(edges, n, source, sink); }) &&
               throws<NegativeCycleError>([&] { minCostFlow(edges, n, source, sink, 0); });
    };
    assert(refused(kCycleEdges, 5, 0, 4));
    assert(refused({{0, 1, 1, 1}, {1, 1, 1, -1}}, 2, 0, 1));                 // a self-loop
    assert(refused({{0, 1, 1, 2}, {1, 0, 1, -3}}, 2, 0, 0));                 // also when there is nothing to send
    assert(refused({{0, 1, 2, 3}, {2, 3, 1, 1}, {3, 2, 1, -2}}, 4, 0, 1));  // also out of the source's reach
    Edges open = kCycleEdges;
    open[3].capacity = 0;  // an edge without capacity closes no cycle
    assert(minCostMaxFlow(open, 5, 0, 4).flow == 2 && minCostMaxFlow(open, 5, 0, 4).cost == 0);
    Edges zero = kCycleEdges;
    zero[3].cost = 3;  // a cycle of cost 0 is allowed
    checkResult(minCostMaxFlow(zero, 5, 0, 4), zero, 5, 0, 4);
    std::cout << "OK testNegativeCycle" << std::endl;
}

/* ---------- random networks ---------- */

void testRandomNetworks() {
    Lcg rng(20270101);
    int carried = 0, tooLarge = 0;
    for (int i = 0; i < 3000; ++i) {
        const Case c = randomNetwork(rng, i % 3);
        assert(!hasNegativeCycle(c.edges, c.n));
        const FlowResult r = minCostMaxFlow(c.edges, c.n, c.source, c.sink);
        checkResult(r, c.edges, c.n, c.source, c.sink);
        assert(cancelCycles(c.edges, c.n, c.source, c.sink, -1) == std::make_pair(r.flow, r.cost));
        const long long amount = rng.below(static_cast<int>(r.flow) + 2);
        const std::optional<FlowResult> part = minCostFlow(c.edges, c.n, c.source, c.sink, amount);
        const auto want = cancelCycles(c.edges, c.n, c.source, c.sink, amount);
        assert(part.has_value() == want.has_value() && part.has_value() == (amount <= r.flow));
        if (part) {
            checkResult(*part, c.edges, c.n, c.source, c.sink);
            assert(part->cost == want->second);
        }
        carried += r.flow > 0;
        tooLarge += !part;
    }
    assert(carried > 1500 && tooLarge > 500);
    std::cout << "OK testRandomNetworks (" << carried << " of 3000 carry flow)" << std::endl;
}

void testLargerNetwork() {
    Lcg rng(7);
    const int n = 60;
    Edges edges;
    for (int k = 0; k < 500; ++k) {
        const int u = rng.below(n), v = rng.below(n);
        edges.push_back({u, v, rng.below(10), v * 37 % 101 - u * 37 % 101 + rng.below(50)});
    }
    const FlowResult r = minCostMaxFlow(edges, n, 0, n - 1);
    assert(r.flow > 10);
    checkResult(r, edges, n, 0, n - 1);
    assert(cancelCycles(edges, n, 0, n - 1, -1) == std::make_pair(r.flow, r.cost));
    std::cout << "OK testLargerNetwork (a flow of " << r.flow << ")" << std::endl;
}

/* ---------- work ---------- */

void testWork() {
    const auto counted = [](const Edges& edges, int n, int source, int sink) {
        Counters c;
        min_cost_flow_detail::run(edges, n, source, sink, std::nullopt, &c);
        return c;
    };
    // Bellman-Ford runs only when a cost is negative, and stops after a round without a change.
    assert(counted(kExample, 4, 0, 3).relaxRounds == 0);
    assert(counted(kExample, 4, 0, 3).searches == 5);
    Edges forward;
    for (int u = 0; u < 49; ++u) forward.push_back({u, u + 1, 1, -1});
    const Edges reversed(forward.rbegin(), forward.rend());
    assert(counted(forward, 50, 0, 49).relaxRounds == 2);
    assert(counted(reversed, 50, 0, 49).relaxRounds == 50);

    // Every vertex improves all the later ones, so the heap fills with stale entries; no search may
    // read the entries of a vertex twice.
    const int k = 40;
    Edges dense;
    for (int i = 0; i < k; ++i) {
        for (int j = i + 1; j < k; ++j) dense.push_back({i, j, 1, 2 * (j - i) - 1});
    }
    const Counters c = counted(dense, k, 0, k - 1);
    assert(c.entryReads <= c.searches * 2 * static_cast<long long>(dense.size()));
    assert(c.pushes > 700);

    // The sink is the nearest vertex, and the first search stops there: it reads the 201 entries of
    // the source. Only the last one, which misses the sink, reads all it can reach.
    Edges star = {{0, 1, 1, 1}};
    for (int v = 2; v < 202; ++v) star.push_back({0, v, 1, 5});
    for (int v = 2; v < 201; ++v) star.push_back({v, v + 1, 1, 5});
    assert(counted(star, 202, 0, 1).entryReads == 201 + 799);

    // Four more edges can double the rounds.
    for (int step = 0; step < 9; ++step) {
        const Case d = doubling(step);
        const FlowResult r = minCostMaxFlow(d.edges, d.n, d.source, d.sink);
        assert(r.flow == 1LL << step && static_cast<long long>(r.rounds.size()) == r.flow);
    }
    std::cout << "OK testWork" << std::endl;
}

/* ---------- 64 bits ---------- */

void testOverflowIsReported() {
    using Over = std::overflow_error;
    // In the first potentials: -2^62 - 2^62 = -2^63 still fits, one less does not.
    const Edges low = {{0, 1, 1, -kHalf}, {1, 2, 1, -kHalf}};
    assert((min_cost_flow_detail::firstPotentials(low, 3, nullptr) == Longs{0, -kHalf, kMin}));
    assert(throws<Over>([] { minCostMaxFlow({{0, 1, 1, -kHalf}, {1, 2, 1, -kHalf - 1}}, 3, 0, 2); }));
    // In the cost of a backward entry: -(-2^63) = 2^63.
    assert(throws<Over>([] { minCostMaxFlow({{0, 1, 1, kMin}}, 2, 0, 1); }));
    // In a reduced cost: 2^62 + 0 - (-2^62) = 2^63.
    assert(throws<Over>([] { minCostMaxFlow({{0, 1, 1, kHalf}, {2, 1, 1, -kHalf}}, 3, 0, 1); }));
    // In a distance: 2^62 + 2^62 = 2^63.
    assert(throws<Over>([] { minCostMaxFlow({{0, 1, 1, kHalf}, {1, 2, 1, kHalf}}, 3, 0, 2); }));
    // In the flow: 2^62 + 2^62 = 2^63, at cost 0.
    assert(throws<Over>([] { minCostMaxFlow({{0, 1, kHalf, 0}, {0, 1, kHalf, 0}}, 2, 0, 1); }));
    assert(minCostMaxFlow({{0, 1, kHalf, 0}, {0, 1, kHalf - 2, 0}}, 2, 0, 1).flow == kMax - 1);
    // In the cost: 2 * 2^62 as one product, and 2^62 + 2^62 as the sum of two rounds.
    assert(throws<Over>([] { minCostMaxFlow({{0, 1, 2, kHalf}}, 2, 0, 1); }));
    assert(throws<Over>([] { minCostMaxFlow({{0, 1, 1, kHalf}, {0, 1, 1, kHalf}}, 2, 0, 1); }));
    assert(minCostFlow({{0, 1, 2, kHalf}}, 2, 0, 1, 1)->cost == kHalf);
    // 2^63 - 1 is the mark for "not reached", so it is no result; 2^63 - 2 is the largest. A capacity
    // may be 2^63 - 1, as long as the flow stays below it.
    assert(throws<Over>([] { minCostMaxFlow({{0, 1, 1, kMax}}, 2, 0, 1); }));
    assert(throws<Over>([] { minCostMaxFlow({{0, 1, kMax, 0}}, 2, 0, 1); }));
    assert(minCostMaxFlow({{0, 1, 1, kMax - 1}}, 2, 0, 1).cost == kMax - 1);
    assert(minCostMaxFlow({{0, 1, kMax, 1}, {1, 2, 5, 1}}, 3, 0, 2).cost == 10);
    std::cout << "OK testOverflowIsReported" << std::endl;
}

void testHugeNumbers() {
    // Small networks with every capacity times a and every cost times b: the result is the small one
    // times a and a * b. Up to the bound (F + 3) * V * C < 2^63 - 1 nothing is reported; above it the
    // result is exact or std::overflow_error, never a wrong number.
    Lcg rng(62);
    int exact = 0, reported = 0;
    for (int i = 0; i < 3000; ++i) {
        const Case c = randomNetwork(rng, i % 3);
        const FlowResult small = minCostMaxFlow(c.edges, c.n, c.source, c.sink);
        const long long a = 1LL << rng.below(45), b = 1LL << rng.below(45);
        Edges edges = c.edges;
        Wide dearest = 1;
        for (Edge& e : edges) {
            e.capacity *= a;
            e.cost *= b;
            dearest = std::max(dearest, static_cast<Wide>(e.cost < 0 ? -e.cost : e.cost));
        }
        const bool within = (static_cast<Wide>(small.flow) * a + 3) * c.n * dearest < kMax;
        try {
            const FlowResult r = minCostMaxFlow(edges, c.n, c.source, c.sink);
            assert(r.flow == static_cast<Wide>(small.flow) * a && r.cost == static_cast<Wide>(small.cost) * a * b);
            checkResult(r, edges, c.n, c.source, c.sink);
            ++exact;
        } catch (const std::overflow_error&) {
            assert(!within);
            ++reported;
        }
    }
    assert(exact > 2000 && reported > 200);
    std::cout << "OK testHugeNumbers (" << exact << " exact, " << reported << " reported)" << std::endl;
}

/* ---------- agreement with Python ---------- */

void testAgreementWithPython() {
    for (std::size_t i = 0; i < kPythonCases.size(); ++i) {
        const PythonCase& c = kPythonCases[i];
        bool agrees = false;
        try {
            const std::optional<FlowResult> r =
                c.amount == -1 ? minCostMaxFlow(c.edges, c.n, c.source, c.sink) : minCostFlow(c.edges, c.n, c.source, c.sink, c.amount);
            agrees = r ? c.outcome == kFlow && same(*r, c.result) : c.outcome == kTooLarge;
        } catch (const NegativeCycleError&) {
            agrees = c.outcome == kCycle;
        }
        if (!agrees) std::cerr << "case " << i << " differs from Python\n";
        assert(agrees);
    }
    std::cout << "OK testAgreementWithPython (" << kPythonCases.size() << " cases)" << std::endl;
}

}  // namespace

int main() {
    testExample();
    testSmallNetworks();
    testInvalidInput();
    testNegativeCycle();
    testRandomNetworks();
    testLargerNetwork();
    testWork();
    testOverflowIsReported();
    testHugeNumbers();
    testAgreementWithPython();
    std::cout << "All min-cost max-flow tests passed!" << std::endl;
    return 0;
}
