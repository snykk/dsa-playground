# Hungarian Algorithm

The Hungarian algorithm solves the **assignment problem**: a matrix holds the cost of every pair of a row and a column, and every row gets a column of its own so that the total is as small as possible. It inserts one row at a time and keeps a number, a **potential**, on every row and column. They guide the search, and at the end they prove the answer. An n x n matrix takes **O(n^3)** time, where trying every assignment takes n! of them.

## Intuition

**Subtracting a constant is allowed.** Take 3 off every cell of one row. Every assignment uses exactly one cell of that row, so each of them gets cheaper by exactly 3, and the best one stays the best. The same holds for a column of a square matrix. So give every row i a number `u[i]` and every column j a number `v[j]`, and look at the **reduced cost**

```text
c' = c - u - v
```

**Zeros are what matters.** If no reduced cost is negative, no assignment can have a reduced total below 0. So an assignment that uses only cells with reduced cost 0 is a cheapest one, and its real total is the sum of all potentials. The task becomes: choose potentials that leave enough zeros to give every row its own.

**One row at a time.** The first i rows have columns already, on zero cells. Row i comes in and looks for a zero in a column that nobody has. If all its zeros are taken, the rows that have those columns are asked whether they can move, along zeros of their own. Rows and columns reached this way form a **tree** that grows from row i. When it reaches a free column, the rows on the way back move over by one column each. This is the augmenting path of [bipartite matching](../Bipartite_Matching/), on the zero cells.

**When there is no zero to follow, make one.** Let `delta` be the smallest reduced cost between a row of the tree and a column outside. Add it to `u` on the rows of the tree and subtract it from `v` on its columns:

| Cell | Its reduced cost |
|------|------------------|
| row in the tree, column in the tree | stays: the two changes cancel, so the zeros of the tree are kept |
| row in the tree, column outside | falls by delta, which is small enough that none drops below 0, and at least one becomes 0 |
| row outside, column in the tree | grows by delta |
| row outside, column outside | stays |

So every delta brings one more column into reach, and after at most i + 1 of them a free one.

