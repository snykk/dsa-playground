# Wavelet Tree

A wavelet tree answers order and counting questions about any range `a[left..right]` of a static array: the k-th smallest value, how often a value occurs in a prefix or a range, and how many values fall in a value range `[lo, hi]`. It sorts the array one bit at a time and keeps, for every level, the bits it sorted by and a prefix count of them. A query follows its range of positions down the `ceil(log2 sigma)` levels, where `sigma` is the number of distinct values, and reads a few counts on each, so it takes O(log sigma) time after an O(n log sigma) build.

[Coordinate Compression](../../../../Problem_Patterns/Coordinate_Compression/) turns the values into the codes the levels split; read it first. The [Persistent Segment Tree](../Persistent_Segment_Tree/) answers the same k-th smallest from one version per prefix, and the two are compared below.

## Intuition

Think of a quicksort that always splits the values at the middle of their codes and never forgets where each value went. The root holds the whole array. Each value goes to the left child if its code is in the smaller half of the node's codes and to the right child otherwise, keeping its order. Each child splits again, until every leaf holds copies of one value. The tree does not store the values on each level, only one bit per value: **0 for the smaller half, 1 for the larger**.

Those bits are enough to follow any range down. Take positions `left..right` of a node. The values among them that go left are the 0 bits there, and in the left child they sit together, right after the 0 bits that come before `left` in the node, because the split keeps their order. So counting 0 bits before a position tells where a range lands one level down, and how many of its values went each way. With a prefix count of the 0 bits stored per level, that count is two array reads, and a query costs O(1) per level.

The k-th smallest then works like a search in a sorted array: if the range sends `c` values left and `k <= c`, the answer is in the smaller half; otherwise skip those `c` and look for the `(k - c)`-th in the larger half.

**The alphabet.** The values are compressed first: `alphabet = sorted(set(values))`, and the code of a value is its position there, `0..sigma-1`. A code needs `height = ceil(log2 sigma)` bits (0 when `sigma <= 1`), and level `d` reads bit `height - 1 - d`, the top bit first. A node at level `d` holds the values whose codes share their top `d` bits, so a 0 bit at level `d` means the smaller half of that node's codes.

**The levels.** All nodes of a level sit side by side in one row of `n` positions, in increasing order of their codes: level `d` is the array stably sorted by the top `d` bits of the codes. A node is a contiguous run of its row. The next row is a stable partition of every node: its values with bit 0, in their order, then those with bit 1, in their order. Each level stores

- `bits[d][i]`: the bit of the value at position `i` of that row, and
- `zeros[d][i]`: the number of 0 bits among positions `0..i-1` of that row, `n + 1` counts.

Python, C++ and Go build the same rows, so the tests compare the bits themselves.

## Visual

`WaveletTree([3, 1, 4, 1, 5, 9, 2, 6])`: `alphabet = [1, 2, 3, 4, 5, 6, 9]`, `sigma = 7`, so `height = 3` levels and the codes `[2, 0, 3, 0, 4, 6, 1, 5]` have 3 bits. Brackets show the nodes of each row, with the values they hold.

```text
codes      010 000 011 000 100 110 001 101

level 0    [ 3   1   4   1   5   9   2   6 ]          bit 2: values 1..4 go left, 5..9 right
bits         0   0   0   0   1   1   0   1            zeros = [0, 1, 2, 3, 4, 4, 4, 5, 5]

level 1    [ 3   1   4   1   2 ][ 5   9   6 ]         bit 1
bits         1   0   1   0   0    0   1   0           zeros = [0, 0, 1, 1, 2, 3, 4, 4, 5]

level 2    [ 1   1   2 ][ 3   4 ][ 5   6 ][ 9 ]       bit 0
bits         0   0   1    0   1    0   1    0         zeros = [0, 1, 2, 2, 3, 3, 4, 4, 5]

leaves     [ 1   1 ][ 2 ][ 3 ][ 4 ][ 5 ][ 6 ][ 9 ]
```

The node `[5, 9, 6]` of level 1 sends 5 and 6 left (codes `100` and `101`) and 9 right (`110`), keeping 5 before 6. The leaves are the array sorted, with equal values in their order in the array. The node of 9 has no sibling: code 7 does not occur, because `sigma = 7` is not a power of two.

