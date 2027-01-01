"""
Unit tests for min-cost max-flow.

On 4,200 seeded random networks the flow value is compared with this repository's Dinic (parallel
edges merged), and the cost with a cycle-cancelling solver written here, which shares no code with
the module: it takes any flow of the wanted amount and removes negative cycles until none is left.
On 1,500 tiny networks both are also compared with an enumeration of every integer flow. Every
result is checked on its own as well: capacities, conservation, the cost added up edge by edge, and
no residual entry with a negative reduced cost under the returned potentials, which proves that the
flow is a cheapest one. Counting wrappers around the module's helpers and its heap fail when the
early stops, the check for stale entries or the potentials are lost. The values that the C++ and Go
tests pin come from this module.
"""

import itertools
import os
import random
import sys
import unittest

import min_cost_max_flow as module
from min_cost_max_flow import FlowResult, NegativeCycleError, Round, min_cost_flow, min_cost_max_flow

# Dinic is the reference for the flow value; only this test imports it.
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "Dinic", "Python"))
from dinic import dinic  # noqa: E402

# Vertex 0 is the source and 3 the sink: the example of the README and of the site.
EXAMPLE = [(0, 1, 3, 1), (0, 2, 2, 4), (1, 2, 2, 1), (1, 3, 3, 5), (2, 3, 3, 1), (2, 3, 1, 9)]
NEGATIVE = [(0, 1, 2, 4), (0, 2, 3, 2), (1, 2, 2, -3), (1, 3, 1, 1), (2, 3, 4, 2)]
CYCLE = [(0, 1, 2, 2), (1, 2, 3, -4), (2, 3, 3, 1), (3, 1, 1, 2), (3, 4, 2, 1)]


def bellman_ford_cycle(arcs, n):
    """The indexes of the arcs (u, v, cost) of one negative cycle, or None."""
    dist, before = [0] * n, [None] * n
    for _ in range(n):
        last = None
        for i, (u, v, cost) in enumerate(arcs):
            if dist[u] + cost < dist[v]:
                dist[v], before[v], last = dist[u] + cost, i, v
        if last is None:
            return None
    for _ in range(n):
        last = arcs[before[last]][0]
    cycle, v = [], last
    while not cycle or v != last:
        cycle.append(before[v])
        v = arcs[before[v]][0]
    return cycle


def cancel_cycles(edges, n, source, sink, amount=None):
    """
    (flow, cost) of the cheapest flow of amount units (None: of the largest flow) by cycle
    cancelling, or None when the network cannot carry amount.
    """
    used = [0] * len(edges)

    def residual():
        for i, (u, v, capacity, cost) in enumerate(edges):
            if used[i] < capacity:
                yield u, v, cost, i, 1
            if used[i] > 0:
                yield v, u, -cost, i, -1

    flow = 0
    while source != sink and flow != amount:  # any path, one unit at a time
        reached, grown = {source: None}, True
        while grown and sink not in reached:
            grown = False
            for u, v, _, i, sign in list(residual()):
                if u in reached and v not in reached:
                    reached[v], grown = (u, i, sign), True
        if sink not in reached:
            break
        v = sink
        while v != source:
            v, i, sign = reached[v]
            used[i] += sign
        flow += 1
    if amount is not None and flow != amount:
        return None
    while True:
        arcs = list(residual())
        cycle = bellman_ford_cycle([arc[:3] for arc in arcs], n)
        if cycle is None:
            return flow, sum(f * e[3] for f, e in zip(used, edges))
        for a in cycle:
            used[arcs[a][3]] += arcs[a][4]


def every_flow(edges, n, source, sink):
    """{amount: the least cost} over all integer flows, circulations included."""
    best = {}
    for flows in itertools.product(*(range(e[2] + 1) for e in edges)):
        net = [0] * n
        for f, (u, v, _, _) in zip(flows, edges):
            net[u] += f
            net[v] -= f
        if all(x == 0 for v, x in enumerate(net) if v not in (source, sink)) and net[source] >= 0:
            cost = sum(f * e[3] for f, e in zip(flows, edges))
            best[net[source]] = min(cost, best.get(net[source], cost))
    return best


def merged(edges, n):
    """The network as Dinic takes it: capacities of parallel edges added up, costs dropped."""
    graph = {v: {} for v in range(n)}
    for u, v, capacity, _ in edges:
        if u != v:
            graph[u][v] = graph[u].get(v, 0) + capacity
    return graph


