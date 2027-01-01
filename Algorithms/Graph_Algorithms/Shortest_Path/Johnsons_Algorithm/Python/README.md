# Johnson's Algorithm -- Python Implementation

Shortest paths between all pairs of vertices, negative edges allowed, with `heapq`. For the idea, the trace and the complexity, see the topic README: [../README.md](../README.md).

## Files

| File | Purpose |
|------|---------|
| `johnson.py` | `potentials`, `reweight`, `johnson`, `johnson_with_path`, `reconstruct_path`, `negative_cycle` and a demo |
| `johnson_test.py` | 34 unit tests: the worked example round by round, edge cases (no vertices, one vertex, no edges, unreachable vertices, parallel edges, self-loops, a cycle of weight 0), ties, invalid input, 3,600 random graphs against this repository's Floyd-Warshall, the choice of the negative cycle, and the counted work |

## API

- `potentials(edges, num_vertices) -> list | None`: a potential `h[v]` for every vertex with `h[v] <= h[u] + weight` for every edge, by Bellman-Ford; `None` when there is a negative cycle.
- `reweight(edges, h) -> list`: the edges with the weights `weight + h[u] - h[v]`, in the same order.
- `johnson(edges, num_vertices) -> matrix | None`: `dist[s][t]` for every pair, `UNREACHABLE` (`sys.maxsize`) when there is no path; `None` when there is a negative cycle. The same form as `floyd_warshall` of this repository.
- `johnson_with_path(edges, num_vertices) -> (dist, parent) | None`: also `parent[s][t]`, the vertex before `t` on a shortest path from `s`, or -1 when `t` is `s` or unreachable.
- `reconstruct_path(parent, start, end) -> list | None`: the path along `parent`; `[start]` when the two are equal, `None` when there is no path.
- `negative_cycle(edges, num_vertices) -> list | None`: the vertices of one negative cycle from its lowest one, or `None`.

`edges` is any iterable of `(u, v, weight)` with `0 <= u, v < num_vertices` and integer weights.

| Input | Raises |
|-------|--------|
| a negative `num_vertices`, an edge with an endpoint that is not a vertex | `ValueError` |
| `reconstruct_path` with a start or an end that is not a vertex | `ValueError` |
| a weight that is not an integer, such as `1.5`, `2.0` or `None` | `TypeError` |

```python
from johnson import johnson, johnson_with_path, negative_cycle, potentials, reconstruct_path, reweight

edges = [(0, 1, 5), (0, 3, 3), (1, 3, 6), (1, 4, 1), (2, 1, -4), (3, 2, 4), (3, 4, 2), (4, 0, -2)]
h = potentials(edges, 5)                 # [-5, -4, 0, -2, -3]
[w for _, _, w in reweight(edges, h)]    # [4, 0, 4, 0, 0, 2, 3, 0]
dist, parent = johnson_with_path(edges, 5)
dist[0]                                  # [0, 3, 7, 3, 4]
reconstruct_path(parent, 0, 1)           # [0, 3, 2, 1]
broken = edges[:-1] + [(4, 0, -6)]
johnson(broken, 5)                       # None
negative_cycle(broken, 5)                # [0, 3, 4]
```

## Python-Specific Notes

- **Integers only.** Weights go through `operator.index`, so a float is refused. Sums of floats are rounded, and then the potentials no longer cancel exactly.
- **No overflow.** Integers grow as needed: the tests use weights of 10^30. `UNREACHABLE` is a mark, not a bound, so a real distance can equal or exceed it with weights that large; `parent[s][t] == -1` with `s != t` then still tells an unreachable pair.
- **Infinity inside, a mark outside.** Dijkstra starts its distances at `float("inf")`, which is above every integer whatever its size. The matrix gets `UNREACHABLE` instead, as Floyd-Warshall's does.
- **The heap holds `(distance, vertex)` tuples**, so `heapq` breaks a tie by the vertex number without any extra code.
- **Helpers at module level.** `_relax_round`, `_adjacency`, `_dijkstra` and the module's `heappush` and `heappop` are looked up when they are called, so the tests wrap them to count rounds, edge reads and heap operations, and the site's fixture generator records them the same way.

## How to Run

```bash
cd "Algorithms/Graph_Algorithms/Shortest_Path/Johnsons_Algorithm/Python"
python3 -m unittest johnson_test
python3 johnson.py   # demo: the worked example, a path and a negative cycle
```

## Key Takeaways

1. Starting every distance at 0 is the added source, without adding it.
2. `reweight` with these potentials never gives a negative weight, and that is all Dijkstra needs.
3. `None` means a negative cycle; `negative_cycle` shows which one.
