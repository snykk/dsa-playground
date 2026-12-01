# Persistent Segment Tree

A persistent segment tree keeps every version of an array. A point update does not change a node: it copies the `h + 1` nodes on the path from the root to the changed leaf (`h = log2(size)`) and links each copy to the old child that is off the path. The new version shares every other node with the version it came from, and every earlier root still answers queries about its own array. This repository implements range sums on any version, point assignment and point add, and the classic use: the k-th smallest value of any range `a[l..r]`, from one version per prefix over the compressed values.

The [Segment Tree](../Segment_Tree/) is the structure this one copies paths of; read it first. [Coordinate Compression](../../../../Problem_Patterns/Coordinate_Compression/) turns values into the ranks the k-th smallest counts.

## Intuition

Keeping old versions by copying the array costs O(n) per update. But a point update to a segment tree only changes the nodes whose block contains the index: one node per level, `h + 1` in all. Every other node of the new tree is equal to the node of the old tree. So the update makes new copies of just those `h + 1` nodes, and each copy points to its new child on the path and to the old child off it. The old root still reaches only old nodes, which nobody wrote, so the old version is intact. This is **path copying**, and it works for any tree whose nodes are reached only through their parent.

A version is just a root. Versions form a tree of their own: `update(version, ...)` can start from any version, not only the newest, so "copy version 3 and change it" costs O(log n) too.

Nodes cannot live at fixed positions `2i` and `2i + 1` any more, because one block now has several copies. Each node stores its children explicitly, in three parallel lists:

- `left[i]`, `right[i]`: the children of node `i`;
- `total[i]`: the sum of the positions under node `i`;
- `roots[v]`: the root of version `v`.

**Node 0 is the shared empty node**: `left[0] = right[0] = 0` and `total[0] = 0`. Its children are itself, so node 0 is an all-zero block of every length, and any block that holds only zeros points to it instead of getting a node. Nodes are numbered in the order they are made, children before their parent. The three languages use this same layout, so the tests compare node numbers, not only answers.

**The k-th smallest of a range.** Sort the distinct values and count ranks: version `i` of a tree over the ranks counts how many of `a[0..i-1]` have each rank. Version 0 is empty (root 0) and version `i + 1` is version `i` with one more at the rank of `a[i]`. Subtracting version `l` from version `r + 1` block by block counts exactly `a[l..r]`, so the k-th smallest is found by walking the two versions down together: if the left halves differ by `c >= k`, the answer is in the left half; otherwise skip those `c` values and go right with `k - c`.

## Visual

`PersistentSegmentTree([1, 3, 5, 7])`, then `update(0, 2, 10)` and `update(0, 0, 4)`, both made from version 0. `#n: s` is node `n` with total `s`; a node in brackets belongs to an earlier version and is shared, not copied.

```text
version 0, root #7           version 1 = update(0, 2, 10), root #10     version 2 = update(0, 0, 4), root #13

        #7: 16                          #10: 21                                 #13: 19
       /      \                        /       \                               /       \
   #3: 4      #6: 12             (#3: 4)       #9: 17                      #12: 7      (#6: 12)
   /   \      /    \                           /     \                     /    \
#1: 1 #2: 3 #4: 5  #5: 7                   #8: 10   (#5: 7)            #11: 4  (#2: 3)
```

The three lists after the two updates. Node 0 is the shared empty node; the leaves point to it.

```text
node   0  1  2  3  4  5   6   7   8   9  10  11  12  13
left   0  0  0  1  0  0   4   3   0   8   3   0  11  12
right  0  0  0  2  0  0   5   6   0   5   9   0   2   6
total  0  1  3  4  5  7  12  16  10  17  21   4   7  19
roots  [7, 10, 13]
```

The build made 7 nodes and each update 3, one per level, so there are `1 + 7 + 2 * 3 = 14`. Version 1 reaches nodes 1, 2, 3, 5, 8, 9 and 10: it shares 1, 2, 3 and 5 with version 0. Versions 1 and 2 share nodes 2 and 5, and node 0 under every leaf.