The potentials are those of [Johnson's algorithm](../../Shortest_Path/Johnsons_Algorithm/) and [min-cost max-flow](../Network_Flow/Min_Cost_Max_Flow/) again: the assignment problem is a flow problem in which every row sends one unit to a column. Inserting a row is one Dijkstra from that row by the reduced costs, without a heap.

## Visual

The worked example: the hours that four workers (rows) need for four jobs (columns). To the right, what is left after the last potentials are subtracted, with the chosen cells in brackets.

```text
           cost                  u \ v    0   -1   -2   -2

      4   2   7   1                3      1   [0]   6    0
      3   2   1   6                3     [0]   0    0    5
      6   6   3   5                5      1    2   [0]   2
      5   7   2   1                3      2    5    1   [0]
```

Nothing is below 0, and every row has a zero in a column of its own. The total is 2 + 3 + 3 + 1 = 9, and so is the sum of the potentials: 14 - 5.

**Greedy fails here.** If each row in turn takes its cheapest free column, the first two pay 1 each, and the other two get what is left: 1 + 1 + 6 + 7 = 15. Taking the cheapest cell of the whole matrix again and again gives 13.

## How It Works

The input is a rectangular matrix of integers, and negative ones are allowed. `row_of[j]` is the row that has column j, and all potentials start at 0.

1. **Turn a tall matrix.** With more rows than columns, rows and columns are exchanged for the run, and back at the end.
2. **Insert the rows in order.** The tree starts with the new row alone. `slack[j]` is the smallest reduced cost between a row of the tree and column j, and `parent[j]` is the column through which that row joined.
3. **Read the row that joined last.** Lower the slack of every column outside the tree to this row's reduced cost, where that is smaller.
4. **Take the column with the smallest slack.** That slack is delta. Change the potentials of the tree, and subtract delta from every slack outside, because the rows of the tree moved closer to those columns.
5. **Is the column free?** If a row has it, both join the tree, and step 3 reads that row. If not, the search is over.
6. **Move the rows.** From the free column back along `parent`, each column takes the row of the column before it, and the first one takes the new row.

**More columns than rows.** Some columns stay free. A column keeps the potential 0 until it first joins a tree, and a column in a tree is taken and stays taken. So every free column has the potential 0 at the end, and the others 0 or less.

**More rows than columns.** Every column gets a row, and the rows that are left over get -1. Here it is the rows whose potentials are never above 0.

**The largest total.** `max_profit_assignment` changes the sign of every entry, solves the minimum, and changes the signs of the potentials back. So there `u[i] + v[j]` is at least the entry, equal on the chosen cells, and no potential on the longer side is below 0.

**The potentials are a proof.** `proves_min_cost` checks it in one pass over the matrix, without trusting the solver:

- `column_of` gives min(rows, columns) rows a column of their own, and the others -1;
- `u[i] + v[j] <= cost[i][j]` for every cell, with equality on the chosen ones;
- on the longer side no potential is above 0, and one without a partner is exactly 0. A square matrix does not need this condition.

Why that is enough: any assignment pays at least `u[i] + v[j]` for each of its pairs. On the shorter side it uses every potential. On the longer side it leaves some out, and that cannot make the sum smaller, because none of them is above 0. So no assignment costs less than the sum of all potentials, and this one costs exactly that. `proves_max_profit` is the same with every inequality the other way round.

**Which assignment.** Several can have the same total. The rows enter in the order 0, 1, 2, ..., of several columns with the smallest slack the lowest is taken, and `parent` changes only when a slack strictly drops. (For a tall matrix, read "rows" for "columns" and the other way round.) The three languages follow these rules and return the same assignment and the same potentials. If all costs are equal, row i gets column i.

**Edge cases.** An empty matrix, or one without columns, has the total 0; every row it has gets -1. Rows of different lengths are an error.

**64 bits.** Python's integers do not overflow. C++ and Go check every sum and difference, and report one that does not fit instead of wrapping. With C the largest absolute entry and k the shorter side, that cannot happen while 4C and k C are below 2^63: the potentials on the shorter side stay within C of 0, and those on the longer side within 2C. For the largest total an entry of -2^63 is an overflow too, because its negative does not exist.

## Step-by-Step Trace

The example, as `python3 hungarian.py` runs it. Each line is one turn of steps 3 to 5; the slacks are those after the row was read, and a dash marks a column in the tree.

| New row | Row read | Slack | Column, delta | u after | v after | The column is |
|---------|----------|-------|---------------|---------|---------|---------------|
| 0 | 0 | 4, 2, 7, 1 | 3, delta 1 | 1, 0, 0, 0 | 0, 0, 0, 0 | free |
| 1 | 1 | 3, 2, 1, 6 | 2, delta 1 | 1, 1, 0, 0 | 0, 0, 0, 0 | free |
| 2 | 2 | 6, 6, 3, 5 | 2, delta 3 | 1, 1, 3, 0 | 0, 0, 0, 0 | taken by row 1 |
| | 1 | 2, 1, -, 2 | 1, delta 1 | 1, 2, 4, 0 | 0, 0, -1, 0 | free |
| 3 | 3 | 5, 7, 3, 1 | 3, delta 1 | 1, 2, 4, 1 | 0, 0, -1, 0 | taken by row 0 |
| | 0 | 3, 1, 2, - | 1, delta 1 | 2, 2, 4, 2 | 0, 0, -1, -1 | taken by row 1 |
| | 1 | 1, -, 0, - | 2, delta 0 | 2, 2, 4, 2 | 0, 0, -1, -1 | taken by row 2 |
| | 2 | 1, -, -, - | 0, delta 1 | 3, 3, 5, 3 | 0, -1, -2, -2 | free |

What moves at the end of each new row, and the total so far:

| New row | Moves | Columns of the rows | Total | Sum of its deltas |
|---------|-------|---------------------|-------|-------------------|
| 0 | row 0 takes 3 | 3 | 1 | 1 |
| 1 | row 1 takes 2 | 3, 2 | 2 | 1 |
| 2 | row 1 from 2 to 1, row 2 takes 2 | 3, 1, 2 | 6 | 4 |
| 3 | row 1 from 1 to 0, row 0 from 3 to 1, row 3 takes 3 | 1, 0, 2, 3 | 9 | 3 |

The deltas of a row add up to what its arrival adds to the total. Row 2 is in the tree of row 3 but does not move: it is not on the way back.

## Complexity

With k the shorter and l the longer side of the matrix:

| Quantity | Cost | Why |
|----------|------|-----|
| One turn | O(l) | read one row, find the smallest slack, change the potentials |
| One new row | O(k l) | at most one turn for each row inserted so far, itself included |
| Total time | O(k^2 l), O(n^3) for a square | k new rows |
| Space | O(k + l) besides the matrix | `u`, `v`, `row_of`, `slack`, `parent` and the marks of the tree; the code also works on a checked copy |
| Checking the proof | O(k l) | one pass over the cells |

**The most cells it can read** for a square matrix is 1 + 4 + 9 + ... + n^2 = n(n + 1)(2n + 1) / 6, about a third of n^3. A matrix of equal costs needs all of them: each new row walks through every earlier one. Random costs need far fewer. Counted in Python on seeded n x n matrices with entries from 1 to 1,000, beside the residual entries that this repository's min-cost max-flow reads for the same matrix:

| n | Assignments to try | Most cells | Cells read | Min-cost flow |
|---|--------------------|------------|------------|---------------|
| 25 | 1.6 * 10^25 | 5,525 | 2,004 | 17,732 |
| 50 | 3.0 * 10^64 | 42,925 | 6,425 | 111,435 |
| 100 | 9.3 * 10^157 | 338,350 | 63,281 | 994,951 |
| 200 | 7.9 * 10^374 | 2,686,700 | 272,730 | 7,551,369 |

Both methods found the same totals.

## When to Use

Use it when:

- every row gets one column and every pair has a price: workers and jobs, machines and tasks, taxis and passengers;
- the matrix is dense, so most pairs are possible, with up to about a thousand rows in C++ or Go;
- you want the largest total instead: scores, profits, matching letters;
- someone else must be able to check that the answer is the best one.

Do not use it when:

- every pair is either allowed or not: [bipartite matching](../Bipartite_Matching/) is simpler and faster;
- one side can take several of the other, or only few pairs exist: [min-cost max-flow](../Network_Flow/Min_Cost_Max_Flow/) says that directly. A column with room for 2 can also be written as two equal columns;
- the largest single cost counts and not the sum: search for the smallest limit under which a bipartite matching pairs everybody;
- the two sides are the same group, as for pairs of room mates: that is matching in a general graph, which is not in this repository.

**Forbidden pairs.** Give them a cost so high that one of them is worse than any assignment without them: k * (largest - smallest allowed cost) + largest allowed cost + 1 is enough, with k the number of pairs. Then check whether one was chosen. If so, no assignment without them exists.

## Hungarian vs. Alternatives

| Approach | Time for n x n | Notes |
|----------|----------------|-------|
| Every assignment | O(n! n) | the tests use it while the shorter side is at most 5; 8 rows have 40,320 assignments, 12 have 479,001,600 |
| Greedy, row by row | O(n^2) | not the best: 15 instead of 9 in the example |
| [Bitmask DP](../../../Dynamic_Programming/Advanced_DP/Bitmask_DP/) over the sets of used columns | O(n 2^n) | short code up to about 20 columns; also works when the price of a pair depends on the set so far |
| [Min-cost max-flow](../Network_Flow/Min_Cost_Max_Flow/) | O(n^3 log n) | n rounds on n^2 edges; takes capacities and missing pairs |
| [Hopcroft-Karp](../Bipartite_Matching/) | O(n^2.5) | no costs: only how many pairs are possible |
| **Hungarian** (here) | O(n^3) | dense matrices with costs |

## Common Pitfalls

- **Stopping after the subtraction by hand.** Subtracting the smallest entry of each row and then of each column is a good start, and in the example it is enough. But often the zeros left do not give every row its own column: among random matrices with entries from 1 to 99 it is enough for about half of those with 4 x 4 cells, and for about one in twenty with 10 x 10.
- **Changing the potentials but not the slacks.** After a delta, every slack outside the tree is smaller by delta too.
- **More rows than columns.** In the loop above the last rows would look for a free column that does not exist. Turn the matrix, or add columns of zeros.
- **Turning a maximum into `largest - entry` and returning that total.** The assignment is right, but the total has to be added up from the original entries.
- **Starting `v` above 0 in a matrix with spare columns**, for example by subtracting column minima. Then a free column can keep a potential above 0, and the result may be wrong.
- **Expecting one particular assignment.** Only the total is unique.

## Implementations

| Language | Folder | Main file | Notes |
|----------|--------|-----------|-------|
| Python | [Python/](Python/) | `hungarian.py` | `min_cost_assignment`, `max_profit_assignment`, `proves_min_cost`, `proves_max_profit`; `ValueError`, `TypeError` |
| C++ | [C++/](C++/) | `hungarian.cpp` | `minCostAssignment`, `maxProfitAssignment`, `provesMinCost`, `provesMaxProfit`; `std::invalid_argument`, `std::overflow_error` |
| Go | [Go/](Go/) | `main.go` | `MinCostAssignment`, `MaxProfitAssignment`, `ProvesMinCost`, `ProvesMaxProfit`; `ErrRaggedMatrix`, `ErrOverflow` |

Each returns the total, the column of every row (-1 for none) and the potentials `u` and `v`. The three return the same values: the C++ and Go tests check 42 matrices against outputs of the Python code.

## Practice Problems

- [Maximum Compatibility Score Sum (LeetCode 1947)](https://leetcode.com/problems/maximum-compatibility-score-sum/): count the equal answers of every student and mentor, then the largest total.
- [Task Assignment (CSES 2129)](https://cses.fi/problemset/task/2129): the algorithm itself; print the total and the pairs.
- [Deciphering (Codeforces 491C)](https://codeforces.com/problemset/problem/491/C): which letter stands for which; the entries are how often two letters meet.
- [Maximum AND Sum of Array (LeetCode 2172)](https://leetcode.com/problems/maximum-and-sum-of-array/): a slot with room for two numbers becomes two columns.
- [Cordon Bleu (Kattis cordonbleu)](https://open.kattis.com/problems/cordonbleu): bottles are the rows; the columns are the first trip of every courier, and the later trips from the restaurant.

## Related

- [Bipartite Matching](../Bipartite_Matching/): the same alternating tree without costs; read it first
- [Min-Cost Max-Flow](../Network_Flow/Min_Cost_Max_Flow/): the general problem, with the same potentials
- [Johnson's Algorithm](../../Shortest_Path/Johnsons_Algorithm/): reduced costs for shortest paths
- [Dijkstra's Algorithm](../../Shortest_Path/Dijkstras_Algorithm/): the search for the free column
- [Bitmask DP](../../../Dynamic_Programming/Advanced_DP/Bitmask_DP/): the other exact method, for small matrices
