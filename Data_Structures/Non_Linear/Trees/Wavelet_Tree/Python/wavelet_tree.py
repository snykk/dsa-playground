"""
Wavelet Tree

A static structure over an array that answers order and counting questions about any range
a[left..right] in O(log sigma) time, where sigma is the number of distinct values: the k-th
smallest value, how often a value occurs in a prefix or a range, and how many values fall in
a value range [lo, hi].

The alphabet (the same in Python, C++ and Go):

- coordinate compression: alphabet = sorted(set(values)), and the code of a value is its
  position in that list, 0..sigma-1. Only codes are stored; a query maps its value to a code
  by binary search and its answer back with alphabet[code];
- the tree has height = ceil(log2(sigma)) levels (0 when sigma <= 1), and level d reads bit
  height - 1 - d of the codes: the top bit first.

The levels (stored level by level, so a node is a contiguous run of its level):

- level 0 holds the codes in array order, as one node, the root;
- at every level a 0 bit sends a value to the left child, the smaller half of the node's
  codes, and a 1 bit to the right child, the larger half;
- the next level is a stable partition of each node: its values with bit 0, in their order,
  then its values with bit 1, in their order. So level d is the array stably sorted by the top
  d bits of the codes, and its nodes are the runs of equal top bits, in increasing order;
- each level keeps its bits and zeros[i], the number of 0 bits among its first i positions
  (n + 1 counts). A node [node_lo, node_hi) sends zeros[node_hi] - zeros[node_lo] values left,
  and a position p of it lands at node_lo + (zeros[p] - zeros[node_lo]) in the left child, or
  after the left child's values, at the number of 1 bits before it in the node, in the right.
  Every step down reads a few counts, so a query costs O(1) per level.

    WaveletTree(values)                 the levels; O(n log sigma)
    access(index)                       values[index]
    rank(value, end)                    how often value occurs in values[0..end-1]
    count_equal(left, right, value)     how often value occurs in values[left..right]
    count_range(left, right, lo, hi)    how many of values[left..right] lie in lo..hi
    kth_smallest(left, right, k)        the k-th smallest of values[left..right], k = 1 the minimum

Errors: an index outside 0..n-1 and left > right raise IndexError, as does an end outside
0..n; k outside 1..right-left+1 raises ValueError. A value range with lo > hi is empty and
counts 0, like a value range that holds no value of the array. The values are only compared,
never added, so no value can overflow in C++ or Go either.
"""

from bisect import bisect_left, bisect_right
from typing import List, Sequence


def _levels_for(sigma: int) -> int:
    """ceil(log2(sigma)): the bits a code needs; 0 when sigma <= 1."""
    return (sigma - 1).bit_length() if sigma > 1 else 0


def _partition(codes: List[int], shift: int) -> List[int]:
    """The next level: each node's codes with bit `shift` 0, in their order, then those with 1.

    A node is a run of codes with equal bits above `shift`; the runs stay in their order.
    """
    out: List[int] = []
    start = 0
    while start < len(codes):
        node = codes[start] >> (shift + 1)
        end = start
        while end < len(codes) and codes[end] >> (shift + 1) == node:
            end += 1
        out.extend(c for c in codes[start:end] if not (c >> shift) & 1)
        out.extend(c for c in codes[start:end] if (c >> shift) & 1)
        start = end
    return out


def _build_levels(codes: Sequence[int], height: int):
    """The bits and the prefix counts of zeros of every level, top first."""
    bits: List[List[int]] = []
    zeros: List[List[int]] = []
    current = list(codes)
    for level in range(height):
        shift = height - 1 - level
        row = [(c >> shift) & 1 for c in current]
        prefix = [0] * (len(row) + 1)
        for i, bit in enumerate(row):
            prefix[i + 1] = prefix[i] + (1 - bit)
        bits.append(row)
        zeros.append(prefix)
        current = _partition(current, shift)
    return bits, zeros


def _to_child(node_lo: int, node_mid: int, zeros_node: int, position: int, zeros_position: int, bit: int) -> int:
    """Where a position of the node [node_lo, ...) lands one level down, on the side `bit`.

    zeros_node and zeros_position are the prefix counts at node_lo and at position; node_mid is
    where the right child starts. Bit 0: after the 0 bits before it in the node, from node_lo.
    Bit 1: after the 1 bits before it in the node, from node_mid.
    """
    zeros_before = zeros_position - zeros_node
    if bit == 0:
        return node_lo + zeros_before
    return node_mid + (position - node_lo - zeros_before)


