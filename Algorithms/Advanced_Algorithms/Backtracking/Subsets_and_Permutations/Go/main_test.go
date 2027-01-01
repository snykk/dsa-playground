package main

import (
	"errors"
	"math"
	"reflect"
	"sort"
	"strings"
	"testing"
)

type setCase struct {
	items []int
	want  [][]int
}

type sizeCase struct {
	items []int
	k     int
	want  [][]int
}

type nextCase struct {
	items []int
	want  []int
	found bool
}

// The same inputs and results are in the Python and C++ tests.
// --- pinned cases, computed by the Python code ---
var pinnedSubsets = []setCase{
	{[]int{}, [][]int{{}}},
	{[]int{7}, [][]int{{}, {7}}},
	{[]int{1, 2, 3}, [][]int{{}, {1}, {1, 2}, {1, 2, 3}, {1, 3}, {2}, {2, 3}, {3}}},
	{[]int{3, 1, 2}, [][]int{{}, {3}, {3, 1}, {3, 1, 2}, {3, 2}, {1}, {1, 2}, {2}}},
	{[]int{2, 2, 1}, [][]int{{}, {2}, {2, 2}, {2, 2, 1}, {2, 1}, {2}, {2, 1}, {1}}},
	{[]int{4, -1, 0, 9}, [][]int{{}, {4}, {4, -1}, {4, -1, 0}, {4, -1, 0, 9}, {4, -1, 9}, {4, 0}, {4, 0, 9},
		{4, 9}, {-1}, {-1, 0}, {-1, 0, 9}, {-1, 9}, {0}, {0, 9}, {9}}},
}

var pinnedUniqueSubsets = []setCase{
	{[]int{}, [][]int{{}}},
	{[]int{5}, [][]int{{}, {5}}},
	{[]int{1, 2, 2}, [][]int{{}, {1}, {1, 2}, {1, 2, 2}, {2}, {2, 2}}},
	{[]int{2, 1, 2}, [][]int{{}, {1}, {1, 2}, {1, 2, 2}, {2}, {2, 2}}},
	{[]int{0, 0, 0}, [][]int{{}, {0}, {0, 0}, {0, 0, 0}}},
	{[]int{3, -1, 3, -1}, [][]int{{}, {-1}, {-1, -1}, {-1, -1, 3}, {-1, -1, 3, 3}, {-1, 3}, {-1, 3, 3}, {3},
		{3, 3}}},
	{[]int{2147483647, -2147483648, 2147483647}, [][]int{{}, {-2147483648}, {-2147483648, 2147483647},
		{-2147483648, 2147483647, 2147483647}, {2147483647}, {2147483647, 2147483647}}},
}

var pinnedPermutations = []setCase{
	{[]int{}, [][]int{{}}},
	{[]int{7}, [][]int{{7}}},
	{[]int{1, 2}, [][]int{{1, 2}, {2, 1}}},
	{[]int{1, 2, 3}, [][]int{{1, 2, 3}, {1, 3, 2}, {2, 1, 3}, {2, 3, 1}, {3, 1, 2}, {3, 2, 1}}},
	{[]int{3, 1, 2}, [][]int{{3, 1, 2}, {3, 2, 1}, {1, 3, 2}, {1, 2, 3}, {2, 3, 1}, {2, 1, 3}}},
	{[]int{1, 1, 2}, [][]int{{1, 1, 2}, {1, 2, 1}, {1, 1, 2}, {1, 2, 1}, {2, 1, 1}, {2, 1, 1}}},
}

var pinnedUniquePermutations = []setCase{
	{[]int{}, [][]int{{}}},
	{[]int{5}, [][]int{{5}}},
	{[]int{1, 1, 2}, [][]int{{1, 1, 2}, {1, 2, 1}, {2, 1, 1}}},
	{[]int{2, 1, 1}, [][]int{{1, 1, 2}, {1, 2, 1}, {2, 1, 1}}},
	{[]int{0, 0, 0}, [][]int{{0, 0, 0}}},
	{[]int{1, 2, 1, 2}, [][]int{{1, 1, 2, 2}, {1, 2, 1, 2}, {1, 2, 2, 1}, {2, 1, 1, 2}, {2, 1, 2, 1},
		{2, 2, 1, 1}}},
	{[]int{2147483647, -2147483648, 2147483647}, [][]int{{-2147483648, 2147483647, 2147483647},
		{2147483647, -2147483648, 2147483647}, {2147483647, 2147483647, -2147483648}}},
	{[]int{3, 1, 2, 1}, [][]int{{1, 1, 2, 3}, {1, 1, 3, 2}, {1, 2, 1, 3}, {1, 2, 3, 1}, {1, 3, 1, 2},
		{1, 3, 2, 1}, {2, 1, 1, 3}, {2, 1, 3, 1}, {2, 3, 1, 1}, {3, 1, 1, 2}, {3, 1, 2, 1}, {3, 2, 1, 1}}},
}

