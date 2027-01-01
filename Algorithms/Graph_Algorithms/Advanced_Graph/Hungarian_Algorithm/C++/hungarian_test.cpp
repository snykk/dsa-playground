// Tests for hungarian.cpp. The pinned cases (between the PINNED markers) were computed by the Python
// implementation (hungarian.py): the total, the columns and the potentials of 42 matrices, for the
// smallest or the largest total, some at the ends of the 64-bit range. The rest: the worked example;
// other shapes; invalid input; ties; 4,500 random matrices against every possible assignment and 300
// larger ones against a DP over sets of columns, with every condition on the potentials checked; the
// certificate check on broken proofs; the counted work; one overflow test per place where a number can
// leave 64 bits; and random matrices with huge entries against the small ones they are multiples of.
#include <algorithm>
#include <cassert>
#include <cstddef>
#include <cstdint>
#include <iostream>
#include <limits>
#include <numeric>
#include <stdexcept>
#include <utility>
#include <vector>

#include "hungarian.cpp"

namespace {

using Ints = std::vector<int>;
using Longs = std::vector<long long>;
using Wide = __int128;
using hungarian_detail::Counters;

constexpr long long kMax = std::numeric_limits<long long>::max();
constexpr long long kMin = std::numeric_limits<long long>::min();
constexpr long long kHalf = 1LL << 62;

struct PythonCase {
    bool largest;
    Matrix matrix;
    Assignment result;
};

// PINNED (generated from Python)
const std::vector<PythonCase> kPythonCases = {
    {false, {{4, 2, 7, 1}, {3, 2, 1, 6}, {6, 6, 3, 5}, {5, 7, 2, 1}}, {9, {1, 0, 2, 3}, {3, 3, 5, 3}, {0, -1, -2, -2}}},
    {true, {{4, 2, 7, 1}, {3, 2, 1, 6}, {6, 6, 3, 5}, {5, 7, 2, 1}}, {26, {2, 3, 0, 1}, {7, 6, 6, 7}, {0, 0, 0, 0}}},
    {false, {{8, 3, 5, 9}, {7, 2, 6, 8}}, {7, {2, 1}, {5, 4}, {0, -2, 0, 0}}},
    {true, {{8, 3, 5, 9}, {7, 2, 6, 8}}, {16, {3, 0}, {8, 7}, {0, 0, 0, 1}}},
    {false, {{8, 7}, {3, 2}, {5, 6}, {9, 8}}, {7, {-1, 1, 0, -1}, {0, -2, 0, 0}, {5, 4}}},
    {true, {{8, 7}, {3, 2}, {5, 6}, {9, 8}}, {16, {1, -1, -1, 0}, {0, 0, 0, 1}, {8, 7}}},
    {false, {}, {0, {}, {}, {}}},
    {true, {{}, {}}, {0, {-1, -1}, {0, 0}, {}}},
    {false, {{-5}}, {-5, {0}, {-5}, {0}}},
    {false, {{4, 2, 3, 2}}, {2, {1}, {2}, {0, 0, 0, 0}}},
    {true, {{4}, {2}, {3}, {4}}, {4, {0, -1, -1, -1}, {0, 0, 0, 0}, {4}}},
    {false, {{7, 7, 7, 7}, {7, 7, 7, 7}, {7, 7, 7, 7}, {7, 7, 7, 7}}, {28, {0, 1, 2, 3}, {7, 7, 7, 7}, {0, 0, 0, 0}}},
    {true, {{7, 7}, {7, 7}, {7, 7}, {7, 7}}, {14, {0, 1, -1, -1}, {0, 0, 0, 0}, {7, 7}}},
    {false, {{0, 3, 3}, {0, 9, 9}}, {3, {1, 0}, {3, 3}, {-3, 0, 0}}},
    {false, {{0, 1, 9}, {0, 1, 1}}, {1, {0, 1}, {1, 1}, {-1, 0, 0}}},
    {true, {{9, 5}, {8, 2}}, {13, {1, 0}, {5, 4}, {4, 0}}},
    {false, {{kMin}}, {kMin, {0}, {kMin}, {0}}},
    {false, {{-9223372036854775807LL, 0}}, {-9223372036854775807LL, {0}, {-9223372036854775807LL}, {0, 0}}},
    {false, {{9223372036854775807LL, 9223372036854775807LL}, {0, 0}}, {9223372036854775807LL, {0, 1}, {9223372036854775807LL, 0}, {0, 0}}},
    {true, {{9223372036854775807LL, 0}, {-5, -9223372036854775807LL}}, {0, {0, 1}, {5, -9223372036854775807LL}, {9223372036854775802LL, 0}}},
    {false, {{-4611686018427387903LL, 0, 0}, {-4611686018427387904LL, 2305843009213693952LL, 0}, {4611686018427387904LL, 0, 0}}, {-4611686018427387904LL, {1, 0, 2}, {0, -1, 0}, {-4611686018427387903LL, 0, 0}}},
    {false, {{4611686018427387903LL, 4611686018427387903LL}, {-4611686018427387904LL, 4611686018427387903LL}}, {-1, {1, 0}, {4611686018427387903LL, -4611686018427387904LL}, {0, 0}}},
    {false, {{0, 0, 1, 1}, {1, 1, 0, 1}, {1, 1, 1, 0}, {1, 1, 0, 0}}, {1, {0, 2, 3, 1}, {0, 1, 1, 1}, {0, 0, -1, -1}}},
    {true, {{2, 3, 3, 1}, {3, 2, 2, 3}, {3, 2, 3, 3}, {2, 3, 2, 3}}, {12, {1, 0, 2, 3}, {3, 3, 3, 3}, {0, 0, 0, 0}}},
    {false, {{19, -17, 19, 48, -54, -45, 18}, {34, -52, -57, 7, -6, 35, 28}, {54, 17, 47, -14, 7, 5, -25}, {38, -55, 28, -30, -51, 10, 22}}, {-191, {4, 2, 6, 1}, {-54, -57, -25, -55}, {0, 0, 0, 0, 0, 0, 0}}},
    {true, {{0, 0, 1, 1, -1}, {-1, 0, 0, 1, -1}, {0, -1, 0, 0, 1}, {1, 0, -1, 0, -1}, {1, 0, 0, 1, 1}, {0, 0, 1, 0, -1}}, {4, {2, 1, 4, 0, 3, -1}, {0, 0, 0, 0, 0, 0}, {1, 0, 1, 1, 1}}},
    {false, {{3, 1, 1, 1, 1, 2}, {3, 1, 2, 3, 2, 2}, {2, 2, 1, 3, 2, 3}, {2, 2, 3, 2, 3, 2}, {1, 1, 3, 3, 3, 2}, {3, 1, 1, 2, 1, 1}}, {7, {4, 1, 2, 3, 0, 5}, {1, 1, 1, 2, 1, 1}, {0, 0, 0, 0, 0, 0}}},
    {true, {{9, 3, 7, 2, 3}, {6, 0, 1, 1, 7}, {8, 9, 8, 1, 5}, {0, 9, 1, 3, 3}, {2, 9, 9, 1, 9}}, {37, {0, 4, 1, 3, 2}, {4, 2, 3, 3, 4}, {5, 6, 5, 0, 5}}},
    {false, {{0, 1, 0, -1, 1}, {-1, 0, -1, 0, -1}, {0, -1, -1, -1, 0}, {1, 1, -1, 0, -1}}, {-4, {3, 0, 1, 2}, {-1, -1, -1, -1}, {0, 0, 0, 0, 0}}},
    {true, {{1, 1, 2, 2, 3, 2}, {3, 3, 2, 1, 3, 1}, {3, 2, 1, 3, 1, 1}}, {9, {4, 1, 0}, {3, 3, 3}, {0, 0, 0, 0, 0, 0}}},
    {false, {{29, -11, -30, -56, -23}, {-1, -48, 11, 9, 42}, {-6, 2, 37, -27, -27}, {40, -52, 24, 52, 28}, {19, -35, -29, -33, -4}}, {-165, {3, 0, 4, 1, 2}, {-52, -1, -27, -5, -29}, {0, -47, 0, -4, 0}}},
    {true, {{9, 0, 9, 0}, {1, 4, 4, 2}, {1, 0, 6, 9}, {7, 8, 4, 2}}, {30, {0, 2, 3, 1}, {9, 4, 9, 8}, {0, 0, 0, 0}}},
    {false, {{0, 29, 29, 33, 30, 37, 3}, {-47, -17, -23, -10, -19, 21, -2}, {19, 55, -18, 25, 6, -31, 21}, {31, -33, 26, 52, 30, -50, 58}, {-48, -33, 21, 30, -16, 46, 13}, {54, -18, 3, -12, -46, -40, 21}}, {-191, {6, 0, 2, 5, 1, 4}, {3, -32, -18, -37, -33, -46}, {-15, 0, 0, 0, 0, -13, 0}}},
    {true, {{7, 0, 1, 7, 2, 3}, {4, 1, 5, 1, 9, 9}, {0, 3, 9, 6, 4, 9}, {8, 2, 9, 1, 6, 0}, {3, 1, 4, 2, 8, 7}}, {41, {3, 5, 2, 0, 4}, {7, 8, 8, 8, 7}, {0, 0, 1, 0, 1, 1}}},
    {false, {{1, 1, 3, 3, 1}, {3, 3, 3, 3, 2}, {1, 2, 3, 1, 2}, {1, 2, 2, 1, 1}, {2, 1, 1, 1, 2}}, {6, {1, 4, 0, 3, 2}, {1, 2, 1, 1, 1}, {0, 0, 0, 0, 0}}},
    {true, {{2, 1, 2, 1, 2, 3}, {3, 1, 2, 2, 2, 2}, {3, 2, 1, 1, 2, 3}, {1, 1, 2, 2, 1, 3}, {2, 1, 3, 1, 1, 1}, {3, 2, 2, 2, 3, 1}}, {16, {5, 0, 1, 3, 2, 4}, {2, 2, 2, 2, 3, 3}, {1, 0, 0, 0, 0, 1}}},
    {false, {{1, 0, 0, 0}, {1, 1, 1, 0}, {0, 1, 1, 0}, {1, 1, 1, 1}, {0, 1, 0, 0}, {1, 1, 0, 0}}, {0, {1, 3, 0, -1, 2, -1}, {0, 0, 0, 0, 0, 0}, {0, 0, 0, 0}}},
    {true, {{6, 6, 4, 5, 9}, {8, 6, 9, 4, 6}, {8, 8, 2, 3, 3}}, {26, {4, 2, 0}, {9, 9, 8}, {0, 0, 0, 0, 0}}},
    {false, {{1, 2, 1, 1, 3, 3}, {2, 1, 3, 1, 2, 3}, {1, 2, 2, 2, 1, 1}, {3, 1, 2, 3, 2, 3}, {2, 3, 2, 1, 2, 3}, {3, 1, 1, 1, 2, 2}}, {7, {0, 3, 5, 1, 4, 2}, {1, 2, 1, 2, 2, 1}, {0, -1, 0, -1, 0, 0}}},
    {true, {{29, 48, 39, -31}, {58, 5, 21, 44}, {-10, -8, 15, 39}, {13, 0, -48, 43}}, {164, {1, 0, 2, 3}, {48, 58, 15, 19}, {0, 0, 0, 24}}},
    {false, {{0, 1, 1, -1}, {1, 0, 0, -1}, {1, 1, 1, 1}}, {0, {0, 3, 1}, {0, 0, 1}, {0, 0, 0, -1}}},
    {true, {{2, 2, 3, 1}, {3, 2, 2, 2}, {1, 2, 1, 1}, {3, 3, 1, 3}, {1, 1, 1, 3}, {3, 2, 3, 3}}, {12, {2, 0, -1, 1, 3, -1}, {0, 0, 0, 0, 0, 0}, {3, 3, 3, 3}}},
};
// END PINNED

const Matrix kExample = {{4, 2, 7, 1}, {3, 2, 1, 6}, {6, 6, 3, 5}, {5, 7, 2, 1}};

template <typename Exception, typename F>
bool throws(F f) {
    try {
        f();
    } catch (const Exception&) {
        return true;
    }
    return false;
}

bool same(const Assignment& a, const Assignment& b) { return a.total == b.total && a.columnOf == b.columnOf && a.u == b.u && a.v == b.v; }

Matrix turned(const Matrix& matrix) {
    Matrix out(matrix[0].size(), Longs(matrix.size()));
    for (std::size_t i = 0; i < matrix.size(); ++i) {
        for (std::size_t j = 0; j < matrix[i].size(); ++j) out[j][i] = matrix[i][j];
    }
    return out;
}

Assignment solveFor(const Matrix& matrix, int sign) { return sign > 0 ? minCostAssignment(matrix) : maxProfitAssignment(matrix); }

bool provesFor(const Matrix& matrix, const Assignment& a, int sign) {
    return sign > 0 ? provesMinCost(matrix, a.columnOf, a.u, a.v) : provesMaxProfit(matrix, a.columnOf, a.u, a.v);
}

// Everything that can be checked on a result without another solver. sign is -1 for the maximum.
void checkResult(const Matrix& matrix, const Assignment& a, int sign) {
    const int rows = static_cast<int>(matrix.size()), columns = rows ? static_cast<int>(matrix[0].size()) : 0;
    assert(static_cast<int>(a.columnOf.size()) == rows && static_cast<int>(a.u.size()) == rows && static_cast<int>(a.v.size()) == columns);
    std::vector<bool> used(columns, false);
    Wide total = 0, potentials = 0;
    int pairs = 0;
    for (int i = 0; i < rows; ++i) {
        potentials += a.u[i];
        if (rows > columns) assert(a.columnOf[i] == -1 ? a.u[i] == 0 : a.u[i] * sign <= 0);
        for (int j = 0; j < columns; ++j) assert((static_cast<Wide>(matrix[i][j]) - a.u[i] - a.v[j]) * sign >= 0);
        const int j = a.columnOf[i];
        if (j == -1) continue;
        assert(0 <= j && j < columns && !used[j]);
        assert(static_cast<Wide>(matrix[i][j]) == static_cast<Wide>(a.u[i]) + a.v[j]);
        used[j] = true;
        total += matrix[i][j];
        ++pairs;
    }
    for (int j = 0; j < columns; ++j) {
        potentials += a.v[j];
        if (rows < columns) assert(used[j] ? a.v[j] * sign <= 0 : a.v[j] == 0);
    }
    assert(pairs == std::min(rows, columns) && total == a.total && potentials == a.total);
    assert(provesFor(matrix, a, sign));
}

// The best total over every assignment of min(rows, columns) pairs.
long long byPermutations(const Matrix& matrix, int sign) {
    if (matrix.size() > matrix[0].size()) return byPermutations(turned(matrix), sign);
    Ints columns(matrix[0].size());
    std::iota(columns.begin(), columns.end(), 0);
    long long best = sign > 0 ? kHalf : -kHalf;
    do {
        long long total = 0;
        for (std::size_t i = 0; i < matrix.size(); ++i) total += matrix[i][columns[i]];
        best = sign > 0 ? std::min(best, total) : std::max(best, total);
    } while (std::next_permutation(columns.begin(), columns.end()));
    return best;
}

// The smallest total by a DP over the sets of columns that the first rows use.
long long bySets(const Matrix& matrix) {
    if (matrix.size() > matrix[0].size()) return bySets(turned(matrix));
    const int columns = static_cast<int>(matrix[0].size());
    Longs best(std::size_t{1} << columns, kHalf);
    best[0] = 0;
    long long answer = kHalf;
    for (std::size_t set = 0; set < best.size(); ++set) {
        const std::size_t row = static_cast<std::size_t>(__builtin_popcountll(set));
        if (row == matrix.size()) answer = std::min(answer, best[set]);
        if (row >= matrix.size()) continue;
        for (int j = 0; j < columns; ++j) {
            const std::size_t next = set | (std::size_t{1} << j);
            if (next != set) best[next] = std::min(best[next], best[set] + matrix[row][j]);
        }
    }
    return answer;
}

// A small linear congruential generator, so the random matrices are the same on every platform.
struct Lcg {
    std::uint64_t state;
    explicit Lcg(std::uint64_t seed) : state(seed) {}
    std::uint64_t next() {
        state = state * 6364136223846793005ULL + 1442695040888963407ULL;
        return state >> 33;
    }
    int below(int n) { return static_cast<int>(next() % static_cast<std::uint64_t>(n)); }
};

// Mostly few distinct values, so that several assignments and several slacks are equal.
Matrix randomMatrix(Lcg& rng, int rows, int columns) {
    const std::pair<int, int> ranges[] = {{0, 2}, {1, 3}, {-1, 3}, {0, 10}, {-60, 121}};  // the lowest value, how many
    const auto [low, count] = ranges[rng.below(5)];
    Matrix matrix(rows, Longs(columns));
    for (Longs& row : matrix) {
        for (long long& value : row) value = low + rng.below(count);
    }
    return matrix;
}

/* ---------- the example and other shapes ---------- */

void testExample() {
    const Assignment best = minCostAssignment(kExample);
    assert(same(best, {9, {1, 0, 2, 3}, {3, 3, 5, 3}, {0, -1, -2, -2}}));
    checkResult(kExample, best, 1);
    const Assignment largest = maxProfitAssignment(kExample);
    assert(same(largest, {26, {2, 3, 0, 1}, {7, 6, 6, 7}, {0, 0, 0, 0}}));
    checkResult(kExample, largest, -1);
    assert(same(maxProfitAssignment({{9, 5}, {8, 2}}), {13, {1, 0}, {5, 4}, {4, 0}}));
    std::cout << "OK testExample" << std::endl;
}

void testShapes() {
    for (int sign : {1, -1}) {
        assert(same(solveFor({}, sign), {0, {}, {}, {}}));
        assert(same(solveFor({{}, {}, {}}, sign), {0, {-1, -1, -1}, {0, 0, 0}, {}}));
        assert(provesFor({}, {0, {}, {}, {}}, sign));
        assert(provesFor({{}, {}}, {0, {-1, -1}, {0, 0}, {}}, sign));
        assert(!provesFor({{}, {}}, {0, {-1, -1}, {0, sign}, {}}, sign));
    }
    assert(same(minCostAssignment({{5}}), {5, {0}, {5}, {0}}));
    assert(same(minCostAssignment({{-5}}), {-5, {0}, {-5}, {0}}));
    assert(same(minCostAssignment({{4, 2, 3, 2}}), {2, {1}, {2}, {0, 0, 0, 0}}));
    assert(same(maxProfitAssignment({{4, 2, 3, 4}}), {4, {0}, {4}, {0, 0, 0, 0}}));
    assert(same(minCostAssignment({{4}, {2}, {3}, {2}}), {2, {-1, 0, -1, -1}, {0, 0, 0, 0}, {2}}));
    assert(same(minCostAssignment({{8, 3, 5, 9}, {7, 2, 6, 8}}), {7, {2, 1}, {5, 4}, {0, -2, 0, 0}}));
    std::cout << "OK testShapes" << std::endl;
}

void testInvalidInput() {
    using Bad = std::invalid_argument;
    for (const Matrix& ragged : std::vector<Matrix>{{{1, 2}, {3}}, {{1}, {2, 3}}, {{}, {1}}, {{1}, {}}}) {
        assert(throws<Bad>([&] { minCostAssignment(ragged); }) && throws<Bad>([&] { maxProfitAssignment(ragged); }));
        assert(throws<Bad>([&] { provesMinCost(ragged, {}, {}, {}); }) && throws<Bad>([&] { provesMaxProfit(ragged, {}, {}, {}); }));
    }
    std::cout << "OK testInvalidInput" << std::endl;
}

void testTies() {
    // Equal costs give the diagonal, in every shape.
    for (int rows = 1; rows <= 5; ++rows) {
        for (int columns = 1; columns <= 5; ++columns) {
            Ints diagonal(rows);
            for (int i = 0; i < rows; ++i) diagonal[i] = i < columns ? i : -1;
            for (int sign : {1, -1}) assert(solveFor(Matrix(rows, Longs(columns, 7)), sign).columnOf == diagonal);
        }
    }
    assert((minCostAssignment({{1, 1, 2}, {2, 1, 1}}).columnOf == Ints{0, 1}));
    assert((minCostAssignment({{0, 3, 3}, {0, 9, 9}}).columnOf == Ints{1, 0}));  // of the columns 1 and 2, the lower
    assert((minCostAssignment({{0, 1, 9}, {0, 1, 1}}).columnOf == Ints{0, 1}));  // the way changes on a strict drop only
    std::cout << "OK testTies" << std::endl;
}

/* ---------- random matrices ---------- */

void testRandomMatrices() {
    Lcg rng(20270101);
    for (int t = 0; t < 4500; ++t) {
        const int k = 1 + rng.below(5), other = k + rng.below(7 - k);
        const Matrix matrix = t % 3 == 0 ? randomMatrix(rng, k, k) : t % 3 == 1 ? randomMatrix(rng, k, other) : randomMatrix(rng, other, k);
        for (int sign : {1, -1}) {
            const Assignment a = solveFor(matrix, sign);
            checkResult(matrix, a, sign);
            assert(a.total == byPermutations(matrix, sign));
        }
    }
    for (int t = 0; t < 300; ++t) {
        const Matrix matrix = randomMatrix(rng, 5 + rng.below(8), 5 + rng.below(8));
        const Assignment a = minCostAssignment(matrix);
        checkResult(matrix, a, 1);
        assert(a.total == bySets(matrix));
    }
    std::cout << "OK testRandomMatrices" << std::endl;
}

void testProof() {
    const Ints columns = {1, 0, 2, 3};
    const Longs u = {3, 3, 5, 3}, v = {0, -1, -2, -2};
    assert(provesMinCost(kExample, columns, u, v));
    assert(provesMinCost(kExample, columns, {10, 10, 12, 10}, {-7, -8, -9, -9}));  // 7 moved from v to u
    assert(!provesMinCost(kExample, {1, 2, 0, 3}, u, v));                          // another assignment
    for (const Ints& wrong : std::vector<Ints>{{1, 1, 2, 3}, {1, 0, 2, 4}, {1, 0, 2, -2}, {1, 0, 2, -1}, {1, 0, 2}}) {
        assert(!provesMinCost(kExample, wrong, u, v));
    }
    assert(!provesMinCost(kExample, columns, {3, 3, 5}, v) && !provesMinCost(kExample, columns, u, {0, -1, -2, -2, 0}));
    assert(!provesMinCost(kExample, columns, {3, 3, 5, 4}, v) && !provesMinCost(kExample, columns, {3, 3, 5, 2}, v));
    // The longer side: no potential above 0, and exactly 0 without a partner.
    assert(!provesMinCost({{8, 3}}, {0}, {3}, {5, 0}) && !provesMinCost({{8, 3}}, {0}, {8}, {0, -5}));
    assert(provesMinCost({{8, 3}}, {1}, {3}, {0, 0}));
    assert(!provesMinCost({{8}, {3}}, {0, -1}, {5, 0}, {3}) && !provesMinCost({{8}, {3}}, {0, -1}, {0, -5}, {8}));
    assert(provesMaxProfit({{8}, {3}}, {0, -1}, {0, 0}, {8}) && !provesMaxProfit({{8}, {3}}, {-1, 0}, {5, 0}, {3}));
    assert(!provesMinCost({{1}, {1}}, {0, 0}, {0, 0}, {1}) && provesMinCost({{1}, {1}}, {-1, 0}, {0, 0}, {1}));  // a column twice
    // Sums that leave 64 bits are compared, not wrapped: 2^63 is above -2^63, and -2^64 below 0.
    assert(!provesMinCost({{kMin}}, {0}, {kHalf}, {kHalf}) && !provesMinCost({{0}}, {0}, {kMin}, {kMin}));
    assert(!provesMaxProfit({{0}}, {0}, {kMin}, {kMin}) && !provesMaxProfit({{kMin}}, {0}, {kHalf}, {kHalf}));
    std::cout << "OK testProof" << std::endl;
}

/* ---------- work ---------- */

long long cellReads(const Matrix& matrix) {
    Counters c;
    hungarian_detail::solve(matrix, &c);
    return c.cellReads;
}

void testWork() {
    // Equal costs are a worst case: every new row meets all the taken columns first. The cells read
    // are then a sum of squares, 1 + 4 + ... + n^2, and no matrix reads more.
    for (long long n : {1, 2, 5, 10, 20, 40, 80}) {
        assert(cellReads(Matrix(n, Longs(n, 1))) == n * (n + 1) * (2 * n + 1) / 6);
    }
    assert(cellReads(Matrix(4, Longs(9, 1))) == 4 * 9 + 3 * 8 + 2 * 7 + 1 * 6);
    assert(cellReads(Matrix(9, Longs(4, 1))) == 4 * 9 + 3 * 8 + 2 * 7 + 1 * 6);
    Lcg rng(9);
    for (int t = 0; t < 600; ++t) {
        const long long rows = 1 + rng.below(9), columns = 1 + rng.below(9);
        long long most = 0;
        for (long long k = 0; k < std::min(rows, columns); ++k) most += (rows - k) * (columns - k);
        assert(cellReads(randomMatrix(rng, static_cast<int>(rows), static_cast<int>(columns))) <= most);
    }
    std::cout << "OK testWork" << std::endl;
}

/* ---------- 64 bits ---------- */

void testOverflowIsReported() {
    using Over = std::overflow_error;
    // In a slack that loses delta: 0 - (-2^63) = 2^63, and one less still fits.
    assert(throws<Over>([] { minCostAssignment({{kMin, 0}}); }));
    assert(minCostAssignment({{kMin + 1, 0}}).total == kMin + 1);
    assert(minCostAssignment({{kMin}}).total == kMin && minCostAssignment({{kMax, kMax}}).total == kMax);
    // In a reduced cost: column 0 has fallen to -3 * 2^61, and the last row costs 2^63 - 1 there.
    const auto steep = [](long long last) { return Matrix{{-kHalf + 1, 0, 0}, {-kHalf, kHalf / 2, 0}, {last, 0, 0}}; };
    assert(throws<Over>([&] { minCostAssignment(steep(kMax)); }));
    assert(minCostAssignment(steep(kHalf)).total == -kHalf);
    // In the total: (-2^63 + 1) - 2^62.
    assert(throws<Over>([] { minCostAssignment({{0, -kMax}, {-kHalf, 0}}); }));
    assert(throws<Over>([] { maxProfitAssignment({{0, kMax}, {kHalf, 0}}); }));
    // In the negated matrix for the maximum: -(-2^63) = 2^63.
    assert(throws<Over>([] { maxProfitAssignment({{kMin}}); }));
    assert(maxProfitAssignment({{kMin + 1}}).total == kMin + 1);
    std::cout << "OK testOverflowIsReported" << std::endl;
}

void testHugeNumbers() {
    // Small matrices with every entry times a factor: the result is the small one times the factor.
    // While 4C and k * C are below 2^63 nothing is reported; above it the result is exact or
    // std::overflow_error, never a wrong number.
    Lcg rng(62);
    int exact = 0, reported = 0;
    for (int t = 0; t < 4000; ++t) {
        const int rows = 1 + rng.below(6), columns = 1 + rng.below(6), sign = rng.below(2) ? 1 : -1;
        const Matrix matrix = randomMatrix(rng, rows, columns);
        long long largest = 1;
        for (const Longs& row : matrix) {
            for (long long value : row) largest = std::max(largest, std::abs(value));
        }
        const long long factor = kMax / (1 + rng.below(8)) / largest;
        Matrix huge = matrix;
        for (Longs& row : huge) {
            for (long long& value : row) value *= factor;
        }
        const Assignment a = solveFor(matrix, sign);
        const bool within = static_cast<Wide>(largest) * factor * std::max(4, std::min(rows, columns)) <= kMax;
        try {
            const Assignment b = solveFor(huge, sign);
            assert(b.columnOf == a.columnOf && static_cast<Wide>(b.total) == static_cast<Wide>(a.total) * factor);
            for (int i = 0; i < rows; ++i) assert(static_cast<Wide>(b.u[i]) == static_cast<Wide>(a.u[i]) * factor);
            for (int j = 0; j < columns; ++j) assert(static_cast<Wide>(b.v[j]) == static_cast<Wide>(a.v[j]) * factor);
            assert(provesFor(huge, b, sign));
            ++exact;
        } catch (const std::overflow_error&) {
            assert(!within);
            ++reported;
        }
    }
    assert(exact > 1500 && reported > 300);
    std::cout << "OK testHugeNumbers (" << exact << " exact, " << reported << " reported)" << std::endl;
}

/* ---------- agreement with Python ---------- */

void testAgreementWithPython() {
    for (std::size_t i = 0; i < kPythonCases.size(); ++i) {
        const PythonCase& c = kPythonCases[i];
        const bool agrees = same(solveFor(c.matrix, c.largest ? -1 : 1), c.result);
        if (!agrees) std::cerr << "case " << i << " differs from Python\n";
        assert(agrees);
    }
    std::cout << "OK testAgreementWithPython (" << kPythonCases.size() << " cases)" << std::endl;
}

}  // namespace

int main() {
    testExample();
    testShapes();
    testInvalidInput();
    testTies();
    testRandomMatrices();
    testProof();
    testWork();
    testOverflowIsReported();
    testHugeNumbers();
    testAgreementWithPython();
    std::cout << "All Hungarian algorithm tests passed!" << std::endl;
    return 0;
}
