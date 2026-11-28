"""
Persistent Segment Tree

A segment tree that keeps every version. An update never changes a node: it copies the nodes
on the path from the root to the changed leaf, one per level, and links each copy to the
child of the old node that is off the path. The new root describes the new array, the old root
still describes the old one, and the two versions share every node the update did not copy.

Node layout (the same in Python, C++ and Go, so the node numbers can be compared):

- three parallel lists: left[i] and right[i] are the children of node i, and total[i] is the
  sum of the positions under it;
- node 0 is the shared empty node: left[0] = right[0] = 0 and total[0] = 0. Its children are
  itself, so it stands for a block of zeros of any length, and a block that holds only zeros
  never gets a node of its own;
- roots[v] is the root node of version v. Version 0 is the array the tree was built from, and
  each update appends one version.

The tree covers the positions 0..size-1, where size is the smallest power of two >= n (1 for
an empty array). Every leaf is then at depth h = log2(size), so every update creates exactly
h + 1 nodes, whatever the index and the value, and the nodes are numbered in the order they
are made: children before their parent.

    PersistentSegmentTree(values)       version 0; one node per block holding a nonzero value
    update(version, index, value)       a new version with values[index] = value; its number
    add(version, index, delta)          a new version with values[index] += delta; its number
    query(version, left, right)         the sum of positions left..right of that version
    get(version, index), to_list(version)

RangeKthSmallest is the classic use: one version per prefix over the compressed values.
Version i counts how many of a[0..i-1] have each rank, so version r + 1 minus version l counts
a[l..r], and the k-th smallest of a[l..r] is found by walking both versions at once.

Errors: a version outside 0..versions-1, an index outside 0..n-1 and left > right raise
IndexError; k outside 1..r-l+1 raises ValueError. Python integers never overflow, so values
and sums have no limit here; C++ and Go keep them in 64 bits and report an overflow.
"""

from bisect import bisect_left
from typing import List, Sequence


def _new_node(tree: "PersistentSegmentTree", left: int, right: int, total: int) -> int:
    """Append one node to the three lists and return its number. Every node is made here."""
    tree.left.append(left)
    tree.right.append(right)
    tree.total.append(total)
    return len(tree.total) - 1


def _build(tree: "PersistentSegmentTree", values: Sequence[int], lo: int, hi: int) -> int:
    """The node for positions lo..hi of values, children first; 0 when they are all zero."""
    if lo >= len(values):
        return 0  # padding: zeros, which node 0 already stands for
    if lo == hi:
        return _new_node(tree, 0, 0, values[lo]) if values[lo] != 0 else 0
    mid = (lo + hi) // 2
    left = _build(tree, values, lo, mid)
    right = _build(tree, values, mid + 1, hi)
    if left == 0 and right == 0:
        return 0
    return _new_node(tree, left, right, tree.total[left] + tree.total[right])


def _copy_path(tree: "PersistentSegmentTree", node: int, lo: int, hi: int, index: int, value: int) -> int:
    """Path copying: a copy of node in which position index holds value; one new node per level.

    The copy of each node on the path keeps the old child that is off the path, so the new
    version shares that whole subtree. Nothing that exists is written.
    """
    if lo == hi:
        return _new_node(tree, 0, 0, value)
    mid = (lo + hi) // 2
    if index <= mid:
        child = _copy_path(tree, tree.left[node], lo, mid, index, value)
        kept = tree.right[node]
        return _new_node(tree, child, kept, tree.total[child] + tree.total[kept])
    child = _copy_path(tree, tree.right[node], mid + 1, hi, index, value)
    kept = tree.left[node]
    return _new_node(tree, kept, child, tree.total[kept] + tree.total[child])


def _range_sum(tree: "PersistentSegmentTree", node: int, lo: int, hi: int, left: int, right: int) -> int:
    """The sum of positions left..right under node, which covers lo..hi."""
    if node == 0 or right < lo or hi < left:
        return 0  # node 0 is all zeros; a block outside the range adds nothing
    if left <= lo and hi <= right:
        return tree.total[node]
    mid = (lo + hi) // 2
    return _range_sum(tree, tree.left[node], lo, mid, left, right) + _range_sum(
        tree, tree.right[node], mid + 1, hi, left, right
    )


def _collect(tree: "PersistentSegmentTree", node: int, lo: int, hi: int, out: List[int]) -> None:
    """Append the values of positions lo..hi (only those below n) under node to out."""
    if lo >= tree.n:
        return
    if lo == hi:
        out.append(tree.total[node])
        return
    mid = (lo + hi) // 2
    _collect(tree, tree.left[node], lo, mid, out)
    _collect(tree, tree.right[node], mid + 1, hi, out)


def _kth_rank(tree: "PersistentSegmentTree", newer: int, older: int, k: int) -> int:
    """Walk two versions at once: the position where the k-th unit of newer minus older lies.

    At each level the left child of newer minus the left child of older counts the units in
    the left half. If k fits there, go left; otherwise skip them (k -= count) and go right.
    Needs 1 <= k <= total[newer] - total[older].
    """
    lo, hi = 0, tree.size - 1
    while lo < hi:
        mid = (lo + hi) // 2
        count = tree.total[tree.left[newer]] - tree.total[tree.left[older]]
        if k <= count:
            newer, older, hi = tree.left[newer], tree.left[older], mid
        else:
            k -= count
            newer, older, lo = tree.right[newer], tree.right[older], mid + 1
    return lo


