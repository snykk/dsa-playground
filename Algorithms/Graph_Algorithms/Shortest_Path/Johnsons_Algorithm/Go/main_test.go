package main

import (
	"errors"
	"math"
	"math/big"
	"reflect"
	"slices"
	"testing"
)

// The pinned cases (between the PINNED markers) were computed by the Python implementation
// (johnson.py): the potentials, distances and predecessors, or the negative cycle, of 41 graphs,
// some at the ends of the 64-bit range. The rest: small graphs and invalid input; 3,600 random
// graphs against a Floyd-Warshall written here, with every path walked, every new weight >= 0,
// every negative cycle added up and the predecessors checked against the tie rule; the counted
// work; one overflow test per place where a sum can leave 64 bits; and random graphs of huge
// weights against the same Floyd-Warshall in big integers.

const (
	U    = Unreachable
	half = int64(1) << 62
)

type pythonCase struct {
	n      int
	edges  []Edge
	h      []int64 // nil when there is a negative cycle
	dist   [][]int64
	parent [][]int
	cycle  []int // nil when there is none
}

// PINNED (generated from Python)
var pythonCases = []pythonCase{
	{5, []Edge{{0, 1, 5}, {0, 3, 3}, {1, 3, 6}, {1, 4, 1}, {2, 1, -4}, {3, 2, 4}, {3, 4, 2}, {4, 0, -2}}, []int64{-5, -4, 0, -2, -3}, [][]int64{{0, 3, 7, 3, 4}, {-1, 0, 6, 2, 1}, {-5, -4, 0, -2, -3}, {-1, 0, 4, 0, 1}, {-2, 1, 5, 1, 0}}, [][]int{{-1, 2, 3, 0, 1}, {4, -1, 3, 0, 1}, {4, 2, -1, 0, 1}, {4, 2, 3, -1, 1}, {4, 2, 3, 0, -1}}, nil},
	{5, []Edge{{0, 1, 5}, {0, 3, 3}, {1, 3, 6}, {1, 4, 1}, {2, 1, -4}, {3, 2, 4}, {3, 4, 2}, {4, 0, -6}}, nil, nil, nil, []int{0, 3, 4}},
	{0, []Edge{}, []int64{}, [][]int64{}, [][]int{}, nil},
	{1, []Edge{}, []int64{0}, [][]int64{{0}}, [][]int{{-1}}, nil},
	{3, []Edge{}, []int64{0, 0, 0}, [][]int64{{0, U, U}, {U, 0, U}, {U, U, 0}}, [][]int{{-1, -1, -1}, {-1, -1, -1}, {-1, -1, -1}}, nil},
	{1, []Edge{{0, 0, 7}, {0, 0, 0}}, []int64{0}, [][]int64{{0}}, [][]int{{-1}}, nil},
	{1, []Edge{{0, 0, -1}}, nil, nil, nil, []int{0}},
	{4, []Edge{{0, 1, 4}, {1, 2, -3}, {0, 2, 2}, {3, 2, 1}}, []int64{0, 0, -3, 0}, [][]int64{{0, 4, 1, U}, {U, 0, -3, U}, {U, U, 0, U}, {U, U, 1, 0}}, [][]int{{-1, 0, 1, -1}, {-1, -1, 1, -1}, {-1, -1, -1, -1}, {-1, -1, 3, -1}}, nil},
	{2, []Edge{{0, 1, 7}, {0, 1, 3}, {0, 1, 5}, {1, 1, 0}, {0, 0, 2}, {1, 0, -3}}, []int64{-3, 0}, [][]int64{{0, 3}, {-3, 0}}, [][]int{{-1, 0}, {1, -1}}, nil},
	{2, []Edge{{0, 1, 7}, {0, 1, 3}, {1, 0, -3}, {0, 1, 2}}, nil, nil, nil, []int{0, 1}},
	{3, []Edge{{0, 1, 2}, {1, 2, -5}, {2, 0, 3}}, []int64{-2, 0, -5}, [][]int64{{0, 2, -3}, {-2, 0, -5}, {3, 5, 0}}, [][]int{{-1, 0, 1}, {2, -1, 1}, {2, 0, -1}}, nil},
	{4, []Edge{{0, 2, 1}, {2, 3, 1}, {0, 1, 1}, {1, 3, 1}}, []int64{0, 0, 0, 0}, [][]int64{{0, 1, 1, 2}, {U, 0, U, 1}, {U, U, 0, 1}, {U, U, U, 0}}, [][]int{{-1, 0, 0, 1}, {-1, -1, -1, 1}, {-1, -1, -1, 2}, {-1, -1, -1, -1}}, nil},
	{4, []Edge{{0, 1, 2}, {1, 3, 2}, {0, 2, 1}, {2, 3, 3}}, []int64{0, 0, 0, 0}, [][]int64{{0, 2, 1, 4}, {U, 0, U, 2}, {U, U, 0, 3}, {U, U, U, 0}}, [][]int{{-1, 0, 0, 2}, {-1, -1, -1, 1}, {-1, -1, -1, 2}, {-1, -1, -1, -1}}, nil},
	{5, []Edge{{0, 1, 0}, {1, 2, 0}, {2, 3, 3}, {0, 4, 1}, {4, 3, 2}}, []int64{0, 0, 0, 0, 0}, [][]int64{{0, 0, 0, 3, 1}, {U, 0, 0, 3, U}, {U, U, 0, 3, U}, {U, U, U, 0, U}, {U, U, U, 2, 0}}, [][]int{{-1, 0, 1, 2, 0}, {-1, -1, 1, 2, -1}, {-1, -1, -1, 2, -1}, {-1, -1, -1, -1, -1}, {-1, -1, -1, 4, -1}}, nil},
	{4, []Edge{{0, 1, 1}, {1, 0, -2}, {2, 3, 1}, {3, 2, -2}}, nil, nil, nil, []int{0, 1}},
	{4, []Edge{{2, 3, 1}, {3, 2, -2}, {0, 1, 1}, {1, 0, -2}}, nil, nil, nil, []int{2, 3}},
	{4, []Edge{{3, 2, -1}, {2, 1, 0}, {1, 3, 0}}, nil, nil, nil, []int{1, 3, 2}},
	{4, []Edge{{0, 1, -1}, {1, 0, 0}, {1, 2, -5}, {2, 3, -5}}, nil, nil, nil, []int{0, 1}},
	{2, []Edge{{0, 1, 9223372036854775806}}, []int64{0, 0}, [][]int64{{0, 9223372036854775806}, {U, 0}}, [][]int{{-1, 0}, {-1, -1}}, nil},
	{3, []Edge{{0, 1, -4611686018427387904}, {1, 2, -4611686018427387904}}, []int64{0, -4611686018427387904, math.MinInt64}, [][]int64{{0, -4611686018427387904, math.MinInt64}, {U, 0, -4611686018427387904}, {U, U, 0}}, [][]int{{-1, 0, 1}, {-1, -1, 1}, {-1, -1, -1}}, nil},
	{3, []Edge{{0, 1, 4611686018427387904}, {1, 2, 4611686018427387902}, {2, 0, -4611686018427387904}}, []int64{-4611686018427387904, 0, 0}, [][]int64{{0, 4611686018427387904, 9223372036854775806}, {-2, 0, 4611686018427387902}, {-4611686018427387904, 0, 0}}, [][]int{{-1, 0, 1}, {2, -1, 1}, {2, 0, -1}}, nil},
	{6, []Edge{{4, 3, 1}, {2, 0, 7}, {3, 3, 1}, {3, 0, 4}, {2, 1, 0}, {1, 1, 4}, {5, 5, 9}, {1, 4, 9}}, []int64{0, 0, 0, 0, 0, 0}, [][]int64{{0, U, U, U, U, U}, {14, 0, U, 10, 9, U}, {7, 0, 0, 10, 9, U}, {4, U, U, 0, U, U}, {5, U, U, 1, 0, U}, {U, U, U, U, U, 0}}, [][]int{{-1, -1, -1, -1, -1, -1}, {3, -1, -1, 4, 1, -1}, {2, 2, -1, 4, 1, -1}, {3, -1, -1, -1, -1, -1}, {3, -1, -1, 4, -1, -1}, {-1, -1, -1, -1, -1, -1}}, nil},
	{3, []Edge{{1, 0, 1}, {0, 1, 5}, {0, 1, 2}, {1, 0, 11}, {1, 2, 10}, {0, 1, 11}, {1, 1, 4}, {2, 1, 1}, {0, 1, 11}, {2, 0, 1}, {1, 1, 2}, {2, 1, 0}, {2, 0, 2}, {0, 2, 4}, {1, 1, 8}, {0, 1, 11}}, []int64{0, 0, 0}, [][]int64{{0, 2, 4}, {1, 0, 5}, {1, 0, 0}}, [][]int{{-1, 0, 0}, {1, -1, 0}, {2, 2, -1}}, nil},
	{3, []Edge{{2, 2, 3}, {2, 2, -8}, {2, 2, -7}, {0, 1, -7}, {2, 0, -1}, {2, 2, -1}, {2, 0, 2}, {1, 1, -3}, {1, 2, 4}}, nil, nil, nil, []int{2}},
	{5, []Edge{{1, 0, -1}, {0, 2, -1}, {1, 2, 0}, {4, 2, 1}, {4, 3, 0}, {1, 4, 1}, {1, 2, -1}}, []int64{-1, 0, -2, 0, 0}, [][]int64{{0, U, -1, U, U}, {-1, 0, -2, 1, 1}, {U, U, 0, U, U}, {U, U, U, 0, U}, {U, U, 1, 0, 0}}, [][]int{{-1, -1, 0, -1, -1}, {1, -1, 0, 4, 1}, {-1, -1, -1, -1, -1}, {-1, -1, -1, -1, -1}, {-1, -1, 4, 4, -1}}, nil},
	{6, []Edge{{4, 5, 1}, {5, 3, -1}, {1, 4, 1}, {3, 4, 1}, {1, 3, -1}, {1, 2, 0}, {0, 4, -1}, {1, 0, -1}, {5, 1, -1}, {5, 2, 0}, {2, 4, 0}, {1, 4, 1}, {1, 3, 0}, {1, 2, -1}, {4, 3, 0}}, nil, nil, nil, []int{0, 4, 5, 1}},
	{3, []Edge{{2, 0, 24}, {2, 2, 0}, {2, 1, 5}, {1, 2, -4}, {0, 0, 2}, {2, 0, 22}}, []int64{0, 0, -4}, [][]int64{{0, U, U}, {18, 0, -4}, {22, 5, 0}}, [][]int{{-1, -1, -1}, {2, -1, 1}, {2, 2, -1}}, nil},
	{5, []Edge{{3, 0, -1}, {2, 1, -2}, {3, 2, 7}, {0, 2, 6}, {0, 3, 0}, {0, 1, -1}, {4, 4, 3}, {4, 4, 4}}, nil, nil, nil, []int{0, 3}},
	{4, []Edge{{1, 3, -2}, {2, 1, 4}, {0, 0, -3}, {2, 2, -1}}, nil, nil, nil, []int{0}},
	{4, []Edge{{3, 1, 9}, {1, 3, -8}, {1, 1, 0}, {3, 1, 10}, {0, 1, -3}}, []int64{0, -3, 0, -11}, [][]int64{{0, -3, U, -11}, {U, 0, U, -8}, {U, U, 0, U}, {U, 9, U, 0}}, [][]int{{-1, 0, -1, 1}, {-1, -1, -1, 1}, {-1, -1, -1, -1}, {-1, 3, -1, -1}}, nil},
	{6, []Edge{{3, 5, 8}, {2, 5, 2}, {1, 3, -1}, {5, 2, 7}, {3, 2, 7}, {0, 3, -1}, {0, 2, 5}}, []int64{0, 0, 0, -1, 0, 0}, [][]int64{{0, U, 5, -1, U, 7}, {U, 0, 6, -1, U, 7}, {U, U, 0, U, U, 2}, {U, U, 7, 0, U, 8}, {U, U, U, U, 0, U}, {U, U, 7, U, U, 0}}, [][]int{{-1, -1, 0, 0, -1, 3}, {-1, -1, 3, 1, -1, 3}, {-1, -1, -1, -1, -1, 2}, {-1, -1, 3, -1, -1, 3}, {-1, -1, -1, -1, -1, -1}, {-1, -1, 5, -1, -1, -1}}, nil},
	{6, []Edge{{3, 5, 4}, {2, 5, -1}, {2, 3, 3}, {0, 1, 7}, {3, 4, 8}, {0, 4, 1}, {5, 5, -2}, {4, 0, 5}, {0, 1, 8}, {5, 5, 5}, {3, 5, 8}, {3, 4, 3}}, nil, nil, nil, []int{5}},
	{4, []Edge{{2, 1, 2}, {3, 0, 0}, {2, 1, 5}, {3, 3, 3}, {1, 3, 8}, {0, 0, 1}}, []int64{0, 0, 0, 0}, [][]int64{{0, U, U, U}, {8, 0, U, 8}, {10, 2, 0, 10}, {0, U, U, 0}}, [][]int{{-1, -1, -1, -1}, {3, -1, -1, 1}, {3, 2, -1, 1}, {3, -1, -1, -1}}, nil},
	{6, []Edge{{0, 0, -2}, {0, 0, -2}, {1, 3, 5}, {1, 4, 6}, {3, 4, 2}, {4, 3, 1}, {3, 3, 7}, {2, 1, 8}}, nil, nil, nil, []int{0}},
	{6, []Edge{{4, 2, -30}, {3, 0, -10}, {3, 0, -10}, {2, 0, 13}, {0, 2, -10}, {5, 3, 26}, {4, 3, -5}, {5, 5, 7}, {3, 2, -16}, {1, 1, 7}, {3, 3, 2}, {5, 3, 26}, {2, 5, -3}, {3, 3, 0}, {3, 4, 14}}, []int64{-17, 0, -30, -7, 0, -33}, [][]int64{{0, U, -10, 13, 27, -13}, {U, 0, U, U, U, U}, {13, U, 0, 23, 37, -3}, {-10, U, -20, 0, 14, -23}, {-17, U, -30, -7, 0, -33}, {16, U, 6, 26, 40, 0}}, [][]int{{-1, -1, 0, 5, 3, 2}, {-1, -1, -1, -1, -1, -1}, {2, -1, -1, 5, 3, 2}, {3, -1, 0, -1, 3, 2}, {2, -1, 4, 5, -1, 2}, {3, -1, 0, 5, 3, -1}}, nil},
	{6, []Edge{{5, 2, 4}, {4, 4, 3}, {4, 5, -4}, {5, 2, 4}, {4, 3, -8}, {4, 2, -8}, {3, 5, -5}, {1, 4, 1}, {3, 0, -7}, {0, 0, 4}, {1, 2, -1}, {4, 2, -5}, {5, 2, 3}}, []int64{-15, 0, -10, -8, 0, -13}, [][]int64{{0, U, U, U, U, U}, {-14, 0, -9, -7, 1, -12}, {U, U, 0, U, U, U}, {-7, U, -2, 0, U, -5}, {-15, U, -10, -8, 0, -13}, {U, U, 3, U, U, 0}}, [][]int{{-1, -1, -1, -1, -1, -1}, {3, -1, 5, 4, 1, 3}, {-1, -1, -1, -1, -1, -1}, {3, -1, 5, -1, -1, 3}, {3, -1, 5, 4, -1, 3}, {-1, -1, 5, -1, -1, -1}}, nil},
	{5, []Edge{{3, 3, 0}, {0, 3, -1}, {3, 0, 1}, {0, 0, 1}}, []int64{0, 0, 0, -1, 0}, [][]int64{{0, U, U, -1, U}, {U, 0, U, U, U}, {U, U, 0, U, U}, {1, U, U, 0, U}, {U, U, U, U, 0}}, [][]int{{-1, -1, -1, 0, -1}, {-1, -1, -1, -1, -1}, {-1, -1, -1, -1, -1}, {3, -1, -1, -1, -1}, {-1, -1, -1, -1, -1}}, nil},
	{5, []Edge{{0, 2, -8}, {4, 0, 1}, {0, 3, -15}, {0, 2, -7}, {0, 0, 0}, {3, 0, 15}}, []int64{0, 0, -8, -15, 0}, [][]int64{{0, U, -8, -15, U}, {U, 0, U, U, U}, {U, U, 0, U, U}, {15, U, 7, 0, U}, {1, U, -7, -14, 0}}, [][]int{{-1, -1, 0, 0, -1}, {-1, -1, -1, -1, -1}, {-1, -1, -1, -1, -1}, {3, -1, 0, -1, -1}, {4, -1, 0, 0, -1}}, nil},
	{3, []Edge{{0, 0, 1}, {2, 1, -17}, {1, 1, 7}, {1, 2, 19}, {2, 0, -13}, {2, 1, -16}, {2, 2, 7}, {0, 2, 14}}, []int64{-13, -17, 0}, [][]int64{{0, -3, 14}, {6, 0, 19}, {-13, -17, 0}}, [][]int{{-1, 2, 0}, {2, -1, 1}, {2, 2, -1}}, nil},
	{4, []Edge{{3, 2, -5}, {1, 0, 4}, {1, 2, -7}, {1, 1, 4}, {2, 0, 4}}, []int64{-3, 0, -7, 0}, [][]int64{{0, U, U, U}, {-3, 0, -7, U}, {4, U, 0, U}, {-1, U, -5, 0}}, [][]int{{-1, -1, -1, -1}, {2, -1, 1, -1}, {2, -1, -1, -1}, {2, -1, 3, -1}}, nil},
	{3, []Edge{{1, 2, -4}, {1, 0, -8}, {2, 0, -3}, {2, 1, 8}, {2, 2, 0}, {0, 2, 11}, {2, 1, 7}, {1, 2, -6}, {2, 0, -2}, {2, 0, 3}, {0, 1, 12}}, []int64{-9, 0, -6}, [][]int64{{0, 12, 6}, {-9, 0, -6}, {-3, 7, 0}}, [][]int{{-1, 0, 1}, {2, -1, 1}, {2, 2, -1}}, nil},
}

