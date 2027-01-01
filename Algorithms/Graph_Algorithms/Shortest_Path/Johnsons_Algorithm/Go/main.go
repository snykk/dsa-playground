// Johnson's Algorithm: the shortest path between every pair of vertices of a directed graph,
// negative edges allowed, in O(V (V + E) log V) time with a binary heap.
//
// Dijkstra from every vertex needs edges that are not negative, so the edges get new weights
// first: with a potential h[v] per vertex, the edge u -> v of weight w gets w + h[u] - h[v].
// Along a path from s to t the potentials between the ends cancel, so every such path changes
// by the same h[s] - h[t] and the shortest one stays the shortest. Bellman-Ford finds an h that
// makes every new weight >= 0: the shortest distances from an added source with an edge of
// weight 0 to every vertex, which is the same as starting every distance at 0.
//
// The input is a list of directed edges between the vertices 0 .. numVertices-1. Self-loops
// and parallel edges are allowed. The results are those of the Python and C++ versions:
// Dijkstra's heap is ordered by (distance, vertex), and a predecessor changes only when a
// distance strictly drops.
//
// 64 bits: distances and weights are int64, and every sum that can leave the range is checked.
// A result below -2^63 or above 2^63-2 is an error wrapping ErrOverflow instead of a wrapped
// number; 2^63-1 itself is the mark for "unreachable". It cannot happen while
// (2V-1) * (the largest |weight|) < 2^63-1 and there is no negative cycle.
package main

import (
	"container/heap"
	"errors"
	"fmt"
	"math"
	"slices"
)

// Edge is a directed edge U -> V.
type Edge struct {
	U, V   int
	Weight int64
}

// Unreachable is dist[s][t] of a pair without a path: the mark Floyd-Warshall uses here.
const Unreachable int64 = math.MaxInt64

var (
	// ErrInvalidGraph is returned for a negative number of vertices or a vertex that does not exist.
	ErrInvalidGraph = errors.New("invalid graph")
	// ErrNegativeCycle is returned when the graph has a negative cycle, so no shortest paths exist.
	ErrNegativeCycle = errors.New("the graph has a negative cycle")
	// ErrOverflow is returned when a sum does not fit in 64 bits below the mark Unreachable.
	ErrOverflow = errors.New("a sum does not fit below 2^63-1")
)

func checkedAdd(a, b int64) (int64, error) {
	sum := a + b
	if (sum > a) != (b > 0) || sum == Unreachable {
		return 0, fmt.Errorf("%w: %d + %d", ErrOverflow, a, b)
	}
	return sum, nil
}

func checkedSubtract(a, b int64) (int64, error) {
	difference := a - b
	if (difference < a) != (b > 0) || difference == Unreachable {
		return 0, fmt.Errorf("%w: %d - %d", ErrOverflow, a, b)
	}
	return difference, nil
}

func checkEdges(edges []Edge, numVertices int) error {
	if numVertices < 0 {
		return fmt.Errorf("%w: numVertices must be >= 0, got %d", ErrInvalidGraph, numVertices)
	}
	for _, e := range edges {
		if e.U < 0 || e.U >= numVertices || e.V < 0 || e.V >= numVertices {
			return fmt.Errorf("%w: edge (%d, %d, %d) has an endpoint outside [0, %d)", ErrInvalidGraph, e.U, e.V, e.Weight, numVertices)
		}
	}
	return nil
}

// counters records the work of one call, for the tests: the rounds of Bellman-Ford, the
// adjacency entries read by the runs of Dijkstra, and the heap pushes without the first entry
// of each run.
type counters struct {
	rounds, edgeReads, pushes int
}

// relaxRound is one round of Bellman-Ford: every edge once, in the order given. It returns the
// first vertex whose distance dropped, or -1 when the round changed nothing.
func relaxRound(edges []Edge, dist []int64, parent []int) (int, error) {
	first := -1
	for _, e := range edges {
		through, err := checkedAdd(dist[e.U], e.Weight)
		if err != nil {
			return -1, err
		}
		if through < dist[e.V] {
			dist[e.V] = through
			parent[e.V] = e.U
			if first == -1 {
				first = e.V
			}
		}
	}
	return first, nil
}

