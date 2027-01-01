"""
Min-Cost Max-Flow: the largest flow from a source to a sink and, among the largest ones, the
cheapest, when every edge has a capacity and a cost per unit. Negative costs are allowed.

The method is successive shortest paths: push flow along the cheapest path of the residual
network, again and again, until the sink is out of reach. Every edge u -> v of cost c leaves two
residual entries, one from u to v with the room that is left, at cost c, and one from v to u with
the flow that can still be taken back, at cost -c, because a unit taken back is a unit not paid.

The entries of cost -c are negative, and Dijkstra needs costs that are not. So every vertex v has
a potential h[v], as in Johnson's algorithm, and the search works with the reduced costs

    c' = c + h[u] - h[v]

which change every path from the source to the sink by the same h[source] - h[sink]. The first
potentials come from Bellman-Ford (or are all 0 when no cost is negative). After each search every
vertex adds its distance d[v] to h[v], but never more than d[sink]. That keeps c' >= 0 on every
entry with room, also on the backward entries that the next push opens.

- min_cost_max_flow: the cheapest of the largest flows.
- min_cost_flow: the cheapest flow of a given amount, or None when the network cannot carry it.

Both return the flow value, its cost, the flow on every edge, the rounds (path, amount, cost per
unit) and the last potentials, which prove that the flow is a cheapest one.

The network is a list of edges (u, v, capacity, cost) between the vertices 0 .. num_vertices - 1,
with integer capacities >= 0 and integer costs. It is a list, and not the dict of dicts of the other
flow algorithms here, because two parallel edges with different costs are two different edges.

Ties. The heap holds (distance, vertex), so of two vertices at the same distance the lower number
is settled first. The entries of a vertex are read in the order in which the edges were given, and
the way to a vertex changes only when its distance strictly drops. The C++ and Go versions follow
the same rules and return the same values.
"""

import operator
from heapq import heappop, heappush
from typing import Iterable, List, NamedTuple, Optional, Tuple

Edge = Tuple[int, int, int, int]

_INFINITY = float("inf")  # above every integer, whatever its size


class NegativeCycleError(ValueError):
    """The edges with a capacity above 0 contain a cycle whose costs sum below 0."""


class Round(NamedTuple):
    """One push: amount units along path, at unit_cost each."""

    path: List[int]
    amount: int
    unit_cost: int


class FlowResult(NamedTuple):
    """What min_cost_max_flow and min_cost_flow return."""

    flow: int
    cost: int
    # edge_flows[i]: the flow on edges[i].
    edge_flows: List[int]
    # The pushes in order. Their unit costs never fall.
    rounds: List[Round]
    # cost + potentials[u] - potentials[v] >= 0 on every residual entry with room.
    potentials: List[int]


class _Network(NamedTuple):
    """
    The residual network. edges[i] owns entry 2i, along the edge, and entry 2i + 1, against it, so
    the partner of entry e is e ^ 1. Parallel and opposite edges each have a pair of their own.
    """

    head: List[int]
    room: List[int]
    cost: List[int]
    out: List[List[int]]  # the entries that leave a vertex, in the order of the edges


def _read_edges(edges: Iterable[Edge], num_vertices: int, source: int, sink: int) -> List[Edge]:
    """The edges as a list, after checking the whole input."""
    if num_vertices < 0:
        raise ValueError(f"num_vertices must be >= 0, got {num_vertices}")
    if not (0 <= source < num_vertices and 0 <= sink < num_vertices):
        raise ValueError(f"source {source} and sink {sink} must be in [0, {num_vertices})")
    checked = []
    for u, v, capacity, cost in edges:
        if not (0 <= u < num_vertices and 0 <= v < num_vertices):
            raise ValueError(f"edge ({u}, {v}, {capacity}, {cost}) has an endpoint outside [0, {num_vertices})")
        if operator.index(capacity) < 0:
            raise ValueError(f"edge ({u}, {v}, {capacity}, {cost}) has a negative capacity")
        checked.append((u, v, operator.index(capacity), operator.index(cost)))
    return checked