// END PINNED

var example = []Edge{{0, 1, 5}, {0, 3, 3}, {1, 3, 6}, {1, 4, 1}, {2, 1, -4}, {3, 2, 4}, {3, 4, 2}, {4, 0, -2}}

func weightsOf(edges []Edge) []int64 {
	var weights []int64
	for _, e := range edges {
		weights = append(weights, e.Weight)
	}
	return weights
}

// equal compares two results and fails the test when they differ; an empty and a nil slice are
// the same.
func equal[T any](t *testing.T, name string, got, want T) {
	t.Helper()
	if g, w := reflect.ValueOf(got), reflect.ValueOf(want); g.Kind() == reflect.Slice && g.Len() == 0 && w.Len() == 0 {
		return
	}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("%s: got %v, want %v", name, got, want)
	}
}

// must fails the test on an error and returns the value.
func must[T any](value T, err error) func(t *testing.T) T {
	return func(t *testing.T) T {
		t.Helper()
		if err != nil {
			t.Fatalf("unexpected error: %v", err)
		}
		return value
	}
}

/* ---------- references ---------- */

// floydWarshall works in big integers; nil stands for no path. ok is false when the graph has a
// negative cycle.
func floydWarshall(edges []Edge, n int) (dist [][]*big.Int, ok bool) {
	dist = make([][]*big.Int, n)
	for i := range dist {
		dist[i] = make([]*big.Int, n)
		dist[i][i] = new(big.Int)
	}
	lower := func(i, j int, x *big.Int) {
		if dist[i][j] == nil || x.Cmp(dist[i][j]) < 0 {
			dist[i][j] = x
		}
	}
	for _, e := range edges {
		lower(e.U, e.V, big.NewInt(e.Weight))
	}
	for k := 0; k < n; k++ {
		for i := 0; i < n; i++ {
			for j := 0; j < n; j++ {
				if dist[i][k] != nil && dist[k][j] != nil {
					lower(i, j, new(big.Int).Add(dist[i][k], dist[k][j]))
				}
			}
		}
		for i := 0; i < n; i++ {
			if dist[i][i].Sign() < 0 {
				return nil, false
			}
		}
	}
	return dist, true
}