// bellmanFord returns the distances from an added source with an edge of weight 0 to every
// vertex. The source is not stored: starting every distance at 0 says the same. improved is -1,
// or a vertex that round numVertices still improved, which only a negative cycle can cause.
func bellmanFord(edges []Edge, numVertices int, c *counters) (dist []int64, parent []int, improved int, err error) {
	if err := checkEdges(edges, numVertices); err != nil {
		return nil, nil, -1, err
	}
	dist = make([]int64, numVertices)
	parent = make([]int, numVertices)
	for v := range parent {
		parent[v] = -1
	}
	improved = -1
	for round := 0; round < numVertices; round++ {
		if c != nil {
			c.rounds++
		}
		if improved, err = relaxRound(edges, dist, parent); err != nil {
			return nil, nil, -1, err
		}
		if improved == -1 {
			break // nothing changed, so no later round can change anything
		}
	}
	return dist, parent, improved, nil
}

// Potentials returns a potential for every vertex with h[v] <= h[u] + weight for every edge:
// the length of the shortest path that ends at v, wherever it starts, so h[v] <= 0. With a
// negative cycle it returns nil and ErrNegativeCycle. Time O(V E).
func Potentials(edges []Edge, numVertices int) ([]int64, error) {
	return potentials(edges, numVertices, nil)
}

func potentials(edges []Edge, numVertices int, c *counters) ([]int64, error) {
	h, _, improved, err := bellmanFord(edges, numVertices, c)
	if err != nil {
		return nil, err
	}
	if improved != -1 {
		return nil, ErrNegativeCycle
	}
	return h, nil
}

// Reweight returns the edges with the weights Weight + h[U] - h[V], in the same order: never
// negative with h from Potentials. Time O(E).
func Reweight(edges []Edge, h []int64) ([]Edge, error) {
	if err := checkEdges(edges, len(h)); err != nil {
		return nil, err
	}
	result := make([]Edge, len(edges))
	for i, e := range edges {
		weight, err := checkedAdd(e.Weight, h[e.U])
		if err != nil {
			return nil, err
		}
		if weight, err = checkedSubtract(weight, h[e.V]); err != nil {
			return nil, err
		}
		result[i] = Edge{e.U, e.V, weight}
	}
	return result, nil
}

type arc struct {
	to     int
	weight int64
}

