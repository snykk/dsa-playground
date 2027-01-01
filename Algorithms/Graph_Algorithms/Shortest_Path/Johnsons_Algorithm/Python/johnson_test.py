"""
Unit tests for Johnson's algorithm.

The distances are compared with this repository's Floyd-Warshall on 3,600 seeded random graphs:
sparse, dense and disconnected ones, cycles of weight 0, parallel edges, self-loops and negative
cycles. On the same graphs every path is walked and its length added up, every new weight is
checked to be >= 0, every path's new length to differ by h[start] - h[end], and every negative
cycle to exist and to sum below zero. The predecessors are compared with a Dijkstra that picks
the next vertex by a linear scan, which is the tie rule written out. Counting wrappers around
the module's helpers and its heap fail when the early stop, the check for stale entries or the
single reading of each edge is lost. The values that the C++ and Go tests pin come from this
module.
"""

import itertools
import os
import random
import sys
import unittest

import johnson as module
from johnson import (
    UNREACHABLE,
    johnson,
    johnson_with_path,
    negative_cycle,
    potentials,
    reconstruct_path,
    reweight,
)

# Floyd-Warshall is the reference; only this test imports it.
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "Floyd_Warshall_Algorithm", "Python"))
from floyd_warshall import floyd_warshall  # noqa: E402

# A to E are vertices 0 to 4: the example of the README and of the site.
EXAMPLE = [(0, 1, 5), (0, 3, 3), (1, 3, 6), (1, 4, 1), (2, 1, -4), (3, 2, 4), (3, 4, 2), (4, 0, -2)]
U = UNREACHABLE


def floyd_reference(edges, n):
    graph = {}
    for u, v, w in edges:
        graph.setdefault(u, []).append((v, w))
    return floyd_warshall(graph, n)


def cheapest(edges):
    """{(u, v): the smallest weight among the edges u -> v}"""
    best = {}
    for u, v, w in edges:
        best[(u, v)] = min(w, best.get((u, v), w))
    return best


def length(path, best):
    return sum(best[(a, b)] for a, b in zip(path, path[1:]))


def scan_dijkstra(edges, n, start):
    """Dijkstra with the tie rule written out: settle the unsettled vertex with the smallest
    (distance, number), found by a scan, and let the first settled vertex that offers a distance
    keep it. Returns (dist, parent), with None for an unreached vertex."""
    best = cheapest(edges)
    dist, parent, open_ = {start: 0}, {start: -1}, set(range(n))
    while True:
        candidates = [(dist[v], v) for v in open_ if v in dist]
        if not candidates:
            return [dist.get(v) for v in range(n)], [parent.get(v, -1) for v in range(n)]
        d, u = min(candidates)
        open_.remove(u)
        for v in open_:
            if (u, v) in best and (v not in dist or d + best[(u, v)] < dist[v]):
                dist[v], parent[v] = d + best[(u, v)], u


def random_edges(rng, n, m, lo, hi):
    return [(rng.randrange(n), rng.randrange(n), rng.randint(lo, hi)) for _ in range(m)]