def _build_network(edges: List[Edge], num_vertices: int) -> _Network:
    """The residual network of the flow 0: full room along every edge, none against it."""
    network = _Network([], [], [], [[] for _ in range(num_vertices)])
    for u, v, capacity, cost in edges:
        for tail, head, room, price in ((u, v, capacity, cost), (v, u, 0, -cost)):
            network.out[tail].append(len(network.head))
            network.head.append(head)
            network.room.append(room)
            network.cost.append(price)
    return network


def _relax_round(edges: List[Edge], h: List[int]) -> bool:
    """One round of Bellman-Ford over the edges with capacity. Returns whether an h dropped."""
    dropped = False
    for u, v, capacity, cost in edges:
        if capacity > 0 and h[u] + cost < h[v]:
            h[v] = h[u] + cost
            dropped = True
    return dropped


def _first_potentials(edges: List[Edge], num_vertices: int) -> List[int]:
    """
    Potentials with h[v] <= h[u] + cost for every edge with capacity: all 0 when no such edge has a
    negative cost, otherwise by Bellman-Ford from an added source with an edge of cost 0 to every
    vertex, which is the same as starting every h at 0. Raises NegativeCycleError when round
    num_vertices still lowers an h. The added source reaches every vertex, so a negative cycle
    counts wherever it is.
    """
    h = [0] * num_vertices
    if all(cost >= 0 for _, _, capacity, cost in edges if capacity > 0):
        return h
    for _ in range(num_vertices):
        if not _relax_round(edges, h):
            return h
    raise NegativeCycleError("the edges with capacity contain a cycle of negative cost")


def _dijkstra(network: _Network, h: List[int], source: int, sink: int) -> Tuple[List[float], List[int]]:
    """
    Dijkstra from the source over the entries with room, by the reduced costs, until the sink is
    settled. Returns (dist, via): via[v] is the entry that gave v its distance. A vertex that was
    not settled has an upper bound that is at least dist[sink], or infinity.
    """
    dist: List[float] = [_INFINITY] * len(h)
    via = [-1] * len(h)
    dist[source] = 0
    heap = [(0, source)]
    while heap:
        d, u = heappop(heap)
        if d > dist[u]:
            continue  # stale: u was pushed again with a smaller distance and is settled
        if u == sink:
            break
        for e in network.out[u]:
            if network.room[e] == 0:
                continue
            v = network.head[e]
            through = d + network.cost[e] + h[u] - h[v]
            if through < dist[v]:
                dist[v] = through
                via[v] = e
                heappush(heap, (through, v))
    return dist, via


def _raise_potentials(h: List[int], dist: List[float], sink: int) -> None:
    """
    Add min(dist[v], dist[sink]) to every h[v]. So a vertex that the search did not settle, or did
    not reach at all, rises by dist[sink]. Afterwards every entry with room still has a reduced
    cost >= 0, and the entries of the cheapest path have exactly 0, so their partners have too.
    """
    for v, d in enumerate(dist):
        h[v] += min(d, dist[sink])


def _push(network: _Network, via: List[int], source: int, sink: int, limit: Optional[int]) -> Tuple[List[int], int]:
    """
    Push as much as the path fits, and no more than limit, along the entries of via from the source
    to the sink. Returns the path and the amount.
    """
    entries = []
    v = sink
    while v != source:
        entries.append(via[v])
        v = network.head[via[v] ^ 1]
    entries.reverse()
    amount = min(network.room[e] for e in entries)
    if limit is not None:
        amount = min(amount, limit)
    for e in entries:
        network.room[e] -= amount
        network.room[e ^ 1] += amount
    return [source] + [network.head[e] for e in entries], amount


