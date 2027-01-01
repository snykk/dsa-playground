/**
 * Johnson's Algorithm
 *
 * The shortest path between every pair of vertices of a directed graph, negative edges
 * allowed, in O(V (V + E) log V) time with a binary heap.
 *
 * Dijkstra from every vertex needs edges that are not negative, so the edges get new weights
 * first: with a potential h[v] per vertex, the edge u -> v of weight w gets w + h[u] - h[v].
 * Along a path from s to t the potentials between the ends cancel, so every such path changes
 * by the same h[s] - h[t] and the shortest one stays the shortest. Bellman-Ford finds an h that
 * makes every new weight >= 0: the shortest distances from an added source with an edge of
 * weight 0 to every vertex, which is the same as starting every distance at 0.
 *
 * The input is a list of directed edges {u, v, weight} between the vertices 0 .. numVertices - 1.
 * Self-loops and parallel edges are allowed. The results are those of the Python and Go
 * versions: Dijkstra's heap is ordered by (distance, vertex), and a predecessor changes only
 * when a distance strictly drops.
 *
 * 64 bits: distances and weights are long long, and every sum that can leave the range is
 * checked. A result below -2^63 or above 2^63 - 2 throws std::overflow_error instead of
 * wrapping; 2^63 - 1 itself is the mark for "unreachable". Nothing can throw while
 * (2 V - 1) * (the largest |weight|) < 2^63 - 1 and there is no negative cycle.
 */
#include <algorithm>
#include <functional>
#include <iostream>
#include <limits>
#include <optional>
#include <queue>
#include <stdexcept>
#include <string>
#include <utility>
#include <vector>

// A directed edge u -> v.
struct Edge {
    int u, v;
    long long weight;
};

using Distances = std::vector<std::vector<long long>>;
using Parents = std::vector<std::vector<int>>;

// dist[s][t] of a pair without a path: the mark Floyd-Warshall uses here.
constexpr long long kUnreachable = std::numeric_limits<long long>::max();

// dist[s][t]: the length of a shortest path from s to t, or kUnreachable. parent[s][t]: the
// vertex before t on that path, or -1 when t is s or unreachable.
struct AllPairs {
    Distances dist;
    Parents parent;
};

namespace johnson_detail {

using Adjacency = std::vector<std::vector<std::pair<int, long long>>>;  // adj[u]: (v, weight) in edge order

// The work of one call, for the tests.
struct Counters {
    long long rounds = 0;     // rounds of Bellman-Ford
    long long edgeReads = 0;  // adjacency entries read by the runs of Dijkstra
    long long pushes = 0;     // heap pushes, without the first entry of each run
};

[[noreturn]] inline void failOverflow(long long a, const char* op, long long b) {
    throw std::overflow_error("the sum " + std::to_string(a) + op + std::to_string(b) + " does not fit below 2^63 - 1");
}

inline long long checkedAdd(long long a, long long b) {
    long long sum;
    if (__builtin_add_overflow(a, b, &sum) || sum == kUnreachable) failOverflow(a, " + ", b);
    return sum;
}

inline long long checkedSubtract(long long a, long long b) {
    long long difference;
    if (__builtin_sub_overflow(a, b, &difference) || difference == kUnreachable) failOverflow(a, " - ", b);
    return difference;
}

inline void checkEdges(const std::vector<Edge>& edges, int numVertices) {
    if (numVertices < 0) {
        throw std::invalid_argument("numVertices must be >= 0, got " + std::to_string(numVertices));
    }
    for (const Edge& e : edges) {
        if (e.u < 0 || e.u >= numVertices || e.v < 0 || e.v >= numVertices) {
            throw std::invalid_argument("edge (" + std::to_string(e.u) + ", " + std::to_string(e.v) + ", " + std::to_string(e.weight) +
                                        ") has an endpoint outside [0, " + std::to_string(numVertices) + ")");
        }
    }
}

// One round of Bellman-Ford: every edge once, in the order given. Returns the first vertex
// whose distance dropped, or -1 when the round changed nothing.
inline int relaxRound(const std::vector<Edge>& edges, std::vector<long long>& dist, std::vector<int>& parent) {
    int first = -1;
    for (const Edge& e : edges) {
        const long long through = checkedAdd(dist[e.u], e.weight);
        if (through < dist[e.v]) {
            dist[e.v] = through;
            parent[e.v] = e.u;
            if (first == -1) first = e.v;
        }
    }
    return first;
}

struct BellmanFord {
    std::vector<long long> dist;
    std::vector<int> parent;
    int improved = -1;  // a vertex that round numVertices still improved: there is a negative cycle
};

// Distances from an added source with an edge of weight 0 to every vertex. The source is not
// stored: starting every distance at 0 says the same.
inline BellmanFord bellmanFord(const std::vector<Edge>& edges, int numVertices, Counters* counters = nullptr) {
    BellmanFord r{std::vector<long long>(numVertices, 0), std::vector<int>(numVertices, -1), -1};
    for (int round = 0; round < numVertices; ++round) {
        if (counters) counters->rounds++;
        r.improved = relaxRound(edges, r.dist, r.parent);
        if (r.improved == -1) break;  // nothing changed, so no later round can change anything
    }
    return r;
}

inline Adjacency adjacency(const std::vector<Edge>& edges, int numVertices) {
    Adjacency adj(numVertices);
    for (const Edge& e : edges) adj[e.u].push_back({e.v, e.weight});
    return adj;
}

// Dijkstra from start, for weights >= 0. dist keeps kUnreachable for a vertex it does not reach.
inline void dijkstra(const Adjacency& adj, int start, std::vector<long long>& dist, std::vector<int>& parent, Counters* counters) {
    using Entry = std::pair<long long, int>;  // (distance, vertex): the lower vertex first on a tie
    dist.assign(adj.size(), kUnreachable);
    parent.assign(adj.size(), -1);
    dist[start] = 0;
    std::priority_queue<Entry, std::vector<Entry>, std::greater<Entry>> heap;
    heap.push({0, start});
    while (!heap.empty()) {
        const auto [d, u] = heap.top();
        heap.pop();
        if (d > dist[u]) continue;  // stale: u was pushed again with a smaller distance and is settled
        for (const auto& [v, weight] : adj[u]) {
            if (counters) counters->edgeReads++;
            const long long through = checkedAdd(d, weight);
            if (through < dist[v]) {
                dist[v] = through;
                parent[v] = u;
                heap.push({through, v});
                if (counters) counters->pushes++;
            }
        }
    }
}

}  // namespace johnson_detail

