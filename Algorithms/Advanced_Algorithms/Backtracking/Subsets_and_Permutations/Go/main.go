// Subsets and Permutations
//
// One search, choose, explore, undo, in five uses, and the next permutation in place:
//
//   - Subsets(items): all 2^n subsets, equal elements at different positions treated as different.
//   - UniqueSubsets(items): every different multiset once.
//   - Combinations(items, k): the subsets of size k.
//   - Permutations(items): all n! orders, equal elements at different positions treated as different.
//   - UniquePermutations(items): every different order once.
//   - NextPermutation(items): the next order in lexicographic order, in place.
//
// The results come in the same order as in the Python and C++ versions: subsets depth first by
// start index ([], [a], [a, b], ...), combinations and permutations lexicographic by position,
// and the unique versions, which sort a copy first, lexicographic by value. The input is never
// changed, except by NextPermutation.
package main

import (
	"errors"
	"fmt"
	"sort"
)

// ErrNegativeSize is returned (wrapped) by Combinations for k < 0.
var ErrNegativeSize = errors.New("a combination cannot have a negative size")

// clone copies the path. Appending to a slice may reuse its array, so saving path itself would
// let later choices overwrite a result.
func clone(path []int) []int {
	return append(make([]int, 0, len(path)), path...)
}

func sortedCopy(items []int) []int {
	out := clone(items)
	sort.Ints(out)
	return out
}

// extendSubsets records the path, then extends it with every element from index start on.
func extendSubsets(items []int, start int, path []int, results *[][]int) {
	*results = append(*results, clone(path))
	for i := start; i < len(items); i++ {
		path = append(path, items[i])            // choose
		extendSubsets(items, i+1, path, results) // explore
		path = path[:len(path)-1]                // undo
	}
}

// Subsets returns all 2^n subsets of items, depth first by start index.
func Subsets(items []int) [][]int {
	results := [][]int{}
	extendSubsets(items, 0, nil, &results)
	return results
}

// extendUniqueSubsets is extendSubsets on sorted items, taking each value once per node.
func extendUniqueSubsets(items []int, start int, path []int, results *[][]int) {
	*results = append(*results, clone(path))
	for i := start; i < len(items); i++ {
		// An equal element was already tried at this node. The test is i > start, not i > 0: the
		// first element a node tries may equal the last one on the path.
		if i > start && items[i] == items[i-1] {
			continue
		}
		path = append(path, items[i])
		extendUniqueSubsets(items, i+1, path, results)
		path = path[:len(path)-1]
	}
}

// UniqueSubsets returns every different multiset that can be taken from items, once.
func UniqueSubsets(items []int) [][]int {
	results := [][]int{}
	extendUniqueSubsets(sortedCopy(items), 0, nil, &results)
	return results
}

// extendCombinations records the path if it has k elements, else extends it while enough
// elements are left.
func extendCombinations(items []int, k, start int, path []int, results *[][]int) {
	if len(path) == k {
		*results = append(*results, clone(path))
		return
	}
	missing := k - len(path)
	// The cut: a start past len(items)-missing leaves fewer than missing elements.
	for i := start; i <= len(items)-missing; i++ {
		path = append(path, items[i])
		extendCombinations(items, k, i+1, path, results)
		path = path[:len(path)-1]
	}
}

// Combinations returns the subsets of size k: one empty result for k = 0, none for k > n, and an
// error wrapping ErrNegativeSize for a negative k.
func Combinations(items []int, k int) ([][]int, error) {
	if k < 0 {
		return nil, fmt.Errorf("k = %d: %w", k, ErrNegativeSize)
	}
	results := [][]int{}
	extendCombinations(items, k, 0, nil, &results)
	return results, nil
}

// extendPermutations records a full path, else extends it with every unused element, by position.
func extendPermutations(items []int, used []bool, path []int, results *[][]int) {
	if len(path) == len(items) {
		*results = append(*results, clone(path))
		return
	}
	for i := range items {
		if used[i] {
			continue
		}
		used[i] = true // choose
		path = append(path, items[i])
		extendPermutations(items, used, path, results) // explore
		path = path[:len(path)-1]                      // undo, both marks
		used[i] = false
	}
}

// Permutations returns all n! orders of items, lexicographic by position.
func Permutations(items []int) [][]int {
	results := [][]int{}
	extendPermutations(items, make([]bool, len(items)), nil, &results)
	return results
}

// extendUniquePermutations is extendPermutations on sorted items, where equal elements enter the
// path left to right.
func extendUniquePermutations(items []int, used []bool, path []int, results *[][]int) {
	if len(path) == len(items) {
		*results = append(*results, clone(path))
		return
	}
	for i := range items {
		if used[i] {
			continue
		}
		// The equal element just before this one is unused, so this node has already tried the value.
		if i > 0 && items[i] == items[i-1] && !used[i-1] {
			continue
		}
		used[i] = true
		path = append(path, items[i])
		extendUniquePermutations(items, used, path, results)
		path = path[:len(path)-1]
		used[i] = false
	}
}

// UniquePermutations returns every different order of items, once.
func UniquePermutations(items []int) [][]int {
	results := [][]int{}
	extendUniquePermutations(sortedCopy(items), make([]bool, len(items)), nil, &results)
	return results
}

// reverse reverses items in place.
func reverse(items []int) {
	for lo, hi := 0, len(items)-1; lo < hi; lo, hi = lo+1, hi-1 {
		items[lo], items[hi] = items[hi], items[lo]
	}
}

// NextPermutation rearranges items into the next order in lexicographic order. It returns true if
// there was one; after the last order the slice is sorted again and the result is false, as with
// std::next_permutation in C++.
func NextPermutation(items []int) bool {
	// The longest non-increasing tail has no later order of its own, so the element before it,
	// the pivot, has to grow.
	pivot := len(items) - 2
	for pivot >= 0 && items[pivot] >= items[pivot+1] {
		pivot--
	}
	if pivot < 0 {
		reverse(items)
		return false
	}
	// The last tail element above the pivot, which is the smallest one above it.
	partner := len(items) - 1
	for items[partner] <= items[pivot] {
		partner--
	}
	items[pivot], items[partner] = items[partner], items[pivot]
	reverse(items[pivot+1:])
	return true
}

func main() {
	fmt.Println("Subsets and Permutations Examples:")
	fmt.Println()
	fmt.Println("Subsets([1 2 3]):           ", Subsets([]int{1, 2, 3}))
	fmt.Println("UniqueSubsets([2 1 2]):     ", UniqueSubsets([]int{2, 1, 2}))
	pairs, _ := Combinations([]int{1, 2, 3, 4}, 2) // k >= 0, so there is no error
	fmt.Println("Combinations([1 2 3 4], 2): ", pairs)
	fmt.Println("Permutations([1 2 3]):      ", Permutations([]int{1, 2, 3}))
	fmt.Println("UniquePermutations([1 2 1]):", UniquePermutations([]int{1, 2, 1}))
	fmt.Println()
	for _, items := range [][]int{{1, 3, 5, 4, 2}, {3, 2, 1}} {
		fmt.Printf("NextPermutation(%v): ", items)
		found := NextPermutation(items)
		fmt.Printf("%v, items = %v\n", found, items)
	}
}
