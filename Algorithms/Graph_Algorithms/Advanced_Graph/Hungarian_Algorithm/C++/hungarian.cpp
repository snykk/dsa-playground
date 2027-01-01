/**
 * Hungarian Algorithm
 *
 * The assignment problem: a matrix holds the cost of every pair of a row and a column. Give each row
 * a column of its own so that the total cost is as low as possible. O(n^3) for an n x n matrix,
 * O(k^2 l) with k the shorter and l the longer side of any other.
 *
 * Every row i has a potential u[i] and every column j a potential v[j], with
 * u[i] + v[j] <= cost[i][j] for every cell. The reduced cost of a cell is cost[i][j] - u[i] - v[j].
 * Subtracting a number from a whole row or column changes every assignment by the same amount, so an
 * assignment that uses only cells of reduced cost 0 cannot be beaten.
 *
 * The rows enter one at a time. From the new row grows a tree of zero cells: a column in the tree is
 * taken, so the row that has it joins too, and may move to another column. slack[j] is the smallest
 * reduced cost between a row of the tree and column j. When no zero cell leads on, the smallest slack
 * delta is added to u on the rows of the tree and subtracted from v on its columns, and one more column
 * is reached. At a free column the rows along the way to it move over by one column each.
 *
 * The results are those of the Python and Go versions: the rows enter in the order 0, 1, 2, ..., of
 * several columns with the smallest slack the lowest is taken, and the way to a column changes only
 * when its slack strictly drops. With more rows than columns the two are exchanged, and every column
 * gets a row.
 *
 * 64 bits: every sum and difference is checked, and one that does not fit throws std::overflow_error
 * instead of wrapping. With C the largest |entry| and k pairs, the potentials on the shorter side stay
 * within [-C, C], those on the longer side within [-2C, 2C], and nothing can throw while 4C and k * C
 * are below 2^63.
 */
#include <algorithm>
#include <iostream>
#include <stdexcept>
#include <string>
#include <utility>
#include <vector>

using Matrix = std::vector<std::vector<long long>>;

struct Assignment {
    long long total = 0;
    std::vector<int> columnOf;  // columnOf[i]: the column of row i, or -1 when the row has none
    std::vector<long long> u;   // the potentials of the rows
    std::vector<long long> v;   // the potentials of the columns; all of u and v add up to total
};

namespace hungarian_detail {

constexpr int kNone = -1;

// The work of one call, for the tests.
struct Counters {
    long long rowReads = 0;   // rows that joined a tree
    long long cellReads = 0;  // cells read for them: one per column outside the tree
};

inline long long checkedAdd(long long a, long long b) {
    long long sum;
    if (__builtin_add_overflow(a, b, &sum)) {
        throw std::overflow_error(std::to_string(a) + " + " + std::to_string(b) + " does not fit in 64 bits");
    }
    return sum;
}

inline long long checkedSubtract(long long a, long long b) {
    long long difference;
    if (__builtin_sub_overflow(a, b, &difference)) {
        throw std::overflow_error(std::to_string(a) + " - " + std::to_string(b) + " does not fit in 64 bits");
    }
    return difference;
}

inline void checkMatrix(const Matrix& matrix) {
    for (std::size_t i = 0; i < matrix.size(); ++i) {
        if (matrix[i].size() == matrix[0].size()) continue;
        throw std::invalid_argument("row " + std::to_string(i) + " has " + std::to_string(matrix[i].size()) + " entries, but row 0 has " +
                                    std::to_string(matrix[0].size()));
    }
}

// The state while one new row looks for a column.
struct Tree {
    std::vector<long long> slack;  // the smallest reduced cost between a row of the tree and the column
    std::vector<int> parent;       // the column before it on the way, kNone for the new row itself
    std::vector<char> inTree;
    bool started = false;  // the first row sets every slack

    explicit Tree(std::size_t columns) : slack(columns, 0), parent(columns, kNone), inTree(columns, 0) {}

    // A row joined, over column (kNone for the new row): lower the slacks to its reduced costs.
    void lowerSlacks(const std::vector<long long>& costs, long long uRow, const std::vector<long long>& v, int column, Counters* counters) {
        if (counters) counters->rowReads++;
        for (std::size_t j = 0; j < slack.size(); ++j) {
            if (inTree[j]) continue;
            if (counters) counters->cellReads++;
            const long long reduced = checkedSubtract(checkedSubtract(costs[j], uRow), v[j]);
            if (!started || reduced < slack[j]) {
                slack[j] = reduced;
                parent[j] = column;
            }
        }
        started = true;
    }

