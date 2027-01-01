// Min-Cost Max-Flow: the largest flow from a source to a sink and, among the largest ones, the
// cheapest, when every edge has a capacity and a cost per unit. Negative costs are allowed.
// O(F (V + E) log V) for a flow of F, after O(V E) for the first potentials.
//
// Successive shortest paths: push flow along the cheapest path of the residual network until the
// sink is out of reach. An edge u -> v of cost c leaves an entry u -> v with the room that is left,
// at cost c, and an entry v -> u with the flow that can still be taken back, at cost -c.
//
// Dijkstra needs costs that are not negative, so every vertex has a potential h[v], as in Johnson's
// algorithm, and the search works with c + h[u] - h[v]. The first potentials come from Bellman-Ford
// (or are all 0 when no cost is negative). After each search every vertex adds its distance to its
// potential, but never more than the distance of the sink. That keeps the reduced cost of every
// entry with room at 0 or more, also of the backward entries that the next push opens.
//
// The network is a list of edges between the vertices 0 .. numVertices-1. Parallel and opposite
// edges and self-loops are allowed. The results are those of the Python and C++ versions: the heap
// is ordered by (distance, vertex), the entries of a vertex are read in the order of the edges, and
// the way to a vertex changes only when its distance strictly drops.
//
// 64 bits: every sum and product that can leave the range is checked. A result below -2^63 or above
// 2^63-2 is an error wrapping ErrOverflow instead of a wrapped number; 2^63-1 is the mark for "not
// reached". It cannot happen while (F+3) * V * C < 2^63-1, where F is the flow and C is the largest
// |cost|, or 1 if that is 0, and there is no negative cycle.
package main

import (
	"container/heap"
	"errors"
	"fmt"
	"math"
	"slices"
)

// Edge is a directed edge U -> V that carries up to Capacity units, at Cost per unit.
type Edge struct {
	U, V           int
	Capacity, Cost int64
}

// Round is one push: Amount units along Path, at UnitCost each.
type Round struct {
	Path             []int
	Amount, UnitCost int64
}

// FlowResult is what MinCostMaxFlow and MinCostFlow return.
type FlowResult struct {
	Flow, Cost int64
	EdgeFlows  []int64 // EdgeFlows[i] is the flow on edges[i]
	Rounds     []Round // the pushes in order; their unit costs never fall
	Potentials []int64 // cost + Potentials[u] - Potentials[v] >= 0 on every residual entry with room
}

var (
	// ErrInvalidNetwork is returned for a negative number of vertices, a vertex that does not exist, a
	// negative capacity or a negative amount.
	ErrInvalidNetwork = errors.New("invalid network")
	// ErrNegativeCycle is returned when the edges with a capacity above 0 contain a cycle whose costs
	// sum below 0.
	ErrNegativeCycle = errors.New("the edges with capacity contain a cycle of negative cost")
	// ErrAmountTooLarge is returned when the network cannot carry the amount asked for.
	ErrAmountTooLarge = errors.New("the network cannot carry the amount")
	// ErrOverflow is returned when a result does not fit in 64 bits below the mark for "not reached".
	ErrOverflow = errors.New("a result does not fit below 2^63-1")
)

// unreached is the distance of a vertex that the search did not reach. As the amount of run it
// stands for "no limit".
const unreached int64 = math.MaxInt64

func checkedAdd(a, b int64) (int64, error) {
	sum := a + b
	if (sum > a) != (b > 0) || sum == unreached {
		return 0, fmt.Errorf("%w: %d + %d", ErrOverflow, a, b)
	}
	return sum, nil
}

func checkedSubtract(a, b int64) (int64, error) {
	difference := a - b
	if (difference < a) != (b > 0) || difference == unreached {
		return 0, fmt.Errorf("%w: %d - %d", ErrOverflow, a, b)
	}
	return difference, nil
}