def _access_code(tree: "WaveletTree", index: int) -> int:
    """The code at index: read its bit on every level and follow it down. 3 counts per level."""
    code, node_lo, node_hi, pos = 0, 0, tree.n, index
    for level in range(tree.height):
        z = tree.zeros[level]
        bit = tree.bits[level][pos]
        z_node, z_pos, z_end = z[node_lo], z[pos], z[node_hi]
        node_mid = node_lo + (z_end - z_node)
        pos = _to_child(node_lo, node_mid, z_node, pos, z_pos, bit)
        if bit:
            node_lo = node_mid
            code |= 1 << (tree.height - 1 - level)
        else:
            node_hi = node_mid
    return code


def _count_code(tree: "WaveletTree", left: int, right: int, code: int) -> int:
    """How often code occurs among positions left..right-1 of level 0. 4 counts per level.

    Follow the code's own bits down; the range narrows to the values that share them, and at
    the bottom every value left in it is the code.
    """
    node_lo, node_hi = 0, tree.n
    for level in range(tree.height):
        z = tree.zeros[level]
        bit = (code >> (tree.height - 1 - level)) & 1
        z_node, z_left, z_right, z_end = z[node_lo], z[left], z[right], z[node_hi]
        node_mid = node_lo + (z_end - z_node)
        left = _to_child(node_lo, node_mid, z_node, left, z_left, bit)
        right = _to_child(node_lo, node_mid, z_node, right, z_right, bit)
        if bit:
            node_lo = node_mid
        else:
            node_hi = node_mid
    return right - left


def _count_less(tree: "WaveletTree", left: int, right: int, code: int) -> int:
    """How many codes below `code` lie among positions left..right-1. 4 counts per level.

    Follow the bits of `code`: wherever its bit is 1, the values of the range that go left have a
    smaller prefix, so all of them count. No walk for code 0 (nothing is smaller) or code
    2^height (everything is).
    """
    if code <= 0:
        return 0
    if code >= 1 << tree.height:
        return right - left
    count, node_lo, node_hi = 0, 0, tree.n
    for level in range(tree.height):
        z = tree.zeros[level]
        bit = (code >> (tree.height - 1 - level)) & 1
        z_node, z_left, z_right, z_end = z[node_lo], z[left], z[right], z[node_hi]
        node_mid = node_lo + (z_end - z_node)
        if bit:
            count += z_right - z_left
        left = _to_child(node_lo, node_mid, z_node, left, z_left, bit)
        right = _to_child(node_lo, node_mid, z_node, right, z_right, bit)
        if bit:
            node_lo = node_mid
        else:
            node_hi = node_mid
    return count


def _kth_code(tree: "WaveletTree", left: int, right: int, k: int) -> int:
    """The code of the k-th smallest among positions left..right-1 of level 0. 4 counts per level.

    The 0 bits of the range are its values in the smaller half. If k fits among them, go left;
    otherwise skip them (k -= zeros) and go right, setting this level's bit of the answer.
    Needs 1 <= k <= right - left.
    """
    code, node_lo, node_hi = 0, 0, tree.n
    for level in range(tree.height):
        z = tree.zeros[level]
        z_node, z_left, z_right, z_end = z[node_lo], z[left], z[right], z[node_hi]
        node_mid = node_lo + (z_end - z_node)
        zeros_in_range = z_right - z_left
        bit = 0 if k <= zeros_in_range else 1
        if bit:
            k -= zeros_in_range
            code |= 1 << (tree.height - 1 - level)
        left = _to_child(node_lo, node_mid, z_node, left, z_left, bit)
        right = _to_child(node_lo, node_mid, z_node, right, z_right, bit)
        if bit:
            node_lo = node_mid
        else:
            node_hi = node_mid
    return code