var pinnedCombinations = []sizeCase{
	{[]int{}, 0, [][]int{{}}},
	{[]int{}, 1, [][]int{}},
	{[]int{4, 5, 6}, 0, [][]int{{}}},
	{[]int{4, 5, 6}, 3, [][]int{{4, 5, 6}}},
	{[]int{4, 5, 6}, 4, [][]int{}},
	{[]int{1, 2, 3, 4}, 2, [][]int{{1, 2}, {1, 3}, {1, 4}, {2, 3}, {2, 4}, {3, 4}}},
	{[]int{9, 9, 1}, 2, [][]int{{9, 9}, {9, 1}, {9, 1}}},
	{[]int{1, 2, 3, 4, 5}, 3, [][]int{{1, 2, 3}, {1, 2, 4}, {1, 2, 5}, {1, 3, 4}, {1, 3, 5}, {1, 4, 5},
		{2, 3, 4}, {2, 3, 5}, {2, 4, 5}, {3, 4, 5}}},
	{[]int{5, 4, 3, 2, 1, 0}, 5, [][]int{{5, 4, 3, 2, 1}, {5, 4, 3, 2, 0}, {5, 4, 3, 1, 0}, {5, 4, 2, 1, 0},
		{5, 3, 2, 1, 0}, {4, 3, 2, 1, 0}}},
}

var pinnedNextPermutation = []nextCase{
	{[]int{}, []int{}, false},
	{[]int{1}, []int{1}, false},
	{[]int{1, 2}, []int{2, 1}, true},
	{[]int{2, 1}, []int{1, 2}, false},
	{[]int{1, 2, 3}, []int{1, 3, 2}, true},
	{[]int{1, 3, 2}, []int{2, 1, 3}, true},
	{[]int{3, 2, 1}, []int{1, 2, 3}, false},
	{[]int{1, 1, 5}, []int{1, 5, 1}, true},
	{[]int{1, 5, 1}, []int{5, 1, 1}, true},
	{[]int{1, 3, 5, 4, 2}, []int{1, 4, 2, 3, 5}, true},
	{[]int{2, 2, 2}, []int{2, 2, 2}, false},
	{[]int{-2147483648, 2147483647, 0}, []int{0, -2147483648, 2147483647}, true},
	{[]int{2147483647, 0, -2147483648}, []int{-2147483648, 0, 2147483647}, false},
	{[]int{4, -3, 0, 2, 6, -2}, []int{4, -3, 0, 6, -2, 2}, true},
	{[]int{4, 4, 0, 4, 6, 4, 0}, []int{4, 4, 0, 6, 0, 4, 4}, true},
	{[]int{-1, -2, 1, 5, -3, 4}, []int{-1, -2, 1, 5, 4, -3}, true},
	{[]int{3, 5, -1, -3, -3, 6}, []int{3, 5, -1, -3, 6, -3}, true},
	{[]int{0, -2, 4, 4, -1, -1, 3}, []int{0, -2, 4, 4, -1, 3, -1}, true},
}

// --- end of the pinned cases ---

// forSmallInputs runs check on every slice of up to 5 elements over {0, 1, 2}, and of 6 elements
// over {0, 1}.
func forSmallInputs(check func(items []int)) {
	all := func(base, n int) {
		items := make([]int, n)
		for {
			check(clone(items))
			i := n
			for i > 0 && items[i-1] == base-1 {
				i--
				items[i] = 0
			}
			if i == 0 {
				return
			}
			items[i-1]++
		}
	}
	for n := 0; n <= 5; n++ {
		all(3, n)
	}
	all(2, 6)
}

// less is the lexicographic order, a prefix first.
func less(a, b []int) bool {
	for i := 0; i < len(a) && i < len(b); i++ {
		if a[i] != b[i] {
			return a[i] < b[i]
		}
	}
	return len(a) < len(b)
}

func at(items, index []int) []int {
	out := make([]int, 0, len(index))
	for _, i := range index {
		out = append(out, items[i])
	}
	return out
}