func sameDistances(dist [][]int64, want [][]*big.Int) bool {
	for i := range want {
		for j, w := range want[i] {
			if (w == nil) != (dist[i][j] == U) || (w != nil && w.Cmp(big.NewInt(dist[i][j])) != 0) {
				return false
			}
		}
	}
	return len(dist) == len(want)
}

func cheapest(edges []Edge) map[[2]int]int64 {
	best := map[[2]int]int64{}
	for _, e := range edges {
		if old, found := best[[2]int{e.U, e.V}]; !found || e.Weight < old {
			best[[2]int{e.U, e.V}] = e.Weight
		}
	}
	return best
}

func pathLength(t *testing.T, path []int, best map[[2]int]int64) int64 {
	t.Helper()
	sum := int64(0)
	for i := 0; i+1 < len(path); i++ {
		weight, found := best[[2]int{path[i], path[i+1]}]
		if !found {
			t.Fatalf("path %v uses an edge that does not exist", path)
		}
		sum += weight
	}
	return sum
}

// scanParents is the tie rule written out: settle the vertex with the smallest (distance,
// number), found by a scan, and let the first settled vertex that offers a distance keep it.
func scanParents(best map[[2]int]int64, n, start int) []int {
	dist := make([]int64, n)
	parent := make([]int, n)
	settled := make([]bool, n)
	for v := range dist {
		dist[v], parent[v] = U, -1
	}
	dist[start] = 0
	for {
		u := -1
		for v := range dist {
			if !settled[v] && dist[v] != U && (u == -1 || dist[v] < dist[u]) {
				u = v
			}
		}
		if u == -1 {
			return parent
		}
		settled[u] = true
		for v := range dist {
			if weight, found := best[[2]int{u, v}]; found && !settled[v] && dist[u]+weight < dist[v] {
				dist[v], parent[v] = dist[u]+weight, u
			}
		}
	}
}

