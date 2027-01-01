# Hungarian Algorithm -- C++ Implementation

The assignment with the smallest or the largest total, with the potentials that prove it, in checked 64-bit numbers. For the idea, the trace and the complexity, see the topic README: [../README.md](../README.md).

## Files

| File | Purpose |
|------|---------|
| `hungarian.cpp` | `minCostAssignment`, `maxProfitAssignment`, `provesMinCost`, `provesMaxProfit`, their types and a demo `main` (compiled out when `IS_TEST_BUILD` is defined) |
| `hungarian_test.cpp` | 10 assert-based test functions: the worked example, shapes, invalid input, ties, 4,500 random matrices against every assignment and 300 larger ones against a table over all sets of columns, the proof, the counted work, overflow, 4,000 matrices with huge numbers against 128-bit sums, and 42 matrices pinned to the Python outputs; it `#include`s `hungarian.cpp` |

## API

- `using Matrix = std::vector<std::vector<long long>>`: equally long rows.
- `struct Assignment { long long total; std::vector<int> columnOf; std::vector<long long> u, v; }`: `columnOf[i]` is the column of row i, or -1 when it has none; `u` and `v` are the potentials of the rows and the columns, and add up to `total`.
- `Assignment minCostAssignment(const Matrix& cost)`: the assignment with the smallest total.
- `Assignment maxProfitAssignment(const Matrix& profit)`: the one with the largest total.
- `bool provesMinCost(const Matrix& cost, const std::vector<int>& columnOf, const std::vector<long long>& u, const std::vector<long long>& v)`: whether the potentials prove that `columnOf` is a cheapest assignment.
- `bool provesMaxProfit(...)`: the same for the largest total.

| Input | Throws |
|-------|--------|
| rows of different lengths | `std::invalid_argument` |
| a sum or a difference that does not fit in 64 bits, or an entry of -2^63 for the largest total | `std::overflow_error` |

```cpp
Matrix hours = {{4, 2, 7, 1}, {3, 2, 1, 6}, {6, 6, 3, 5}, {5, 7, 2, 1}};
Assignment best = minCostAssignment(hours);                              // total 9, columnOf 1, 0, 2, 3
bool proved = provesMinCost(hours, best.columnOf, best.u, best.v);       // true: u is 3, 3, 5, 3 and v 0, -1, -2, -2
long long most = maxProfitAssignment(hours).total;                       // 26
std::vector<int> tall = minCostAssignment({{4}, {2}, {3}}).columnOf;     // -1, 0, -1
```

## C++-Specific Notes

- **Checked numbers.** `checkedAdd` and `checkedSubtract` use the overflow built-ins of GCC and Clang. Nothing throws while 4C and k C are below 2^63, with C the largest absolute entry and k the shorter side.
- **The proof check never throws for its numbers.** `proves` compares in `__int128`, so any `u` and `v` can be tested, also ones that no solver made.
- **-1 is not an index.** In a tall matrix `matrix[i][columnOf[i]]` is undefined behaviour for a row without a column.
- **Helpers** live in `namespace hungarian_detail`. Its `solve` takes an optional `Counters*` that the tests use to count the rows and cells read.

## How to Run

```bash
cd "Algorithms/Graph_Algorithms/Advanced_Graph/Hungarian_Algorithm/C++"
# tests
g++ -std=c++17 -O2 -Wall -DIS_TEST_BUILD hungarian_test.cpp -o hungarian_test
./hungarian_test

# demo
g++ -std=c++17 -O2 -Wall hungarian.cpp -o hungarian_demo
./hungarian_demo
```

## Key Takeaways

1. A reduced cost is a difference of three numbers, so entries beyond 2^61 can leave 64 bits although the total fits.
2. The maximum is the minimum of the negated matrix; the smallest 64-bit number has no negative, and that is reported.
3. Build only the test file; it already includes the implementation.
