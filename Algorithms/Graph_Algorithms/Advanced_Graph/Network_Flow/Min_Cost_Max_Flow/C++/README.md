# Min-Cost Max-Flow -- C++ Implementation

The cheapest maximum flow, or the cheapest flow of a given amount, by successive shortest paths with `std::priority_queue` and checked 64-bit numbers. For the idea, the trace and the complexity, see the topic README: [../README.md](../README.md).

## Files

| File | Purpose |
|------|---------|
| `min_cost_max_flow.cpp` | `minCostMaxFlow`, `minCostFlow`, their types and a demo `main` (compiled out when `IS_TEST_BUILD` is defined) |
| `min_cost_max_flow_test.cpp` | 10 assert-based test functions: the worked example, small networks, invalid input, negative cycles, 3,000 random networks against cycle cancelling, a larger network, the counted work, overflow, 3,000 networks with huge numbers against 128-bit sums, and 42 networks pinned to the Python outputs; it `#include`s `min_cost_max_flow.cpp` |

## API

- `struct Edge { int u, v; long long capacity, cost; }`: a directed edge.
- `struct Round { std::vector<int> path; long long amount, unitCost; }`: one push.
- `struct FlowResult { long long flow, cost; std::vector<long long> edgeFlows; std::vector<Round> rounds; std::vector<long long> potentials; }`: `edgeFlows[i]` is the flow on `edges[i]`, and `cost + potentials[u] - potentials[v] >= 0` on every residual entry with room.
- `FlowResult minCostMaxFlow(const std::vector<Edge>& edges, int numVertices, int source, int sink)`.
- `std::optional<FlowResult> minCostFlow(const std::vector<Edge>& edges, int numVertices, int source, int sink, long long amount)`: `std::nullopt` when the network cannot carry the amount.

| Input | Throws |
|-------|--------|
| a negative `numVertices`, a source, a sink or an endpoint that is not a vertex | `std::invalid_argument` |
| a negative capacity or amount | `std::invalid_argument` |
| a cycle of edges with capacity whose costs sum below 0 | `NegativeCycleError`, an `std::invalid_argument` |
| a result below -2^63 or above 2^63 - 2 | `std::overflow_error` |

```cpp
std::vector<Edge> edges = {{0, 1, 3, 1}, {0, 2, 2, 4}, {1, 2, 2, 1}, {1, 3, 3, 5}, {2, 3, 3, 1}, {2, 3, 1, 9}};
FlowResult result = minCostMaxFlow(edges, 4, 0, 3);    // flow 5, cost 25
std::vector<long long> flows = result.edgeFlows;       // 3, 2, 1, 2, 3, 0
long long four = minCostFlow(edges, 4, 0, 3, 4)->cost; // 17
bool tooMuch = !minCostFlow(edges, 4, 0, 3, 6);        // true
```

## C++-Specific Notes

- **Checked numbers.** `checkedAdd`, `checkedSubtract` and `checkedMultiply` use the overflow built-ins of GCC and Clang and also refuse 2^63 - 1, the mark for "not reached". Nothing throws while (F + 3) V C is below 2^63 - 1, with F the flow and C the largest absolute cost (at least 1), and there is no negative cycle.
- **`catch` in the right order.** `NegativeCycleError` is an `std::invalid_argument`, so its handler has to come first.
- **The heap.** `std::greater` on `(distance, vertex)` pairs turns `std::priority_queue` into a min-heap and breaks a tie by the lower vertex, as `heapq` does.
- **Name the result before using it.** `for (const Round& r : minCostFlow(...)->rounds)` loops over a temporary that is already destroyed.
- **Helpers** live in `namespace min_cost_flow_detail`. Its `run` takes an optional `Counters*` that the tests use to count rounds, searches, entry reads and pushes.

## How to Run

```bash
cd "Algorithms/Graph_Algorithms/Advanced_Graph/Network_Flow/Min_Cost_Max_Flow/C++"
# tests
g++ -std=c++17 -O2 -Wall -DIS_TEST_BUILD min_cost_max_flow_test.cpp -o min_cost_max_flow_test
./min_cost_max_flow_test

# demo
g++ -std=c++17 -O2 -Wall min_cost_max_flow.cpp -o min_cost_max_flow_demo
./min_cost_max_flow_demo
```

## Key Takeaways

1. The total cost is a sum of products, so it can leave 64 bits long before a capacity or a cost does.
2. `std::nullopt` means that the amount does not fit; a negative cycle throws.
3. Build only the test file; it already includes the implementation.