// lcg is a small linear congruential generator, the same one the C++ test uses.
type lcg struct{ state uint64 }

func (r *lcg) next() uint64 {
	r.state = r.state*6364136223846793005 + 1442695040888963407
	return r.state >> 33
}
func (r *lcg) below(n int) int { return int(r.next() % uint64(n)) }

// between returns a number in lo..hi, for any range up to 2^63.
func (r *lcg) between(lo, hi int64) int64 {
	wide := r.next()<<33 ^ r.next()<<11 ^ r.next()
	return lo + int64(wide%(uint64(hi-lo)+1))
}

// randomEdges: kind 0 has any weights, kind 1 mostly positive ones, and kind 2 weights
// p[v] - p[u] + extra for a hidden p, so that there are many negative edges, cycles of weight 0
// and never a negative cycle.
func randomEdges(r *lcg, n, kind int) []Edge {
	p := make([]int64, n)
	for i := range p {
		p[i] = r.between(-20, 20)
	}
	var edges []Edge
	for m := r.below(4*n + 1); m > 0; m-- {
		u, v := r.below(n), r.below(n)
		extra := int64(0)
		if r.below(2) == 1 {
			extra = int64(r.below(8))
		}
		switch kind {
		case 0:
			edges = append(edges, Edge{u, v, r.between(-6, 9)})
		case 1:
			edges = append(edges, Edge{u, v, r.between(-1, 9)})
		default:
			edges = append(edges, Edge{u, v, p[v] - p[u] + extra})
		}
	}
	return edges
}