def random_network(rng, kind):
    """(edges, n, source, sink). Parallel and opposite edges and self-loops turn up in all kinds."""
    n = rng.randint(2, 7)
    source, sink = rng.sample(range(n), 2)
    m = rng.randint(1, 3 * n)
    pairs = [(rng.randrange(n), rng.randrange(n)) for _ in range(m)]
    if kind == "plain":
        return [(u, v, rng.randint(0, 5), rng.randint(0, 9)) for u, v in pairs], n, source, sink
    if kind == "negative":
        # Costs p[v] - p[u] + extra for a hidden p: many negative ones, never a negative cycle.
        p = [rng.randint(-9, 9) for _ in range(n)]
        return [(u, v, rng.randint(0, 5), p[v] - p[u] + rng.choice([0, 0, 1, 2, 6])) for u, v in pairs], n, source, sink
    if kind == "ties":
        return [(u, v, rng.randint(0, 3), rng.randint(0, 1)) for u, v in pairs], n, source, sink
    if kind == "parallel":
        pairs = [rng.choice(pairs[:4]) for _ in range(m)]
        pairs = [(v, u) if rng.random() < 0.3 else (u, v) for u, v in pairs]
        return [(u, v, rng.randint(1, 4), rng.randint(0, 9)) for u, v in pairs], n, source, sink
    if kind == "assignment":  # k workers, k jobs: here later rounds often take flow back
        k = rng.randint(2, 4)
        edges = [(0, 1 + i, 1, 0) for i in range(k)] + [(k + 1 + j, 2 * k + 1, 1, 0) for j in range(k)]
        edges += [(1 + i, k + 1 + j, 1, rng.randint(0, 9)) for i in range(k) for j in range(k) if rng.random() < 0.8]
        rng.shuffle(edges)
        return edges, 2 * k + 2, 0, 2 * k + 1
    if kind == "apart":  # nothing crosses from the source's half to the sink's
        half = {source} | {v for v in range(n) if v != sink and rng.random() < 0.5}
        return [(u, v, rng.randint(1, 5), rng.randint(0, 9)) for u, v in pairs if not (u in half and v not in half)], n, source, sink
    if kind == "wild":  # negative cycles are welcome
        return [(u, v, rng.randint(0, 3), rng.randint(-3, 6)) for u, v in pairs], n, source, sink
    raise ValueError(kind)


KINDS = ("plain", "negative", "ties", "parallel", "assignment", "apart", "wild")


def doubling(k):
    """
    (edges, n, source, sink) of a network with 2k + 2 vertices and 4k + 1 edges that takes 2^k
    rounds (after Zadeh, 1973). Each step wraps the network before in a new source and sink: the
    flow first runs through it forwards, and then takes all of that back over two dearer edges.
    """
    edges, n, source, sink, flow, dearest = [(0, 1, 1, 0)], 2, 0, 1, 1, 0
    for _ in range(k):
        price = dearest + 1
        edges += [(n, source, flow, 0), (sink, n + 1, flow, 0), (n, sink, flow, price), (source, n + 1, flow, price)]
        source, sink, n, flow, dearest = n, n + 1, n + 2, 2 * flow, 2 * price
    return edges, n, source, sink


class FlowCase(unittest.TestCase):
    def check(self, result, edges, n, source, sink):
        """Everything that can be checked on a result without another solver."""
        where = (edges, n, source, sink)
        self.assertEqual(len(result.edge_flows), len(edges), where)
        net = [0] * n
        for f, (u, v, capacity, cost) in zip(result.edge_flows, edges):
            self.assertTrue(0 <= f <= capacity, where)
            net[u] += f
            net[v] -= f
            reduced = cost + result.potentials[u] - result.potentials[v]
            self.assertTrue(f == capacity or reduced >= 0, where)
            self.assertTrue(f == 0 or -reduced >= 0, where)
        want = [0] * n
        want[source] += result.flow
        want[sink] -= result.flow
        self.assertEqual(net, want, where)
        self.assertEqual(result.cost, sum(f * e[3] for f, e in zip(result.edge_flows, edges)), where)
        self.assertEqual(result.flow, sum(r.amount for r in result.rounds), where)
        self.assertEqual(result.cost, sum(r.amount * r.unit_cost for r in result.rounds), where)
        prices = [r.unit_cost for r in result.rounds]
        self.assertEqual(prices, sorted(prices), where)
        for path, amount, _ in result.rounds:
            self.assertEqual((path[0], path[-1], len(set(path))), (source, sink, len(path)), where)
            self.assertGreater(amount, 0, where)


