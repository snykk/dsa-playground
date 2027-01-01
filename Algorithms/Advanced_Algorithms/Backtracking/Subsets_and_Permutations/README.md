# Subsets and Permutations

One recursive search lists every subset, every combination of `k` elements and every order of a list: choose an element, explore everything that starts with it, undo the choice. Nothing is ever rejected, so this is backtracking in its plainest form. `n` elements have 2^n subsets, `C(n, k)` combinations and n! permutations, and the searches visit 2^n, `C(n + 1, k)` and about 2.72 * n! nodes to list them. `next_permutation` walks through the same orders in place, one at a time, without storing any.

The other topics of this category add a check to the same template: [N-Queens](../N_Queens_Problem/) drops a branch as soon as two queens attack each other. [Bit Manipulation](../../../../Problem_Patterns/Bit_Manipulation/) lists subsets with a loop over bitmasks instead, and [Combinatorics](../../../Mathematical_Algorithms/Advanced_Math/Combinatorics/) counts all of them without listing any.

## Intuition

Write down the subsets of `{1, 2, 3}` by hand, and you start with nothing, take 1, then 1 and 2, then all three, go back, and so on. What you walk through is a **tree of choices**. A node is the path so far, a child is the path with one more element. The five functions here are one walk over such a tree, and they differ in two places only:

- **What a node may choose.** In a subset the order does not matter, so `{1, 3}` and `{3, 1}` must not both appear. The path only takes elements to the right of its last one, and the one thing a node has to know is *where to start next*. In a permutation the order is the point, so a node may take any element that is *still unused*, left or right, and needs a mark per element.
- **Which nodes are results.** Every node for the subsets, the nodes of size `k` for the combinations, the leaves of size `n` for the permutations.

Invariant: when a call returns, the path (and the used marks) are exactly what they were when it started. Each loop step restores what it changed, so the next choice starts from the same state as the first one.

## Visual

`subsets([1, 2, 3])`, 8 nodes and 8 results, numbered in the order they are saved:

```text
[]                      1
|- [1]                  2
|  |- [1, 2]            3
|  |  `- [1, 2, 3]      4
|  `- [1, 3]            5
|- [2]                  6
|  `- [2, 3]            7
`- [3]                  8
```

`unique_permutations([1, 1, 2])`, 9 nodes and 3 results. An `x` is a choice that is skipped, because the equal element just before it is unused:

```text
[]
|- [1]                  takes items[0]
|  |- [1, 1]
|  |  `- [1, 1, 2]      1
|  `- [1, 2]
|     `- [1, 2, 1]      2
|- x                    items[1] = 1 again
`- [2]
   |- [2, 1]
   |  `- [2, 1, 1]      3
   `- x                 items[1] = 1 again
```

## How It Works

### The template

```text
search(state):
    if the path is a result: save a copy of it
    for each element the path may take next:
        add it to the path          # choose
        search(the state after it)  # explore
        take it off again           # undo
```

### Subsets (`subsets`, `unique_subsets`)

1. Save a copy of the path: every node is a subset, the empty path included.
2. For `i` from `start` to `n - 1`: append `items[i]`, search from `start = i + 1`, pop it.

`unique_subsets` sorts a copy first, so that equal elements are neighbours, and skips `items[i]` when `i > start` and `items[i] == items[i - 1]`: this node has already tried that value, and the earlier branch holds every subset the new one would give. The test is `i > start`, not `i > 0`. The first element a node tries may equal the last one on the path, and that is how `[1, 1]` comes out of `[1, 1, 2]`. The rule is one value once *per node*, not once per path.

### Combinations (`combinations`)

1. If the path has `k` elements, save a copy and return.
2. Otherwise `missing = k - len(path)` elements are still needed. Loop `i` from `start` to `n - missing` only: a later start leaves fewer than `missing` elements, so nothing below it can reach size `k`.

Because of this cut every node leads to a result (for `k <= n`).

### Permutations (`permutations`, `unique_permutations`)

1. If the path has `n` elements, save a copy and return.
2. For every `i` from 0 to `n - 1` that is not marked in `used`: mark it and append `items[i]`, search, pop it and clear the mark. Two things were changed, so two things are undone.

`unique_permutations` sorts a copy first and skips `items[i]` when `items[i] == items[i - 1]` and `used[i - 1]` is false. If the equal neighbour on the left is unused, this node has already tried the value there. Equal elements therefore enter the path from left to right only, which leaves one way to build each order.