// checkedMultiply needs a > 0.
func checkedMultiply(a, b int64) (int64, error) {
	product := a * b
	if product/a != b || product == unreached {
		return 0, fmt.Errorf("%w: %d * %d", ErrOverflow, a, b)
	}
	return product, nil
}

// counters records the work of one call, for the tests: the rounds of Bellman-Ford, the runs of
// Dijkstra (the last one, which misses the sink, included), the residual entries read by them, and
// the heap pushes without the first entry of each run.
type counters struct {
	relaxRounds, searches, entryReads, pushes int
}

// network is the residual network. edges[i] owns entry 2i, along the edge, and entry 2i+1, against
// it, so the partner of entry e is e^1. Parallel and opposite edges each have a pair of their own.
type network struct {
	head       []int
	room, cost []int64
	out        [][]int // the entries that leave a vertex, in the order of the edges
}

func (n *network) add(tail, head int, room, cost int64) {
	n.out[tail] = append(n.out[tail], len(n.head))
	n.head = append(n.head, head)
	n.room = append(n.room, room)
	n.cost = append(n.cost, cost)
}

func buildNetwork(edges []Edge, numVertices int) (*network, error) {
	n := &network{out: make([][]int, numVertices)}
	for _, e := range edges {
		back, err := checkedSubtract(0, e.Cost)
		if err != nil {
			return nil, err
		}
		n.add(e.U, e.V, e.Capacity, e.Cost)
		n.add(e.V, e.U, 0, back)
	}
	return n, nil
}

func checkInput(edges []Edge, numVertices, source, sink int) error {
	if numVertices < 0 {
		return fmt.Errorf("%w: numVertices must be >= 0, got %d", ErrInvalidNetwork, numVertices)
	}
	if source < 0 || source >= numVertices || sink < 0 || sink >= numVertices {
		return fmt.Errorf("%w: source %d and sink %d must be in [0, %d)", ErrInvalidNetwork, source, sink, numVertices)
	}
	for _, e := range edges {
		if e.U < 0 || e.U >= numVertices || e.V < 0 || e.V >= numVertices {
			return fmt.Errorf("%w: edge (%d, %d, %d, %d) has an endpoint outside [0, %d)", ErrInvalidNetwork, e.U, e.V, e.Capacity, e.Cost, numVertices)
		}
		if e.Capacity < 0 {
			return fmt.Errorf("%w: edge (%d, %d, %d, %d) has a negative capacity", ErrInvalidNetwork, e.U, e.V, e.Capacity, e.Cost)
		}
	}
	return nil
}

// relaxRound is one round of Bellman-Ford over the edges with capacity. It returns whether an h
// dropped.
func relaxRound(edges []Edge, h []int64) (bool, error) {
	dropped := false
	for _, e := range edges {
		if e.Capacity == 0 {
			continue
		}
		through, err := checkedAdd(h[e.U], e.Cost)
		if err != nil {
			return false, err
		}
		if through < h[e.V] {
			h[e.V] = through
			dropped = true
		}
	}
	return dropped, nil
}

// firstPotentials returns potentials with h[v] <= h[u] + cost for every edge with capacity: all 0
// when no such edge has a negative cost, otherwise by Bellman-Ford from an added source with an
// edge of cost 0 to every vertex, which is the same as starting every h at 0. That source reaches
// every vertex, so a negative cycle counts wherever it is.
func firstPotentials(edges []Edge, numVertices int, c *counters) ([]int64, error) {
	h := make([]int64, numVertices)
	if !slices.ContainsFunc(edges, func(e Edge) bool { return e.Capacity > 0 && e.Cost < 0 }) {
		return h, nil
	}
	for round := 0; round < numVertices; round++ {
		if c != nil {
			c.relaxRounds++
		}
		dropped, err := relaxRound(edges, h)
		if err != nil {
			return nil, err
		}
		if !dropped {
			return h, nil
		}
	}
	return nil, ErrNegativeCycle
}