/* ---------- the example and small graphs ---------- */

func TestExample(t *testing.T) {
	h := must(Potentials(example, 5))(t)
	equal(t, "potentials", h, []int64{-5, -4, 0, -2, -3})
	equal(t, "new weights", weightsOf(must(Reweight(example, h))(t)), []int64{4, 0, 4, 0, 0, 2, 3, 0})
	dist, parent, err := JohnsonWithPath(example, 5)
	if err != nil {
		t.Fatal(err)
	}
	equal(t, "row A", dist[0], []int64{0, 3, 7, 3, 4})
	equal(t, "Johnson", must(Johnson(example, 5))(t), dist)
	equal(t, "path A to B", must(ReconstructPath(parent, 0, 1))(t), []int{0, 3, 2, 1})
	equal(t, "path C to C", must(ReconstructPath(parent, 2, 2))(t), []int{2})
	equal(t, "no negative cycle", must(NegativeCycle(example, 5))(t), nil)
}

func TestSmallGraphs(t *testing.T) {
	// No vertices: an empty matrix and no error, which is not the same as a negative cycle.
	dist, err := Johnson(nil, 0)
	if dist == nil || len(dist) != 0 || err != nil {
		t.Fatalf("no vertices: got %v, %v", dist, err)
	}
	equal(t, "no potentials", must(Potentials(nil, 0))(t), []int64{})
	equal(t, "no edges", must(Reweight(nil, nil))(t), []Edge{})
	equal(t, "no cycle", must(NegativeCycle(nil, 0))(t), nil)
	for _, edges := range [][]Edge{nil, {{0, 0, 0}}, {{0, 0, 7}, {0, 0, 0}}} {
		equal(t, "one vertex", must(Johnson(edges, 1))(t), [][]int64{{0}})
	}
	if dist, err := Johnson([]Edge{{0, 0, -1}}, 1); dist != nil || !errors.Is(err, ErrNegativeCycle) {
		t.Fatalf("negative self-loop: got %v, %v", dist, err)
	}
	equal(t, "negative self-loop", must(NegativeCycle([]Edge{{0, 0, -1}}, 1))(t), []int{0})
	equal(t, "two vertices", must(Johnson(nil, 2))(t), [][]int64{{0, U}, {U, 0}})

	dist, parent, err := JohnsonWithPath([]Edge{{0, 1, 4}, {1, 2, -3}, {0, 2, 2}, {3, 2, 1}}, 4)
	if err != nil || dist[2][0] != U || parent[2][0] != -1 {
		t.Fatalf("unreachable: got %v, %v, %v", dist, parent, err)
	}
	if path, err := ReconstructPath(parent, 2, 0); path != nil || err != nil {
		t.Fatalf("path to an unreachable vertex: got %v, %v", path, err)
	}
	equal(t, "the cheapest parallel edge", must(Johnson([]Edge{{0, 1, 7}, {0, 1, 3}, {0, 1, 5}}, 2))(t)[0], []int64{0, 3})
}

