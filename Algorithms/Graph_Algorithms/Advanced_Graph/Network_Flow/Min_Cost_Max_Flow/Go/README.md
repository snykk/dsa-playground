# Min-Cost Max-Flow -- Go Implementation

The cheapest maximum flow, or the cheapest flow of a given amount, by successive shortest paths with `container/heap` and checked `int64` numbers. For the idea, the trace and the complexity, see the topic README: [../README.md](../README.md).

## Files

| File | Purpose |
|------|---------|
| `main.go` | `MinCostMaxFlow`, `MinCostFlow`, their types and a demo `main` |
| `main_test.go` | 10 test functions: the worked example, small networks, invalid input, negative cycles, 3,000 random networks against cycle cancelling, a larger network, the counted work, overflow, 3,000 networks with huge numbers against `math/big`, and 42 networks pinned to the Python outputs |
| `go.mod` | Module definition (`go 1.21`) |

## API

- `type Edge struct { U, V int; Capacity, Cost int64 }`: a directed edge.
- `type Round struct { Path []int; Amount, UnitCost int64 }`: one push.
- `type FlowResult struct { Flow, Cost int64; EdgeFlows []int64; Rounds []Round; Potentials []int64 }`: `EdgeFlows[i]` is the flow on `edges[i]`, and `Cost + Potentials[U] - Potentials[V] >= 0` on every residual entry with room.
- `MinCostMaxFlow(edges []Edge, numVertices, source, sink int) (*FlowResult, error)`.
- `MinCostFlow(edges []Edge, numVertices, source, sink int, amount int64) (*FlowResult, error)`.

Every error wraps one of these, so check it with `errors.Is`:

| Error | When |
|-------|------|
| `ErrInvalidNetwork` | a negative `numVertices`, capacity or amount, or a source, a sink or an endpoint that is not a vertex |
| `ErrNegativeCycle` | a cycle of edges with capacity whose costs sum below 0 |
| `ErrAmountTooLarge` | `MinCostFlow` when the network cannot carry the amount |
| `ErrOverflow` | a result below -2^63 or above 2^63 - 2 |

```go
edges := []Edge{{0, 1, 3, 1}, {0, 2, 2, 4}, {1, 2, 2, 1}, {1, 3, 3, 5}, {2, 3, 3, 1}, {2, 3, 1, 9}}
result, _ := MinCostMaxFlow(edges, 4, 0, 3)  // Flow 5, Cost 25, EdgeFlows [3 2 1 2 3 0]
four, _ := MinCostFlow(edges, 4, 0, 3, 4)    // four.Cost is 17
_, err := MinCostFlow(edges, 4, 0, 3, 6)     // errors.Is(err, ErrAmountTooLarge)
```

## Go-Specific Notes

- **An amount that does not fit is an error value.** Python returns `None` and C++ `std::nullopt`; in Go the result is nil and the error is `ErrAmountTooLarge`.
- **Checked numbers.** Integer overflow wraps silently in Go, so `checkedAdd`, `checkedSubtract` and `checkedMultiply` test every result, and also refuse 2^63 - 1, the mark for "not reached". Nothing fails while (F + 3) V C is below 2^63 - 1, with F the flow and C the largest absolute cost (at least 1), and there is no negative cycle.
- **The heap.** `container/heap` needs `Len`, `Less`, `Swap`, `Push` and `Pop`; `Less` compares the distance, then the vertex.
- **`int64`, not `int`**, so that the limits are the same on 32-bit systems.

## How to Run

```bash
cd "Algorithms/Graph_Algorithms/Advanced_Graph/Network_Flow/Min_Cost_Max_Flow/Go"
go test ./...
go run main.go   # demo: the worked example, given amounts and a negative cycle
```

## Key Takeaways

1. Four errors tell the cases apart: a bad network, a negative cycle, an amount that does not fit, a number out of range.
2. Go does not report overflow, so every sum and product is checked.
3. The room of the backward entry of edge i is the flow on edge i, so the answer needs no extra bookkeeping.