## How It Works

The tree covers the positions `0..size-1`, where `size` is the smallest power of two that is at least `n` (1 for an empty array), so every leaf is at depth `h = log2(size)`. Indices are 0-based and every range is inclusive.

| Operation | What it does | Time |
| --------- | ------------ | ---- |
| `PersistentSegmentTree(values)` | version 0; one node per block that holds a nonzero value | O(n) |
| `update(version, index, value)` | a new version with `values[index] = value`; returns its number | O(log n), `h + 1` nodes |
| `add(version, index, delta)` | a new version with `values[index] += delta`; returns its number | O(log n), `h + 1` nodes |
| `query(version, left, right)` | the sum of positions `left..right` of that version | O(log n) |
| `get(version, index)` | one value of that version | O(log n) |
| `to_list(version)` | the whole array of that version | O(n) |
| `RangeKthSmallest(arr)` | one version per prefix over the ranks of the distinct values | O(n log n), `n(h + 1)` nodes |
| `kth_smallest(left, right, k)` | the k-th smallest of `a[left..right]`, `k = 1` the minimum, duplicates counted | O(log n) |

### Build (`_build`)

Recursively, children first: a leaf with a nonzero value gets a node; a leaf with 0, and any block in the padding past `n`, is node 0. An inner block whose two children are both node 0 is all zeros, so it is node 0 too; otherwise it gets a node with `total = total[left] + total[right]`. The build therefore makes one node per block that holds a nonzero value: `n + ceil(n/2) + ceil(n/4) + ... + 1` when no value is 0, which is `2n - 1` when `n` is a power of two, and none at all for an array of zeros.

### Update: path copying (`_copy_path`)

`update(version, index, value)` checks the version and the index, then descends from `roots[version]` towards the leaf of `index`:

1. At the leaf, make a new node `(0, 0, value)`.
2. On the way back up, for each node on the path, make a new node whose child on the path is the copy just made and whose other child is the old node's other child, unchanged, with `total = total[left] + total[right]`.
3. Append the new root to `roots` and return its number, `len(roots) - 1`.

Nothing that exists is written, so every earlier version is unchanged. Every update makes exactly `h + 1` nodes, even when `value` is the old value or 0: the path is copied without looking at what changes. After a build of `B` nodes and `u` updates the tree has `1 + B + u(h + 1)` nodes. `add` reads the old value with `get` and calls `update` with the sum.

### Query a version (`_range_sum`)

The usual recursive range sum, started at `roots[version]`: a node outside the range, or node 0, adds 0; a node whose block lies inside the range adds its `total`; any other node asks both children. It makes at most `4h - 1` calls (1 when `h = 0`): the root, its two children, then at most four nodes on each lower level, because at most two nodes per level are partly covered and only those ask their children, so `1 + 2 + 4(h - 1)`. `get` walks the `h` steps from the root to the leaf and reads its `total`.

### The k-th smallest in a range (`RangeKthSmallest`, `_kth_rank`)

1. `values = sorted(set(arr))`; the rank of `x` is its position in `values` (found by binary search).
2. Start from `PersistentSegmentTree([0] * len(values))`: no node is made, and version 0 is root 0, the empty multiset.
3. For `i = 0..n-1`: `add(i, rank(a[i]), 1)` makes version `i + 1`. Building makes `n(h + 1)` nodes, with `h = log2(size)` and `size` the smallest power of two at least the number of distinct values.
4. `kth_smallest(left, right, k)` walks `newer = roots[right + 1]` and `older = roots[left]` down together. At each level, `count = total[left[newer]] - total[left[older]]` is the number of values of `a[left..right]` in the left half of the ranks. If `k <= count`, both go left; otherwise `k -= count` and both go right. At the leaf, the rank is the answer's position in `values`.