func adjacency(edges []Edge, numVertices int) [][]arc {
	adj := make([][]arc, numVertices)
	for _, e := range edges {
		adj[e.U] = append(adj[e.U], arc{e.V, e.Weight})
	}
	return adj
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

// dijkstra searches from start, for weights >= 0. dist keeps Unreachable, and parent -1, for a
// vertex it does not reach.
func dijkstra(adj [][]arc, start int, c *counters) (dist []int64, parent []int, err error) {
	dist = make([]int64, len(adj))
	parent = make([]int, len(adj))
	for v := range dist {
		dist[v], parent[v] = Unreachable, -1
	}
	dist[start] = 0
	pq := &entryHeap{{0, start}}
	for pq.Len() > 0 {
		top := heap.Pop(pq).(entry)
		d, u := top.dist, top.vertex
		if d > dist[u] {
			continue // stale: u was pushed again with a smaller distance and is settled
		}
		for _, a := range adj[u] {
			if c != nil {
				c.edgeReads++
			}
			through, err := checkedAdd(d, a.weight)
			if err != nil {
				return nil, nil, err
			}
			if through < dist[a.to] {
				dist[a.to] = through
				parent[a.to] = u
				heap.Push(pq, entry{through, a.to})
				if c != nil {
					c.pushes++
				}
			}
		}
	}
	return dist, parent, nil
}

// JohnsonWithPath returns the distances between all pairs of vertices and the predecessors on
// the shortest paths. dist[s][t] is the length of a shortest path from s to t, or Unreachable;
// parent[s][t] is the vertex before t on that path, or -1 when t is s or unreachable. Both are
// nil with an error: ErrNegativeCycle, or one wrapping ErrInvalidGraph or ErrOverflow.
// Time O(V (V + E) log V) after O(V E) for the potentials, space O(V^2 + E).
func JohnsonWithPath(edges []Edge, numVertices int) (dist [][]int64, parent [][]int, err error) {
	return johnsonWithPath(edges, numVertices, nil)
}

func johnsonWithPath(edges []Edge, numVertices int, c *counters) ([][]int64, [][]int, error) {
	h, err := potentials(edges, numVertices, c)
	if err != nil {
		return nil, nil, err
	}
	changed, err := Reweight(edges, h)
	if err != nil {
		return nil, nil, err
	}
	adj := adjacency(changed, numVertices)
	dist := make([][]int64, numVertices)
	parent := make([][]int, numVertices)
	for s := range dist {
		if dist[s], parent[s], err = dijkstra(adj, s, c); err != nil {
			return nil, nil, err
		}
		for t, d := range dist[s] {
			if d == Unreachable {
				continue
			}
			// d is the real distance + h[s] - h[t]; take the potentials out again. The addition
			// cannot overflow, because d >= 0 and h[t] <= 0.
			if dist[s][t], err = checkedSubtract(d+h[t], h[s]); err != nil {
				return nil, nil, err
			}
		}
	}
	return dist, parent, nil
}

// Johnson returns the matrix of shortest distances, as JohnsonWithPath does.
func Johnson(edges []Edge, numVertices int) ([][]int64, error) {
	dist, _, err := JohnsonWithPath(edges, numVertices)
	return dist, err
}

// ReconstructPath returns the path start, ..., end along the predecessors of JohnsonWithPath:
// [start] when end is start, nil when there is no path (or when the predecessors do not lead
// back to start within V-1 steps, which JohnsonWithPath never returns). The error wraps
// ErrInvalidGraph when start or end is not a vertex.
func ReconstructPath(parent [][]int, start, end int) ([]int, error) {
	n := len(parent)
	if start < 0 || start >= n || end < 0 || end >= n {
		return nil, fmt.Errorf("%w: start %d and end %d must be in [0, %d)", ErrInvalidGraph, start, end, n)
	}
	path := []int{end}
	for at := end; at != start; {
		at = parent[start][at]
		if at == -1 || len(path) == n {
			return nil, nil
		}
		path = append(path, at)
	}
	slices.Reverse(path)
	return path, nil
}

// NegativeCycle returns the vertices of one cycle whose weights sum below zero, in the order of
// its edges and from its lowest vertex, or nil when there is none: [a b c] stands for
// a -> b -> c -> a. It is the cycle found by going back numVertices predecessors from the first
// vertex that round numVertices of Bellman-Ford improves, so it depends on the order of the
// edges. Time O(V E).
func NegativeCycle(edges []Edge, numVertices int) ([]int, error) {
	_, parent, vertex, err := bellmanFord(edges, numVertices, nil)
	if err != nil || vertex == -1 {
		return nil, err
	}
	for step := 0; step < numVertices; step++ {
		vertex = parent[vertex]
	}
	cycle := []int{vertex}
	for at := parent[vertex]; at != vertex; at = parent[at] {
		cycle = append(cycle, at)
	}
	slices.Reverse(cycle)
	lowest := slices.Index(cycle, slices.Min(cycle))
	return append(slices.Clone(cycle[lowest:]), cycle[:lowest]...), nil
}

func main() {
	// A to E are vertices 0 to 4. The edge A->B costs 5, but A->D->C->B costs 3 + 4 - 4 = 3.
	example := []Edge{{0, 1, 5}, {0, 3, 3}, {1, 3, 6}, {1, 4, 1}, {2, 1, -4}, {3, 2, 4}, {3, 4, 2}, {4, 0, -2}}
	h, _ := Potentials(example, 5)
	changed, _ := Reweight(example, h)
	fmt.Println("potentials:", h)
	fmt.Print("new weights:")
	for _, e := range changed {
		fmt.Print(" ", e.Weight)
	}
	fmt.Println()
	dist, parent, _ := JohnsonWithPath(example, 5)
	for s, row := range dist {
		fmt.Printf("from %c: %v\n", 'A'+s, row)
	}
	path, _ := ReconstructPath(parent, 0, 1)
	fmt.Println("path from 0 to 1:", path)

	example[7].Weight = -6 // now A->D->E->A sums to 3 + 2 - 6 = -1
	_, err := Johnson(example, 5)
	cycle, _ := NegativeCycle(example, 5)
	fmt.Println("with E->A at -6:", err, cycle)
}