class TestExample(FlowCase):
    def test_the_rounds(self):
        result = min_cost_max_flow(EXAMPLE, 4, 0, 3)
        self.assertEqual(
            result,
            FlowResult(
                5,
                25,
                [3, 2, 1, 2, 3, 0],
                [Round([0, 1, 2, 3], 2, 3), Round([0, 2, 3], 1, 5), Round([0, 1, 3], 1, 6), Round([0, 2, 1, 3], 1, 8)],
                [0, 3, 4, 8],
            ),
        )
        self.check(result, EXAMPLE, 4, 0, 3)

    def test_the_potentials_after_each_round(self):
        seen, real = [], module._raise_potentials

        def spy(h, dist, sink):
            real(h, dist, sink)
            seen.append((list(dist), list(h)))

        module._raise_potentials = spy
        try:
            min_cost_max_flow(EXAMPLE, 4, 0, 3)
        finally:
            module._raise_potentials = real
        self.assertEqual(
            seen,
            [([0, 1, 2, 3], [0, 1, 2, 3]), ([0, 0, 2, 2], [0, 1, 4, 5]), ([0, 0, 0, 1], [0, 1, 4, 6]), ([0, 2, 0, 2], [0, 3, 4, 8])],
        )

    def test_greedy_without_backward_entries_pays_more(self):
        real = module._push

        def forget(network, via, source, sink, limit):
            path, amount = real(network, via, source, sink, limit)
            v = sink
            while v != source:
                network.room[via[v] ^ 1] = 0
                v = network.head[via[v] ^ 1]
            return path, amount

        module._push = forget
        try:
            greedy = min_cost_max_flow(EXAMPLE, 4, 0, 3)
            stuck = min_cost_max_flow(EXAMPLE[:5], 4, 0, 3)
        finally:
            module._push = real
        self.assertEqual((greedy.flow, greedy.cost, greedy.rounds[-1]), (5, 30, Round([0, 2, 3], 1, 13)))
        self.assertEqual((stuck.flow, stuck.cost), (4, 17))
        # The edge at cost 9 stays empty in the cheapest flow, so leaving it out changes nothing.
        self.assertEqual(min_cost_max_flow(EXAMPLE[:5], 4, 0, 3)[:2], (5, 25))

    def test_given_amounts(self):
        costs = [min_cost_flow(EXAMPLE, 4, 0, 3, k).cost for k in range(6)]
        self.assertEqual(costs, [0, 3, 6, 11, 17, 25])
        self.assertIsNone(min_cost_flow(EXAMPLE, 4, 0, 3, 6))
        one = min_cost_flow(EXAMPLE, 4, 0, 3, 1)
        self.assertEqual((one.edge_flows, one.rounds), ([1, 0, 1, 0, 1, 0], [Round([0, 1, 2, 3], 1, 3)]))

    def test_negative_costs(self):
        result = min_cost_max_flow(NEGATIVE, 4, 0, 3)
        self.assertEqual(
            result,
            FlowResult(
                5, 20, [2, 3, 1, 1, 4], [Round([0, 1, 2, 3], 2, 3), Round([0, 2, 3], 2, 4), Round([0, 2, 1, 3], 1, 6)], [0, 5, 2, 6]
            ),
        )
        self.assertEqual(module._first_potentials(NEGATIVE, 4), [0, 0, -3, -1])

    def test_assignment(self):
        # Workers 1 and 2, jobs 3 and 4. The first pair is the cheapest; the second round moves it.
        edges = [(0, 1, 1, 0), (0, 2, 1, 0), (1, 3, 1, 1), (1, 4, 1, 2), (2, 3, 1, 2), (2, 4, 1, 9), (3, 5, 1, 0), (4, 5, 1, 0)]
        result = min_cost_max_flow(edges, 6, 0, 5)
        self.assertEqual((result.flow, result.cost), (2, 4))
        self.assertEqual(result.rounds, [Round([0, 1, 3, 5], 1, 1), Round([0, 2, 3, 1, 4, 5], 1, 3)])