## Operations

Indices are 0-based and `left..right` is inclusive; internally a walk uses the half-open range `[left, right + 1)`.

| Operation | What it does | Time |
| --------- | ------------ | ---- |
| `WaveletTree(values)` | the alphabet and `height` levels of bits and counts | O(n log n) sort, then O(n log sigma) |
| `access(index)` | `values[index]`, read back from the bits | O(log sigma) |
| `rank(value, end)` | how often `value` occurs in `values[0..end-1]`, `0 <= end <= n` | O(log sigma) |
| `count_equal(left, right, value)` | how often `value` occurs in `values[left..right]` | O(log sigma) |
| `count_range(left, right, lo, hi)` | how many of `values[left..right]` satisfy `lo <= value <= hi` | O(log sigma) |
| `kth_smallest(left, right, k)` | the k-th smallest of `values[left..right]`, `k = 1` the minimum, duplicates counted | O(log sigma) |

### Build (`_build_levels`, `_partition`)

Sort the distinct values and map every value to its code by binary search. Then, for each level `d = 0..height-1`: write each code's bit `height - 1 - d` into `bits[d]`, fill `zeros[d]` with the running count of 0 bits, and replace the row by `_partition`: for each node (a run of codes with equal bits above the current one), its codes with bit 0 first, then those with bit 1, each group in its order. That is one pass over `n` codes per level.

### One step down (`_to_child`)

A walk keeps the node it is in as positions `[node_lo, node_hi)` of the row, and one or two positions inside it. At each level it reads `zeros` at `node_lo` and `node_hi`, so the node sends `zeros[node_hi] - zeros[node_lo]` values left and its right child starts at `node_mid = node_lo + zeros[node_hi] - zeros[node_lo]`. A position `p` of the node, with `zeros_before = zeros[p] - zeros[node_lo]` 0 bits before it in the node, lands at

- `node_lo + zeros_before` in the left child (bit 0), or
- `node_mid + (p - node_lo - zeros_before)` in the right child (bit 1): after the left child, at the number of 1 bits before it.

The child becomes the new node: `[node_lo, node_mid)` on the left or `[node_mid, node_hi)` on the right.

### The k-th smallest (`_kth_code`)

Start with the root `[0, n)` and the range `[left, right + 1)`. At each level, `zeros[right + 1] - zeros[left]` is how many values of the range go left. If `k` is at most that, step left; otherwise subtract it from `k`, step right and set this level's bit of the answer's code. After `height` levels the code is complete and the answer is `alphabet[code]`. A level reads 4 counts: at both ends of the node and both ends of the range.

### Rank and counting one value (`_count_code`)

`count_equal(left, right, value)` finds the code of `value` by binary search (no walk when it is not in the array: the answer is 0), then steps down the side its bits name, narrowing the range at each level. At the bottom, every position left in the range holds the value, so the answer is the range's length. `rank(value, end)` is the same walk on `[0, end)`. 4 counts per level.

### Counting a value range (`_count_less`)

`count_range` maps `lo` to the first code whose value is `>= lo` and `hi` to one past the last code whose value is `<= hi`, both by binary search, so `hi + 1` is never computed. If the first is not below the second, no value of the array lies in `lo..hi` and the answer is 0: this covers `lo > hi`, a range between two values, and a range outside them all. Otherwise the answer is `count_less(code_hi) - count_less(code_lo)`, where `count_less(c)` counts the codes below `c` in the range by following the bits of `c`: wherever its bit is 1, every value of the range that goes left has a smaller prefix, so they all count. `count_less(0)` is 0 and `count_less(2^height)` is the range's length, without a walk. At most two walks, so at most 8 counts per level.

### Errors

| Input | Python | C++ | Go |
|-------|--------|-----|----|
| an index outside `0..n-1`, or `left > right` | `IndexError` | `std::out_of_range` | an error wrapping `ErrIndex` |
| `end` outside `0..n` in `rank` | `IndexError` | `std::out_of_range` | an error wrapping `ErrIndex` |
| `k` outside `1..right-left+1` | `ValueError` | `std::invalid_argument` | an error wrapping `ErrRank` |
| `lo > hi` in `count_range` | not an error: an empty value range, 0 | the same | the same |

