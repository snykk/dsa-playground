# Johnson's Algorithm

Johnson's algorithm finds the shortest path between **every pair** of vertices of a directed graph, negative edges allowed, in **O(V (V + E) log V)** time with a binary heap. It runs Bellman-Ford once to give every vertex a **potential**, uses the potentials to change the edge weights so that none is negative and every shortest path stays shortest, and then runs Dijkstra from each vertex. On a sparse graph that is far less work than Floyd-Warshall's V^3.

## Intuition

Dijkstra from every vertex gives all pairs, and on a sparse graph it does so cheaply. It only needs weights that are not negative. So: change the weights.

**A constant on every edge does not work.** Adding 4 to every edge of the example below removes the negative weights, but it charges a path once per edge. The path A, D, C, B has three edges and gains 12, the edge A to B gains 4, and now the wrong one is shorter: 15 against 9, where it was 3 against 5.

**A potential per vertex does.** Give every vertex `v` a number `h[v]`, and the edge `u -> v` of weight `w` the weight

```text
w' = w + h[u] - h[v]
```

Along a path the numbers cancel. Each vertex between the ends is subtracted by the edge that enters it and added by the edge that leaves it, so a path from `s` to `t` changes by `h[s] - h[t]`, whatever lies between. All the paths from `s` to `t` change by the same amount and their order stays.

**Which potentials.** `w' >= 0` says `h[v] <= h[u] + w` for every edge, and shortest distances satisfy exactly that: the shortest way to `v` is no longer than the shortest way to `u` and then the edge. So take the distances from some source, computed by Bellman-Ford, which allows negative edges. The source has to reach every vertex, so add one: a new vertex with an edge of weight 0 to every other.

**The source needs no vertex of its own.** Its edges say that every vertex can be reached at distance 0, and no edge leads back into it. Starting Bellman-Ford with every distance at 0 says the same. `h[v]` is then the length of the shortest path that ends at `v`, wherever it starts; the path of no edges counts, so `h[v] <= 0`.

## Visual

Two ways from A to B in the worked example, under three sets of weights. A to E are vertices 0 to 4, and the potentials are `h = [-5, -4, 0, -2, -3]`.

```text
     the given weights          + 4 on every edge           w + h[u] - h[v]

    A ----- 5 ----> B          A ----- 9 ----> B          A ----- 4 ----> B
    |               ^          |               ^          |               ^
    3              -4          7               0          0               0
    v               |          v               |          v               |
    D ----- 4 ----> C          D ----- 8 ----> C          D ----- 2 ----> C

    A, D, C, B:   3 *          15                          2 *
    A, B:         5             9 *                        4          (* the shorter one)
```

Why the potentials cancel, on A, D, C, B:

```text
  (3 + h[A] - h[D]) + (4 + h[D] - h[C]) + (-4 + h[C] - h[B])
= 3 + 4 - 4 + h[A] - h[B]
= 3 + (-5) - (-4) = 2
```

The edge A to B changes by the same `h[A] - h[B] = -1`, from 5 to 4.

## How It Works

The graph is `num_vertices` vertices numbered from 0 and a list of directed edges `(u, v, weight)` with integer weights, as in [Bellman-Ford](../Bellman_Ford_Algorithm/). Self-loops and parallel edges are allowed; an edge with an endpoint that is not a vertex is an error.

1. **`potentials`**: start every `h[v]` at 0 and relax all the edges, in the order given, for at most V rounds. Stop after a round that changes nothing. If round V still lowers a value, there is a negative cycle: no shortest paths exist and the answer is `None`.
2. **`reweight`**: give every edge `u -> v` the weight `w + h[u] - h[v]`, which is 0 or more.
3. **`johnson`**: run Dijkstra from every vertex `s` on the new weights. Its distance `d` to `t` is the real one plus `h[s] - h[t]`, so the matrix gets `d - h[s] + h[t]`.
4. **`johnson_with_path`** also returns the predecessors, and **`reconstruct_path`** reads a path back from them.

`dist[s][t]` of a pair without a path is the same mark that [Floyd-Warshall](../Floyd_Warshall_Algorithm/) uses here (`sys.maxsize` in Python), so the two matrices can be compared directly.

**Which shortest path.** The heap is ordered by (distance, vertex), so of two vertices at the same distance the lower number is settled first. A predecessor changes only when a distance strictly drops. So the vertex before `t` is the first settled one among those that end a shortest path to `t`. Distances, potentials and predecessors do not depend on the order of the edges.

**Which negative cycle.** `negative_cycle` takes the first vertex that round V of Bellman-Ford lowers and goes back V predecessors from it, which always ends on a cycle. It lists that cycle along its edges from its lowest vertex: `[0, 3, 4]` stands for 0 -> 3 -> 4 -> 0. Its weights sum below 0. With several negative cycles, the choice depends on the order of the edges.