class TestSmallNetworks(FlowCase):
    def test_nothing_to_send(self):
        none = FlowResult(0, 0, [], [], [0, 0])
        self.assertEqual(min_cost_max_flow([], 2, 0, 1), none)
        self.assertEqual(min_cost_flow([], 2, 0, 1, 0), none)
        self.assertIsNone(min_cost_flow([], 2, 0, 1, 1))

    def test_the_sink_cannot_be_reached(self):
        edges = [(0, 1, 5, 1), (3, 2, 5, 1)]
        self.assertEqual(min_cost_max_flow(edges, 4, 0, 3), FlowResult(0, 0, [0, 0], [], [0, 0, 0, 0]))

    def test_source_is_sink(self):
        edges = [(0, 1, 2, 3), (1, 0, 2, -3)]
        self.assertEqual(min_cost_max_flow(edges, 2, 0, 0), FlowResult(0, 0, [0, 0], [], [-3, 0]))
        self.assertEqual(min_cost_max_flow([], 1, 0, 0), FlowResult(0, 0, [], [], [0]))
        self.assertEqual(min_cost_flow(edges, 2, 1, 1, 0).flow, 0)
        self.assertIsNone(min_cost_flow(edges, 2, 1, 1, 1))

    def test_self_loops_and_empty_edges(self):
        # A loop never carries flow; an edge of capacity 0 does not exist, whatever its cost.
        edges = [(0, 0, 4, 2), (0, 1, 3, 5), (1, 1, 2, 0), (0, 1, 0, -50), (1, 1, 0, -1)]
        self.assertEqual(min_cost_max_flow(edges, 2, 0, 1), FlowResult(3, 15, [0, 3, 0, 0, 0], [Round([0, 1], 3, 5)], [0, 5]))

    def test_parallel_and_opposite_edges(self):
        parallel = [(0, 1, 2, 7), (0, 1, 3, 2), (0, 1, 1, 7)]
        result = min_cost_max_flow(parallel, 2, 0, 1)
        self.assertEqual((result.edge_flows, result.rounds), ([2, 3, 1], [Round([0, 1], 3, 2), Round([0, 1], 2, 7), Round([0, 1], 1, 7)]))
        self.assertEqual(min_cost_flow(parallel, 2, 0, 1, 4).edge_flows, [1, 3, 0])  # on a tie, the first edge given
        opposite = [(0, 1, 2, 7), (1, 0, 5, 1)]
        self.assertEqual(min_cost_max_flow(opposite, 2, 0, 1).edge_flows, [2, 0])
        # Here the flow does use both directions: a cycle of cost 0 is never entered, though.
        self.assertEqual(min_cost_max_flow([(0, 1, 2, 7), (1, 0, 5, -7)], 2, 0, 1).edge_flows, [2, 0])

    def test_ties_go_to_the_lower_vertex(self):
        edges = [(0, 2, 1, 1), (2, 3, 1, 1), (0, 1, 1, 1), (1, 3, 1, 1)]
        for order in itertools.permutations(edges):
            self.assertEqual([r.path for r in min_cost_max_flow(order, 4, 0, 3).rounds], [[0, 1, 3], [0, 2, 3]])

    def test_edges_may_come_from_a_generator(self):
        self.assertEqual(min_cost_max_flow((e for e in EXAMPLE), 4, 0, 3).cost, 25)

    def test_big_integers_stay_exact(self):
        big = 10**30
        result = min_cost_max_flow([(0, 1, big, big), (1, 2, big + 1, 1 - big)], 3, 0, 2)
        self.assertEqual((result.flow, result.cost), (big, big))


class TestInvalidInput(unittest.TestCase):
    def assert_refused(self, *args, error=ValueError):
        with self.assertRaises(error):
            min_cost_max_flow(*args)
        with self.assertRaises(error):
            min_cost_flow(*args, 1)

    def test_a_vertex_that_does_not_exist(self):
        for bad in ((0, 2, 1, 1), (2, 0, 1, 1), (-1, 0, 1, 1), (0, -1, 1, 1), (0, 2, 0, 1)):
            self.assert_refused([(0, 1, 1, 1), bad], 2, 0, 1)
        for source, sink in ((2, 0), (0, 2), (-1, 0), (0, -1)):
            self.assert_refused([(0, 1, 1, 1)], 2, source, sink)
        self.assert_refused([], 0, 0, 0)
        self.assert_refused([], -1, 0, 0)

    def test_a_negative_capacity_or_amount(self):
        self.assert_refused([(0, 1, -1, 1)], 2, 0, 1)
        with self.assertRaises(ValueError):
            min_cost_flow(EXAMPLE, 4, 0, 3, -1)

    def test_numbers_that_are_not_integers(self):
        for bad in (1.5, 2.0, "3", None):
            self.assert_refused([(0, 1, bad, 1)], 2, 0, 1, error=TypeError)
            self.assert_refused([(0, 1, 1, bad)], 2, 0, 1, error=TypeError)
            with self.assertRaises(TypeError):
                min_cost_flow(EXAMPLE, 4, 0, 3, bad)


