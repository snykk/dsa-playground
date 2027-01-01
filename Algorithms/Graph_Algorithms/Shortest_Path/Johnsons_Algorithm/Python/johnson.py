"""
Johnson's Algorithm: the shortest path between every pair of vertices of a directed graph,
negative edges allowed, in O(V (V + E) log V) time with a binary heap.

Dijkstra from every vertex would do it, but Dijkstra needs edges that are not negative. So the
edges get new weights first. Every vertex v gets a potential h[v], and the edge u -> v of weight
w gets the weight

    w' = w + h[u] - h[v]

Along a path the potentials cancel: every vertex between the ends is added once and subtracted
once, so the new length of a path from s to t is its old length + h[s] - h[t]. All the paths
from s to t change by the same amount, and the shortest one stays the shortest. What is left is
to find potentials that make every w' >= 0, that is h[v] <= h[u] + w for every edge. Shortest
distances satisfy exactly that, so h comes from Bellman-Ford.

- potentials: h by Bellman-Ford, or None when the graph has a negative cycle.
- reweight: the edges with the weights w + h[u] - h[v].
- johnson: the matrix of distances, in the form of this repository's Floyd-Warshall.
- johnson_with_path, reconstruct_path: the predecessors as well, and a path read back from them.
- negative_cycle: the vertices of one negative cycle, or None.

The graph is a list of directed edges (u, v, weight) between the vertices 0 .. num_vertices - 1,
with integer weights. Self-loops and parallel edges are allowed.

Ties. Dijkstra's heap holds (distance, vertex), so of two vertices at the same distance the
lower number is settled first. A predecessor changes only when a distance strictly drops, so the
vertex before v is the first settled one among those that end a shortest path to v. Neither the
distances nor the predecessors depend on the order of the edges; only the choice of
negative_cycle does. The C++ and Go versions follow the same rules and return the same values.
"""

import operator
import sys
from heapq import heappop, heappush
from typing import Iterable, List, Optional, Sequence, Tuple

Edge = Tuple[int, int, int]
Matrix = List[List[int]]

UNREACHABLE = sys.maxsize  # the mark Floyd-Warshall uses here: 2^63 - 1 on a 64-bit system

_INFINITY = float("inf")  # inside Dijkstra: above every integer, whatever its size


def _read_edges(edges: Iterable[Edge], num_vertices: int) -> List[Edge]:
    """The edges as a list, after checking all of them."""
    if num_vertices < 0:
        raise ValueError(f"num_vertices must be >= 0, got {num_vertices}")
    checked = []
    for u, v, weight in edges:
        if not (0 <= u < num_vertices and 0 <= v < num_vertices):
            raise ValueError(f"edge ({u}, {v}, {weight}) has an endpoint outside [0, {num_vertices})")
        checked.append((u, v, operator.index(weight)))
    return checked


def _relax_round(edges: List[Edge], dist: List[int], parent: List[int]) -> int:
    """
    One round of Bellman-Ford: relax every edge once, in the order given.
    Returns the first vertex whose distance dropped, or -1 when the round changed nothing.
    """
    first = -1
    for u, v, weight in edges:
        if dist[u] + weight < dist[v]:
            dist[v] = dist[u] + weight
            parent[v] = u
            if first == -1:
                first = v
    return first


def _bellman_ford(edges: List[Edge], num_vertices: int) -> Tuple[List[int], List[int], int]:
    """
    Shortest distances to every vertex from an added source that has an edge of weight 0 to
    each of them. Returns (dist, parent, improved); improved is -1, or a vertex that round
    num_vertices still improved, which only a negative cycle can cause.

    The added source is not stored. Its edges only say that every vertex can be reached at
    distance 0, and no edge leads back to it, so starting every distance at 0 says the same. A
    path without a repeated vertex then has at most num_vertices - 1 edges left, and as many
    rounds are enough.
    """
    dist = [0] * num_vertices
    parent = [-1] * num_vertices
    improved = -1
    for _ in range(num_vertices):
        improved = _relax_round(edges, dist, parent)
        if improved == -1:
            break  # nothing changed, so no later round can change anything
    return dist, parent, improved


def potentials(edges: Iterable[Edge], num_vertices: int) -> Optional[List[int]]:
    """
    A potential h[v] for every vertex with h[v] <= h[u] + weight for every edge (u, v, weight):
    the length of the shortest path that ends at v, wherever it starts. The path of no edges
    counts, so h[v] <= 0. Returns None when the graph has a negative cycle, because then no
    such h exists.

    Time Complexity: O(V E), and O(E) when no weight is negative
    Space Complexity: O(V + E)
    """
    dist, _, improved = _bellman_ford(_read_edges(edges, num_vertices), num_vertices)
    return dist if improved == -1 else None


def reweight(edges: Iterable[Edge], h: Sequence[int]) -> List[Edge]:
    """
    The edges with the weights weight + h[u] - h[v], in the same order. With h from potentials
    none of them is negative, and a weight of 0 means that the edge ends a shortest path to v
    (h[v] = h[u] + weight).

    Time Complexity: O(E)
    """
    return [(u, v, weight + h[u] - h[v]) for u, v, weight in _read_edges(edges, len(h))]


def _adjacency(edges: List[Edge], num_vertices: int) -> List[List[Tuple[int, int]]]:
    """adj[u]: the pairs (v, weight) of the edges out of u, in edge order."""
    adj: List[List[Tuple[int, int]]] = [[] for _ in range(num_vertices)]
    for u, v, weight in edges:
        adj[u].append((v, weight))
    return adj