// byStartIndex gives the subsets in the order the README states, from bitmasks: sorted index
// lists, a prefix first. A size below 0 takes every size.
func byStartIndex(items []int, size int) [][]int {
	picks := [][]int{}
	for mask := 0; mask < 1<<len(items); mask++ {
		pick := []int{}
		for i := range items {
			if mask>>i&1 == 1 {
				pick = append(pick, i)
			}
		}
		if size < 0 || len(pick) == size {
			picks = append(picks, pick)
		}
	}
	sort.Slice(picks, func(a, b int) bool { return less(picks[a], picks[b]) })
	for i, pick := range picks {
		picks[i] = at(items, pick)
	}
	return picks
}

// byPosition gives every order of the positions, sorted: all tuples of n indexes without a repeat.
func byPosition(items []int) [][]int {
	orders := [][]int{{}}
	for range items {
		longer := [][]int{}
		for _, order := range orders {
			for i := range items {
				if !contains(order, i) {
					longer = append(longer, append(clone(order), i))
				}
			}
		}
		orders = longer
	}
	for i, order := range orders {
		orders[i] = at(items, order)
	}
	return orders
}

func contains(items []int, x int) bool {
	for _, v := range items {
		if v == x {
			return true
		}
	}
	return false
}

// withoutRepeats sorts results and keeps one of each.
func withoutRepeats(results [][]int) [][]int {
	sort.Slice(results, func(a, b int) bool { return less(results[a], results[b]) })
	out := [][]int{}
	for _, r := range results {
		if len(out) == 0 || !reflect.DeepEqual(out[len(out)-1], r) {
			out = append(out, r)
		}
	}
	return out
}

func expect(t *testing.T, what string, items []int, got, want [][]int) {
	t.Helper()
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("%s of %v = %v, want %v", what, items, got, want)
	}
}

func combos(t *testing.T, items []int, k int) [][]int {
	t.Helper()
	got, err := Combinations(items, k)
	if err != nil {
		t.Fatalf("Combinations(%v, %d): %v", items, k, err)
	}
	return got
}

func TestPinnedCases(t *testing.T) {
	for _, c := range pinnedSubsets {
		expect(t, "Subsets", c.items, Subsets(c.items), c.want)
	}
	for _, c := range pinnedUniqueSubsets {
		expect(t, "UniqueSubsets", c.items, UniqueSubsets(c.items), c.want)
	}
	for _, c := range pinnedPermutations {
		expect(t, "Permutations", c.items, Permutations(c.items), c.want)
	}
	for _, c := range pinnedUniquePermutations {
		expect(t, "UniquePermutations", c.items, UniquePermutations(c.items), c.want)
	}
	for _, c := range pinnedCombinations {
		expect(t, "Combinations", c.items, combos(t, c.items, c.k), c.want)
	}
	for _, c := range pinnedNextPermutation {
		got := clone(c.items)
		if found := NextPermutation(got); found != c.found || !reflect.DeepEqual(got, c.want) {
			t.Fatalf("NextPermutation(%v) = %v, %v, want %v, %v", c.items, found, got, c.found, c.want)
		}
	}
}

func TestEverySmallInput(t *testing.T) {
	forSmallInputs(func(items []int) {
		sorted := sortedCopy(items)
		expect(t, "Subsets", items, Subsets(items), byStartIndex(items, -1))
		if got := len(Subsets(items)); got != 1<<len(items) {
			t.Fatalf("%d subsets of %v, want 2^%d", got, items, len(items))
		}
		expect(t, "UniqueSubsets", items, UniqueSubsets(items), withoutRepeats(byStartIndex(sorted, -1)))
		for k := 0; k <= len(items)+2; k++ {
			expect(t, "Combinations", items, combos(t, items, k), byStartIndex(items, k))
		}
		expect(t, "Permutations", items, Permutations(items), byPosition(items))
		expect(t, "UniquePermutations", items, UniquePermutations(items), withoutRepeats(byPosition(sorted)))
	})
}

func TestEmptyAndOneElement(t *testing.T) {
	onlyEmpty := [][]int{{}}
	for _, items := range [][]int{nil, {}} {
		expect(t, "Subsets", items, Subsets(items), onlyEmpty)
		expect(t, "UniqueSubsets", items, UniqueSubsets(items), onlyEmpty)
		expect(t, "Combinations", items, combos(t, items, 0), onlyEmpty)
		expect(t, "Permutations", items, Permutations(items), onlyEmpty)
		expect(t, "UniquePermutations", items, UniquePermutations(items), onlyEmpty)
		if NextPermutation(items) {
			t.Fatalf("NextPermutation(%v) = true, want false", items)
		}
	}
	one := []int{7}
	expect(t, "Subsets", one, Subsets(one), [][]int{{}, {7}})
	expect(t, "Combinations", one, combos(t, one, 1), [][]int{{7}})
	expect(t, "Permutations", one, Permutations(one), [][]int{{7}})
	if NextPermutation(one) || one[0] != 7 {
		t.Fatalf("NextPermutation([7]) changed the slice to %v or returned true", one)
	}
}

