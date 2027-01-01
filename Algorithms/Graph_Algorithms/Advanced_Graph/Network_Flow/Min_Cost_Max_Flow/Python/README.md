# Min-Cost Max-Flow -- Python Implementation

The cheapest maximum flow, or the cheapest flow of a given amount, by successive shortest paths with `heapq`. For the idea, the trace and the complexity, see the topic README: [../README.md](../README.md).

## Files

| File | Purpose |
|------|---------|
| `min_cost_max_flow.py` | `min_cost_max_flow`, `min_cost_flow`, their result types and a demo |
| `min_cost_max_flow_test.py` | 33 unit tests: the worked example round by round, edge cases (no edges, a sink out of reach, source and sink the same, self-loops, parallel and opposite edges, edges without capacity), ties, invalid input, negative cycles, 4,200 random networks against this repository's Dinic and against cycle cancelling, 1,500 tiny ones against every possible flow, and the counted work |

## API

- `min_cost_max_flow(edges, num_vertices, source, sink) -> FlowResult`: the cheapest of the largest flows.
- `min_cost_flow(edges, num_vertices, source, sink, amount) -> FlowResult | None`: the cheapest flow of exactly `amount` units, `None` when the network cannot carry that much. An amount of 0 is always possible.

`edges` is any iterable of `(u, v, capacity, cost)` with `0 <= u, v < num_vertices`, integer capacities of 0 or more and integer costs. `FlowResult` is a `NamedTuple`:

| Field | Meaning |
|-------|---------|
| `flow`, `cost` | the size of the flow and its total cost |
| `edge_flows` | `edge_flows[i]` is the flow on `edges[i]` |
| `rounds` | the pushes in order, each a `Round(path, amount, unit_cost)`; the unit costs never fall |
| `potentials` | `cost + potentials[u] - potentials[v] >= 0` on every residual entry with room |

| Input | Raises |
|-------|--------|
| a negative `num_vertices`, a source, a sink or an endpoint that is not a vertex | `ValueError` |
| a negative capacity or amount | `ValueError` |
| a cycle of edges with capacity whose costs sum below 0 | `NegativeCycleError`, a `ValueError` |
| a capacity, a cost or an amount that is not an integer, such as `1.5` or `None` | `TypeError` |

```python
from min_cost_max_flow import min_cost_flow, min_cost_max_flow

edges = [(0, 1, 3, 1), (0, 2, 2, 4), (1, 2, 2, 1), (1, 3, 3, 5), (2, 3, 3, 1), (2, 3, 1, 9)]
result = min_cost_max_flow(edges, 4, 0, 3)
result.flow, result.cost              # (5, 25)
result.edge_flows                     # [3, 2, 1, 2, 3, 0]
result.rounds[3]                      # Round(path=[0, 2, 1, 3], amount=1, unit_cost=8)
min_cost_flow(edges, 4, 0, 3, 4).cost # 17
min_cost_flow(edges, 4, 0, 3, 6)      # None
```

## Python-Specific Notes

- **An edge list, not a dict of dicts.** `dinic` and the other flow functions here take `{u: {v: capacity}}`, which holds one edge per pair of vertices. Two edges with different costs need two places.
- **Integers only.** Capacities and costs go through `operator.index`, so a float is refused. With rounded sums a reduced cost could fall just below 0.
- **No overflow.** Integers grow as needed. Distances start at `float("inf")`, which is above every integer whatever its size.
- **`room[1::2]` is the answer.** The room of the backward entry of edge i is the flow on edge i.
- **Helpers at module level.** `_relax_round`, `_dijkstra`, `_raise_potentials`, `_push` and the module's `heappush` and `heappop` are looked up when they are called, so the tests wrap them to count the work, and the site's fixture generator records them the same way.

## How to Run

```bash
cd "Algorithms/Graph_Algorithms/Advanced_Graph/Network_Flow/Min_Cost_Max_Flow/Python"
python3 -m unittest min_cost_max_flow_test
python3 min_cost_max_flow.py   # demo: the worked example, given amounts and a negative cycle
```

## Key Takeaways

1. The partner of entry `e` is `e ^ 1`; its cost has the other sign.
2. Every vertex rises by `min(d[v], d[sink])`, also the ones that the search did not reach.
3. `None` means that the amount does not fit; a negative cycle raises.