The index checks come first: `count_range(3, 2, 9, 0)` raises for `left > right` before it looks at the value range. A value that is not in the array is not an error either: its rank and its count are 0.

### No overflow

The values are only compared, never added, and every count is at most `n`. So C++ (`long long`) and Go (`int64`) have nothing to report: `LLONG_MIN` and `LLONG_MAX` are ordinary values, and `count_range(left, right, LLONG_MIN, LLONG_MAX)` counts the whole range, because the upper end is found with `upper_bound` instead of `hi + 1`. The tests in both languages check those extremes, and the Python test checks values beyond 64 bits.

## Step-by-Step Trace

`kth_smallest(2, 6, 3)` on the tree above: the 3rd smallest of `a[2..6] = [4, 1, 5, 9, 2]`, which sorted is `[1, 2, 4, 5, 9]`.

| Level | Node | Range | Zeros in the range | k | Goes | New range |
|-------|------|-------|--------------------|---|------|-----------|
| 0 | `[0, 8)`, right child from 5 | `[2, 7)` | `zeros[7] - zeros[2] = 5 - 2 = 3` | 3 <= 3 | left, bit 0 | `[0 + 2, 0 + 5) = [2, 5)` |
| 1 | `[0, 5)`, right child from 3 | `[2, 5)` | `zeros[5] - zeros[2] = 3 - 1 = 2` | 3 > 2 | right, bit 1, k = 1 | `[3 + 1, 3 + 2) = [4, 5)` |
| 2 | `[3, 5)`, right child from 4 | `[4, 5)` | `zeros[5] - zeros[4] = 3 - 3 = 0` | 1 > 0 | right, bit 1, k = 1 | `[4, 5)` |

The code is `011 = 3`, so the answer is `alphabet[3] = 4`. On level 1, the range `[2, 5)` of the node `[0, 5)` has one 1 bit before it (position 0) and two up to its end, so it lands at `[3 + 1, 3 + 2)` in the right child, which starts at 3.

`count_range(1, 6, 2, 5)` counts the values of `a[1..6] = [1, 4, 1, 5, 9, 2]` in `2..5`. The codes run from `code_lo = 1` (value 2) to `code_hi = 5` (one past value 5), so the answer is `count_less(5) - count_less(1)` on `[1, 7)`:

| Walk | Level 0 | Level 1 | Level 2 | Result |
|------|---------|---------|---------|--------|
| below code 5 = `101` | bit 1: add the 4 that go left | bit 0: add nothing | bit 1: add the 1 that goes left | 5 (values 1, 4, 1, 5, 2) |
| below code 1 = `001` | bit 0 | bit 0 | bit 1: add the 2 that go left | 2 (the two 1s) |

`5 - 2 = 3`: the values 4, 5 and 2.

## Complexity

| Operation | Time | Counts read | Why |
|-----------|------|-------------|-----|
| build | O(n log n + n log sigma) | | a sort for the alphabet, then one stable partition of `n` codes per level |
| `access` | O(log sigma) | 3 per level, and one bit | one position followed down |
| `rank`, `count_equal` | O(log sigma) | 4 per level | a binary search for the code, then one walk |
| `count_range` | O(log sigma) | at most 8 per level | two binary searches, then at most two walks |
| `kth_smallest` | O(log sigma) | 4 per level | one walk, no search |
| space | | | `height` rows of `n` bits and `n + 1` counts, and the `sigma` values |

Counted with the Python code: for `sigma` = 2, 3, 16 and 100 and `n` = 64, 1024 and 16384, every `kth_smallest`, `count_equal` and `rank` read exactly 4 counts on each of the `ceil(log2 sigma)` levels and no bit, `count_range` 0, 4 or 8 per level, and `access` 3 counts and one bit per level, the same for every `n`. A value that is not in the array reads nothing. The build called `_partition` once per level, on all `n` codes. Over `sigma = 1..299` the number of levels was `ceil(log2 sigma)`.