class WaveletTree:
    """Range order statistics and counts over a static array; see the module docstring.

    Attributes (read them, do not write them): n, alphabet (the sorted distinct values),
    sigma = len(alphabet), height = ceil(log2(sigma)) levels, and per level the lists
    bits[level] (n bits) and zeros[level] (n + 1 prefix counts of 0 bits).
    """

    def __init__(self, values: Sequence[int]):
        """The levels of values. O(n log sigma): one stable partition of n codes per level."""
        self.n = len(values)
        self.alphabet: List[int] = sorted(set(values))
        self.sigma = len(self.alphabet)
        self.height = _levels_for(self.sigma)
        codes = [bisect_left(self.alphabet, x) for x in values]
        self.bits, self.zeros = _build_levels(codes, self.height)

    def _check_index(self, index: int) -> None:
        if not 0 <= index < self.n:
            raise IndexError("index %d out of range for size %d" % (index, self.n))

    def _check_range(self, left: int, right: int) -> None:
        self._check_index(left)
        self._check_index(right)
        if left > right:
            raise IndexError("left %d is greater than right %d" % (left, right))

    def access(self, index: int) -> int:
        """values[index], read back from the bits. O(log sigma)."""
        self._check_index(index)
        return self.alphabet[_access_code(self, index)]

    def to_list(self) -> List[int]:
        """The whole array, read back from the bits. O(n log sigma)."""
        return [self.alphabet[_access_code(self, i)] for i in range(self.n)]

    def rank(self, value: int, end: int) -> int:
        """How often value occurs in values[0..end-1]; 0 <= end <= n. O(log sigma)."""
        if not 0 <= end <= self.n:
            raise IndexError("end %d out of range 0..%d" % (end, self.n))
        code = bisect_left(self.alphabet, value)
        if code == self.sigma or self.alphabet[code] != value:
            return 0  # not in the array at all
        return _count_code(self, 0, end, code)

    def count_equal(self, left: int, right: int, value: int) -> int:
        """How often value occurs in values[left..right], inclusive. O(log sigma)."""
        self._check_range(left, right)
        code = bisect_left(self.alphabet, value)
        if code == self.sigma or self.alphabet[code] != value:
            return 0
        return _count_code(self, left, right + 1, code)

    def count_range(self, left: int, right: int, lo: int, hi: int) -> int:
        """How many of values[left..right] satisfy lo <= value <= hi. O(log sigma).

        lo > hi is an empty value range and counts 0.
        """
        self._check_range(left, right)
        code_lo = bisect_left(self.alphabet, lo)  # the first code >= lo
        code_hi = bisect_right(self.alphabet, hi)  # one past the last code <= hi
        if code_lo >= code_hi:
            return 0  # no value of the alphabet lies in lo..hi, which covers lo > hi
        return _count_less(self, left, right + 1, code_hi) - _count_less(self, left, right + 1, code_lo)

    def kth_smallest(self, left: int, right: int, k: int) -> int:
        """The k-th smallest (k = 1 is the minimum) of values[left..right], duplicates counted.

        Raises IndexError unless 0 <= left <= right < n, and ValueError unless
        1 <= k <= right - left + 1. O(log sigma).
        """
        self._check_range(left, right)
        if not 1 <= k <= right - left + 1:
            raise ValueError("k = %d: a[%d..%d] has %d values" % (k, left, right, right - left + 1))
        return self.alphabet[_kth_code(self, left, right + 1, k)]


def main() -> None:
    arr = [3, 1, 4, 1, 5, 9, 2, 6]
    tree = WaveletTree(arr)
    print("array:", arr)
    print("alphabet:", tree.alphabet, " sigma =", tree.sigma, " levels =", tree.height)
    for level in range(tree.height):
        print("level %d bits: %s  zeros: %s" % (level, "".join(map(str, tree.bits[level])), tree.zeros[level]))
    print("to_list():", tree.to_list())
    print("kth_smallest(2, 6, 3) =", tree.kth_smallest(2, 6, 3), "  sorted a[2..6]:", sorted(arr[2:7]))
    print("rank(1, 4) =", tree.rank(1, 4), "  (1 occurs in a[0..3] twice)")
    print("count_equal(0, 7, 1) =", tree.count_equal(0, 7, 1))
    print("count_range(1, 6, 2, 5) =", tree.count_range(1, 6, 2, 5), "  values of a[1..6] in 2..5:", [x for x in arr[1:7] if 2 <= x <= 5])
    print("count_range(0, 7, 7, 8) =", tree.count_range(0, 7, 7, 8), "  (no value lies in 7..8)")
    print("count_range(0, 7, 5, 2) =", tree.count_range(0, 7, 5, 2), "  (lo > hi: an empty value range)")


if __name__ == "__main__":
    main()