class PersistentSegmentTree:
    """Range sums over positions 0..n-1 with every version kept; see the module docstring.

    Attributes (read them, do not write them): n, size (the smallest power of two >= n, 1 for
    n = 0), height (log2(size)), the node lists left, right and total, and roots.
    """

    def __init__(self, values: Sequence[int]):
        """Version 0 holds values. O(n): one node per block that holds a nonzero value."""
        self.n = len(values)
        self.size = 1
        while self.size < self.n:
            self.size *= 2
        self.height = self.size.bit_length() - 1
        self.left: List[int] = [0]  # node 0: the shared empty node
        self.right: List[int] = [0]
        self.total: List[int] = [0]
        self.roots: List[int] = [_build(self, list(values), 0, self.size - 1)]

    @property
    def version_count(self) -> int:
        return len(self.roots)

    @property
    def node_count(self) -> int:
        """Node 0 included: 1 + (build nodes) + (height + 1) per update."""
        return len(self.total)

    def _check_version(self, version: int) -> None:
        if not 0 <= version < len(self.roots):
            raise IndexError("version %d does not exist (versions 0..%d)" % (version, len(self.roots) - 1))

    def _check_index(self, index: int) -> None:
        if not 0 <= index < self.n:
            raise IndexError("index %d out of range for size %d" % (index, self.n))

    def update(self, version: int, index: int, value: int) -> int:
        """A new version: version with values[index] = value. Returns its number. O(log n).

        It creates exactly height + 1 nodes, even when value is the old value or 0.
        """
        self._check_version(version)
        self._check_index(index)
        self.roots.append(_copy_path(self, self.roots[version], 0, self.size - 1, index, value))
        return len(self.roots) - 1

    def add(self, version: int, index: int, delta: int) -> int:
        """A new version: version with values[index] += delta. Returns its number. O(log n)."""
        return self.update(version, index, self.get(version, index) + delta)

    def query(self, version: int, left: int, right: int) -> int:
        """The sum of positions left..right (inclusive) of version. O(log n)."""
        self._check_version(version)
        self._check_index(left)
        self._check_index(right)
        if left > right:
            raise IndexError("left %d is greater than right %d" % (left, right))
        return _range_sum(self, self.roots[version], 0, self.size - 1, left, right)

    def get(self, version: int, index: int) -> int:
        """values[index] of version: one walk from the root to the leaf. O(log n)."""
        self._check_version(version)
        self._check_index(index)
        node, lo, hi = self.roots[version], 0, self.size - 1
        while lo < hi:
            mid = (lo + hi) // 2
            if index <= mid:
                node, hi = self.left[node], mid
            else:
                node, lo = self.right[node], mid + 1
        return self.total[node]

    def to_list(self, version: int) -> List[int]:
        """The whole array of version. O(n)."""
        self._check_version(version)
        out: List[int] = []
        _collect(self, self.roots[version], 0, self.size - 1, out)
        return out


class RangeKthSmallest:
    """The k-th smallest value of any a[left..right], online, in O(log n) per query.

    The distinct values are sorted (coordinate compression) and a persistent tree counts ranks:
    version 0 is empty (root 0, no node made) and version i + 1 is version i with one more at
    the rank of a[i]. Building makes n * (height + 1) nodes, height = log2(size) where size is
    the smallest power of two >= the number of distinct values.
    """

    def __init__(self, arr: Sequence[int]):
        self.n = len(arr)
        self.values: List[int] = sorted(set(arr))  # rank r stands for values[r]
        self.tree = PersistentSegmentTree([0] * len(self.values))
        for i, x in enumerate(arr):
            self.tree.add(i, bisect_left(self.values, x), 1)  # version i + 1

    def kth_smallest(self, left: int, right: int, k: int) -> int:
        """The k-th smallest (k = 1 is the minimum) of a[left..right], duplicates counted.

        Raises IndexError unless 0 <= left <= right < n, and ValueError unless
        1 <= k <= right - left + 1.
        """
        for index in (left, right):
            if not 0 <= index < self.n:
                raise IndexError("index %d out of range for size %d" % (index, self.n))
        if left > right:
            raise IndexError("left %d is greater than right %d" % (left, right))
        if not 1 <= k <= right - left + 1:
            raise ValueError("k = %d: a[%d..%d] has %d values" % (k, left, right, right - left + 1))
        rank = _kth_rank(self.tree, self.tree.roots[right + 1], self.tree.roots[left], k)
        return self.values[rank]


def main() -> None:
    tree = PersistentSegmentTree([1, 3, 5, 7])
    print("version 0:", tree.to_list(0), "nodes:", tree.node_count)
    v1 = tree.update(0, 2, 10)
    v2 = tree.update(0, 0, 4)
    print("version 1 = update(0, 2, 10):", tree.to_list(v1))
    print("version 2 = update(0, 0, 4): ", tree.to_list(v2))
    print("sum of 0..3 in versions 0, 1, 2:", [tree.query(v, 0, 3) for v in range(3)])
    print("nodes:", tree.node_count, "= 1 + 7 + 2 * (height + 1) with height", tree.height)
    print("left, right, total:", tree.left, tree.right, tree.total, sep="\n  ")
    print("roots:", tree.roots)

    arr = [3, 1, 4, 1, 5, 9, 2, 6]
    kth = RangeKthSmallest(arr)
    print("\narray:", arr, " compressed values:", kth.values)
    for left, right, k in [(0, 7, 1), (0, 7, 8), (2, 6, 3), (1, 3, 2)]:
        print(
            "kth_smallest(%d, %d, %d) = %d   sorted slice: %s"
            % (left, right, k, kth.kth_smallest(left, right, k), sorted(arr[left : right + 1]))
        )
    print("nodes:", kth.tree.node_count, "= 1 + 8 * (height + 1) with height", kth.tree.height)


if __name__ == "__main__":
    main()