    // The column outside the tree with the smallest slack, the lowest one on a tie.
    int nearestColumn() const {
        int best = kNone;
        for (int j = 0; j < static_cast<int>(slack.size()); ++j) {
            if (!inTree[j] && (best == kNone || slack[j] < slack[best])) best = j;
        }
        return best;
    }
};

// Gives newRow a column, moving earlier rows where that is cheaper.
inline void insertRow(const Matrix& cost, std::vector<long long>& u, std::vector<long long>& v, std::vector<int>& rowOf, int newRow,
                      Counters* counters) {
    Tree tree(v.size());
    int row = newRow, column = kNone;
    for (;;) {
        tree.lowerSlacks(cost[row], u[row], v, column, counters);
        column = tree.nearestColumn();
        // A cell between a row and a column of the tree keeps its reduced cost; one between a row of
        // the tree and another column loses delta.
        const long long delta = tree.slack[column];
        u[newRow] = checkedAdd(u[newRow], delta);
        for (std::size_t j = 0; j < v.size(); ++j) {
            if (tree.inTree[j]) {
                u[rowOf[j]] = checkedAdd(u[rowOf[j]], delta);
                v[j] = checkedSubtract(v[j], delta);
            } else {
                tree.slack[j] = checkedSubtract(tree.slack[j], delta);
            }
        }
        if (rowOf[column] == kNone) break;
        tree.inTree[column] = 1;  // taken: the row that has it joins the tree
        row = rowOf[column];
    }
    // Along the way back from the free column, each column takes the row of the column before it.
    while (column != kNone) {
        const int before = tree.parent[column];
        rowOf[column] = before == kNone ? newRow : rowOf[before];
        column = before;
    }
}

// columnOf, u and v of a cheapest assignment of a checked matrix; the total is left at 0.
inline Assignment solve(const Matrix& cost, Counters* counters = nullptr) {
    const std::size_t rows = cost.size(), columns = rows ? cost[0].size() : 0;
    Assignment result;
    result.columnOf.assign(rows, kNone);
    result.u.assign(rows, 0);
    result.v.assign(columns, 0);
    if (columns == 0) return result;
    std::vector<int> rowOf(columns, kNone);
    if (rows > columns) {
        // The same problem with rows and columns exchanged: every column gets a row.
        Matrix turned(columns, std::vector<long long>(rows));
        for (std::size_t i = 0; i < rows; ++i) {
            for (std::size_t j = 0; j < columns; ++j) turned[j][i] = cost[i][j];
        }
        Assignment other = solve(turned, counters);
        rowOf = std::move(other.columnOf);
        result.u = std::move(other.v);
        result.v = std::move(other.u);
    } else {
        for (std::size_t i = 0; i < rows; ++i) insertRow(cost, result.u, result.v, rowOf, static_cast<int>(i), counters);
    }
    for (std::size_t j = 0; j < columns; ++j) {
        if (rowOf[j] != kNone) result.columnOf[rowOf[j]] = static_cast<int>(j);
    }
    return result;
}

inline long long totalOf(const Matrix& matrix, const std::vector<int>& columnOf) {
    long long total = 0;
    for (std::size_t i = 0; i < matrix.size(); ++i) {
        if (columnOf[i] != kNone) total = checkedAdd(total, matrix[i][columnOf[i]]);
    }
    return total;
}

// sign is 1 for the smallest and -1 for the largest total. The sums are taken in 128 bits, so any
// potentials can be checked.
inline bool proves(const Matrix& matrix, const std::vector<int>& columnOf, const std::vector<long long>& u, const std::vector<long long>& v,
                   int sign) {
    checkMatrix(matrix);
    const std::size_t rows = matrix.size(), columns = rows ? matrix[0].size() : 0;
    if (columnOf.size() != rows || u.size() != rows || v.size() != columns) return false;
    std::vector<int> rowOf(columns, kNone);
    std::size_t pairs = 0;
    for (std::size_t i = 0; i < rows; ++i) {
        const int j = columnOf[i];
        if (j == kNone) continue;
        // No such column, or one column for two rows.
        if (j < 0 || static_cast<std::size_t>(j) >= columns || rowOf[j] != kNone) return false;
        rowOf[j] = static_cast<int>(i);
        ++pairs;
    }
    if (pairs != std::min(rows, columns)) return false;  // a row and a column that could still be paired
    for (std::size_t i = 0; i < rows; ++i) {
        for (std::size_t j = 0; j < columns; ++j) {
            const __int128 reduced = (static_cast<__int128>(matrix[i][j]) - u[i] - v[j]) * sign;
            if (reduced < 0 || (reduced != 0 && columnOf[i] == static_cast<int>(j))) return false;
        }
    }
    if (rows == columns) return true;
    // Nobody on the longer side may be worth leaving out.
    const std::vector<long long>& potentials = rows < columns ? v : u;
    const std::vector<int>& partners = rows < columns ? rowOf : columnOf;
    for (std::size_t k = 0; k < potentials.size(); ++k) {
        if (partners[k] == kNone ? potentials[k] != 0 : (sign > 0 ? potentials[k] > 0 : potentials[k] < 0)) return false;
    }
    return true;
}

}  // namespace hungarian_detail