func TestCombinationSizes(t *testing.T) {
	items := []int{4, 5, 6}
	expect(t, "Combinations, k = 0,", items, combos(t, items, 0), [][]int{{}})
	expect(t, "Combinations, k = n,", items, combos(t, items, 3), [][]int{{4, 5, 6}})
	// No result is an empty slice, not nil.
	expect(t, "Combinations, k > n,", items, combos(t, items, 4), [][]int{})
	expect(t, "Combinations, k = MaxInt,", items, combos(t, items, math.MaxInt), [][]int{})
	for _, k := range []int{-1, math.MinInt} {
		got, err := Combinations(items, k)
		if got != nil || !errors.Is(err, ErrNegativeSize) {
			t.Fatalf("Combinations(%v, %d) = %v, %v, want ErrNegativeSize", items, k, got, err)
		}
	}
	if _, err := Combinations(items, -5); !strings.Contains(err.Error(), "k = -5") {
		t.Fatalf("the error %q does not name k", err)
	}
}

func TestInputIsNotChanged(t *testing.T) {
	items := []int{3, 1, 2, 1}
	Subsets(items)
	UniqueSubsets(items)
	combos(t, items, 2)
	Permutations(items)
	UniquePermutations(items)
	if !reflect.DeepEqual(items, []int{3, 1, 2, 1}) {
		t.Fatalf("the input became %v", items)
	}
}

// Changing one result, or appending to it, must not reach another.
func TestResultsAreSeparateSlices(t *testing.T) {
	items := []int{3, 1, 2, 1}
	for name, search := range map[string]func() [][]int{
		"Subsets":            func() [][]int { return Subsets(items) },
		"UniqueSubsets":      func() [][]int { return UniqueSubsets(items) },
		"Combinations":       func() [][]int { return combos(t, items, 2) },
		"Permutations":       func() [][]int { return Permutations(items) },
		"UniquePermutations": func() [][]int { return UniquePermutations(items) },
	} {
		got, want := search(), search()
		for i := range got {
			for j := range got[i] {
				got[i][j] = 99
			}
			_ = append(got[i], 99)
			if !reflect.DeepEqual(got[i+1:], want[i+1:]) {
				t.Fatalf("%s: writing to result %d changed a later one", name, i)
			}
		}
	}
}

// Inputs that finish at once only with the cut and the skip rules: without them the searches
// below would visit about 2^40, 2^40 and 40! nodes.
func TestPrunedTreesStaySmall(t *testing.T) {
	different, equal := make([]int, 40), make([]int, 40)
	for i := range different {
		different[i], equal[i] = i, 1
	}
	if got := len(combos(t, different, 39)); got != 40 {
		t.Fatalf("%d combinations of 39 from 40, want 40", got)
	}
	expect(t, "Combinations", different, combos(t, different, 40), [][]int{different})
	if got := len(UniqueSubsets(equal)); got != 41 {
		t.Fatalf("%d unique subsets of 40 equal elements, want 41", got)
	}
	expect(t, "UniquePermutations", equal, UniquePermutations(equal), [][]int{equal})
}

func TestNextPermutationWalksThroughTheUniquePermutations(t *testing.T) {
	forSmallInputs(func(items []int) {
		order := UniquePermutations(items)
		current := sortedCopy(items)
		for _, want := range order[1:] {
			if !NextPermutation(current) || !reflect.DeepEqual(current, want) {
				t.Fatalf("the walk from %v reached %v, want %v", order[0], current, want)
			}
		}
		if NextPermutation(current) || !reflect.DeepEqual(current, order[0]) {
			t.Fatalf("after the last order of %v: %v, want it sorted again", items, current)
		}
	})
}

func TestNextPermutationAtTheLimitsOfInt(t *testing.T) {
	items := []int{math.MinInt, math.MaxInt, 0} // compared, never subtracted
	if !NextPermutation(items) || !reflect.DeepEqual(items, []int{0, math.MinInt, math.MaxInt}) {
		t.Fatalf("got %v", items)
	}
}