func TestInvalidInput(t *testing.T) {
	check := func(edges []Edge, n int) {
		t.Helper()
		h, err1 := Potentials(edges, n)
		dist, err2 := Johnson(edges, n)
		dist3, parent, err3 := JohnsonWithPath(edges, n)
		cycle, err4 := NegativeCycle(edges, n)
		if h != nil || dist != nil || dist3 != nil || parent != nil || cycle != nil {
			t.Fatalf("%v, %d: a result beside an error", edges, n)
		}
		for i, err := range []error{err1, err2, err3, err4} {
			if !errors.Is(err, ErrInvalidGraph) {
				t.Fatalf("%v, %d: call %d returned %v", edges, n, i, err)
			}
		}
	}
	for _, bad := range []Edge{{0, 2, 1}, {2, 0, 1}, {-1, 0, 1}, {0, -1, 1}} {
		edges := []Edge{{0, 1, 1}, bad}
		check(edges, 2)
		if _, err := Reweight(edges, []int64{0, 0}); !errors.Is(err, ErrInvalidGraph) {
			t.Fatalf("Reweight: got %v", err)
		}
	}
	check([]Edge{{0, 0, 1}}, 0)
	check(nil, -1)

	_, parent, _ := JohnsonWithPath(example, 5)
	for _, c := range [][2]int{{5, 0}, {0, 5}, {-1, 0}, {0, -1}} {
		if path, err := ReconstructPath(parent, c[0], c[1]); path != nil || !errors.Is(err, ErrInvalidGraph) {
			t.Fatalf("path %v: got %v, %v", c, path, err)
		}
	}
	if _, err := ReconstructPath(nil, 0, 0); !errors.Is(err, ErrInvalidGraph) {
		t.Fatalf("no vertices: got %v", err)
	}
	// Predecessors that never reach the start.
	if path, err := ReconstructPath([][]int{{-1, 2, 1}, {-1, -1, -1}, {-1, -1, -1}}, 0, 1); path != nil || err != nil {
		t.Fatalf("cyclic predecessors: got %v, %v", path, err)
	}
}

/* ---------- random graphs ---------- */