This code stores one `int` count per position and level, so in C++ a level costs 5 bytes per value (an `unsigned char` bit and an `int` count): 8.5 MB for `10^5` distinct values in 17 levels. A succinct wavelet tree packs the bits into machine words and keeps a count only every few words, which brings a level down to about `n` bits plus a small fraction for the counts; this code does not do that.

Measured once on `10^5` random values (about `10^5` distinct, 17 levels), with the same random queries for each structure:

| Structure | Build | `count_range` | k-th smallest |
|-----------|-------|---------------|---------------|
| C++, wavelet tree | 0.03 s | 0.5 microseconds | 0.24 microseconds |
| C++, merge sort tree (written for the comparison) | 0.013 s | 0.75 microseconds | 7 microseconds, with a binary search over the values |
| C++, persistent segment tree | 0.06 s | | 0.54 microseconds |
| Python, wavelet tree | 0.8 s | 30 microseconds | 14 microseconds |
| Python, merge sort tree | 0.14 s | 14 microseconds | 170 microseconds |
| Python, persistent segment tree | 1.5 s | | 14 microseconds |

In Python the merge sort tree counts faster, because its binary searches run in C (`bisect`) while the wavelet tree's walk is Python code; in C++ the wavelet tree wins both queries. At `10^6` values in C++ (20 levels), a count took 2.7 microseconds against 3.7, and a k-th query 2.1 against 2.0 for the persistent tree.

## When to Use

- **Many online queries on a static array**: the k-th smallest, the median, the number of values in `[lo, hi]` or the occurrences of a value in `a[left..right]`, each one depending on the last answer so that the queries cannot be sorted first.
- **A small alphabet**: the cost is `ceil(log2 sigma)` levels, not `log2 n`. Over the 4 letters of DNA a query reads 2 levels, whatever the length of the text.
- **Counting by value over positions**: a count of `i` in `[l, r]` with `prev[i] < l`, where `prev[i]` is the previous position of the same value, gives the number of distinct values in a range.
- Not when the array changes: this tree is static, and a dynamic wavelet tree needs dynamic bitmaps. Not when sums of values are needed: that takes a prefix sum of the values per level as well, which this code does not keep. Not when every query is known in advance and memory is tight: an offline sweep with a [Fenwick Tree](../Fenwick_Tree/) over the codes uses `sigma + 1` counts in all.

## Wavelet Tree vs. Alternatives

| Approach | k-th smallest | Count in `[lo, hi]` | Space | Notes |
|----------|---------------|---------------------|-------|-------|
| Wavelet tree (here) | O(log sigma) | O(log sigma) | `ceil(log2 sigma)` rows of `n` bits and `n + 1` counts | static; 8.5 MB at `10^5` in C++ |
| [Persistent Segment Tree](../Persistent_Segment_Tree/) | O(log sigma) | O(log sigma), two `query` calls on versions | `n(h + 1)` nodes, `h = ceil(log2 sigma)` | keeps versions, can keep sums; about 29 MB at `10^5` in C++ |
| Merge sort tree | O(log sigma log^2 n), a binary search over counts | O(log^2 n) | `n (log2 size + 1)` values | every block of a segment tree kept sorted; 14.4 MB at `10^5` in C++ |
| Offline sweep with a [Fenwick Tree](../Fenwick_Tree/) | not directly | O(log sigma) | `sigma + 1` counts | needs every query in advance |
| Sort the range | O(len log len) | O(len) | O(len) | one query only |

A common variant, the **wavelet matrix**, keeps no node boundaries: every level moves all the values whose bit is 0 to the front of the next row, stably, and all those with 1 behind them. A k-th step then reads the counts at the two ends of the range only, 2 per level instead of 4; a wavelet matrix written for the comparison gave the same answers.

## Common Pitfalls

- **Forgetting the node's start.** The 0 bits before a position count from the start of its node, `zeros[p] - zeros[node_lo]`, not from the start of the row. Without the subtraction a range jumps into a neighbouring node.
- **An unstable split.** The position formula assumes that each child keeps its values in their order. A partition that reorders them breaks every query below it.
- **Comparing values instead of codes.** The levels split codes. A query maps its value with a binary search, and a value that is not in the array has rank 0.
- **Computing `hi + 1`.** Counting `values <= hi` as `values < hi + 1` overflows at the 64-bit maximum in C++ and Go; use an upper bound on the alphabet.
- **Walking for code `2^height`.** When `sigma` is a power of two, everything is below code `sigma`, but its bits beyond the top level are lost: count the whole range instead of walking.
- **The number of levels.** `ceil(log2 sigma)` is 0 for one distinct value and for an empty array; in Python `(sigma - 1).bit_length()` gives 1 for `sigma = 0`, so it needs a guard.
- **Off by one in `rank`.** `rank(value, end)` counts `values[0..end-1]`; the range of the walks is half-open.