The walk reads two totals per level, `2h` in all, and makes no node. When the two versions reach the same node, the block holds no value of `a[left..right]` and the difference is 0.

### Errors

| Input | Python | C++ | Go |
|-------|--------|-----|----|
| a version outside `0..versions-1` | `IndexError` | `std::out_of_range` | an error wrapping `ErrVersion` |
| an index outside `0..n-1`, or `left > right` | `IndexError` | `std::out_of_range` | an error wrapping `ErrIndex` |
| `k` outside `1..right-left+1` | `ValueError` | `std::invalid_argument` | an error wrapping `ErrRank` |
| a node total or a query sum outside 64 bits | (no limit) | `std::overflow_error` | an error wrapping `ErrOverflow` |

Negative versions and indices are errors, not counted from the end. An error is raised before any node is made, except an overflow in the middle of an update in C++ and Go, which drops the nodes that update made: a failed call leaves the tree as it was.

### The 64-bit limits

Python integers never overflow. C++ (`long long`) and Go (`int64`) check every addition: a block total in the build or an update, the sum a query adds up, and `old + delta` in `add`. Every block total can fit while a range sum does not: in `[-2^62, 2^62, 2^62, -2^62]` every block sums to 0 or `+-2^62`, but positions 1..2 add up to `2^63`, and `query` reports it. `[LLONG_MAX, LLONG_MIN]` builds fine, because its total is -1. The counts of `RangeKthSmallest` are at most `n` and never overflow, and the values themselves can be any 64-bit integers.

## Step-by-Step Trace

`update(0, 2, 10)` on the tree of `[1, 3, 5, 7]` (the Visual above). The recursion goes down to the leaf and makes the copies on the way back up:

| Old node | Block | Path goes | New node | left, right | total |
|----------|-------|-----------|----------|-------------|-------|
| 4 | 2..2 | (the leaf) | 8 | 0, 0 | 10 |
| 6 | 2..3 | left | 9 | 8, 5 (old right kept) | 10 + 7 = 17 |
| 7 | 0..3 | right | 10 | 3 (old left kept), 9 | 4 + 17 = 21 |

`roots` becomes `[7, 10]`. Version 0 still sums to 16, version 1 to 21.

`RangeKthSmallest([3, 1, 4, 1, 5, 9, 2, 6])`: `values = [1, 2, 3, 4, 5, 6, 9]`, 7 ranks, so `size = 8`, `h = 3` and every prefix adds 4 nodes: `1 + 8 * 4 = 33` nodes, roots `[0, 4, 8, ..., 32]`. `kth_smallest(2, 6, 3)` asks for the 3rd smallest of `a[2..6] = [4, 1, 5, 9, 2]`, which sorted is `[1, 2, 4, 5, 9]`. It walks version 7 (`a[0..6]`) and version 2 (`a[0..1]`):

| Ranks | Left half | Count in version 7 - version 2 | k | Goes |
|-------|-----------|--------------------------------|---|------|
| 0..7 | 0..3 (values 1 to 4) | 5 - 2 = 3 | 3 <= 3 | left |
| 0..3 | 0..1 (values 1, 2) | 3 - 1 = 2 | 3 > 2 | right, k = 1 |
| 2..3 | 2 (value 3) | 1 - 1 = 0 | 1 > 0 | right, k = 1 |
| 3 | | | | rank 3: the answer is `values[3] = 4` |

On the last level both versions hold the same node for rank 2 (the 3 at `a[0]`, outside the range), so the difference is 0.

## Complexity