// checkGraph checks one graph against Floyd-Warshall and returns whether it has a negative cycle.
func checkGraph(t *testing.T, edges []Edge, n int) bool {
	t.Helper()
	want, ok := floydWarshall(edges, n)
	dist, parent, err := JohnsonWithPath(edges, n)
	h, hErr := Potentials(edges, n)
	cycle := must(NegativeCycle(edges, n))(t)
	best := cheapest(edges)
	if !ok {
		if dist != nil || parent != nil || h != nil || !errors.Is(err, ErrNegativeCycle) || !errors.Is(hErr, ErrNegativeCycle) {
			t.Fatalf("%v: got %v, %v for a negative cycle", edges, err, hErr)
		}
		sorted := slices.Clone(cycle)
		slices.Sort(sorted)
		if len(cycle) == 0 || cycle[0] != sorted[0] || len(slices.Compact(sorted)) != len(cycle) {
			t.Fatalf("%v: cycle %v", edges, cycle)
		}
		if sum := pathLength(t, append(slices.Clone(cycle), cycle[0]), best); sum >= 0 {
			t.Fatalf("%v: cycle %v sums to %d", edges, cycle, sum)
		}
		return true
	}
	if err != nil || hErr != nil || cycle != nil || !sameDistances(dist, want) {
		t.Fatalf("%v: got %v, want %v (%v, %v, %v)", edges, dist, want, err, hErr, cycle)
	}
	changed := must(Reweight(edges, h))(t)
	for _, e := range changed {
		if e.Weight < 0 {
			t.Fatalf("%v: new weight %v", edges, e)
		}
	}
	changedBest := cheapest(changed)
	for s := 0; s < n; s++ {
		equal(t, "predecessors", parent[s], scanParents(changedBest, n, s))
		for v := 0; v < n; v++ {
			path := must(ReconstructPath(parent, s, v))(t)
			if (path == nil) != (dist[s][v] == U) {
				t.Fatalf("%v: path %v for distance %d", edges, path, dist[s][v])
			}
			if path == nil {
				continue
			}
			if path[0] != s || path[len(path)-1] != v || pathLength(t, path, best) != dist[s][v] {
				t.Fatalf("%v: path %v from %d to %d, distance %d", edges, path, s, v, dist[s][v])
			}
			if pathLength(t, path, changedBest) != dist[s][v]+h[s]-h[v] {
				t.Fatalf("%v: path %v does not change by h[%d] - h[%d]", edges, path, s, v)
			}
		}
	}
	return false
}

func TestRandomGraphs(t *testing.T) {
	r := &lcg{20270101}
	negative := 0
	for i := 0; i < 3600; i++ {
		n := 1 + r.below(9)
		if checkGraph(t, randomEdges(r, n, i%3), n) {
			negative++
		}
	}
	if negative < 500 || negative > 2400 {
		t.Fatalf("%d of 3600 graphs have a negative cycle", negative)
	}
}

func TestLargerGraph(t *testing.T) {
	r := &lcg{7}
	const n = 60
	var edges []Edge
	for k := 0; k < 900; k++ {
		u, v := r.below(n), r.below(n)
		edges = append(edges, Edge{u, v, int64(v*37%101 - u*37%101 + r.below(50))})
	}
	if checkGraph(t, edges, n) {
		t.Fatal("unexpected negative cycle")
	}
}

/* ---------- work ---------- */

func TestWork(t *testing.T) {
	const n = 100
	work := func(edges []Edge, n int) counters {
		c := counters{}
		if _, _, err := johnsonWithPath(edges, n, &c); err != nil {
			t.Fatal(err)
		}
		return c
	}
	var forward []Edge
	for u := 0; u+1 < n; u++ {
		forward = append(forward, Edge{u, u + 1, -1})
	}
	backward := slices.Clone(forward)
	slices.Reverse(backward)
	// One round when nothing is negative, two for a chain in order, one per vertex in reverse.
	equal(t, "rounds, nothing negative", work([]Edge{{0, 1, 1}, {1, 2, 1}}, n).rounds, 1)
	equal(t, "rounds, in order", work(forward, n).rounds, 2)
	equal(t, "rounds, in reverse", work(backward, n).rounds, n)

	// Every vertex improves all the later ones, so the heap fills with stale entries; only the
	// entry with the final distance may read the edges of its vertex.
	const k = 40
	var dense []Edge
	reads := 0 // vertex i leads to all the later ones, so its run reads their edges
	for i := 0; i < k; i++ {
		reads += (k - i) * (k - i - 1) / 2
		for j := i + 1; j < k; j++ {
			dense = append(dense, Edge{i, j, int64(2*(j-i) - 1)})
		}
	}
	c := work(dense, k)
	equal(t, "edge reads", c.edgeReads, reads)
	if c.pushes <= 5*k*k {
		t.Fatalf("only %d pushes: the graph no longer makes stale entries", c.pushes)
	}
}

/* ---------- 64 bits ---------- */

