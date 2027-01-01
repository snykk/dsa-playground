# Min-Cost Max-Flow

Min-cost max-flow finds the largest flow from a source to a sink and, among all flows of that size, the cheapest one, when every edge has a capacity and a **cost per unit**. It pushes flow along the cheapest path that still has room, again and again, until no path is left. With Dijkstra and potentials that takes **O(F (V + E) log V)** time for a flow of F units. Negative costs are allowed, negative cycles are not.

## Intuition

[Ford-Fulkerson](../Ford_Fulkerson/) may push along any path with room, because every maximum flow is as good as another. Once the units cost money the choice matters, and the natural one is the cheapest path. Three things make it work.

**Backward edges give the money back.** Pushing along `u -> v` at cost c opens the backward edge `v -> u`, as in every augmenting-path algorithm. A unit that goes back over it is a unit that no longer uses `u -> v`, so it costs **-c**. A later path can reroute an earlier one and pays only the difference.

**Cheapest first is right.** A flow is a cheapest one of its size exactly when no cycle of edges with room has a negative cost: pushing around such a cycle would keep the size and lower the cost. Pushing along a *cheapest* path never creates one. So after every round the flow is the cheapest of its size, and the last one is the cheapest maximum flow.

**Potentials let Dijkstra do the search.** The backward edges have negative costs, which Dijkstra does not allow. [Johnson's algorithm](../../../Shortest_Path/Johnsons_Algorithm/) has the answer: a number `h[v]` per vertex, and the **reduced cost**

```text
c' = c + h[u] - h[v]
```

Every path from the source to the sink changes by the same `h[source] - h[sink]`, so the cheapest path stays the cheapest. Johnson computes the potentials once. Here the network changes after every push, so the potentials follow it: each search adds the distances it found.

**Why they stay valid.** Let `d[v]` be the distance of v by the reduced costs. Shortest distances satisfy `d[v] <= d[u] + c'`, so with `h[v] + d[v]` as the new potential the reduced cost `c' + d[u] - d[v]` is 0 or more on every edge with room. On an edge of the cheapest path the two sides are equal and the new reduced cost is exactly 0. Its backward edge has the cost with the other sign, which is 0 as well. So the edges that the push opens are fine too. The search may stop at the sink: `min(d[v], d[sink])` satisfies the same inequality.

## Visual

The worked example: an edge shows its capacity and its cost per unit. The edge from 2 to 3 is there twice, at $1 and at $9.

```text
              3 units, $1          3 units, $5
         +----------------->  1  -----------------+
         |                    |                   |
         |                    | 2 units, $1       v
  source 0                    |                   3 sink
         |                    v                   ^
         +----------------->  2  -----------------+
              2 units, $4          3 units, $1
                                   1 unit,  $9
```

The last of the four rounds sends one unit along 0, 2, 1, 3. It crosses `1 -> 2` against its direction, so one of the two units there is taken back:

```text
   before                      the path                     after
   1 -> 2 carries 2            0 -> 2      costs  4         1 -> 2 carries 1
                               2 -> 1      costs -1
                               1 -> 3      costs  5
                               together           8
```

Without the backward edge the last unit would have to take `2 -> 3` at $9: $13 instead of $8, and 30 in total instead of 25.

## How It Works

The network is `num_vertices` vertices numbered from 0 and a list of edges `(u, v, capacity, cost)` with integer capacities of 0 or more and integer costs. It is a list, and not the dict of dicts that the other flow algorithms here take, because two parallel edges with different costs are two different edges. Parallel edges, opposite edges and self-loops are allowed.

1. **Build the residual network.** Edge i becomes two entries: entry 2i from u to v with room `capacity` at cost c, and entry 2i + 1 from v to u with room 0 at cost -c. The partner of entry e is `e ^ 1`.
2. **Find the first potentials.** They are all 0 when no edge with capacity has a negative cost. Otherwise Bellman-Ford computes them, starting every `h[v]` at 0. If round V still lowers one, there is a negative cycle and the input is refused.
3. **Search.** Dijkstra runs from the source over the entries with room, by the reduced costs, and stops when the sink is settled.
4. **Raise the potentials.** Every vertex gets `h[v] += min(d[v], d[sink])`. A vertex that the search did not settle rises by `d[sink]`.
5. **Push.** The path takes as much as its entry with the least room allows. Each unit costs `h[sink] - h[source]`.
6. **Repeat** from step 3 until the sink is out of reach.

**A given amount.** `min_cost_flow` stops as soon as `amount` units flow, and the last push sends only what is missing. It answers `None` when the network cannot carry that much.

**The rounds are the whole price list.** The cost per unit never falls from one round to the next. So one run gives the cheapest cost of *every* amount: in the example 0, 3, 6, 11, 17 and 25 for 0 to 5 units.

**The last potentials are a proof.** Under them every entry with room has a reduced cost of 0 or more, on the whole network. Around a cycle the potentials cancel, so no cycle has a negative cost, and the flow is a cheapest one. Anyone can check that in O(V + E) without running the algorithm.

**Which flow.** Several flows can have the same size and cost. The heap is ordered by (distance, vertex), so of two vertices at the same distance the lower number is settled first. The entries of a vertex are read in the order of the edges, and the way to a vertex changes only when its distance strictly drops. The three languages follow these rules and return the same flow on every edge.

**Negative cycles.** A cycle of edges with capacity whose costs sum below 0 is refused, also where the source does not reach it. A cheapest flow does exist then, and it fills that cycle. But a path from the source to the sink never sends units round in a circle, so this method cannot find it. `negative_cycle` of [Johnson's algorithm](../../../Shortest_Path/Johnsons_Algorithm/) names such a cycle, if you give it the edges with capacity.

**64 bits.** Python's integers do not overflow. C++ and Go check every sum and product: a result below -2^63, or above 2^63 - 2 (2^63 - 1 is the mark for "not reached"), is reported as an error instead of wrapping. That cannot happen while (F + 3) V C is below 2^63 - 1, where C is the largest absolute cost, or 1 if all are 0, and there is no negative cycle.

## Step-by-Step Trace

The example, as `python3 min_cost_max_flow.py` runs it: `0->1 3 $1`, `0->2 2 $4`, `1->2 2 $1`, `1->3 3 $5`, `2->3 3 $1`, `2->3 1 $9`. No cost is negative, so the potentials start at 0. Four numbers in a row belong to the vertices 0 to 3.

| Round | h before | Distances d | h after | Cheapest path | Cost per unit | Push | Flow | Cost |
|-------|----------|-------------|---------|---------------|---------------|------|------|------|
| 1 | 0, 0, 0, 0 | 0, 1, 2, 3 | 0, 1, 2, 3 | 0, 1, 2, 3 | 1 + 1 + 1 = 3 | 2 | 2 | 6 |
| 2 | 0, 1, 2, 3 | 0, 0, 2, 2 | 0, 1, 4, 5 | 0, 2, 3 | 4 + 1 = 5 | 1 | 3 | 11 |
| 3 | 0, 1, 4, 5 | 0, 0, 0, 1 | 0, 1, 4, 6 | 0, 1, 3 | 1 + 5 = 6 | 1 | 4 | 17 |
| 4 | 0, 1, 4, 6 | 0, 2, 0, 2 | 0, 3, 4, 8 | 0, 2, 1, 3 | 4 - 1 + 5 = 8 | 1 | 5 | 25 |
| 5 | 0, 3, 4, 8 | only 0 is reached | | none: stop | | | 5 | 25 |

Round 4 in detail, by the reduced costs under h = 0, 1, 4, 6:

| Taken from the heap | What its entries offer |
|---------------------|------------------------|
| (0, 0) | 2 at 4 + 0 - 4 = 0; `0->1` is full |
| (0, 2) | 1 at -1 + 4 - 1 = 2, backward; 3 at 9 + 4 - 6 = 7; the other `2->3` is full |
| (2, 1) | 3 at 2 + (5 + 1 - 6) = 2, below 7 |
| (2, 3) | the sink: stop |

The cost per unit is `h[3] - h[0] = 8`. The flow on the six edges is 3, 2, 1, 2, 3, 0: the edge at $9 stays empty.

## Complexity

| Quantity | Cost | Why |
|----------|------|-----|
| First potentials | O(V E), or O(V + E) when no cost is negative | at most V rounds of Bellman-Ford |
| One round | O((V + E) log V) | one Dijkstra; raising the potentials and pushing take O(V) |
| Number of rounds | at most F | every round pushes at least one unit |
| Total time | O(V E + F (V + E) log V) | F is the flow |
| Space | O(V + E) | the residual network, and the paths of the rounds on top |

**The bound depends on the size of the flow**, so it is not polynomial in the length of the input. Usually the number of rounds stays far below F: on one network with 60 vertices, capacities of up to 1, 10, 100, 1,000 and 1,000,000 gave flows of 7, 29, 267, 3,966 and 2,979,606, in 7, 15, 25, 26 and 20 rounds. But it can be as large as F. A family of networks in the tests, after an idea of Zadeh, has 2k + 2 vertices, 4k + 1 edges and capacities of at most 2^(k - 1), and takes 2^k rounds for 2^k units: 1,024 rounds on 22 vertices.

What the potentials save, counted in Python on seeded random networks with negative costs. A step is one entry read, one push or one pop, and in Bellman-Ford one edge. The last column runs the same method with Bellman-Ford in every round and no potentials.

| V | E | Flow | Rounds | First potentials | Dijkstra | Bellman-Ford every round |
|---|---|------|--------|------------------|----------|--------------------------|
| 50 | 208 | 57 | 24 | 624 | 8,008 | 63,232 |
| 100 | 408 | 40 | 17 | 1,224 | 12,192 | 115,872 |
| 200 | 808 | 53 | 25 | 2,424 | 39,130 | 394,304 |
| 400 | 1,608 | 53 | 35 | 8,040 | 141,122 | 1,627,296 |
| 800 | 3,208 | 48 | 39 | 12,832 | 263,653 | 4,407,792 |

That is 7 times fewer steps at V = 50 and 16 times fewer at V = 800.

## When to Use

Use it when:

- goods go from suppliers to customers over routes with limits and prices, and everything must arrive as cheaply as possible;
- workers, machines or rooms are assigned to jobs at different costs, also when one of them can take several jobs;
- you choose edge-disjoint paths of least total length: capacity 1 and cost 1 on every edge;
- you want the best total for every size at once: the rounds give them all.

Do not use it when:

- the edges have no costs: [Dinic](../Dinic/) finds a maximum flow much faster;
- every pair costs the same: that is [bipartite matching](../../Bipartite_Matching/);
- every row of a full cost matrix gets one column: the [Hungarian algorithm](../../Hungarian_Algorithm/) does that in O(n^3), without a heap;
- one unit takes one path: that is a [shortest path](../../../Shortest_Path/);
- the flow is huge and the time must not depend on it: a polynomial method such as cost scaling or network simplex is needed, and neither is in this repository.

**To maximise a profit**, give an edge the cost -profit. With a fixed amount that is all. Without one, stop before the first round whose cost per unit is above 0: from there on every unit loses money.

## Min-Cost Flow vs. Alternatives

| Approach | Idea | Time | Notes |
|----------|------|------|-------|
| Successive shortest paths with Dijkstra (here) | cheapest path, potentials | O(V E + F (V + E) log V) | the usual choice; gives the cost of every amount |
| Successive shortest paths with Bellman-Ford | cheapest path, no potentials | O(F V E) | shorter code, 7 to 16 times the steps in the table above |
| Cycle cancelling | any maximum flow first, then push around negative cycles until none is left | O(V E^2 C U) for the simple version | accepts negative cycles; the tests use it to check the results |
| [Hungarian algorithm](../../Hungarian_Algorithm/) | one row at a time, the same potentials | O(n^3) for an n x n matrix | assignment only: every capacity is 1 |
| Dinic | many shortest paths by edge count per BFS | O(V^2 E) | maximum flow only, ignores costs |

Here C is the largest absolute cost and U the largest capacity.

## Common Pitfalls

- **A backward edge at cost c.** It must be -c. Otherwise taking a unit back is paid a second time.
- **Dijkstra without potentials.** As soon as a unit flows over an edge that costs something, its backward edge has a negative cost, even if the input has none.
- **Raising only the settled vertices.** When the search stops at the sink, the others must rise by `d[sink]`. Leaving them alone makes some reduced costs negative: on a network of 4 vertices and 6 edges in the tests the answer is then 24 instead of 23.
- **One entry for two edges.** Parallel edges differ in cost, and the backward entry of `u -> v` is not the edge `v -> u`. Give every edge its own pair of entries.
- **Reading the cost from the reduced distance.** `d[sink]` belongs to the changed costs. A unit costs `h[sink] - h[source]` after the potentials are raised.
- **An undirected edge of negative cost.** As two opposite edges it is a negative cycle.

## Implementations

| Language | Folder | Main file | Notes |
|----------|--------|-----------|-------|
| Python | [Python/](Python/) | `min_cost_max_flow.py` | `min_cost_max_flow`, `min_cost_flow`; `None` when the amount is too large; `NegativeCycleError`, `ValueError`, `TypeError` |
| C++ | [C++/](C++/) | `min_cost_max_flow.cpp` | `minCostMaxFlow`, `minCostFlow`; `std::nullopt` when the amount is too large; `NegativeCycleError`, `std::invalid_argument`, `std::overflow_error` |
| Go | [Go/](Go/) | `main.go` | `MinCostMaxFlow`, `MinCostFlow`; `ErrAmountTooLarge`, `ErrNegativeCycle`, `ErrInvalidNetwork`, `ErrOverflow` |

Each returns the flow, its cost, the flow on every edge, the rounds and the last potentials. The three return the same values: the C++ and Go tests check 42 networks against outputs of the Python code. A source that is also the sink is valid and gives a flow of 0.

## Practice Problems

- [Minimum Cost Maximum Flow (Kattis mincostmaxflow)](https://open.kattis.com/problems/mincostmaxflow): the algorithm itself; print the flow and its cost.
- [Parcel Delivery (CSES 2121)](https://cses.fi/problemset/task/2121): a fixed number of parcels, so `min_cost_flow`, and -1 when they do not fit.
- [Distinct Routes II (CSES 2130)](https://cses.fi/problemset/task/2130): capacity 1 and cost 1 on every edge, then read the routes from the flow.
- [MinCostFlow (AtCoder practice2 E)](https://atcoder.jp/contests/practice2/tasks/practice2_e): choose cells of a grid for the largest sum; profits become negative costs.
- [Dream Team (AtCoder ABC 247 G)](https://atcoder.jp/contests/abc247/tasks/abc247_g): the best team of every size, which one run gives round by round.

## Related

- [Ford-Fulkerson](../Ford_Fulkerson/): augmenting paths and backward edges; read it first
- [Johnson's Algorithm](../../../Shortest_Path/Johnsons_Algorithm/): the same potentials, computed once; read it first
- [Dinic's Algorithm](../Dinic/): the maximum flow without costs
- [Dijkstra's Algorithm](../../../Shortest_Path/Dijkstras_Algorithm/): the search of every round
- [Bellman-Ford](../../../Shortest_Path/Bellman_Ford_Algorithm/): the first potentials
- [Bipartite Matching](../../Bipartite_Matching/): pairs without costs
- [Hungarian Algorithm](../../Hungarian_Algorithm/): the assignment problem on a full matrix of costs