// A potential for every vertex with h[v] <= h[u] + weight for every edge: the length of the
// shortest path that ends at v, wherever it starts, so h[v] <= 0. std::nullopt when the graph
// has a negative cycle. Throws std::invalid_argument for a bad vertex and std::overflow_error.
// O(V E).
std::optional<std::vector<long long>> potentials(const std::vector<Edge>& edges, int numVertices) {
    johnson_detail::checkEdges(edges, numVertices);
    johnson_detail::BellmanFord r = johnson_detail::bellmanFord(edges, numVertices);
    if (r.improved != -1) return std::nullopt;
    return std::move(r.dist);
}

// The edges with the weights weight + h[u] - h[v], in the same order: never negative with h
// from potentials. Throws std::invalid_argument and std::overflow_error. O(E).
std::vector<Edge> reweight(const std::vector<Edge>& edges, const std::vector<long long>& h) {
    johnson_detail::checkEdges(edges, static_cast<int>(h.size()));
    std::vector<Edge> result;
    result.reserve(edges.size());
    for (const Edge& e : edges) {
        const long long weight = johnson_detail::checkedSubtract(johnson_detail::checkedAdd(e.weight, h[e.u]), h[e.v]);
        result.push_back({e.u, e.v, weight});
    }
    return result;
}

// The distances between all pairs and the predecessors on the shortest paths, or std::nullopt
// when the graph has a negative cycle. Throws std::invalid_argument for a negative numVertices
// or an edge with an endpoint that is not a vertex, and std::overflow_error.
// O(V (V + E) log V) after O(V E) for the potentials; O(V^2 + E) space.
std::optional<AllPairs> johnsonWithPath(const std::vector<Edge>& edges, int numVertices, johnson_detail::Counters* counters = nullptr) {
    johnson_detail::checkEdges(edges, numVertices);
    const johnson_detail::BellmanFord potential = johnson_detail::bellmanFord(edges, numVertices, counters);
    if (potential.improved != -1) return std::nullopt;
    const std::vector<long long>& h = potential.dist;
    const johnson_detail::Adjacency adj = johnson_detail::adjacency(reweight(edges, h), numVertices);

    AllPairs result{Distances(numVertices), Parents(numVertices)};
    for (int s = 0; s < numVertices; ++s) {
        std::vector<long long>& row = result.dist[s];
        johnson_detail::dijkstra(adj, s, row, result.parent[s], counters);
        for (int t = 0; t < numVertices; ++t) {
            if (row[t] == kUnreachable) continue;
            // row[t] is the real distance + h[s] - h[t]; take the potentials out again. The
            // addition cannot overflow, because row[t] >= 0 and h[t] <= 0.
            row[t] = johnson_detail::checkedSubtract(row[t] + h[t], h[s]);
        }
    }
    return result;
}