func TestOverflowIsReported(t *testing.T) {
	overflows := func(name string, err error) {
		t.Helper()
		if !errors.Is(err, ErrOverflow) {
			t.Fatalf("%s: got %v, want ErrOverflow", name, err)
		}
	}
	johnsonError := func(edges []Edge, n int) error {
		dist, err := Johnson(edges, n)
		if dist != nil {
			t.Fatalf("%v: a matrix beside %v", edges, err)
		}
		return err
	}
	// In the potentials: -2^62 - 2^62 = -2^63 still fits, one less does not.
	equal(t, "lowest", must(Potentials([]Edge{{0, 1, -half}, {1, 2, -half}}, 3))(t), []int64{0, -half, math.MinInt64})
	tooLow := []Edge{{0, 1, -half}, {1, 2, -half - 1}}
	_, err := Potentials(tooLow, 3)
	overflows("Potentials", err)
	_, err = NegativeCycle(tooLow, 3)
	overflows("NegativeCycle", err)
	overflows("Johnson, in the potentials", johnsonError(tooLow, 3))
	// In the new weights: 2^62 + 0 - (-2^62) = 2^63.
	steep := []Edge{{0, 1, -half}, {2, 1, half}}
	_, err = Reweight(steep, must(Potentials(steep, 3))(t))
	overflows("Reweight", err)
	overflows("Johnson, in the new weights", johnsonError(steep, 3))
	_, err = Reweight([]Edge{{0, 1, -2}}, []int64{math.MinInt64 + 1, 0})
	overflows("Reweight, the first sum", err)
	// In Dijkstra: 2^62 + 2^62 = 2^63, with every potential 0.
	far := []Edge{{0, 1, half}, {1, 2, half}}
	equal(t, "no change", must(Reweight(far, must(Potentials(far, 3))(t)))(t), far)
	overflows("Johnson, in Dijkstra", johnsonError(far, 3))
	// When the potentials are taken out: the new distance from 1 to 3 is 2^62, the real one 2^63.
	hidden := []Edge{{0, 1, -half}, {1, 2, half}, {2, 3, half}}
	h := must(Potentials(hidden, 4))(t)
	equal(t, "hidden potentials", h, []int64{0, -half, 0, 0})
	equal(t, "hidden weights", weightsOf(must(Reweight(hidden, h))(t)), []int64{0, 0, half})
	overflows("Johnson, at the end", johnsonError(hidden, 4))
	// 2^63-1 is the mark for "unreachable", so it is no distance; 2^63-2 is the largest.
	overflows("the mark", johnsonError([]Edge{{0, 1, U}}, 2))
	equal(t, "largest", must(Johnson([]Edge{{0, 1, U - 1}}, 2))(t)[0], []int64{0, U - 1})
	// A negative cycle of huge weights leaves the range before round V can find it.
	_, err = NegativeCycle([]Edge{{0, 1, -half}, {1, 2, -half}, {2, 0, -half}}, 3)
	overflows("a huge negative cycle", err)
}

// TestHugeWeights: weights up to the bound (2V-1) * |weight| < 2^63-1 never overflow and are
// exact; above it the result is exact or ErrOverflow, never a wrong number.
func TestHugeWeights(t *testing.T) {
	r := &lcg{62}
	exact, reported, negative := 0, 0, 0
	for i := 0; i < 3000; i++ {
		n := 2 + r.below(5)
		most := U - 1
		if i%2 == 0 {
			most /= int64(2*n - 1)
		}
		p := make([]int64, n)
		for j := range p {
			p[j] = r.between(-most/4, most/4)
		}
		var edges []Edge
		for m := r.below(3*n) + 1; m > 0; m-- {
			u, v := r.below(n), r.below(n)
			extra := int64(0)
			if r.below(2) == 0 {
				extra = r.between(0, most/2)
			}
			edges = append(edges, Edge{u, v, p[v] - p[u] + extra})
		}
		if i%10 == 1 {
			edges = append(edges, Edge{r.below(n), r.below(n), r.between(-most, 0)})
		}
		want, ok := floydWarshall(edges, n)
		dist, err := Johnson(edges, n)
		switch {
		case errors.Is(err, ErrOverflow):
			if i%2 == 0 {
				t.Fatalf("%v: %v within the bound", edges, err)
			}
			reported++
		case errors.Is(err, ErrNegativeCycle):
			if ok {
				t.Fatalf("%v: no negative cycle", edges)
			}
			negative++
		default:
			if err != nil || !ok || !sameDistances(dist, want) {
				t.Fatalf("%v: got %v, %v, want %v", edges, dist, err, want)
			}
			exact++
		}
	}
	if exact < 2000 || reported < 150 || negative < 20 {
		t.Fatalf("%d exact, %d reported, %d negative cycles: the graphs are too much alike", exact, reported, negative)
	}
}

/* ---------- agreement with Python ---------- */

func TestAgreementWithPython(t *testing.T) {
	for i, c := range pythonCases {
		cycle, err := NegativeCycle(c.edges, c.n)
		if err != nil || !slices.Equal(cycle, c.cycle) {
			t.Fatalf("case %d: cycle %v, %v, want %v", i, cycle, err, c.cycle)
		}
		h, hErr := Potentials(c.edges, c.n)
		dist, parent, err := JohnsonWithPath(c.edges, c.n)
		if c.cycle != nil {
			if !errors.Is(hErr, ErrNegativeCycle) || !errors.Is(err, ErrNegativeCycle) {
				t.Fatalf("case %d: got %v, %v for a negative cycle", i, hErr, err)
			}
			continue
		}
		if hErr != nil || err != nil {
			t.Fatalf("case %d: %v, %v", i, hErr, err)
		}
		equal(t, "potentials", h, c.h)
		equal(t, "distances", dist, c.dist)
		equal(t, "predecessors", parent, c.parent)
	}
}