def random_graph(rng, kind):
    """(edges, n) of one of the kinds below. Self-loops and parallel edges turn up in all of them."""
    n = rng.randint(1, 9)
    if kind == "sparse":
        return random_edges(rng, n, rng.randint(0, 2 * n), -3, 9), n
    if kind == "dense":
        return random_edges(rng, n, rng.randint(n * n // 2, 2 * n * n), -1, 12), n
    if kind == "disconnected":
        half = rng.randint(1, n)
        left = random_edges(rng, half, rng.randint(0, 2 * half), -2, 8)
        right = [(u + half, v + half, w) for u, v, w in random_edges(rng, n - half or 1, rng.randint(0, n), -2, 8)]
        return left + [e for e in right if max(e[:2]) < n], n
    if kind == "shifted":
        # Weights p[v] - p[u] + extra for a hidden p: many negative edges, never a negative
        # cycle, and every cycle without an extra sums to exactly 0.
        p = [rng.randint(-20, 20) for _ in range(n)]
        edges = []
        for _ in range(rng.randint(n, 4 * n)):
            u, v = rng.randrange(n), rng.randrange(n)
            edges.append((u, v, p[v] - p[u] + rng.choice([0, 0, 0, 1, 2, 7])))
        return edges, n
    if kind == "zeros":
        return random_edges(rng, n, rng.randint(0, 3 * n), -1, 1), n
    if kind == "negative":
        return random_edges(rng, n, rng.randint(n, 3 * n), -9, 4), n
    raise ValueError(kind)


KINDS = ("sparse", "dense", "disconnected", "shifted", "zeros", "negative")


class TestExample(unittest.TestCase):
    def test_potentials_and_new_weights(self):
        h = potentials(EXAMPLE, 5)
        self.assertEqual(h, [-5, -4, 0, -2, -3])
        self.assertEqual(
            reweight(EXAMPLE, h),
            [(0, 1, 4), (0, 3, 0), (1, 3, 4), (1, 4, 0), (2, 1, 0), (3, 2, 2), (3, 4, 3), (4, 0, 0)],
        )

    def test_the_rounds_of_bellman_ford(self):
        dist, parent, rounds = [0] * 5, [-1] * 5, []
        for _ in range(4):
            first = module._relax_round(EXAMPLE, dist, parent)
            rounds.append((first, list(dist)))
        self.assertEqual(
            rounds,
            [(1, [-2, -4, 0, 0, 0]), (4, [-5, -4, 0, 0, -3]), (3, [-5, -4, 0, -2, -3]), (-1, [-5, -4, 0, -2, -3])],
        )

    def test_distances_and_predecessors(self):
        dist, parent = johnson_with_path(EXAMPLE, 5)
        self.assertEqual(
            dist,
            [[0, 3, 7, 3, 4], [-1, 0, 6, 2, 1], [-5, -4, 0, -2, -3], [-1, 0, 4, 0, 1], [-2, 1, 5, 1, 0]],
        )
        self.assertEqual(
            parent,
            [[-1, 2, 3, 0, 1], [4, -1, 3, 0, 1], [4, 2, -1, 0, 1], [4, 2, 3, -1, 1], [4, 2, 3, 0, -1]],
        )
        self.assertEqual(johnson(EXAMPLE, 5), dist)
        self.assertEqual(floyd_reference(EXAMPLE, 5), dist)
        self.assertIsNone(negative_cycle(EXAMPLE, 5))

    def test_paths(self):
        _, parent = johnson_with_path(EXAMPLE, 5)
        self.assertEqual(reconstruct_path(parent, 0, 1), [0, 3, 2, 1])
        self.assertEqual(reconstruct_path(parent, 0, 4), [0, 3, 2, 1, 4])
        self.assertEqual(reconstruct_path(parent, 2, 2), [2])

    def test_a_constant_on_every_edge_changes_the_shortest_path(self):
        # A->D->C->B has three edges and A->B one, so + 4 on each edge adds 12 to one path and
        # 4 to the other, and the order of the two turns around. The potentials add
        # h[A] - h[B] = -1 to both.
        long_way, direct = [0, 3, 2, 1], [0, 1]
        plus_four = [(u, v, w + 4) for u, v, w in EXAMPLE]
        new = reweight(EXAMPLE, potentials(EXAMPLE, 5))
        lengths = [(length(long_way, cheapest(e)), length(direct, cheapest(e))) for e in (EXAMPLE, plus_four, new)]
        self.assertEqual(lengths, [(3, 5), (15, 9), (2, 4)])

    def test_negative_cycle(self):
        broken = EXAMPLE[:-1] + [(4, 0, -6)]
        self.assertIsNone(potentials(broken, 5))
        self.assertIsNone(johnson(broken, 5))
        self.assertIsNone(johnson_with_path(broken, 5))
        self.assertEqual(negative_cycle(broken, 5), [0, 3, 4])


class TestSmallGraphs(unittest.TestCase):
    def test_no_vertices(self):
        self.assertEqual(potentials([], 0), [])
        self.assertEqual(reweight([], []), [])
        self.assertEqual(johnson([], 0), [])
        self.assertEqual(johnson_with_path([], 0), ([], []))
        self.assertIsNone(negative_cycle([], 0))

    def test_one_vertex(self):
        for edges in ([], [(0, 0, 0)], [(0, 0, 7)], [(0, 0, 7), (0, 0, 0)]):
            self.assertEqual(johnson_with_path(edges, 1), ([[0]], [[-1]]), edges)
            self.assertIsNone(negative_cycle(edges, 1))
        self.assertIsNone(johnson([(0, 0, -1)], 1))
        self.assertEqual(negative_cycle([(0, 0, -1)], 1), [0])

    def test_no_edges(self):
        self.assertEqual(johnson_with_path([], 3), ([[0, U, U], [U, 0, U], [U, U, 0]], [[-1] * 3] * 3))

    def test_unreachable(self):
        # Nothing leads to D (3), and A (0) is reached by nothing either.
        edges = [(0, 1, 4), (1, 2, -3), (0, 2, 2), (3, 2, 1)]
        dist, parent = johnson_with_path(edges, 4)
        self.assertEqual(dist, [[0, 4, 1, U], [U, 0, -3, U], [U, U, 0, U], [U, U, 1, 0]])
        self.assertEqual(parent, [[-1, 0, 1, -1], [-1, -1, 1, -1], [-1, -1, -1, -1], [-1, -1, 3, -1]])
        self.assertIsNone(reconstruct_path(parent, 2, 0))
        self.assertEqual(reconstruct_path(parent, 0, 2), [0, 1, 2])
        self.assertEqual(U, sys.maxsize)

    def test_parallel_edges_and_self_loops(self):
        edges = [(0, 1, 7), (0, 1, 3), (0, 1, 5), (1, 1, 0), (0, 0, 2), (1, 0, -3)]
        self.assertEqual(johnson(edges, 2), [[0, 3], [-3, 0]])
        # The cheapest of the parallel edges makes the cycle negative.
        self.assertEqual(negative_cycle(edges + [(0, 1, 2)], 2), [0, 1])

    def test_a_cycle_of_weight_zero_is_allowed(self):
        edges = [(0, 1, 2), (1, 2, -5), (2, 0, 3)]
        self.assertEqual(potentials(edges, 3), [-2, 0, -5])
        self.assertEqual([w for _, _, w in reweight(edges, [-2, 0, -5])], [0, 0, 0])
        self.assertEqual(johnson(edges, 3), [[0, 2, -3], [-2, 0, -5], [3, 5, 0]])
        self.assertIsNone(negative_cycle(edges, 3))

    def test_edges_may_come_from_a_generator(self):
        self.assertEqual(johnson((e for e in EXAMPLE), 5), johnson(EXAMPLE, 5))
        self.assertEqual(negative_cycle((e for e in [(0, 0, -1)]), 1), [0])

    def test_big_integers_stay_exact(self):
        big = 10**30
        edges = [(0, 1, big), (1, 2, -big - 1), (2, 3, big + 5)]
        self.assertEqual(johnson(edges, 4)[0], [0, big, -1, big + 4])


class TestTies(unittest.TestCase):
    def test_the_lower_vertex_is_settled_first(self):
        # Two paths of length 2 to vertex 3, through 1 and through 2, whatever the edge order.
        edges = [(0, 2, 1), (2, 3, 1), (0, 1, 1), (1, 3, 1)]
        for order in itertools.permutations(edges):
            _, parent = johnson_with_path(order, 4)
            self.assertEqual(parent[0], [-1, 0, 0, 1])

    def test_the_first_settled_vertex_wins_not_the_lowest(self):
        # Vertex 2 is settled at 1, before vertex 1 at 2; both offer 4 to vertex 3.
        _, parent = johnson_with_path([(0, 1, 2), (1, 3, 2), (0, 2, 1), (2, 3, 3)], 4)
        self.assertEqual(parent[0], [-1, 0, 0, 2])

    def test_the_number_of_edges_does_not_decide(self):
        # 0->1->2 and 0->2 both have length 2; vertex 0 is settled first, so it keeps vertex 2.
        self.assertEqual(reconstruct_path(johnson_with_path([(0, 1, 1), (1, 2, 1), (0, 2, 2)], 3)[1], 0, 2), [0, 2])
        # Here the way with more edges wins: vertex 2 is settled before vertex 4.
        edges = [(0, 1, 0), (1, 2, 0), (2, 3, 3), (0, 4, 1), (4, 3, 2)]
        self.assertEqual(reconstruct_path(johnson_with_path(edges, 5)[1], 0, 3), [0, 1, 2, 3])

    def test_the_order_of_the_edges_does_not_matter(self):
        rng = random.Random(606)
        for _ in range(300):
            edges, n = random_graph(rng, rng.choice(KINDS[:5]))
            want = (potentials(edges, n), johnson_with_path(edges, n))
            for _ in range(3):
                rng.shuffle(edges)
                self.assertEqual((potentials(edges, n), johnson_with_path(edges, n)), want)


class TestInvalidInput(unittest.TestCase):
    def test_a_vertex_that_does_not_exist(self):
        for bad in ((0, 2, 1), (2, 0, 1), (-1, 0, 1), (0, -1, 1)):
            edges = [(0, 1, 1), bad]
            for call in (potentials, johnson, johnson_with_path, negative_cycle):
                with self.assertRaises(ValueError, msg=(call.__name__, bad)):
                    call(edges, 2)
            with self.assertRaises(ValueError):
                reweight(edges, [0, 0])
        with self.assertRaises(ValueError):
            johnson([(0, 0, 1)], 0)

    def test_a_negative_number_of_vertices(self):
        for call in (potentials, johnson, johnson_with_path, negative_cycle):
            with self.assertRaises(ValueError):
                call([], -1)

    def test_a_weight_that_is_not_an_integer(self):
        for weight in (1.5, 2.0, "3", None):
            with self.assertRaises(TypeError):
                johnson([(0, 1, weight)], 2)

    def test_path_between_vertices_that_do_not_exist(self):
        _, parent = johnson_with_path(EXAMPLE, 5)
        for start, end in ((5, 0), (0, 5), (-1, 0), (0, -1)):
            with self.assertRaises(ValueError):
                reconstruct_path(parent, start, end)
        with self.assertRaises(ValueError):
            reconstruct_path([], 0, 0)

    def test_predecessors_that_never_reach_the_start(self):
        self.assertIsNone(reconstruct_path([[-1, 2, 1], [-1] * 3, [-1] * 3], 0, 1))


class TestAgainstFloydWarshall(unittest.TestCase):
    def check_cycle(self, edges, n):
        cycle = negative_cycle(edges, n)
        self.assertIsNotNone(cycle, (edges, n))
        self.assertEqual(len(set(cycle)), len(cycle))
        self.assertEqual(cycle[0], min(cycle))
        best = cheapest(edges)
        ring = cycle + cycle[:1]
        self.assertTrue(all(pair in best for pair in zip(ring, ring[1:])), (edges, cycle))
        self.assertLess(length(ring, best), 0, (edges, cycle))

    def check_graph(self, edges, n):
        """Returns True when the graph has a negative cycle."""
        want = floyd_reference(edges, n)
        result = johnson_with_path(edges, n)
        self.assertEqual(johnson(edges, n), want, (edges, n))
        if want is None:
            self.assertIsNone(result)
            self.assertIsNone(potentials(edges, n))
            self.check_cycle(edges, n)
            return True
        self.assertIsNone(negative_cycle(edges, n))
        dist, parent = result
        h = potentials(edges, n)
        # h[v] is the length of the shortest path that ends at v, wherever it starts.
        self.assertEqual(h, [min(dist[s][v] for s in range(n)) for v in range(n)])
        new = reweight(edges, h)
        self.assertTrue(all(w >= 0 for _, _, w in new), (edges, h))
        old_best, new_best = cheapest(edges), cheapest(new)
        for s in range(n):
            scan_dist, scan_parent = scan_dijkstra(new, n, s)
            self.assertEqual(parent[s], scan_parent, (edges, n, s))
            for t in range(n):
                path = reconstruct_path(parent, s, t)
                if dist[s][t] == UNREACHABLE:
                    self.assertIsNone(path)
                    self.assertIsNone(scan_dist[t])
                    continue
                self.assertEqual((path[0], path[-1], len(set(path))), (s, t, len(path)))
                self.assertEqual(length(path, old_best), dist[s][t])
                self.assertEqual(length(path, new_best) - dist[s][t], h[s] - h[t])
        return False

    def test_random_graphs(self):
        rng = random.Random(20270101)
        found = {}
        for kind in KINDS:
            found[kind] = sum(self.check_graph(*random_graph(rng, kind)) for _ in range(600))
        # The random graphs are of both sorts: 600 per kind, with these many negative cycles.
        self.assertEqual(found["shifted"], 0)
        self.assertGreater(found["negative"], 400)
        for kind in ("sparse", "dense", "disconnected", "zeros"):
            self.assertTrue(60 < found[kind] < 540, found)

    def test_larger_graphs(self):
        rng = random.Random(1977)
        for n in (20, 30, 40):
            for m in (n, 4 * n, n * n):
                p = [rng.randint(-50, 50) for _ in range(n)]
                edges = [(u, v, p[v] - p[u] + rng.randint(0, 9)) for u, v, _ in random_edges(rng, n, m, 0, 0)]
                self.assertEqual(johnson(edges, n), floyd_reference(edges, n))

    def test_any_path_changes_by_the_potentials_of_its_ends(self):
        # Not only the shortest paths: random walks, with repeated vertices.
        rng = random.Random(77)
        for _ in range(300):
            edges, n = random_graph(rng, "shifted")
            h = potentials(edges, n)
            new = reweight(edges, h)
            at = rng.randrange(n)
            start, old_length, new_length = at, 0, 0
            for _ in range(rng.randint(0, 20)):
                out = [i for i, e in enumerate(edges) if e[0] == at]
                if not out:
                    break
                i = rng.choice(out)
                old_length, new_length, at = old_length + edges[i][2], new_length + new[i][2], edges[i][1]
            self.assertEqual(new_length, old_length + h[start] - h[at])


class TestNegativeCycle(unittest.TestCase):
    def test_which_cycle(self):
        two = [(0, 1, 1), (1, 0, -2), (2, 3, 1), (3, 2, -2)]
        self.assertEqual(negative_cycle(two, 4), [0, 1])
        self.assertEqual(negative_cycle(two[2:] + two[:2], 4), [2, 3])

    def test_it_is_listed_along_its_edges_from_its_lowest_vertex(self):
        self.assertEqual(negative_cycle([(3, 1, -1), (1, 2, 0), (2, 3, 0)], 4), [1, 2, 3])
        self.assertEqual(negative_cycle([(3, 2, -1), (2, 1, 0), (1, 3, 0)], 4), [1, 3, 2])

    def test_a_cycle_that_vertex_0_does_not_reach(self):
        edges = [(0, 1, 1), (2, 3, -2), (3, 2, 1)]
        self.assertEqual(negative_cycle(edges, 4), [2, 3])
        self.assertIsNone(johnson(edges, 4))

    def test_a_vertex_behind_the_cycle_is_not_part_of_it(self):
        edges = [(0, 1, -1), (1, 0, 0), (1, 2, -5), (2, 3, -5)]
        self.assertEqual(negative_cycle(edges, 4), [0, 1])


class TestWork(unittest.TestCase):
    """Counted work, so that losing an optimisation fails a test."""

    def run_counted(self, edges, n):
        """Runs johnson and returns (rounds, edge reads per start, pushes, pops)."""
        counts = {"rounds": 0, "push": 0, "pop": 0}
        reads = []
        real = {name: getattr(module, name) for name in ("_relax_round", "_adjacency", "_dijkstra", "heappush", "heappop")}

        class CountingList(list):
            def __iter__(self):
                for item in list.__iter__(self):
                    reads[-1] += 1
                    yield item

        def counted(key, name):
            def call(*args):
                counts[key] += 1
                return real[name](*args)

            return call

        def dijkstra(adj, start):
            reads.append(0)
            return real["_dijkstra"](adj, start)

        module._relax_round = counted("rounds", "_relax_round")
        module.heappush = counted("push", "heappush")
        module.heappop = counted("pop", "heappop")
        module._adjacency = lambda *args: [CountingList(row) for row in real["_adjacency"](*args)]
        module._dijkstra = dijkstra
        try:
            johnson(edges, n)
        finally:
            for name, function in real.items():
                setattr(module, name, function)
        return counts["rounds"], reads, counts["push"], counts["pop"]

    def test_bellman_ford_stops_early(self):
        self.assertEqual(self.run_counted([(u, u + 1, 1) for u in range(99)], 100)[0], 1)  # nothing negative
        forward = [(u, u + 1, -1) for u in range(99)]
        self.assertEqual(self.run_counted(forward, 100)[0], 2)  # one round does it, one sees no change
        self.assertEqual(self.run_counted(forward[::-1], 100)[0], 100)  # the worst order: one vertex per round
        self.assertEqual(self.run_counted([], 100)[0], 1)

    def test_each_dijkstra_reads_each_edge_at_most_once(self):
        rng = random.Random(8)
        for n, m in ((30, 60), (30, 300), (30, 900), (80, 400)):
            p = [rng.randint(-50, 50) for _ in range(n)]
            edges = [(u, v, p[v] - p[u] + rng.randint(0, 99)) for u, v, _ in random_edges(rng, n, m, 0, 0)]
            _, reads, pushes, pops = self.run_counted(edges, n)
            self.assertEqual(len(reads), n)
            self.assertLessEqual(max(reads), m)
            self.assertEqual(pops, pushes + n)  # the first entry of each run is not pushed
            self.assertLessEqual(pushes, n * m)

    def test_stale_entries_are_skipped(self):
        # Every vertex i < k improves all the later ones, so each is pushed again and again;
        # only the entry with its final distance may read its edges.
        k = 40
        edges = [(i, j, 2 * (j - i) - 1) for i in range(k) for j in range(i + 1, k)]
        _, reads, pushes, _ = self.run_counted(edges, k)
        self.assertEqual(reads[0], len(edges))
        self.assertGreater(pushes, 5 * k * k)

    def test_against_the_cubic_work_of_floyd_warshall(self):
        # Relaxations plus heap operations against the V^3 cell updates of Floyd-Warshall: far
        # fewer on a sparse graph, more on a complete one.
        rng = random.Random(5)
        for n, m, low, high in ((100, 400, 0.0, 0.1), (50, 1225, 0.5, 0.9), (50, 2450, 1.0, 1.5)):
            p = [rng.randint(0, 999) for _ in range(n)]
            pairs = rng.sample([(u, v) for u in range(n) for v in range(n) if u != v], m)
            edges = [(u, v, p[v] - p[u] + rng.randint(0, 999)) for u, v in pairs]
            rounds, reads, pushes, pops = self.run_counted(edges, n)
            share = (rounds * m + sum(reads) + pushes + pops) / n**3
            self.assertTrue(low < share < high, (n, m, share))


if __name__ == "__main__":
    unittest.main()