class TestNegativeCycle(FlowCase):
    def assert_refused(self, *args):
        with self.assertRaises(NegativeCycleError):
            min_cost_max_flow(*args)
        for amount in (0, 1):
            with self.assertRaises(NegativeCycleError):
                min_cost_flow(*args, amount)

    def test_refused(self):
        self.assert_refused(CYCLE, 5, 0, 4)
        self.assert_refused([(0, 1, 1, 1), (1, 1, 1, -1)], 2, 0, 1)  # a self-loop
        self.assert_refused([(0, 1, 1, 2), (1, 0, 1, -3)], 2, 0, 0)  # also when there is nothing to send

    def test_a_cheapest_flow_exists_all_the_same(self):
        # Two units along 0 -> 1 -> 2 -> 3 -> 4 cost 0. One more round 1 -> 2 -> 3 -> 1, which no path
        # from the source to the sink can send, brings the cost to -1.
        self.assertEqual(every_flow(CYCLE, 5, 0, 4), {0: -1, 1: -1, 2: -1})

    def test_a_cycle_that_the_source_does_not_reach_counts(self):
        # Rightly so: one unit on 2 -> 3 -> 2 is part of the cheapest flow, and it costs -1.
        edges = [(0, 1, 2, 3), (2, 3, 1, 1), (3, 2, 1, -2)]
        self.assertEqual(every_flow(edges, 4, 0, 1)[2], 5)
        self.assert_refused(edges, 4, 0, 1)

    def test_an_edge_without_capacity_closes_no_cycle(self):
        edges = [e if e[:2] != (3, 1) else (3, 1, 0, 2) for e in CYCLE]
        self.assertEqual(min_cost_max_flow(edges, 5, 0, 4)[:2], (2, 0))

    def test_a_cycle_of_cost_zero_is_allowed(self):
        edges = [e if e[:2] != (3, 1) else (3, 1, 1, 3) for e in CYCLE]
        self.check(min_cost_max_flow(edges, 5, 0, 4), edges, 5, 0, 4)


class TestAgainstOtherSolvers(FlowCase):
    def test_random_networks(self):
        rng = random.Random(20270101)
        refused = carried = backward = 0
        real, against = module._push, []

        def spy(network, via, source, sink, limit):
            before = list(network.room)
            result = real(network, via, source, sink, limit)
            against.append(any(now < then for now, then in zip(network.room[1::2], before[1::2])))
            return result

        for kind in KINDS:
            for _ in range(600):
                edges, n, source, sink = network = random_network(rng, kind)
                if bellman_ford_cycle([(u, v, cost) for u, v, capacity, cost in edges if capacity], n):
                    self.assertEqual(kind, "wild")
                    with self.assertRaises(NegativeCycleError):
                        min_cost_max_flow(*network)
                    refused += 1
                    continue
                against.clear()
                module._push = spy
                try:
                    result = min_cost_max_flow(*network)
                finally:
                    module._push = real
                backward += any(against)
                self.check(result, *network)
                self.assertEqual(result.flow, dinic(merged(edges, n), source, sink), network)
                self.assertEqual((result.flow, result.cost), cancel_cycles(*network), network)
                amount = rng.randint(0, result.flow + 1)
                part = min_cost_flow(*network, amount)
                if amount > result.flow:
                    self.assertIsNone(part, network)
                else:
                    self.check(part, *network)
                    self.assertEqual((part.flow, part.cost), cancel_cycles(*network, amount), network)
                if kind == "apart":
                    self.assertEqual(result.rounds, [], network)
                carried += result.flow > 0
        # The networks are of every sort: refused, carrying flow, and with flow that is taken back.
        self.assertTrue(200 < refused < 400 and carried > 1500 and backward > 200, (refused, carried, backward))

    def test_tiny_networks_against_every_flow(self):
        rng = random.Random(1961)
        tried = several = 0
        while tried < 1500:
            n = rng.randint(2, 5)
            p = [rng.randint(-4, 4) for _ in range(n)]
            pairs = [(rng.randrange(n), rng.randrange(n)) for _ in range(rng.randint(1, 6))]
            edges = [(u, v, rng.randint(0, 2), p[v] - p[u] + rng.randint(0, 4)) for u, v in pairs]
            source, sink = rng.sample(range(n), 2)
            best = every_flow(edges, n, source, sink)
            result = min_cost_max_flow(edges, n, source, sink)
            self.assertEqual((result.flow, result.cost), (max(best), best[max(best)]), edges)
            for amount, cost in best.items():
                self.assertEqual(min_cost_flow(edges, n, source, sink, amount).cost, cost, (edges, amount))
            tried += 1
            several += result.flow > 1
        self.assertGreater(several, 150)

    def test_the_rounds_give_the_cost_of_every_amount(self):
        rng = random.Random(3)
        for _ in range(200):
            network = random_network(rng, "negative")
            result = min_cost_max_flow(*network)
            costs = [0]
            for r in result.rounds:
                costs += [costs[-1] + r.unit_cost * k for k in range(1, r.amount + 1)]
            self.assertEqual(costs, [min_cost_flow(*network, k).cost for k in range(result.flow + 1)])
            steps = [b - a for a, b in zip(costs, costs[1:])]
            self.assertEqual(steps, sorted(steps))  # the cost is convex in the amount