// The assignment with the smallest total: min(rows, columns) pairs, no row and no column twice. The
// potentials prove it: u[i] + v[j] is at most cost[i][j] on every cell and equal on the chosen ones, and
// on the longer side of the matrix no potential is above 0, and one without a partner is exactly 0.
// A matrix without rows or without columns has the total 0, and every row it has gets -1. Throws
// std::invalid_argument when the rows are not equally long, and std::overflow_error.
Assignment minCostAssignment(const Matrix& cost) {
    hungarian_detail::checkMatrix(cost);
    Assignment result = hungarian_detail::solve(cost);
    result.total = hungarian_detail::totalOf(cost, result.columnOf);
    return result;
}

// The assignment with the largest total: the minimum for the negated matrix, with the potentials
// negated again. So u[i] + v[j] is at least profit[i][j] on every cell, and on the longer side no
// potential is below 0. Throws as minCostAssignment does; -2^63 has no negative and is an overflow.
Assignment maxProfitAssignment(const Matrix& profit) {
    hungarian_detail::checkMatrix(profit);
    Matrix cost = profit;
    for (std::vector<long long>& row : cost) {
        for (long long& value : row) value = hungarian_detail::checkedSubtract(0, value);
    }
    Assignment result = hungarian_detail::solve(cost);
    for (long long& x : result.u) x = hungarian_detail::checkedSubtract(0, x);
    for (long long& x : result.v) x = hungarian_detail::checkedSubtract(0, x);
    result.total = hungarian_detail::totalOf(profit, result.columnOf);
    return result;
}

// Whether u and v prove that columnOf is a cheapest assignment: a certificate check in
// O(rows * columns). It holds when columnOf pairs min(rows, columns) rows with different columns and
// has -1 for the others, and u and v are as minCostAssignment describes them. false means that these
// potentials are no proof; the assignment may still be a cheapest one. Throws std::invalid_argument
// when the rows are not equally long.
bool provesMinCost(const Matrix& cost, const std::vector<int>& columnOf, const std::vector<long long>& u, const std::vector<long long>& v) {
    return hungarian_detail::proves(cost, columnOf, u, v, 1);
}

// The same for the largest total, with every inequality the other way round.
bool provesMaxProfit(const Matrix& profit, const std::vector<int>& columnOf, const std::vector<long long>& u, const std::vector<long long>& v) {
    return hungarian_detail::proves(profit, columnOf, u, v, -1);
}

#ifndef IS_TEST_BUILD
namespace {

template <typename T>
std::string text(const std::vector<T>& values) {
    std::string out = "[";
    for (const T& x : values) out += (out.size() > 1 ? ", " : "") + std::to_string(x);
    return out + "]";
}

void show(const std::string& name, const Assignment& a) {
    std::cout << name << ": total " << a.total << ", columns " << text(a.columnOf) << ", u " << text(a.u) << ", v " << text(a.v) << "\n";
}

}  // namespace

int main() {
    // Hours that each of four workers (rows) needs for each of four jobs (columns).
    const Matrix hours = {{4, 2, 7, 1}, {3, 2, 1, 6}, {6, 6, 3, 5}, {5, 7, 2, 1}};
    const Assignment best = minCostAssignment(hours);
    show("smallest", best);
    std::cout << "proved: " << (provesMinCost(hours, best.columnOf, best.u, best.v) ? "yes" : "no") << "\n";
    show("largest", maxProfitAssignment(hours));
    // Two rows, four columns: two columns stay free, with the potential 0.
    show("wide", minCostAssignment({{8, 3, 5, 9}, {7, 2, 6, 8}}));
    // Three rows, one column: two rows stay without one.
    show("tall", minCostAssignment({{4}, {2}, {3}}));
    return 0;
}
#endif