type entry struct {
	dist   int64
	vertex int
}

// entryHeap is a min-heap by (distance, vertex): the lower vertex first on a tie.
type entryHeap []entry

func (h entryHeap) Len() int { return len(h) }
func (h entryHeap) Less(i, j int) bool {
	return h[i].dist < h[j].dist || (h[i].dist == h[j].dist && h[i].vertex < h[j].vertex)
}
func (h entryHeap) Swap(i, j int) { h[i], h[j] = h[j], h[i] }
func (h *entryHeap) Push(x any)   { *h = append(*h, x.(entry)) }
func (h *entryHeap) Pop() any {
	old := *h
	top := old[len(old)-1]
	*h = old[:len(old)-1]
	return top
}

// dijkstra searches from the source over the entries with room, by the reduced costs, until the
// sink is settled. via[v] is the entry that gave v its distance. A vertex that was not settled has
// an upper bound that is at least dist[sink], or unreached.
func dijkstra(n *network, h []int64, source, sink int, c *counters) (dist []int64, via []int, err error) {
	dist = make([]int64, len(h))
	via = make([]int, len(h))
	for v := range dist {
		dist[v], via[v] = unreached, -1
	}
	dist[source] = 0
	if c != nil {
		c.searches++
	}
	pq := &entryHeap{{0, source}}
	for pq.Len() > 0 {
		top := heap.Pop(pq).(entry)
		d, u := top.dist, top.vertex
		if d > dist[u] {
			continue // stale: u was pushed again with a smaller distance and is settled
		}
		if u == sink {
			break
		}
		for _, e := range n.out[u] {
			if c != nil {
				c.entryReads++
			}
			if n.room[e] == 0 {
				continue
			}
			v := n.head[e]
			through, err := checkedAdd(n.cost[e], h[u])
			if err != nil {
				return nil, nil, err
			}
			if through, err = checkedSubtract(through, h[v]); err != nil {
				return nil, nil, err
			}
			if through, err = checkedAdd(d, through); err != nil {
				return nil, nil, err
			}
			if through < dist[v] {
				dist[v] = through
				via[v] = e
				heap.Push(pq, entry{through, v})
				if c != nil {
					c.pushes++
				}
			}
		}
	}
	return dist, via, nil
}

// raisePotentials adds min(dist[v], dist[sink]) to every h[v]. So a vertex that the search did not
// settle, or did not reach at all, rises by dist[sink].
func raisePotentials(h, dist []int64, sink int) (err error) {
	for v := range h {
		if h[v], err = checkedAdd(h[v], min(dist[v], dist[sink])); err != nil {
			return err
		}
	}
	return nil
}

// push sends as much as the path fits, and no more than limit, along the entries of via. It returns
// the path from the source to the sink and the amount.
func push(n *network, via []int, source, sink int, limit int64) ([]int, int64) {
	path, amount := []int{sink}, limit
	for v := sink; v != source; {
		amount = min(amount, n.room[via[v]])
		v = n.head[via[v]^1]
		path = append(path, v)
	}
	for v := sink; v != source; v = n.head[via[v]^1] {
		n.room[via[v]] -= amount
		n.room[via[v]^1] += amount
	}
	slices.Reverse(path)
	return path, amount
}