| Operation | Time | Nodes made | Why |
|-----------|------|------------|-----|
| build | O(n) | at most `n + ceil(n/2) + ... + 1`, which is at most `2n + h - 1` | one node per block with a nonzero value |
| `update`, `add` | O(log n) | exactly `h + 1` | one copy per level of the path |
| `query` | O(log n) | 0 | at most `4h - 1` calls |
| `get` | O(log n) | 0 | `h` steps down; a plain segment tree reads a leaf in O(1) |
| `to_list` | O(n) | 0 | every leaf below `n` |
| `RangeKthSmallest(arr)` | O(n log n) | `n(h + 1)` | a sort, then `n` adds |
| `kth_smallest` | O(log n) | 0 | `2h` totals read |
| space | | `1 + B + u(h + 1)` | `B` build nodes, `u` updates |

Counted with the Python code: every update and add made exactly `h + 1` nodes and every build `B` nodes, for sizes up to 100; over every range of arrays of 1 to 33 values a query made at most `4h - 1` calls, exactly that many for some range when `n` is a power of two (checked up to 256), and 500 random ranges of `n = 1000` made no more; every k-th walk read exactly `2h` totals. In Python, `RangeKthSmallest` on `10^5` random values took 1.6 s and made 1,800,001 nodes (`1 + 10^5 * 18`), and a query took about 9 microseconds. A C++ node is two `int` and a `long long`, 16 bytes, so those nodes take about 29 MB.

## When to Use

- **Every version must stay queryable**: undo, branches ("copy version 3 and change it"), or queries about the array as it was at time `t`, each version costing O(log n) instead of O(n).
- **Online range order statistics**: the k-th smallest, the number or the sum of the values at most `x` in `a[l..r]`, when the queries arrive one at a time (an answer feeds the next query) and an offline method cannot sort them.
- **Anything a prefix difference answers on values**: version `r + 1` minus version `l` describes `a[l..r]` as a multiset, so any walk that a count or a sum per value range can steer works.
- Not when only the newest version is ever queried (a [Segment Tree](../Segment_Tree/) uses less memory and reads a leaf in O(1)), not for range updates on old versions without more work (lazy tags must be copied too), and not when memory is tight: `n(h + 1)` nodes is 18 times `n` for `10^5` distinct values. The [Wavelet Tree](../Wavelet_Tree/) answers the same range k-th smallest on a static array from `ceil(log2 sigma)` levels of bits and prefix counts, in less memory.

## Persistent Segment Tree vs. Alternatives

| Approach | Update | Query | Old versions | Notes |
|----------|--------|-------|--------------|-------|
| Copy the array per version | O(n) | O(n) sum, O(1) read | yes | O(n) memory per version |
| Persistent segment tree (here) | O(log n), `h + 1` nodes | O(log n) | yes, every one | about `n log n` nodes for the k-th build |
| Plain segment tree | O(log n) | O(log n) | no | the newest version only |
| Offline: sort queries, sweep with a Fenwick tree | O(log n) | O(log n) | answered in a chosen order | needs every query in advance |
| Merge sort tree | static | O(log^2 n) count, O(log^3 n) k-th with binary search | static array | O(n log n) values stored |
| [Wavelet Tree](../Wavelet_Tree/) | static | O(log sigma) k-th and count | static array | bits and prefix counts per level; sigma = number of distinct values |
| Quickselect on a copy of the range | static | O(r - l + 1) expected | | one query only |

## Common Pitfalls

- **Writing to a node in place.** An update that changes `total` of an existing node changes every version that shares it. Copy, never write.
- **Indexing children as `2i` and `2i + 1`.** Several copies of one block coexist, so children must be stored explicitly.
- **Forgetting node 0.** Without a shared empty node, the k-th build must first build a full tree of zeros (`2 * size - 1` nodes) for version 0. Node 0 also makes `left[0]` safe to read from any version.
- **Sizing the node lists too small.** A preallocated pool needs `1 + B + u(h + 1)` nodes: for the k-th smallest that is `1 + n(h + 1)`, about `n log2(n)`, not `4n`.
- **Off by one between versions and prefixes.** Version `i` holds `a[0..i-1]`, so `a[l..r]` is version `r + 1` minus version `l`, not `r` minus `l - 1`.
- **Comparing values instead of ranks.** The tree is over ranks `0..m-1`; compress first and map the answer back with `values[rank]`.
- **Overflow in C++ and Go.** Block totals can fit while a range sum does not; check the additions a query makes too.

