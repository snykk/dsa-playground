# Johnson's Algorithm -- Go Implementation

Shortest paths between all pairs of vertices, negative edges allowed, with `container/heap` and `int64` distances. For the idea, the trace and the complexity, see the topic README: [../README.md](../README.md).

## Files

| File | Purpose |
|------|---------|
| `main.go` | `Potentials`, `Reweight`, `Johnson`, `JohnsonWithPath`, `ReconstructPath`, `NegativeCycle` and a demo `main` |
| `main_test.go` | 9 test functions: the worked example, small graphs, invalid input, 3,600 random graphs against a Floyd-Warshall, a larger graph, the counted work, overflow in each place it can happen, 3,000 graphs with huge weights against `math/big`, and 41 graphs pinned to the Python outputs |
| `go.mod` | Module definition (`go 1.21`) |

## API

- `type Edge struct { U, V int; Weight int64 }`: a directed edge.
- `const Unreachable int64 = math.MaxInt64`: the distance of a pair without a path.
- `Potentials(edges []Edge, numVertices int) ([]int64, error)`.
- `Reweight(edges []Edge, h []int64) ([]Edge, error)`.
- `Johnson(edges []Edge, numVertices int) ([][]int64, error)`.
- `JohnsonWithPath(edges []Edge, numVertices int) (dist [][]int64, parent [][]int, err error)`: `parent[s][t]` is the vertex before `t` on a shortest path from `s`, or -1 when `t` is `s` or unreachable.
- `ReconstructPath(parent [][]int, start, end int) ([]int, error)`: a nil path and a nil error when there is no path.
- `NegativeCycle(edges []Edge, numVertices int) ([]int, error)`: a nil cycle and a nil error when there is none.

Every error wraps one of these, so check it with `errors.Is`:

| Error | When |
|-------|------|
| `ErrNegativeCycle` | `Potentials`, `Johnson` and `JohnsonWithPath` on a graph with a negative cycle |
| `ErrInvalidGraph` | a negative `numVertices`, an edge with an endpoint that is not a vertex, a start or an end that is not a vertex |
| `ErrOverflow` | a sum below -2^63 or above 2^63 - 2 |

```go
edges := []Edge{{0, 1, 5}, {0, 3, 3}, {1, 3, 6}, {1, 4, 1}, {2, 1, -4}, {3, 2, 4}, {3, 4, 2}, {4, 0, -2}}
h, _ := Potentials(edges, 5)                // [-5 -4 0 -2 -3]
dist, parent, _ := JohnsonWithPath(edges, 5) // dist[0] is [0 3 7 3 4]
path, _ := ReconstructPath(parent, 0, 1)    // [0 3 2 1]
edges[7].Weight = -6
_, err := Johnson(edges, 5)                 // errors.Is(err, ErrNegativeCycle)
cycle, _ := NegativeCycle(edges, 5)         // [0 3 4]
```

## Go-Specific Notes

- **A negative cycle is an error value.** Python returns `None` and C++ `std::nullopt`; in Go the matrix is nil and the error is `ErrNegativeCycle`. `NegativeCycle` looks for a cycle, so finding one is its result, not an error.
- **Checked sums.** Integer overflow wraps silently in Go. `checkedAdd` and `checkedSubtract` compare the result with an operand, and also refuse 2^63 - 1, the mark. Nothing fails while (2V - 1) times the largest absolute weight is below 2^63 - 1 and there is no negative cycle.
- **The heap.** `container/heap` needs `Len`, `Less`, `Swap`, `Push` and `Pop`; `Less` compares the distance, then the vertex.
- **`int64`, not `int`**, so that the limits are the same on 32-bit systems.

## How to Run

```bash
cd "Algorithms/Graph_Algorithms/Shortest_Path/Johnsons_Algorithm/Go"
go test ./...
go run main.go   # demo: the worked example, a path and a negative cycle
```

## Key Takeaways

1. Three errors tell the cases apart: a negative cycle, a bad graph, a sum out of range.
2. Go does not report overflow, so every sum is checked.
3. Nil with a nil error means "no such path" or "no such cycle".