class TestPotentials(FlowCase):
    """What happens to the vertices that the search does not settle."""

    def solve(self, rule, *network, whole_search=False):
        real = module._raise_potentials, module._dijkstra
        module._raise_potentials = rule
        if whole_search:
            module._dijkstra = lambda network, h, source, sink: real[1](network, h, source, -1)
        try:
            return min_cost_max_flow(*network)
        finally:
            module._raise_potentials, module._dijkstra = real

    def test_leaving_unsettled_vertices_as_they_are_gives_a_wrong_cost(self):
        def leave(h, dist, sink):
            for v, d in enumerate(dist):
                if d <= dist[sink]:
                    h[v] += d

        network = [(0, 1, 2, 5), (1, 3, 2, 4), (0, 3, 2, 3), (2, 3, 1, 0), (2, 1, 2, 1), (1, 2, 2, 3)], 4, 0, 3
        right = min_cost_max_flow(*network)
        self.check(right, *network)
        self.assertEqual((right.flow, right.cost), cancel_cycles(*network))
        wrong = self.solve(leave, *network)
        self.assertEqual((right.flow, right.cost, wrong.flow, wrong.cost), (4, 23, 4, 24))

    def test_leaving_unreached_vertices_as_they_are_loses_the_proof(self):
        # Even when the search settles all it can reach. Vertex 1 leads to the sink and nothing
        # leads to 1, so its edge ends with the reduced cost 0 + 0 - 2.
        def leave(h, dist, sink):
            for v, d in enumerate(dist):
                if d != module._INFINITY:
                    h[v] += d

        network = [(0, 2, 1, 2), (1, 2, 1, 0)], 3, 0, 2
        self.assertEqual(self.solve(leave, *network, whole_search=True).potentials, [0, 0, 2])
        self.assertEqual(min_cost_max_flow(*network).potentials, [0, 2, 2])
        self.check(min_cost_max_flow(*network), *network)