### The next permutation (`next_permutation`)

1. From the right, find the last index `pivot` with `items[pivot] < items[pivot + 1]`. The tail after it never goes up, so it is already the last order of its own elements, and the pivot has to grow.
2. If there is no pivot, the whole list is in its last order: reverse it, which sorts it, and return `False`.
3. From the right, find the first element larger than the pivot, the partner. The tail never goes up, so this is also the smallest larger one. Swap the two.
4. The tail still never goes up. Reverse it, which makes it the smallest order of its elements, and return `True`.

Starting from the sorted list, repeated calls walk through exactly the results of `unique_permutations`, in the same order, until `False` comes back and the list is sorted again.

### The order of the results

It is part of the contract. The three languages give the same lists in the same order, and the tests pin it.

| Function | Order | Example |
|----------|-------|---------|
| `subsets([1, 2, 3])` | depth first by start index | `[], [1], [1, 2], [1, 2, 3], [1, 3], [2], [2, 3], [3]` |
| `unique_subsets([2, 1, 2])` | lexicographic by value, a prefix first | `[], [1], [1, 2], [1, 2, 2], [2], [2, 2]` |
| `combinations([1, 2, 3, 4], 2)` | lexicographic by position | `[1, 2], [1, 3], [1, 4], [2, 3], [2, 4], [3, 4]` |
| `permutations([3, 1, 2])` | lexicographic by position | `[3, 1, 2], [3, 2, 1], [1, 3, 2], [1, 2, 3], [2, 3, 1], [2, 1, 3]` |
| `unique_permutations([1, 2, 1])` | lexicographic by value | `[1, 1, 2], [1, 2, 1], [2, 1, 1]` |

"By position" means that `items[0]` comes before `items[1]` whatever their values are; `combinations` and `permutations` give the order of Python's `itertools`. The plain functions treat equal elements at different positions as different, so `permutations([1, 1])` is `[1, 1], [1, 1]`.

### Edge cases and errors

| Input | Result |
|-------|--------|
| an empty list | one result, `[]`, for every function except `combinations` with `k > 0`; `next_permutation` returns `False` |
| `k = 0` | one result, `[]` |
| `k = n` | one result, the whole list |
| `k > n` | no result |
| `k < 0` | `ValueError` in Python, `std::invalid_argument` in C++, an error wrapping `ErrNegativeSize` in Go |

The input is never changed, except by `next_permutation`, and every result is a copy of the path.

## Step-by-Step Trace

`unique_subsets([2, 1, 2])`, which works on the sorted copy `[1, 2, 2]`:

| Node | Saved as | `start` | What the loop does |
|------|----------|---------|--------------------|
| `[]` | result 1 | 0 | choose `items[0] = 1`, then `items[1] = 2`; skip `items[2] = 2` (2 > 0, and `items[1]` is equal) |
| `[1]` | result 2 | 1 | choose `items[1] = 2`; skip `items[2] = 2` (2 > 1, and `items[1]` is equal) |
| `[1, 2]` | result 3 | 2 | choose `items[2] = 2`: it equals `items[1]` too, but `i = start`, so it is not skipped |
| `[1, 2, 2]` | result 4 | 3 | nothing is left |
| `[2]` | result 5 | 2 | choose `items[2] = 2` |
| `[2, 2]` | result 6 | 3 | nothing is left |

Six results for six nodes; `subsets` gives 8 on the same list, with `[2]` and `[1, 2]` twice.

`next_permutation([1, 3, 5, 4, 2])`:

| Step | List | Why |
|------|------|-----|
| Pivot | `1 [3] 5 4 2` | 4 >= 2 and 5 >= 4, but 3 < 5: index 1 |
| Partner | `1 [3] 5 [4] 2` | from the right, 2 <= 3, then 4 > 3: index 3 |
| Swap | `1 4 5 3 2` | the smallest growth possible at index 1 |
| Reverse the tail | `1 4 2 3 5` | `5 3 2` becomes `2 3 5`; returns `True` |

## Complexity

