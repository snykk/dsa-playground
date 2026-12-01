# Wavelet Tree -- Python Implementation

The k-th smallest, the rank of a value and the count of a value range in any `values[left..right]` of a static array, each in O(log sigma), from `ceil(log2 sigma)` levels of bits with prefix counts. See the [topic README](../README.md) for the layout, the traces and the comparison with the other languages.

## Files

| File | Contents |
|------|----------|
| `wavelet_tree.py` | `WaveletTree`, the module-level helpers `_levels_for`, `_partition`, `_build_levels`, `_to_child`, `_access_code`, `_count_code`, `_count_less` and `_kth_code`, and a demo `main()` |
| `wavelet_tree_test.py` | 21 `unittest` tests: the README example level by level and its k-th walk step by step; `ceil(log2 sigma)` levels for `sigma = 1..299`; every level a stable partition, checked against a stable sort by the top bits on 200 arrays; one `_partition` per level; every query of small arrays, and 60 queries of each kind on 80 random arrays, against a brute force; the k-th smallest equal to the Persistent Segment Tree's `RangeKthSmallest` on 60 arrays; the counts read per level, the same for 64 and 16384 values; a merge sort tree written in the test that gives the same counts, with at most two blocks per level; the edge cases and the errors |

## API

| Call | Result | Time |
|------|--------|------|
| `WaveletTree(values)` | the alphabet and the levels | O(n log n) |
| `access(index)` | `values[index]` | O(log sigma) |
| `to_list()` | the whole array, read back from the bits | O(n log sigma) |
| `rank(value, end)` | how often `value` occurs in `values[0..end-1]`, `0 <= end <= n` | O(log sigma) |
| `count_equal(left, right, value)` | how often `value` occurs in `values[left..right]` | O(log sigma) |
| `count_range(left, right, lo, hi)` | how many of `values[left..right]` lie in `lo..hi`; 0 when `lo > hi` | O(log sigma) |
| `kth_smallest(left, right, k)` | the k-th smallest of `values[left..right]`, `k = 1` the minimum, duplicates counted | O(log sigma) |
| `n`, `alphabet`, `sigma`, `height`, `bits`, `zeros` | attributes; read them, do not write them | |

An index outside `0..n-1`, `left > right` and an `end` outside `0..n` raise `IndexError`; `k` outside `1..right-left+1` raises `ValueError`.

```python
tree = WaveletTree([3, 1, 4, 1, 5, 9, 2, 6])
tree.alphabet, tree.height             # ([1, 2, 3, 4, 5, 6, 9], 3)
tree.bits[0], tree.zeros[0]            # ([0, 0, 0, 0, 1, 1, 0, 1], [0, 1, 2, 3, 4, 4, 4, 5, 5])
tree.kth_smallest(2, 6, 3)             # 4: a[2..6] sorted is [1, 2, 4, 5, 9]
tree.rank(1, 4), tree.count_equal(0, 7, 1)   # (2, 2)
tree.count_range(1, 6, 2, 5)           # 3: the values 4, 5 and 2
tree.count_range(0, 7, 5, 2)           # 0: lo > hi is an empty value range
```

## Python-Specific Notes

- Integers never overflow, and the values are only compared, so they can be any integers; the test `test_values_beyond_64_bits` uses `2^70`.
- The helpers are module-level functions, so a test can replace `_partition` or `_to_child` with a recording wrapper. The tests count the reads of `bits` and `zeros` by swapping each level's list for a list that counts `__getitem__`.
- `bits` and `zeros` are plain lists of `int`, one entry per position and level: simple to read, but far from the `n` bits per level of a succinct version.
- In Python a walk is interpreted code, so a merge sort tree whose binary searches run in C (`bisect`) counts faster here, although it does more work; in C++ the wavelet tree is faster (see the topic README).
- `(sigma - 1).bit_length()` is the number of levels; `_levels_for` guards `sigma = 0`, where it would give 1.

## How to Run

```bash
cd "Data_Structures/Non_Linear/Trees/Wavelet_Tree/Python"
python3 -m unittest wavelet_tree_test
python3 wavelet_tree.py
```

## Key Takeaways

- Each level stores one bit per value and a prefix count of the 0 bits; the next level is a stable partition of every node.
- A position lands in the left child after the 0 bits before it in its node, or in the right child after the 1 bits.
- Every query is one or two walks of `ceil(log2 sigma)` levels with 4 counts read per level.