**64 bits.** Python's integers do not overflow. C++ and Go use 64-bit distances and check every sum: a result below -2^63, or above 2^63 - 2 (2^63 - 1 is the mark for "unreachable"), is reported as an error instead of wrapping. It can happen in four places: the potentials, the new weights, the sums inside Dijkstra, and taking the potentials out again. None of them can overflow while (2V - 1) times the largest absolute weight is below 2^63 - 1 and there is no negative cycle. On a negative cycle with huge weights the overflow may be reported before round V finds the cycle.

## Step-by-Step Trace

The example, as `python3 johnson.py` runs it: `A->B 5, A->D 3, B->D 6, B->E 1, C->B -4, D->C 4, D->E 2, E->A -2`.

**The potentials.** All five start at 0.

| Round | What drops | h after the round (A to E) |
|-------|------------|----------------------------|
| 1 | C->B: 0 - 4, so h[B] = -4; E->A: 0 - 2, so h[A] = -2 | -2, -4, 0, 0, 0 |
| 2 | B->E: -4 + 1, so h[E] = -3; E->A: -3 - 2, so h[A] = -5 | -5, -4, 0, 0, -3 |
| 3 | A->D: -5 + 3, so h[D] = -2 | -5, -4, 0, -2, -3 |
| 4 | nothing: stop | -5, -4, 0, -2, -3 |

**The new weights.**

| Edge | w | w + h[u] - h[v] | New weight |
|------|---|-----------------|------------|
| A->B | 5 | 5 - 5 + 4 | 4 |
| A->D | 3 | 3 - 5 + 2 | 0 |
| B->D | 6 | 6 - 4 + 2 | 4 |
| B->E | 1 | 1 - 4 + 3 | 0 |
| C->B | -4 | -4 + 0 + 4 | 0 |
| D->C | 4 | 4 - 2 - 0 | 2 |
| D->E | 2 | 2 - 2 + 3 | 3 |
| E->A | -2 | -2 - 3 + 5 | 0 |

**Dijkstra from A**, with every distance turned back by `d - h[A] + h[t]`, that is `d + 5 + h[t]`:

| Taken from the heap | What its edges offer | Real distance from A |
|---------------------|----------------------|----------------------|
| (0, A) | B 4, D 0 | 0 |
| (0, D) | C 2, E 3 | 0 + 5 - 2 = 3 |
| (2, C) | B 2, below 4 | 2 + 5 + 0 = 7 |
| (2, B) | E 2, below 3; D 6 is not below 0 | 2 + 5 - 4 = 3 |
| (2, E) | A 2 is not below 0 | 2 + 5 - 3 = 4 |
| (3, E), (4, B) | stale, skipped | |

The other four runs fill the rest of the matrix:

| from \ to | A | B | C | D | E |
|-----------|---|---|---|---|---|
| A | 0 | 3 | 7 | 3 | 4 |
| B | -1 | 0 | 6 | 2 | 1 |
| C | -5 | -4 | 0 | -2 | -3 |
| D | -1 | 0 | 4 | 0 | 1 |
| E | -2 | 1 | 5 | 1 | 0 |

`reconstruct_path(parent, 0, 1)` returns `[0, 3, 2, 1]`: A, D, C, B. With the edge E->A at -6 the cycle A, D, E sums to 3 + 2 - 6 = -1, `johnson` returns `None` and `negative_cycle` returns `[0, 3, 4]`.

## Complexity

| Quantity | Cost | Why |
|----------|------|-----|
| Potentials | O(V E) | at most V rounds over the edges; one round when no weight is negative |
| New weights | O(E) | one sum per edge |
| V runs of Dijkstra | O(V (V + E) log V) | each run reads every edge at most once and pushes at most once per read |
| Total time | O(V (V + E) log V) | the runs of Dijkstra dominate |
| Space | O(V^2 + E) | the matrices and the adjacency lists |

Counted in C++ on seeded random graphs with about one negative edge in six: a step is one relaxation (of Bellman-Ford or Dijkstra) or one push or pop of the heap, and for Floyd-Warshall one of its V^3 cell updates.

| V | E | Density | Johnson | Floyd-Warshall | Ratio |
|---|---|---------|---------|----------------|-------|
| 100 | 400 | 0.040 | 65,403 | 1,000,000 | 0.065 |
| 200 | 800 | 0.020 | 269,534 | 8,000,000 | 0.034 |
| 400 | 1,600 | 0.010 | 1,046,804 | 64,000,000 | 0.016 |
| 800 | 3,200 | 0.005 | 4,261,304 | 512,000,000 | 0.008 |
| 400 | 31,920 | 0.2 | 14,353,926 | 64,000,000 | 0.224 |
| 400 | 79,800 | 0.5 | 34,195,486 | 64,000,000 | 0.534 |
| 400 | 143,640 | 0.9 | 60,578,004 | 64,000,000 | 0.947 |
| 400 | 159,600 | 1.0 | 66,992,872 | 64,000,000 | 1.047 |

Density is E / (V (V - 1)), the share of the possible edges that are there. With four edges per vertex, doubling V multiplies Johnson's steps by about 4 and Floyd-Warshall's by 8. **Floyd-Warshall takes fewer steps only on nearly complete graphs**: from a density of about 0.8 at V = 50, and between 0.9 and 1 at V = 200, 400 and 800.