// run pushes along cheapest paths until the flow is amount (unreached: no limit) or the sink is out
// of reach.
func run(edges []Edge, numVertices, source, sink int, amount int64, c *counters) (*FlowResult, error) {
	if err := checkInput(edges, numVertices, source, sink); err != nil {
		return nil, err
	}
	h, err := firstPotentials(edges, numVertices, c)
	if err != nil {
		return nil, err
	}
	n, err := buildNetwork(edges, numVertices)
	if err != nil {
		return nil, err
	}
	result := &FlowResult{Potentials: h, EdgeFlows: make([]int64, len(edges))}
	for source != sink && result.Flow != amount {
		dist, via, err := dijkstra(n, h, source, sink, c)
		if err != nil {
			return nil, err
		}
		if dist[sink] == unreached {
			break
		}
		if err = raisePotentials(h, dist, sink); err != nil {
			return nil, err
		}
		path, pushed := push(n, via, source, sink, amount-result.Flow)
		unitCost, err := checkedSubtract(h[sink], h[source]) // every reduced cost on the path is 0 now
		if err != nil {
			return nil, err
		}
		price, err := checkedMultiply(pushed, unitCost)
		if err != nil {
			return nil, err
		}
		if result.Flow, err = checkedAdd(result.Flow, pushed); err != nil {
			return nil, err
		}
		if result.Cost, err = checkedAdd(result.Cost, price); err != nil {
			return nil, err
		}
		result.Rounds = append(result.Rounds, Round{path, pushed, unitCost})
	}
	for i := range edges {
		result.EdgeFlows[i] = n.room[2*i+1]
	}
	return result, nil
}

// MinCostMaxFlow returns the largest flow from source to sink, at the least cost among the flows of
// that value. When the sink cannot be reached, or is the source, flow and cost are 0 and there are
// no rounds. The error wraps ErrInvalidNetwork, ErrNegativeCycle or ErrOverflow.
// Time O(F (V + E) log V) for a flow of F, after O(V E) for the first potentials; space O(V + E)
// plus the paths of the rounds.
func MinCostMaxFlow(edges []Edge, numVertices, source, sink int) (*FlowResult, error) {
	return run(edges, numVertices, source, sink, unreached, nil)
}

// MinCostFlow returns the cheapest flow of exactly amount units, or an error wrapping
// ErrAmountTooLarge when the network cannot carry that much. An amount of 0 is always possible and
// costs 0; when the source is the sink, nothing else is. The other errors are those of
// MinCostMaxFlow, and ErrInvalidNetwork for a negative amount.
func MinCostFlow(edges []Edge, numVertices, source, sink int, amount int64) (*FlowResult, error) {
	if amount < 0 {
		return nil, fmt.Errorf("%w: amount must be >= 0, got %d", ErrInvalidNetwork, amount)
	}
	result, err := run(edges, numVertices, source, sink, amount, nil)
	if err != nil {
		return nil, err
	}
	if result.Flow != amount {
		return nil, fmt.Errorf("%w: %d of %d", ErrAmountTooLarge, result.Flow, amount)
	}
	return result, nil
}

func main() {
	// Vertex 0 is the source and 3 the sink. The edges 2 -> 3 are parallel, at costs 1 and 9.
	example := []Edge{{0, 1, 3, 1}, {0, 2, 2, 4}, {1, 2, 2, 1}, {1, 3, 3, 5}, {2, 3, 3, 1}, {2, 3, 1, 9}}
	result, _ := MinCostMaxFlow(example, 4, 0, 3)
	fmt.Println("flow:", result.Flow, "cost:", result.Cost)
	for _, r := range result.Rounds {
		fmt.Println("round:", r.Path, "amount", r.Amount, "cost per unit", r.UnitCost)
	}
	fmt.Println("flow on the edges:", result.EdgeFlows)
	fmt.Println("potentials:", result.Potentials)
	four, _ := MinCostFlow(example, 4, 0, 3, 4)
	fmt.Println("4 units cost:", four.Cost)
	_, err := MinCostFlow(example, 4, 0, 3, 6)
	fmt.Println("6 units:", err)
	// 1 -> 2 -> 3 -> 1 costs -4 + 1 + 2 = -1.
	_, err = MinCostMaxFlow([]Edge{{0, 1, 2, 2}, {1, 2, 3, -4}, {2, 3, 3, 1}, {3, 1, 1, 2}, {3, 4, 2, 1}}, 5, 0, 4)
	fmt.Println("negative cycle:", err)
}