// The matrix of shortest distances, as johnsonWithPath returns it.
std::optional<Distances> johnson(const std::vector<Edge>& edges, int numVertices) {
    std::optional<AllPairs> result = johnsonWithPath(edges, numVertices);
    if (!result) return std::nullopt;
    return std::move(result->dist);
}

// The path start, ..., end along the predecessors of johnsonWithPath: {start} when end is
// start, std::nullopt when there is no path (or when the predecessors do not lead back to start
// within V - 1 steps, which johnsonWithPath never returns). Throws std::invalid_argument when
// start or end is not a vertex.
std::optional<std::vector<int>> reconstructPath(const Parents& parent, int start, int end) {
    const int n = static_cast<int>(parent.size());
    if (start < 0 || start >= n || end < 0 || end >= n) {
        throw std::invalid_argument("start " + std::to_string(start) + " and end " + std::to_string(end) + " must be in [0, " +
                                    std::to_string(n) + ")");
    }
    std::vector<int> path{end};
    while (path.back() != start) {
        const int before = parent[start][path.back()];
        if (before == -1 || static_cast<int>(path.size()) == n) return std::nullopt;
        path.push_back(before);
    }
    std::reverse(path.begin(), path.end());
    return path;
}

// The vertices of one cycle whose weights sum below zero, in the order of its edges and from
// its lowest vertex, or std::nullopt when there is none: {a, b, c} stands for a -> b -> c -> a.
// It is the cycle found by going back numVertices predecessors from the first vertex that round
// numVertices of Bellman-Ford improves, so it depends on the order of the edges. Throws as
// potentials does. O(V E).
std::optional<std::vector<int>> negativeCycle(const std::vector<Edge>& edges, int numVertices) {
    johnson_detail::checkEdges(edges, numVertices);
    const johnson_detail::BellmanFord r = johnson_detail::bellmanFord(edges, numVertices);
    if (r.improved == -1) return std::nullopt;
    int vertex = r.improved;
    for (int step = 0; step < numVertices; ++step) vertex = r.parent[vertex];
    std::vector<int> cycle{vertex};
    while (r.parent[cycle.back()] != vertex) cycle.push_back(r.parent[cycle.back()]);
    std::reverse(cycle.begin(), cycle.end());
    std::rotate(cycle.begin(), std::min_element(cycle.begin(), cycle.end()), cycle.end());
    return cycle;
}

#ifndef IS_TEST_BUILD
int main() {
    // A to E are vertices 0 to 4. The edge A->B costs 5, but A->D->C->B costs 3 + 4 - 4 = 3.
    std::vector<Edge> example = {{0, 1, 5}, {0, 3, 3}, {1, 3, 6}, {1, 4, 1}, {2, 1, -4}, {3, 2, 4}, {3, 4, 2}, {4, 0, -2}};
    const std::vector<long long> h = *potentials(example, 5);
    std::cout << "potentials:";
    for (long long x : h) std::cout << ' ' << x;
    std::cout << "\nnew weights:";
    for (const Edge& e : reweight(example, h)) std::cout << ' ' << e.weight;
    const AllPairs all = *johnsonWithPath(example, 5);
    for (int s = 0; s < 5; ++s) {
        std::cout << "\nfrom " << "ABCDE"[s] << ":";
        for (long long d : all.dist[s]) std::cout << ' ' << d;
    }
    const std::vector<int> path = *reconstructPath(all.parent, 0, 1);
    std::cout << "\npath A to B:";
    for (int v : path) std::cout << ' ' << "ABCDE"[v];

    example.back().weight = -6;  // now A->D->E->A sums to 3 + 2 - 6 = -1
    const std::vector<int> cycle = *negativeCycle(example, 5);
    std::cout << "\nwith E->A at -6: " << (johnson(example, 5) ? "a matrix" : "no matrix") << ", the negative cycle";
    for (int v : cycle) std::cout << ' ' << "ABCDE"[v];
    std::cout << "\n";
    return 0;
}
#endif