def _dijkstra(adj: List[List[Tuple[int, int]]], start: int) -> Tuple[List[float], List[int]]:
    """
    Dijkstra from start, for weights >= 0: (dist, parent), with infinity and -1 for a vertex
    that start does not reach.
    """
    dist = [_INFINITY] * len(adj)
    parent = [-1] * len(adj)
    dist[start] = 0
    heap = [(0, start)]
    while heap:
        d, u = heappop(heap)
        if d > dist[u]:
            continue  # stale: u was pushed again with a smaller distance and is settled
        for v, weight in adj[u]:
            if d + weight < dist[v]:
                dist[v] = d + weight
                parent[v] = u
                heappush(heap, (dist[v], v))
    return dist, parent


def johnson_with_path(edges: Iterable[Edge], num_vertices: int) -> Optional[Tuple[Matrix, Matrix]]:
    """
    The distances between all pairs of vertices, and the predecessors on the shortest paths.

    Returns:
        (dist, parent), or None when the graph has a negative cycle. dist[s][t] is the length
        of a shortest path from s to t, or UNREACHABLE (sys.maxsize) when there is none.
        parent[s][t] is the vertex before t on that path, or -1 when t is s or unreachable.

    Raises:
        ValueError: a negative num_vertices, or an edge with an endpoint that is not a vertex.
        TypeError: a weight that is not an integer.

    Time Complexity: O(V (V + E) log V), after O(V E) for the potentials
    Space Complexity: O(V^2 + E)
    """
    edges = list(edges)
    h = potentials(edges, num_vertices)
    if h is None:
        return None
    adj = _adjacency(reweight(edges, h), num_vertices)
    dist: Matrix = []
    parent: Matrix = []
    for s in range(num_vertices):
        shifted, before = _dijkstra(adj, s)
        # shifted[t] is the real distance + h[s] - h[t]; take the potentials out again
        dist.append([UNREACHABLE if d == _INFINITY else d - h[s] + h[t] for t, d in enumerate(shifted)])
        parent.append(before)
    return dist, parent


def johnson(edges: Iterable[Edge], num_vertices: int) -> Optional[Matrix]:
    """
    The matrix of shortest distances between all pairs of vertices: what floyd_warshall of this
    repository returns for the same graph. dist[s][t] is UNREACHABLE (sys.maxsize) when no path
    leads from s to t; the result is None when the graph has a negative cycle.

    Raises, time and space: as johnson_with_path.
    """
    result = johnson_with_path(edges, num_vertices)
    return None if result is None else result[0]


def reconstruct_path(parent: Matrix, start: int, end: int) -> Optional[List[int]]:
    """
    The path start, ..., end along the predecessors of johnson_with_path: [start] when end is
    start, None when there is no path (or when the predecessors do not lead back to start
    within V - 1 steps, which the matrix of johnson_with_path never does).

    Raises:
        ValueError: start or end is not a vertex.

    Time Complexity: O(length of the path)
    """
    n = len(parent)
    if not (0 <= start < n and 0 <= end < n):
        raise ValueError(f"start {start} and end {end} must be in [0, {n})")
    path = [end]
    while path[-1] != start:
        before = parent[start][path[-1]]
        if before == -1 or len(path) == n:
            return None
        path.append(before)
    path.reverse()
    return path


def negative_cycle(edges: Iterable[Edge], num_vertices: int) -> Optional[List[int]]:
    """
    The vertices of one cycle whose weights sum below zero, in the order of its edges, or None
    when there is none. [a, b, c] stands for a -> b -> c -> a, and [a] for a self-loop.

    Which one: take the first vertex that round num_vertices of Bellman-Ford improves, go back
    num_vertices predecessors from it, which always ends on a cycle, and list that cycle from
    its lowest vertex. Of parallel edges the cheapest counts. The choice depends on the order
    of the edges.

    Raises: as johnson_with_path.

    Time Complexity: O(V E)
    Space Complexity: O(V + E)
    """
    _, parent, vertex = _bellman_ford(_read_edges(edges, num_vertices), num_vertices)
    if vertex == -1:
        return None
    for _ in range(num_vertices):
        vertex = parent[vertex]
    cycle = [vertex]
    while parent[cycle[-1]] != vertex:
        cycle.append(parent[cycle[-1]])
    cycle.reverse()
    lowest = cycle.index(min(cycle))
    return cycle[lowest:] + cycle[:lowest]


if __name__ == "__main__":
    # A to E are vertices 0 to 4. The edge A->B costs 5, but the cheapest way from A to B is
    # A->D->C->B: 3 + 4 - 4 = 3, over the negative edge.
    example = [(0, 1, 5), (0, 3, 3), (1, 3, 6), (1, 4, 1), (2, 1, -4), (3, 2, 4), (3, 4, 2), (4, 0, -2)]
    h = potentials(example, 5)
    print("potentials:", h)  # [-5, -4, 0, -2, -3]
    print("new weights:", [weight for _, _, weight in reweight(example, h)])  # [4, 0, 4, 0, 0, 2, 3, 0]
    dist, parent = johnson_with_path(example, 5)
    for name, row in zip("ABCDE", dist):
        print(f"from {name}:", row)
    print("path A to B:", reconstruct_path(parent, 0, 1))  # [0, 3, 2, 1]
    # With E->A at -6 the cycle A->D->E->A sums to 3 + 2 - 6 = -1: no shortest paths.
    broken = example[:-1] + [(4, 0, -6)]
    print("negative cycle:", johnson(broken, 5), negative_cycle(broken, 5))