class TestWork(unittest.TestCase):
    """Counted work, so that losing an optimisation fails a test."""

    def run_counted(self, *args):
        """Runs min_cost_max_flow and returns (result, counts)."""
        counts = {"relax": 0, "search": 0, "read": 0, "push": 0, "pop": 0}
        names = ("_relax_round", "_build_network", "_dijkstra", "heappush", "heappop")
        real = {name: getattr(module, name) for name in names}

        class CountingList(list):
            def __iter__(self):
                for item in list.__iter__(self):
                    counts["read"] += 1
                    yield item

        def counted(key, name):
            def call(*inner):
                counts[key] += 1
                return real[name](*inner)

            return call

        def build(*inner):
            network = real["_build_network"](*inner)
            return network._replace(out=[CountingList(entries) for entries in network.out])

        module._relax_round = counted("relax", "_relax_round")
        module._build_network = build
        module._dijkstra = counted("search", "_dijkstra")
        module.heappush = counted("push", "heappush")
        module.heappop = counted("pop", "heappop")
        try:
            return min_cost_max_flow(*args), counts
        finally:
            for name, function in real.items():
                setattr(module, name, function)

    def test_bellman_ford_runs_only_when_a_cost_is_negative(self):
        self.assertEqual(self.run_counted(EXAMPLE, 4, 0, 3)[1]["relax"], 0)
        self.assertEqual(self.run_counted(EXAMPLE + [(0, 1, 0, -5)], 4, 0, 3)[1]["relax"], 0)  # no capacity
        chain = [(u, u + 1, 1, -1) for u in range(49)]
        self.assertEqual(self.run_counted(chain, 50, 0, 49)[1]["relax"], 2)
        self.assertEqual(self.run_counted(chain[::-1], 50, 0, 49)[1]["relax"], 50)

    def test_each_search_reads_each_entry_at_most_once(self):
        # Every vertex improves all the later ones, so the heap fills with stale entries.
        k = 40
        edges = [(i, j, 1, 2 * (j - i) - 1) for i in range(k) for j in range(i + 1, k)]
        result, counts = self.run_counted(edges, k, 0, k - 1)
        self.assertLessEqual(counts["read"], counts["search"] * 2 * len(edges))
        self.assertEqual(counts["search"], len(result.rounds) + 1)
        self.assertGreater(counts["push"], 700)

    def test_the_search_stops_at_the_sink(self):
        # The sink is the nearest vertex; behind the source hang 200 farther ones with edges.
        edges = [(0, 1, 1, 1)] + [(0, v, 1, 5) for v in range(2, 202)] + [(v, v + 1, 1, 5) for v in range(2, 201)]
        _, counts = self.run_counted(edges, 202, 0, 1)
        self.assertEqual(counts["read"], 201 + 799)  # the edges of the source, and one whole search at the end

    def test_potentials_save_most_of_the_work(self):
        # Against the same method with a whole Bellman-Ford, and no potentials, in every round.
        for n in (50, 100, 200):
            rng = random.Random(n)
            hidden = [rng.randint(0, 50) for _ in range(n)]
            ends = [(rng.randrange(n), rng.randrange(n)) for _ in range(4 * n)]
            ends += [(0, rng.randrange(1, n - 1)) for _ in range(4)] + [(rng.randrange(1, n - 1), n - 1) for _ in range(4)]
            edges = [(u, v, rng.randint(1, 10), hidden[v] - hidden[u] + rng.randint(0, 100)) for u, v in ends]
            result, counts = self.run_counted(edges, n, 0, n - 1)
            steps = counts["relax"] * len(edges) + counts["read"] + counts["push"] + counts["pop"]

            network = module._build_network(edges, n)
            flow = cost = slow = 0
            while True:
                dist = [float("inf")] * n
                via = [-1] * n
                dist[0] = 0
                dropped = True
                while dropped:
                    dropped = False
                    for u in range(n):
                        for e in network.out[u]:
                            slow += 1
                            v = network.head[e]
                            if network.room[e] and dist[u] + network.cost[e] < dist[v]:
                                dist[v] = dist[u] + network.cost[e]
                                via[v] = e
                                dropped = True
                if via[n - 1] == -1:
                    break
                _, pushed = module._push(network, via, 0, n - 1, None)
                flow += pushed
                cost += pushed * dist[n - 1]
            self.assertEqual((result.flow, result.cost), (flow, cost))
            self.assertGreater(len(result.rounds), 10)
            self.assertGreater(slow, 5 * steps, (n, slow, steps))

    def test_the_rounds_can_double_with_every_four_edges(self):
        for k in range(9):
            edges, n, source, sink = doubling(k)
            self.assertEqual((n, len(edges)), (2 * k + 2, 4 * k + 1))
            result = min_cost_max_flow(edges, n, source, sink)
            self.assertEqual((result.flow, len(result.rounds)), (2**k, 2**k))
            self.assertEqual([r.unit_cost for r in result.rounds], list(range(0, 2 ** (k + 1), 2)))

    def test_large_capacities_alone_do_not_add_rounds(self):
        big = [(u, v, capacity * 10**6, cost) for u, v, capacity, cost in EXAMPLE]
        self.assertEqual(len(min_cost_max_flow(big, 4, 0, 3).rounds), 4)


if __name__ == "__main__":
    unittest.main()