## Implementations

| Language | Folder | Main file | Notes |
|----------|--------|-----------|-------|
| Python | [Python/](Python/) | `persistent_segment_tree.py` | `PersistentSegmentTree` (`update`, `add`, `query`, `get`, `to_list`, the lists `left`, `right`, `total`, `roots`), `RangeKthSmallest` (`kth_smallest`, `values`, `tree`); the helpers `_new_node`, `_build`, `_copy_path`, `_range_sum`, `_kth_rank` sit at module level so the tests can count the work |
| C++ | [C++/](C++/) | `persistent_segment_tree.cpp` | classes `PersistentSegmentTree` (`update`, `add`, `query`, `get`, `toVector`, `left()`, `right()`, `total()`, `roots()`) and `RangeKthSmallest` (`kthSmallest`); `long long` values; `std::out_of_range`, `std::invalid_argument`, `std::overflow_error` |
| Go | [Go/](Go/) | `main.go` | `NewPersistentSegmentTree` with `Update`, `Add`, `Query`, `Get`, `Values` and the slices `Left`, `Right`, `Total`, `Roots`; `NewRangeKthSmallest` with `KthSmallest`; `int64` values; errors wrapping `ErrVersion`, `ErrIndex`, `ErrRank` or `ErrOverflow` |

The three make the same nodes in the same order. The C++ and Go tests pin, all computed by the Python code, the node lists and roots of 5 scripts (the example above; zeros and padding with a branch from version 0; one element; an empty array; mixed signs with an add), the results and node counts of 12 random scripts, and 23 k-th queries on 7 arrays with their node counts.

## Practice Problems

- [Range Queries and Copies (CSES 1737)](https://cses.fi/problemset/task/1737): set a value, sum a range or copy an array; a copy is one more root, a set is one path copy.
- [K-th Number (SPOJ MKTHNUM)](https://www.spoj.com/problems/MKTHNUM/): the k-th smallest of `a[i..j]`, exactly `RangeKthSmallest`.
- [Online Majority Element In Subarray (LeetCode 1157)](https://leetcode.com/problems/online-majority-element-in-subarray/): walk versions `right + 1` and `left` towards the child whose count reaches the threshold.
- [Smaller Sum (AtCoder ABC339 G)](https://atcoder.jp/contests/abc339/tasks/abc339_g): the sum of the values at most `X` in `a[L..R]`, online; prefix versions over the ranks that keep sums as well as counts.
- [Destiny (Codeforces 840D)](https://codeforces.com/problemset/problem/840/D): the smallest value that occurs more than `(r - l + 1) / k` times; the two-version walk descends into every child that still has enough.

## Related

- [Segment Tree](../Segment_Tree/): the tree whose paths are copied here; read first.
- [Segment Tree (Lazy Propagation)](../Segment_Tree_Lazy_Propagation/): range updates; a persistent version must copy the tags too.
- [Fenwick Tree](../Fenwick_Tree/): the offline alternative, sweeping sorted queries.
- [Coordinate Compression](../../../../Problem_Patterns/Coordinate_Compression/): the ranks the k-th smallest counts.
- [Randomized Quickselect](../../../../Algorithms/Randomized_Algorithms/Randomized_Quickselect/): the k-th smallest of one array, once, in O(n) expected.
- [Mo's Algorithm](../../../../Algorithms/Advanced_Algorithms/Specialized_Techniques/Mos_Algorithm/): offline range queries by reordering them.
- [Wavelet Tree](../Wavelet_Tree/): the same k-th smallest and value-range counts on a static array, from bits and prefix counts.
- [Rope](../../../Linear/String/Rope/): another structure that shares nodes between versions.
- [Trees](../)
