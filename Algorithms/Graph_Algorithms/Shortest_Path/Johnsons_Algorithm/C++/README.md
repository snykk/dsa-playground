# Johnson's Algorithm -- C++ Implementation

Shortest paths between all pairs of vertices, negative edges allowed, with `std::priority_queue` and 64-bit distances. For the idea, the trace and the complexity, see the topic README: [../README.md](../README.md).

## Files

| File | Purpose |
|------|---------|
| `johnson.cpp` | `potentials`, `reweight`, `johnson`, `johnsonWithPath`, `reconstructPath`, `negativeCycle` and a demo `main` (compiled out when `IS_TEST_BUILD` is defined) |
| `johnson_test.cpp` | 9 assert-based test functions: the worked example, small graphs, invalid input, 3,600 random graphs against a Floyd-Warshall, a larger graph, the counted work, overflow in each place it can happen, 3,000 graphs with huge weights against 128-bit sums, and 41 graphs pinned to the Python outputs; it `#include`s `johnson.cpp` |

## API

- `struct Edge { int u, v; long long weight; }`: a directed edge.
- `using Distances = std::vector<std::vector<long long>>` and `using Parents = std::vector<std::vector<int>>`.
- `constexpr long long kUnreachable`: 2^63 - 1, the distance of a pair without a path.
- `struct AllPairs { Distances dist; Parents parent; }`: `parent[s][t]` is the vertex before `t` on a shortest path from `s`, or -1 when `t` is `s` or unreachable.
- `std::optional<std::vector<long long>> potentials(const std::vector<Edge>& edges, int numVertices)`.
- `std::vector<Edge> reweight(const std::vector<Edge>& edges, const std::vector<long long>& h)`.
- `std::optional<Distances> johnson(const std::vector<Edge>& edges, int numVertices)`.
- `std::optional<AllPairs> johnsonWithPath(const std::vector<Edge>& edges, int numVertices)`.
- `std::optional<std::vector<int>> reconstructPath(const Parents& parent, int start, int end)`: `std::nullopt` when there is no path.
- `std::optional<std::vector<int>> negativeCycle(const std::vector<Edge>& edges, int numVertices)`: `std::nullopt` when there is none.

`potentials`, `johnson` and `johnsonWithPath` return `std::nullopt` when the graph has a negative cycle.

| Input | Throws |
|-------|--------|
| a negative `numVertices`, an edge with an endpoint that is not a vertex | `std::invalid_argument` |
| `reconstructPath` with a start or an end that is not a vertex | `std::invalid_argument` |
| a sum below -2^63 or above 2^63 - 2 | `std::overflow_error` |

```cpp
std::vector<Edge> edges = {{0, 1, 5}, {0, 3, 3}, {1, 3, 6}, {1, 4, 1}, {2, 1, -4}, {3, 2, 4}, {3, 4, 2}, {4, 0, -2}};
std::vector<long long> h = *potentials(edges, 5);               // -5, -4, 0, -2, -3
AllPairs all = *johnsonWithPath(edges, 5);                      // all.dist[0]: 0, 3, 7, 3, 4
std::vector<int> path = *reconstructPath(all.parent, 0, 1);     // 0, 3, 2, 1
edges.back().weight = -6;
bool none = !johnson(edges, 5);                                 // true
std::vector<int> cycle = *negativeCycle(edges, 5);              // 0, 3, 4
```

## C++-Specific Notes

- **`std::optional`, not an empty matrix.** The empty graph has an empty matrix as its answer, so an empty matrix cannot also stand for a negative cycle. (Floyd-Warshall here returns an empty matrix for one.)
- **Checked sums.** `checkedAdd` and `checkedSubtract` use `__builtin_add_overflow` and `__builtin_sub_overflow`, which GCC and Clang have, and also refuse a result of 2^63 - 1, the mark. Nothing throws while (2V - 1) times the largest absolute weight is below 2^63 - 1 and there is no negative cycle.
- **The heap.** `std::priority_queue` keeps the largest on top; `std::greater` on `(distance, vertex)` pairs turns it around and breaks a tie by the lower vertex, as `heapq` does.
- **Name the vector before looping over it.** `for (int v : *reconstructPath(...))` loops over a temporary that is already destroyed. Keep the result in a variable, as the demo does.
- **Helpers** live in `namespace johnson_detail`. `johnsonWithPath` takes an optional `Counters*` that the tests use to count rounds, edge reads and pushes.

## How to Run

```bash
cd "Algorithms/Graph_Algorithms/Shortest_Path/Johnsons_Algorithm/C++"
# tests
g++ -std=c++17 -O2 -Wall -DIS_TEST_BUILD johnson_test.cpp -o johnson_test
./johnson_test

# demo
g++ -std=c++17 -O2 -Wall johnson.cpp -o johnson_demo
./johnson_demo
```

## Key Takeaways

1. A new weight and a distance under the new weights can be larger than any given weight, so the sums are checked, not trusted.
2. `std::nullopt` is a negative cycle; `kUnreachable` is a missing path. They are different answers.
3. Build only the test file; it already includes the implementation.