| Function | Results | Nodes visited | Time | Recursion depth |
|----------|---------|---------------|------|-----------------|
| `subsets` | 2^n | 2^n, one per result | O(n * 2^n) | n |
| `unique_subsets` | product of (m + 1) over the multiplicities m | one per result | O(n) per result, O(n log n) to sort | n |
| `combinations` | C(n, k) | C(n + 1, k) for k <= n | O(k * C(n, k)) | k |
| `permutations` | n! | n!/0! + n!/1! + ... + n!/n!, about e * n! | O(n * n!) | n |
| `unique_permutations` | n! / (product of the m!) | one per different prefix | O(n) per node, O(n log n) to sort | n |
| `next_permutation` | one order | none | O(n) worst case | none |

*Why.* A permutation search has one node for each ordered choice of 0, 1, ..., n elements, and there are n!/(n - j)! of size j. The sum is n! * (1/0! + 1/1! + ...), which tends to e * n!. For the combinations, a node of size j < k exists when enough elements are left after its last one; adding the sizes up gives C(n + 1, k). Every node leads to a result and a result has k + 1 nodes on its path, so there are at most k + 1 nodes per result. Besides the results, all the searches hold one path and, for permutations, one mark per element: O(n). The results themselves take far more: the subsets of n elements hold n * 2^(n - 1) elements in total.

Counted by wrapping the recursive helpers of the Python code:

| Call | Results | Nodes | Without the rule |
|------|---------|-------|------------------|
| `subsets`, n = 3 and n = 10 | 8 and 1,024 | 8 and 1,024 | |
| `combinations`, n = 20, k = 5 | 15,504 | 20,349 | 21,700 without the cut |
| `combinations`, n = 20, k = 15 | 15,504 | 54,264 | 1,042,380 without the cut |
| `permutations`, n = 3, 4 and 8 | 6, 24 and 40,320 | 16, 65 and 109,601 | |
| `unique_permutations([1, 1, 2, 2])` | 6 | 19 | 65 in the plain search |
| `unique_permutations([1, 1, 1, 2, 2, 3])` | 60 | 189 | 1,957 in the plain search |

The cut matters when `k` is close to `n`: then most branches run out of elements.

**`next_permutation` on average.** Over a full cycle of different elements, one call makes about 1.543 swaps (62,216 swaps in 40,320 calls for n = 8; the limit is cosh 1 = 1.5430806) and about 3.08 comparisons between elements (the limit is 1.5e - 1 = 3.0774). So walking through all n! orders costs O(1) amortized per order. With equal elements this is not true in general: n - 1 ones and a single 2 have only n orders, and the full cycle of an even n takes n^2/4 + n - 1 swaps, 5.95 per call for n = 20 and 20.99 for n = 80.

**What is still practical.** Measured on one busy laptop, results stored:

| Call | Results | Python | C++ | Go |
|------|---------|--------|-----|----|
| `subsets`, n = 20 | 1,048,576 | 0.9 s, 170 MB | 0.05 s, 100 MB | 0.1 s, 160 MB |
| `subsets`, n = 22 | 4,194,304 | 4 s, 680 MB | | |
| `subsets`, n = 24 | 16,777,216 | | 1.6 s, 0.8 to 1.6 GB | 1.4 s, 1.8 to 2.3 GB |
| `permutations`, n = 9 | 362,880 | 0.6 s, 70 MB | 0.03 s, 40 MB | 0.05 s, 70 MB |
| `permutations`, n = 10 | 3,628,800 | 7 s, 550 MB | 0.3 s, 350 MB | 0.5 s, 620 MB |
| `next_permutation` over all orders, n = 12 | 479,001,600 | | 1.6 s, 1 MB | 3.2 s, 4 MB |

Memory ends a stored list first: about 20 elements for the subsets and 9 or 10 for the permutations. Visiting the orders one at a time, without storing them, reaches 12.

## When to Use

- The input is small and the task needs every subset, combination or order, or the best one by a rule that no formula or DP captures.
- A brute force to test a faster solution against.
- As the skeleton of a search with a check: add the test right after the choice and you have N-Queens or Sudoku.
- Not for counting: use the formulas, C(n, k) from [Combinatorics](../../../Mathematical_Algorithms/Advanced_Math/Combinatorics/).
- Not when many paths lead to the same subproblem (a subset sum with small numbers, the travelling salesman on 20 cities): a DP stores one answer per state, for example with [Bitmasking](../../../../Utilities/Optimization_Techniques/Bitmasking/).
- Not for the subsets of 40 elements: 2^40 is about 10^12. [Meet in the Middle](../../../../Problem_Patterns/Meet_in_the_Middle/) lists the 2^20 subsets of each half.