Steps are not seconds. Floyd-Warshall's step is a sum and a comparison on neighbouring cells; Johnson's follows a list and may move a heap. In C++ with `-O2` on one machine, Floyd-Warshall was already the faster one at a density of 0.2, for every V from 50 to 800. At V = 800 Johnson took 81 ms against 308 ms with 3,200 edges, and 988 ms against 382 ms on the complete graph. In Python, where `heapq` is written in C and Floyd-Warshall's inner loop is interpreted, Johnson was faster at every density measured, for V = 100 and 200.

## When to Use

Use it when:

- you need the distance between all pairs, the graph is **sparse**, and some weights are negative;
- you will run many shortest-path searches on one graph with negative edges: compute the potentials once, and every later search is a Dijkstra.

Do not use it when:

- no weight is negative: run Dijkstra from every vertex and skip the potentials (they are all 0);
- the graph is dense or small: [Floyd-Warshall](../Floyd_Warshall_Algorithm/) is three short loops and needs no heap;
- you need one source only: [Bellman-Ford](../Bellman_Ford_Algorithm/) alone answers it.

## Johnson vs. Alternatives

| Approach | Time | Negative edges | Steps at V = 400, E = 1,600 |
|----------|------|----------------|-----------------------------|
| Johnson | O(V (V + E) log V) | yes, and detects negative cycles | 1,058,276 |
| V runs of Dijkstra | O(V (V + E) log V) | no | 1,051,876 (on the new weights) |
| V runs of Bellman-Ford | O(V^2 E) | yes | 5,265,600 |
| Floyd-Warshall | O(V^3) | yes, and detects negative cycles | 64,000,000 |

Counted in Python on one random graph, the runs of Bellman-Ford with an early stop. The potentials cost 6,400 of Johnson's steps: that is the whole price of allowing negative edges.

## Common Pitfalls

- **Adding a constant to every edge.** It favours paths with fewer edges. See the picture above.
- **Taking the potentials from a real vertex.** Vertices it does not reach get an infinite potential, and their edges have no new weight. The added source reaches all of them.
- **Returning Dijkstra's distances as they are.** They belong to the new weights. Turn each one back with `- h[s] + h[t]`; the sign is the opposite of the one in the new weight.
- **Turning back "unreachable".** The mark is not a distance. Leave it alone.
- **An undirected negative edge.** Walking it back and forth is a negative cycle, so the answer is `None`.
- **Overflow.** A new weight or a distance under the new weights can be larger than any given weight. Use 64 bits, and check the sums when the weights are near the limit.

## Implementations

| Language | Folder | Main file | Notes |
|----------|--------|-----------|-------|
| Python | [Python/](Python/) | `johnson.py` | `potentials`, `reweight`, `johnson`, `johnson_with_path`, `reconstruct_path`, `negative_cycle`; `None` on a negative cycle; `ValueError` on bad input |
| C++ | [C++/](C++/) | `johnson.cpp` | `potentials`, `reweight`, `johnson`, `johnsonWithPath`, `reconstructPath`, `negativeCycle`; `std::nullopt` on a negative cycle; `std::invalid_argument`, `std::overflow_error` |
| Go | [Go/](Go/) | `main.go` | `Potentials`, `Reweight`, `Johnson`, `JohnsonWithPath`, `ReconstructPath`, `NegativeCycle`; `ErrNegativeCycle`, `ErrInvalidGraph`, `ErrOverflow` |

The three return the same potentials, matrices, predecessors and negative cycles: the C++ and Go tests check 41 graphs against outputs of the Python code. A graph with no vertices is valid and gives an empty matrix.

## Practice Problems

- [Find the City With the Smallest Number of Neighbors at a Threshold Distance (LeetCode 1334)](https://leetcode.com/problems/find-the-city-with-the-smallest-number-of-neighbors-at-a-threshold-distance/): all pairs without negative edges, so Dijkstra from every city.
- [Cycle Finding (CSES 1197)](https://cses.fi/problemset/task/1197): `negative_cycle` itself, wherever in the graph the cycle is.
- [Skiing (AtCoder ABC 237 E)](https://atcoder.jp/contests/abc237/tasks/abc237_e): the heights are potentials that make every cost non-negative, so Dijkstra replaces Bellman-Ford.
- [All Pairs Shortest Path (Kattis allpairspath)](https://open.kattis.com/problems/allpairspath): negative edges, and pairs that a negative cycle makes arbitrarily short.

## Related

- [Dijkstra's Algorithm](../Dijkstras_Algorithm/): the search that runs from every vertex; read it first
- [Bellman-Ford](../Bellman_Ford_Algorithm/): where the potentials come from; read it first
- [Floyd-Warshall](../Floyd_Warshall_Algorithm/): all pairs on dense graphs
- [A* Search](../A_Star_Search_Algorithm/): with a consistent heuristic it is Dijkstra on weights changed by a potential
- [Min-Cost Max-Flow](../../Advanced_Graph/Network_Flow/Min_Cost_Max_Flow/): the same potentials, updated after every path
- [Heaps](../../../../Data_Structures/Non_Linear/Heaps/): the priority queue
