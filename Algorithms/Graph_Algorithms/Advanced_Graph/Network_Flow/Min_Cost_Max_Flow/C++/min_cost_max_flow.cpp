/**
 * Min-Cost Max-Flow
 *
 * The largest flow from a source to a sink and, among the largest ones, the cheapest, when every
 * edge has a capacity and a cost per unit. Negative costs are allowed. O(F (V + E) log V) for a
 * flow of F, after O(V E) for the first potentials.
 *
 * Successive shortest paths: push flow along the cheapest path of the residual network until the
 * sink is out of reach. An edge u -> v of cost c leaves an entry u -> v with the room that is left,
 * at cost c, and an entry v -> u with the flow that can still be taken back, at cost -c.
 *
 * Dijkstra needs costs that are not negative, so every vertex has a potential h[v], as in Johnson's
 * algorithm, and the search works with c + h[u] - h[v]. The first potentials come from Bellman-Ford
 * (or are all 0 when no cost is negative). After each search every vertex adds its distance to its
 * potential, but never more than the distance of the sink. That keeps the reduced cost of every
 * entry with room at 0 or more, also of the backward entries that the next push opens.
 *
 * The network is a list of edges {u, v, capacity, cost} between the vertices 0 .. numVertices - 1.
 * Parallel and opposite edges and self-loops are allowed. The results are those of the Python and
 * Go versions: the heap is ordered by (distance, vertex), the entries of a vertex are read in the
 * order of the edges, and the way to a vertex changes only when its distance strictly drops.
 *
 * 64 bits: every sum and product that can leave the range is checked. A result below -2^63 or above
 * 2^63 - 2 throws std::overflow_error instead of wrapping; 2^63 - 1 is the mark for "not reached".
 * Nothing can throw while (F + 3) * V * C < 2^63 - 1, where F is the flow and C is the largest
 * |cost|, or 1 if that is 0, and there is no negative cycle.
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

// A directed edge u -> v that carries up to capacity units, at cost per unit.
struct Edge {
    int u, v;
    long long capacity, cost;
};

// One push: amount units along path, at unitCost each.
struct Round {
    std::vector<int> path;
    long long amount, unitCost;
};

struct FlowResult {
    long long flow = 0;
    long long cost = 0;
    std::vector<long long> edgeFlows;   // edgeFlows[i]: the flow on edges[i]
    std::vector<Round> rounds;          // the pushes in order; their unit costs never fall
    std::vector<long long> potentials;  // cost + potentials[u] - potentials[v] >= 0 on every residual entry with room
};

// The edges with a capacity above 0 contain a cycle whose costs sum below 0.
struct NegativeCycleError : std::invalid_argument {
    using std::invalid_argument::invalid_argument;
};

namespace min_cost_flow_detail {

constexpr long long kUnreached = std::numeric_limits<long long>::max();

// The work of one call, for the tests.
struct Counters {
    long long relaxRounds = 0;  // rounds of Bellman-Ford
    long long searches = 0;     // runs of Dijkstra, the last one, which misses the sink, included
    long long entryReads = 0;   // residual entries read by them
    long long pushes = 0;       // heap pushes, without the first entry of each run
};

[[noreturn]] inline void failOverflow(long long a, const char* op, long long b) {
    throw std::overflow_error("the result of " + std::to_string(a) + op + std::to_string(b) + " does not fit below 2^63 - 1");
}

inline long long checkedAdd(long long a, long long b) {
    long long sum;
    if (__builtin_add_overflow(a, b, &sum) || sum == kUnreached) failOverflow(a, " + ", b);
    return sum;
}

inline long long checkedSubtract(long long a, long long b) {
    long long difference;
    if (__builtin_sub_overflow(a, b, &difference) || difference == kUnreached) failOverflow(a, " - ", b);
    return difference;
}

inline long long checkedMultiply(long long a, long long b) {
    long long product;
    if (__builtin_mul_overflow(a, b, &product) || product == kUnreached) failOverflow(a, " * ", b);
    return product;
}

// The residual network. edges[i] owns entry 2i, along the edge, and entry 2i + 1, against it, so the
// partner of entry e is e ^ 1. Parallel and opposite edges each have a pair of their own.
struct Network {
    std::vector<int> head;
    std::vector<long long> room, cost;
    std::vector<std::vector<int>> out;  // the entries that leave a vertex, in the order of the edges

    Network(const std::vector<Edge>& edges, int numVertices) : out(numVertices) {
        for (const Edge& e : edges) {
            add(e.u, e.v, e.capacity, e.cost);
            add(e.v, e.u, 0, checkedSubtract(0, e.cost));
        }
    }

private:
    void add(int tail, int to, long long capacity, long long price) {
        out[tail].push_back(static_cast<int>(head.size()));
        head.push_back(to);
        room.push_back(capacity);
        cost.push_back(price);
    }
};

inline void checkInput(const std::vector<Edge>& edges, int numVertices, int source, int sink) {
    if (numVertices < 0) {
        throw std::invalid_argument("numVertices must be >= 0, got " + std::to_string(numVertices));
    }
    if (source < 0 || source >= numVertices || sink < 0 || sink >= numVertices) {
        throw std::invalid_argument("source " + std::to_string(source) + " and sink " + std::to_string(sink) + " must be in [0, " +
                                    std::to_string(numVertices) + ")");
    }
    for (const Edge& e : edges) {
        const bool outside = e.u < 0 || e.u >= numVertices || e.v < 0 || e.v >= numVertices;
        if (!outside && e.capacity >= 0) continue;
        throw std::invalid_argument("edge (" + std::to_string(e.u) + ", " + std::to_string(e.v) + ", " + std::to_string(e.capacity) + ", " +
                                    std::to_string(e.cost) + ") has " +
                                    (outside ? "an endpoint outside [0, " + std::to_string(numVertices) + ")" : "a negative capacity"));
    }
}

// One round of Bellman-Ford over the edges with capacity. Returns whether an h dropped.
inline bool relaxRound(const std::vector<Edge>& edges, std::vector<long long>& h) {
    bool dropped = false;
    for (const Edge& e : edges) {
        if (e.capacity == 0) continue;
        const long long through = checkedAdd(h[e.u], e.cost);
        if (through < h[e.v]) {
            h[e.v] = through;
            dropped = true;
        }
    }
    return dropped;
}

// Potentials with h[v] <= h[u] + cost for every edge with capacity: all 0 when no such edge has a
// negative cost, otherwise by Bellman-Ford from an added source with an edge of cost 0 to every
// vertex, which is the same as starting every h at 0. That source reaches every vertex, so a
// negative cycle counts wherever it is.
inline std::vector<long long> firstPotentials(const std::vector<Edge>& edges, int numVertices, Counters* counters) {
    std::vector<long long> h(numVertices, 0);
    if (std::none_of(edges.begin(), edges.end(), [](const Edge& e) { return e.capacity > 0 && e.cost < 0; })) return h;
    for (int round = 0; round < numVertices; ++round) {
        if (counters) counters->relaxRounds++;
        if (!relaxRound(edges, h)) return h;
    }
    throw NegativeCycleError("the edges with capacity contain a cycle of negative cost");
}

// Dijkstra from the source over the entries with room, by the reduced costs, until the sink is
// settled. via[v] is the entry that gave v its distance. A vertex that was not settled has an upper
// bound that is at least dist[sink], or kUnreached.
inline void dijkstra(const Network& network, const std::vector<long long>& h, int source, int sink, std::vector<long long>& dist,
                     std::vector<int>& via, Counters* counters) {
    using Entry = std::pair<long long, int>;  // (distance, vertex): the lower vertex first on a tie
    dist.assign(h.size(), kUnreached);
    via.assign(h.size(), -1);
    dist[source] = 0;
    if (counters) counters->searches++;
    std::priority_queue<Entry, std::vector<Entry>, std::greater<Entry>> heap;
    heap.push({0, source});
    while (!heap.empty()) {
        const auto [d, u] = heap.top();
        heap.pop();
        if (d > dist[u]) continue;  // stale: u was pushed again with a smaller distance and is settled
        if (u == sink) break;
        for (const int e : network.out[u]) {
            if (counters) counters->entryReads++;
            if (network.room[e] == 0) continue;
            const int v = network.head[e];
            const long long reduced = checkedSubtract(checkedAdd(network.cost[e], h[u]), h[v]);
            const long long through = checkedAdd(d, reduced);
            if (through < dist[v]) {
                dist[v] = through;
                via[v] = e;
                heap.push({through, v});
                if (counters) counters->pushes++;
            }
        }
    }
}

// Pushes as much as the path fits, and no more than limit, along the entries of via.
inline Round push(Network& network, const std::vector<int>& via, int source, int sink, long long limit) {
    Round round{{sink}, limit, 0};
    for (int v = sink; v != source; v = round.path.back()) {
        round.amount = std::min(round.amount, network.room[via[v]]);
        round.path.push_back(network.head[via[v] ^ 1]);
    }
    for (int v = sink; v != source; v = network.head[via[v] ^ 1]) {
        network.room[via[v]] -= round.amount;
        network.room[via[v] ^ 1] += round.amount;
    }
    std::reverse(round.path.begin(), round.path.end());
    return round;
}

// Successive shortest paths until the flow is amount (std::nullopt: no limit) or the sink is out of reach.
inline FlowResult run(const std::vector<Edge>& edges, int numVertices, int source, int sink, std::optional<long long> amount,
                      Counters* counters = nullptr) {
    checkInput(edges, numVertices, source, sink);
    FlowResult result;
    std::vector<long long>& h = result.potentials;
    h = firstPotentials(edges, numVertices, counters);
    Network network(edges, numVertices);
    std::vector<long long> dist;
    std::vector<int> via;
    while (source != sink && result.flow != amount) {
        dijkstra(network, h, source, sink, dist, via, counters);
        if (dist[sink] == kUnreached) break;
        // A vertex that the search did not settle, or did not reach at all, rises by dist[sink].
        for (int v = 0; v < numVertices; ++v) h[v] = checkedAdd(h[v], std::min(dist[v], dist[sink]));
        Round round = push(network, via, source, sink, amount ? *amount - result.flow : kUnreached);
        round.unitCost = checkedSubtract(h[sink], h[source]);  // every reduced cost on the path is 0 now
        result.flow = checkedAdd(result.flow, round.amount);
        result.cost = checkedAdd(result.cost, checkedMultiply(round.amount, round.unitCost));
        result.rounds.push_back(std::move(round));
    }
    for (std::size_t e = 1; e < network.room.size(); e += 2) result.edgeFlows.push_back(network.room[e]);
    return result;
}

}  // namespace min_cost_flow_detail

// The largest flow from source to sink, at the least cost among the flows of that value. When the
// sink cannot be reached, or is the source, flow and cost are 0 and there are no rounds. Throws
// std::invalid_argument for a negative numVertices, a vertex that does not exist or a negative
// capacity, NegativeCycleError (an std::invalid_argument) when the edges with capacity contain a
// negative cycle, and std::overflow_error.
FlowResult minCostMaxFlow(const std::vector<Edge>& edges, int numVertices, int source, int sink) {
    return min_cost_flow_detail::run(edges, numVertices, source, sink, std::nullopt);
}

// The cheapest flow of exactly amount units, or std::nullopt when the network cannot carry that
// much. An amount of 0 is always possible and costs 0; when the source is the sink, nothing else
// is. Throws as minCostMaxFlow does, and std::invalid_argument for a negative amount.
std::optional<FlowResult> minCostFlow(const std::vector<Edge>& edges, int numVertices, int source, int sink, long long amount) {
    if (amount < 0) throw std::invalid_argument("amount must be >= 0, got " + std::to_string(amount));
    FlowResult result = min_cost_flow_detail::run(edges, numVertices, source, sink, amount);
    if (result.flow != amount) return std::nullopt;
    return result;
}

#ifndef IS_TEST_BUILD
int main() {
    // Vertex 0 is the source and 3 the sink. The edges 2 -> 3 are parallel, at costs 1 and 9.
    const std::vector<Edge> example = {{0, 1, 3, 1}, {0, 2, 2, 4}, {1, 2, 2, 1}, {1, 3, 3, 5}, {2, 3, 3, 1}, {2, 3, 1, 9}};
    const FlowResult result = minCostMaxFlow(example, 4, 0, 3);
    std::cout << "flow: " << result.flow << " cost: " << result.cost << "\n";
    for (const Round& round : result.rounds) {
        std::cout << "round:";
        for (int v : round.path) std::cout << ' ' << v;
        std::cout << ", amount " << round.amount << ", cost per unit " << round.unitCost << "\n";
    }
    std::cout << "flow on the edges:";
    for (long long f : result.edgeFlows) std::cout << ' ' << f;
    std::cout << "\npotentials:";
    for (long long h : result.potentials) std::cout << ' ' << h;
    std::cout << "\n4 units cost: " << minCostFlow(example, 4, 0, 3, 4)->cost << "\n";
    std::cout << "6 units: " << (minCostFlow(example, 4, 0, 3, 6) ? "possible" : "more than the network carries") << "\n";
    try {
        // 1 -> 2 -> 3 -> 1 costs -4 + 1 + 2 = -1.
        minCostMaxFlow({{0, 1, 2, 2}, {1, 2, 3, -4}, {2, 3, 3, 1}, {3, 1, 1, 2}, {3, 4, 2, 1}}, 5, 0, 4);
    } catch (const NegativeCycleError& error) {
        std::cout << "negative cycle: " << error.what() << "\n";
    }
    return 0;
}
#endif