## Subsets and Permutations vs. Alternatives

| Method | Lists | Order | Notes |
|--------|-------|-------|-------|
| Start-index recursion (here) | subsets, combinations | depth first | every node is a subset; skips equal elements easily and can stop a branch early |
| Include or exclude each element | subsets | results at the leaves, `[1, 2], [1], [2], []` for `[1, 2]` | 2^(n + 1) - 1 nodes, about twice as many; the natural form when each element is a yes or no decision, as in knapsack |
| Loop over the bitmasks 0 .. 2^n - 1 | subsets | `[], [1], [2], [1, 2], [3], ...` | no recursion and one integer per subset; it cannot cut a branch, and duplicates need extra work |
| Used array (here) | permutations | lexicographic by position | can cut a branch as soon as a prefix fails |
| `next_permutation` (here), `std::next_permutation` | different orders | lexicographic by value | O(1) extra memory and no duplicates; it cannot cut a branch |
| `itertools` in Python | `combinations`, `permutations` | as here | lazy, one result at a time; equal elements count as different |

## Common Pitfalls

- **Saving the path itself.** `results.append(path)` stores the same list every time, and it is empty at the end: `subsets([1, 2])` becomes `[[], [], [], []]`. Save a copy. In Go, appending to a shared slice also overwrites results that were saved earlier.
- **`i > 0` instead of `i > start`** in the subsets with equal elements: `[1, 1, 2]` loses `[1, 1]` and `[1, 1, 2]`.
- **Skipping without sorting.** Equal elements that are not neighbours are not seen: on `[2, 1, 2]` the rule skips nothing and gives all 8 subsets, `[2]` twice, instead of 6.
- **The other skip rule for permutations.** Skipping when the equal left neighbour *is* used gives the same results, but it runs into dead ends: eight equal elements take 2,781 nodes instead of 9.
- **Undoing half of it.** A permutation step changes the path and the used mark. Clear both.
- **Searching on from `start + 1` instead of `i + 1`.** Elements are then taken again: `subsets([1, 2, 3])` would hold `[2, 2]`.
- **`n - missing` with unsigned sizes.** For k > n it wraps around in C++; write the test as `i + missing <= n`.
- **`<` instead of `<=` in the partner scan** of the next permutation: the partner has to be larger than the pivot, not equal to it.

## Implementations

| Language | Folder | Main file | Notes |
|----------|--------|-----------|-------|
| Python | [Python](Python/) | `subsets_and_permutations.py` | takes any sequence and returns lists of lists |
| C++ | [C++](C++/) | `subsets_and_permutations.cpp` | `std::vector<int>` in and `std::vector<std::vector<int>>` out; the same names in camelCase |
| Go | [Go](Go/) | `main.go` | `[]int` in and `[][]int` out; `Combinations` also returns an error |

Each language has `subsets`, `unique_subsets`, `combinations`, `permutations`, `unique_permutations` and `next_permutation`. The C++ and Go tests pin 54 cases computed by the Python code.

## Practice Problems

- [Subsets (LeetCode 78)](https://leetcode.com/problems/subsets/)
- [Creating Strings (CSES 1622)](https://cses.fi/problemset/task/1622)
- [Apple Division (CSES 1623)](https://cses.fi/problemset/task/1623)
- [Subsets II (LeetCode 90)](https://leetcode.com/problems/subsets-ii/)
- [Next Permutation (LeetCode 31)](https://leetcode.com/problems/next-permutation/)

## Related

- [Rat in a Maze](../Rat_in_a_Maze/): the first search of this category, with a visited mark that is never cleared.
- [N-Queens Problem](../N_Queens_Problem/): the permutation search with a check after every choice.
- [Bit Manipulation](../../../../Problem_Patterns/Bit_Manipulation/): all subsets with a loop over bitmasks.
- [Bitmasking](../../../../Utilities/Optimization_Techniques/Bitmasking/): submasks, masks with exactly k bits, and DP over subsets.
- [Combinatorics](../../../Mathematical_Algorithms/Advanced_Math/Combinatorics/): counts the results without listing them.
- [Meet in the Middle](../../../../Problem_Patterns/Meet_in_the_Middle/): for about 40 elements.