## Implementations

| Language | Folder | Main file | Notes |
|----------|--------|-----------|-------|
| Python | [Python/](Python/) | `wavelet_tree.py` | `WaveletTree` (`access`, `rank`, `count_equal`, `count_range`, `kth_smallest`, `to_list`; the attributes `alphabet`, `sigma`, `height`, `bits`, `zeros`); the helpers `_levels_for`, `_partition`, `_build_levels`, `_to_child`, `_access_code`, `_count_code`, `_count_less` and `_kth_code` sit at module level so the tests can count the work |
| C++ | [C++/](C++/) | `wavelet_tree.cpp` | class `WaveletTree` (`access`, `rank`, `countEqual`, `countRange`, `kthSmallest`, `toVector`, `alphabet()`, `bits()`, `zeros()`); `long long` values; `std::out_of_range`, `std::invalid_argument` |
| Go | [Go/](Go/) | `main.go` | `NewWaveletTree` with `Access`, `Rank`, `CountEqual`, `CountRange`, `KthSmallest`, `Values` and the fields `Alphabet`, `Bits`, `Zeros`; `int64` values; errors wrapping `ErrIndex` or `ErrRank` |

The three build the same rows. The C++ and Go tests pin, all computed by the Python code, the bits of every level of 7 arrays (the example above; all equal; one value; empty; two values; 8 values in 12; values far apart) and 42 queries on 6 arrays. Every pinned k-th answer is also that of the Persistent Segment Tree's `RangeKthSmallest`: the Python and C++ tests import it and compare on random arrays, and Go, which cannot import another module's `package main`, checks the pinned answers.

## Practice Problems

- [Count of Smaller Numbers After Self (LeetCode 315)](https://leetcode.com/problems/count-of-smaller-numbers-after-self/): for each `i < n - 1`, `count_range(i + 1, n - 1, min, nums[i] - 1)`; the last count is 0.
- [Distinct Values Queries (CSES 1734)](https://cses.fi/problemset/task/1734): build the tree over `prev[i]`, the previous position of the same value; the distinct values of `a[a..b]` are the positions with `prev[i] < a`.
- [Online Majority Element In Subarray (LeetCode 1157)](https://leetcode.com/problems/online-majority-element-in-subarray/): a majority is the median, so check `kth_smallest` at the middle with `count_equal`.
- [Cut and Stick (Codeforces 1514D)](https://codeforces.com/problemset/problem/1514/D): only the median can occur more than half the time; its count `f` gives the answer `max(1, 2f - len)`.
- [Army Creation (Codeforces 813E)](https://codeforces.com/problemset/problem/813/E): online ranges; count the positions of `a[l..r]` whose k-th previous occurrence of the same type lies before `l`.

## Related

- [Coordinate Compression](../../../../Problem_Patterns/Coordinate_Compression/): the codes the levels split; read first.
- [Persistent Segment Tree](../Persistent_Segment_Tree/): the same k-th smallest from prefix versions, with updates and old versions.
- [Segment Tree](../Segment_Tree/): the merge sort tree keeps a sorted copy of each of its blocks.
- [Merge Sort](../../../../Algorithms/Sorting/Merge_Sort/): its recursion tree, kept, is the merge sort tree.
- [Fenwick Tree](../Fenwick_Tree/): the offline alternative for counting by value.
- [Mo's Algorithm](../../../../Algorithms/Advanced_Algorithms/Specialized_Techniques/Mos_Algorithm/): offline range queries by reordering them.
- [Randomized Quickselect](../../../../Algorithms/Randomized_Algorithms/Randomized_Quickselect/): the k-th smallest of one array, once, in O(n) expected.
- [Trees](../)