def _run(edges: Iterable[Edge], num_vertices: int, source: int, sink: int, amount: Optional[int]) -> FlowResult:
    """Successive shortest paths until the flow is amount (None: no limit) or the sink is out of reach."""
    edges = _read_edges(edges, num_vertices, source, sink)
    h = _first_potentials(edges, num_vertices)
    network = _build_network(edges, num_vertices)
    flow = cost = 0
    rounds: List[Round] = []
    while source != sink and flow != amount:
        dist, via = _dijkstra(network, h, source, sink)
        if dist[sink] == _INFINITY:
            break
        _raise_potentials(h, dist, sink)
        path, pushed = _push(network, via, source, sink, None if amount is None else amount - flow)
        unit_cost = h[sink] - h[source]  # every reduced cost on the path is 0 now
        flow += pushed
        cost += pushed * unit_cost
        rounds.append(Round(path, pushed, unit_cost))
    return FlowResult(flow, cost, network.room[1::2], rounds, h)


def min_cost_max_flow(edges: Iterable[Edge], num_vertices: int, source: int, sink: int) -> FlowResult:
    """
    The largest flow from source to sink, at the least cost among the flows of that value.

    Returns:
        FlowResult(flow, cost, edge_flows, rounds, potentials). When the sink cannot be reached,
        or is the source, flow and cost are 0 and there are no rounds.

    Raises:
        ValueError: a negative num_vertices, a source, a sink or an endpoint of an edge that is not
            a vertex, or a negative capacity.
        NegativeCycleError (a ValueError): the edges with capacity contain a negative cycle.
        TypeError: a capacity or a cost that is not an integer.

    Time Complexity: O(F (V + E) log V) for a flow of F, after O(V E) for the first potentials
    Space Complexity: O(V + E), plus the paths of the rounds
    """
    return _run(edges, num_vertices, source, sink, None)


def min_cost_flow(edges: Iterable[Edge], num_vertices: int, source: int, sink: int, amount: int) -> Optional[FlowResult]:
    """
    The cheapest flow of exactly amount units from source to sink, or None when the network cannot
    carry that much. An amount of 0 is always possible and costs 0; when the source is the sink,
    nothing else is.

    Raises: as min_cost_max_flow, and ValueError for a negative amount.

    Time Complexity: O(amount (V + E) log V), after O(V E) for the first potentials
    """
    if operator.index(amount) < 0:
        raise ValueError(f"amount must be >= 0, got {amount}")
    result = _run(edges, num_vertices, source, sink, amount)
    return result if result.flow == amount else None


if __name__ == "__main__":
    # Vertex 0 is the source and 3 the sink. The edges 2 -> 3 are parallel, at costs 1 and 9.
    example = [(0, 1, 3, 1), (0, 2, 2, 4), (1, 2, 2, 1), (1, 3, 3, 5), (2, 3, 3, 1), (2, 3, 1, 9)]
    result = min_cost_max_flow(example, 4, 0, 3)
    print("flow:", result.flow, "cost:", result.cost)  # flow: 5 cost: 25
    for path, amount, unit_cost in result.rounds:
        print("round:", path, "amount", amount, "cost per unit", unit_cost)
    print("flow on the edges:", result.edge_flows)  # [3, 2, 1, 2, 3, 0]
    print("potentials:", result.potentials)  # [0, 3, 4, 8]
    print("4 units cost:", min_cost_flow(example, 4, 0, 3, 4).cost)  # 17
    print("6 units:", min_cost_flow(example, 4, 0, 3, 6))  # None
    try:
        # 1 -> 2 -> 3 -> 1 costs -4 + 1 + 2 = -1.
        min_cost_max_flow([(0, 1, 2, 2), (1, 2, 3, -4), (2, 3, 3, 1), (3, 1, 1, 2), (3, 4, 2, 1)], 5, 0, 4)
    except NegativeCycleError as error:
        print("negative cycle:", error)
