# Count-Min Sketch -- Python Implementation

The sketch with plain and conservative updates, merging and the sizing formulas, and the FNV-1a plus SplitMix64 hash that the C++ and Go versions share. See the [topic README](../README.md) for the idea, the exact hash, a trace and the measured error bound.

## Files

| File | Contents |
|------|----------|
| `count_min_sketch.py` | `fnv1a64`, `mix64`, `hash64`, `row_seeds`, `int_key`, `encode_item`, `sketch_size`, the `CountMinSketch` class, the constants (`MAX_CELLS` and the hash's), and a demo `main()` |
| `count_min_sketch_test.py` | 34 `unittest` tests: the published FNV-1a and SplitMix64 values; the bytes of each kind of item and the item errors; the uniformity of the low bits (the column), of the top 8 and top 4 bits and of the leading zeros, and the independence of two rows, all by chi-squared on seeded inputs; the sizing formulas and their errors; the empty sketch, one item, width 1, duplicates, count 0, invalid counts and counts past 2^64; the worked example of the topic README; no underestimate on seeded uniform and Zipf-like streams, plain and conservative; conservative counters never above the plain ones; the epsilon * N bound measured over seeded trials; merging; and a count of the hashing each operation does |

## API

| Member | Description | Time |
|--------|-------------|------|
| `CountMinSketch(width, depth, seed=0)` | an empty sketch; `ValueError` if `width` or `depth` is below 1, `width * depth > MAX_CELLS` (2^30), or `seed` is outside 0 .. 2^64 - 1; `TypeError` if `width` or `depth` is not an `int` | O(width * depth) |
| `CountMinSketch.from_error(epsilon, delta, seed=0)` | the sketch `sketch_size` gives | O(width * depth) |
| `add(item, count=1)` | plain update: `count` added to the item's counter in every row | O(depth) |
| `add_conservative(item, count=1)` | each of the item's counters raised only up to `estimate(item) + count` | O(depth) |
| `estimate(item)` | the smallest of the item's counters, never below its true count; 0 on an empty sketch | O(depth) |
| `merge(other)` | add `other`'s counters and total; `ValueError` if its width, depth or seed differs, `TypeError` if it is not a sketch | O(width * depth) |
| `columns(item)` | the item's column in each row, `hash64(bytes, row seed) % width` | O(depth) |
| `width`, `depth`, `seed`, `row_seeds`, `table`, `total` | the sizes, the seeds, the counters (one list per row) and N, every count added (merges included) | O(1) |
| `epsilon`, `delta` | `e / width` and `e^(-depth)`: the error stays within `epsilon * total` with probability at least `1 - delta` | O(1) |
| `sketch_size(epsilon, delta)` | `(ceil(e / epsilon), ceil(ln(1 / delta)))`; `ValueError` unless both are strictly between 0 and 1, or for more than `MAX_CELLS` counters | O(1) |
| `hash64(data, seed=0)` | `mix64(fnv1a64(data, seed))`, the hash of every row | O(len(data)) |
| `row_seeds(seed, depth)` | the first `depth` outputs of SplitMix64 started at `seed` | O(depth) |
| `int_key(value)`, `encode_item(item)` | the bytes an item is hashed as; `OverflowError` for an `int` outside the signed 64-bit range, `TypeError` for a type other than `str`, `bytes` or `int` | O(len) |

`add` and `add_conservative` raise `ValueError` for a negative count and `TypeError` for a count that is not an `int`; a count of 0 changes nothing.

```python
sketch = CountMinSketch(8, 3)            # width 8, depth 3, seed 0
for item, count in [("cat", 3), ("ant", 2), ("emu", 1), ("yak", 1)]:
    sketch.add(item, count)
sketch.estimate("ant")                   # 3: the true count is 2
sketch.estimate("ape")                   # 3: never added
sketch.columns("cat")                    # [7, 5, 3]
sketch_size(0.01, 0.01)                  # (272, 5)
```

## Python-Specific Notes

- **Items.** A `str` is hashed as its UTF-8 bytes, `bytes` and `bytearray` as they are, and an `int` as 8 bytes by `int_key`: `int.to_bytes(8, "little", signed=True)`. So `"cat"` and `b"cat"` are one item, `1` and `"1"` are two, and an `int` outside -2^63 .. 2^63 - 1 raises `OverflowError`, because C++ and Go take a signed 64-bit integer. `True` is an `int` to Python, but `encode_item` refuses it with `TypeError`: a flag is almost never meant as the item 1.
- **No overflow.** Python integers grow without limit, so counters and the total can pass 2^64 (the tests add 2^64 - 1 and then 1). The C++ and Go versions refuse the same update with an overflow error.
- **Arithmetic modulo 2^64.** The hash masks with `MASK64 = 2^64 - 1` after each multiplication, which gives the wrap-around the C++ and Go `uint64` arithmetic does by itself.
- **Module-level helpers.** `encode_item` (once per operation) and `hash64` (once per row) are module functions, so the tests patch them with counting wrappers: `add`, `add_conservative` and `estimate` encode once and hash `depth` times at every size tried, and `merge` hashes nothing. A conservative update that hashed the columns twice, once for the minimum and once to write, would fail that test.
- **Plain updates commute.** `add` only adds, so a stream's sketch does not depend on the order of its updates, and the bound test adds each item's whole count at once. A conservative sketch does depend on the order.

## How to Run

```bash
cd "Data_Structures/Hashing/Count_Min_Sketch/Python"
python3 -m unittest count_min_sketch_test
python3 count_min_sketch.py
```

## Key Takeaways

- The estimate is the minimum over the rows, and it is never below the true count.
- Conservative update writes only what the new minimum needs, so it never does worse than the plain update.
- Fix the hash, the seeds and the byte encoding of items, and the three languages hold the same counters.
