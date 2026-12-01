# Count-Min Sketch

A Count-Min Sketch estimates how many times each item occurs in a stream, using a fixed table of `depth` rows of `width` counters however many distinct items there are. An update adds to one counter in every row, and a query takes the smallest of the item's counters. The estimate is never below the true count, and with `width = ceil(e / epsilon)` and `depth = ceil(ln(1 / delta))` it is at most `epsilon * N` too high (N is the total of all counts) with probability at least `1 - delta`. Update and query cost O(depth).

The [Bloom Filter](../Bloom_Filter/) answers "was it added?" with bits; this sketch answers "how many times?" with counters. The sibling topic [HyperLogLog](../HyperLogLog/), which counts distinct items, reuses the hash defined here.

## Intuition

Picture `depth` rows of pigeonholes, each row with its own way of assigning items to holes. Every time an item arrives you drop a token into its hole in every row. To ask how often the item came, look at its holes: each holds at least the item's own tokens, plus the tokens of every other item that happened to share that hole. The emptiest of its holes is the closest answer you can give, and it can only be too high.

Invariant: with plain updates every counter is exactly the sum of the true counts of the items that hash to it, so it is at least the true count of each of them. The minimum over the rows keeps that property, so the sketch can only overestimate. Conservative update (below) keeps a weaker invariant that is enough: every counter is at least the true count of each item that hashes to it.

Why the minimum is usually close: in one row the other items' counts spread over `width` columns, so the expected excess is at most `N / width <= epsilon * N / e`, and by Markov's inequality the excess passes `epsilon * N` with probability at most `1 / e`. The rows hash independently, so all `depth` of them pass it with probability at most `e^(-depth) <= delta`.

## Visual

```text
width 8, depth 3, seed 0, after add(cat, 3), add(ant, 2), add(emu, 1), add(yak, 1)    N = 7

column:  0  1  2  3  4  5  6  7
row 0:   0  1  0  3  0  0  0  3      cat -> 7   ant -> 3   emu -> 3   yak -> 1
row 1:   0  1  0  0  0  3  0  3      cat -> 5   ant -> 7   emu -> 7   yak -> 1
row 2:   0  0  0  3  0  0  1  3      cat -> 3   ant -> 7   emu -> 6   yak -> 7

estimate(ant) = min(row 0 [3], row 1 [7], row 2 [7]) = min(3, 3, 3) = 3   true count 2:
                emu shares ant's counter in rows 0 and 1, yak in row 2
estimate(ape) = min(row 0 [7], row 1 [7], row 2 [7]) = min(3, 3, 3) = 3   never added
estimate(fox) = min(row 0 [4], row 1 [4], row 2 [4]) = 0                  never added
```

## Operations

| Operation | Description | Time |
|-----------|-------------|------|
| `CountMinSketch(width, depth, seed)` | an empty table of `depth` rows of `width` counters | O(width * depth) |
| `from_error(epsilon, delta, seed)` | `width = ceil(e / epsilon)`, `depth = ceil(ln(1 / delta))` | O(width * depth) |
| `add(item, count)` | plain update: add `count` to the item's counter in every row | O(depth) |
| `add_conservative(item, count)` | raise each of the item's counters only up to `estimate(item) + count` | O(depth) |
| `estimate(item)` | the smallest of the item's counters | O(depth) |
| `merge(other)` | add the counters of a sketch with the same width, depth and seed | O(width * depth) |

Names are Python's; C++ uses `fromError` and `addConservative`, Go `NewFromError`, `Add`, `AddConservative`, `Estimate` and `Merge`. `add`, `add_conservative` and `estimate` hash the item once per row, in time proportional to its length; `merge` hashes nothing.

### The hash

The three languages hash the same bytes the same way, so they hold the same counters (the C++ and Go tests check 58 cases computed by the Python code).

1. **The bytes of an item.** A string is hashed as its UTF-8 bytes (`"cat"` is `63 61 74`). An integer is hashed as the 8 bytes of its signed 64-bit two's complement, least significant byte first: 42 is `2a 00 00 00 00 00 00 00` and -2 is `fe ff ff ff ff ff ff ff` (`int_key` in Python, `intKey` in C++, `IntKey` in Go). So 1 and `"1"` are different items. Python also takes `bytes` as they are, and raises `OverflowError` for an integer outside -2^63 .. 2^63 - 1.
2. **FNV-1a with a seed.** Start at the 64-bit FNV offset basis XOR the seed: `h = 0xcbf29ce484222325 ^ seed`. For each byte `b`: `h = (h ^ b) * 0x100000001b3 mod 2^64`. A seed of 0 gives standard FNV-1a (`"a"` gives `0xaf63dc4c8601ec8c`).
3. **The mixing step.** `hash64 = mix64(h)`, SplitMix64's finalizer:

   ```text
   z = (z ^ (z >> 30)) * 0xbf58476d1ce4e5b9 mod 2^64
   z = (z ^ (z >> 27)) * 0x94d049bb133111eb mod 2^64
   z =  z ^ (z >> 31)
   ```

4. **One seed per row.** The seed of row `r` is the `r`-th output of SplitMix64 started at the sketch's seed: `state = seed + (r + 1) * 0x9e3779b97f4a7c15 mod 2^64`, row seed = `mix64(state)`. For seed 0 the rows get `0xe220a8397b1dcdaf`, `0x6e789e6aa1b965f4` and `0x06c45d188009454f`.
5. **The column.** In row `r` the item's column is `hash64(bytes, row seed r) mod width`.

For `"cat"` in row 0 of a seed-0 sketch: the start is `0xcbf29ce484222325 ^ 0xe220a8397b1dcdaf = 0x29d234ddff3fee8a`, FNV-1a over `63 61 74` gives `0x627cbef725e5ebfe`, mixing gives `0xb626a97e8b46a9af`, and `mod 8` gives column 7.

FNV-1a alone is not enough. A multiplication modulo 2^64 carries only upwards, so each low bit of `h` depends only on the bits at or below it, and the lowest bit is the parity of the lowest bits of the bytes and of the start. Measured on 40,000 seeded items (the integers 0 to 19,999 and `"item-0"` to `"item-19999"`) with width 8, a power of two, where the column is the low 3 bits: without `mix64` the low bit of the column in row 1 was the opposite of row 0's for every item, and among the pairs of 2,000 of the items, a pair that shared a column in row 0 shared one in row 1 45% of the time instead of 12.5%. With `mix64` the pairs collided in both rows with probability 0.0157, against 1/64 = 0.0156 for independent rows.

**The bits are uniform, high and low.** HyperLogLog reads the top bits of `hash64` and counts the leading zeros of the rest, so the high bits must be as uniform as the low ones. Measured with chi-squared tests over 20 seeds and three kinds of 50,000 distinct inputs (`"item-0"` to `"item-49999"`, the integers 0 to 49,999, and random byte strings), 60 statistics per test:

| Bits tested | Cells | Mean statistic (expected) | Largest of 60 | 99.9% point |
|-------------|-------|---------------------------|---------------|-------------|
| top 8 bits | 256 | 253.9 (255) | 314.8 | 330.5 |
| top 4 bits | 16 | 13.7 (15) | 26.0 | 37.8 |
| leading zeros, 0 to 9 and 10 or more, against `2^-(k+1)` | 11 | 9.3 (10) | 21.3 | 29.8 |
| `mod 272` (the column at width 272) | 272 | 273.2 (271) | 329.3 | 348.7 |
| `mod 8` | 8 | 6.0 (7) | 13.2 | 24.5 |

No statistic passed its 99.9% point. Two rows are independent too: over 51,200 items in a 16-column sketch, the pair (column in row r, column in row s) filled the 256 possible pairs with chi-squared between 237.5 and 297.2 for all six pairs of rows. The unit tests repeat smaller versions of these measurements.

### Plain update and estimate

`add(item, count)` computes the item's column in each row once and adds `count` there; `total` grows by `count`. `estimate(item)` returns the minimum of the item's counters, 0 on an empty sketch. A count of 0 changes nothing. A negative count is refused (`ValueError` in Python): taking counts back breaks the guarantee of the minimum, and a conservative update has no way to take anything back. C++ and Go take the count as an unsigned 64-bit integer, so a negative count cannot be passed.

### Conservative update

`add_conservative(item, count)` first reads the item's counters and their minimum `m`, then sets each counter to `max(counter, m + count)`: a counter already above the new estimate holds counts of other items too and is left alone. The estimate of the item still rises by exactly `count`. Two facts, both tested:

- **It never underestimates.** By induction, every counter stays at least the true count of every item that hashes to it: the item's own counters reach at least `m + count >= true + count`, and nothing decreases.
- **It is never worse than the plain update.** On the same stream, each conservative counter is at most the plain one after every update: `max(C, min C' + count) <= max(P, P + count) = P + count`.

With one row the two updates are the same.

### Merge

`merge(other)` adds the other sketch's counters cell by cell and its total. Both sketches must have the same width, depth and seed, or a column would mean different items in each; otherwise it raises `ValueError` (C++ `std::invalid_argument`, Go `ErrMismatch`). For plain updates the merge equals the sketch of the two streams one after the other, since plain updates only add. Two conservative sketches merge into a valid upper bound (each cell is still at least the combined true count of every item that hashes to it), but not into the conservative sketch of the whole stream, which is usually smaller. A sketch may merge itself, which doubles every counter.

### Errors and limits

| Input | Python | C++ | Go |
|-------|--------|-----|----|
| `width` or `depth` below 1, or more than 2^30 counters | `ValueError` | `std::invalid_argument` | `ErrInvalidSize` |
| `epsilon` or `delta` not strictly between 0 and 1 (NaN included) | `ValueError` | `std::invalid_argument` | `ErrInvalidAccuracy` |
| `epsilon` or `delta` so small that the table needs more than 2^30 counters | `ValueError` | `std::invalid_argument` | `ErrInvalidSize` |
| a negative count | `ValueError` | not expressible (`uint64_t`) | not expressible (`uint64`) |
| merging a different width, depth or seed | `ValueError` | `std::invalid_argument` | `ErrMismatch` |
| the total passing 2^64 - 1 | no limit | `std::overflow_error` | `ErrOverflow` |

The size check compares `e / epsilon` and `ln(1 / delta)` with 2^30 before rounding them, so an infinite value (`epsilon = 5e-324`) is refused like any other. In C++ and Go the counters and the total are unsigned 64-bit integers. An add or a merge that would push the total past 2^64 - 1 is refused before anything is written. That one check covers every counter, because no counter can exceed the total. Python's integers have no limit.

## Step-by-Step Trace

`CountMinSketch(8, 3)` (seed 0), the stream of the Visual, with plain and conservative updates side by side. Columns are listed for rows 0, 1 and 2.

| Step | Columns | Plain: counters after | Conservative: minimum before, then counters after |
|------|---------|-----------------------|---------------------------------------------------|
| `add(cat, 3)` | 7, 5, 3 | 3, 3, 3 | min 0, target 3: 3, 3, 3 |
| `add(ant, 2)` | 3, 7, 7 | 2, 2, 2 | min 0, target 2: 2, 2, 2 |
| `add(emu, 1)` | 3, 7, 6 | 3, 3, 1 | min(2, 2, 0) = 0, target 1: 2, 2, 1 (rows 0 and 1 keep 2) |
| `add(yak, 1)` | 1, 1, 7 | 1, 1, 3 | min(0, 0, 2) = 0, target 1: 1, 1, 2 (row 2 keeps 2) |
| `estimate(ant)` | 3, 7, 7 | min(3, 3, 3) = 3, one too high | min(2, 2, 2) = 2, exact |
| `estimate(ape)` | 7, 7, 7 | min(3, 3, 3) = 3 | min(3, 2, 2) = 2 |
| `estimate(fox)` | 4, 4, 4 | 0 | 0 |

The conservative table ends as rows `0 1 0 2 0 0 0 3`, `0 1 0 0 0 3 0 2` and `0 0 0 3 0 0 1 2`. For this sketch `epsilon = e / 8 = 0.34` and `delta = e^-3 = 0.05`, so the bound promises an error of at most `0.34 * 7 = 2.38` with probability 0.95. `ant` is within it; `ape`, never added, is 3 too high, one of the misses that `delta` allows. A table this small makes them easy to find.

## Complexity

| Quantity | Cost | Why |
|----------|------|-----|
| `add`, `add_conservative`, `estimate` | O(depth) hashes of the item, O(depth * L) for an item of L bytes | one column per row; independent of N and of `width` |
| `merge` | O(width * depth) | one addition per counter, no hashing |
| construction | O(width * depth) | the zeroed table |
| space | `width * depth` counters = O((1 / epsilon) * ln(1 / delta)) | independent of the number of distinct items |

Counted with the Python code: `add`, `add_conservative` and `estimate` encode the item once and call the hash exactly `depth` times at every size tested (8 x 1 to 1000 x 7, after up to 300 items), and `merge` hashes nothing. A 272 x 5 sketch took 9.3, 9.1 and 9.2 microseconds per `add` after 10^3, 10^4 and 10^5 updates; at width 272 an `add` took 2.6, 4.4, 7.9 and 14.8 microseconds for depth 1, 2, 4 and 8. Merging a depth-5 sketch took 0.03, 0.30 and 3.11 ms at width 100, 1000 and 10,000.

**The bound, measured.** 100 trials per row of the table below. Trial `t` builds a sketch with seed `t` from a stream of 10,000 updates over 1,000 possible items, drawn by `random.Random(1000 + t)`: uniformly, or Zipf-like (item `i` with probability proportional to `1 / (i + 1)^1.1`). Every item of the stream is queried, and as many items that were never added. A query fails when its error is above `epsilon * N`.

| epsilon, delta | width x depth | Stream | Queries | Failed, plain | Failed, conservative | Largest error, plain |
|----------------|---------------|--------|---------|---------------|----------------------|----------------------|
| 0.01, 0.01 | 272 x 5 | uniform | 199,990 | 0 | 0 | 0.0069 N |
| 0.01, 0.01 | 272 x 5 | Zipf | 167,464 | 0 | 0 | 0.0090 N |
| 0.05, 0.1 | 55 x 3 | uniform | 199,990 | 0 | 0 | 0.029 N |
| 0.05, 0.1 | 55 x 3 | Zipf | 167,464 | 54 (0.032%) | 33 (0.020%) | 0.096 N |
| 0.1, 0.25 | 28 x 2 | uniform | 199,990 | 0 | 0 | 0.0545 N |
| 0.1, 0.25 | 28 x 2 | Zipf | 167,464 | 624 (0.37%) | 226 (0.13%) | 0.26 N |
| 0.2, 0.5 | 14 x 1 | uniform | 199,990 | 0 | 0 | 0.11 N |
| 0.2, 0.5 | 14 x 1 | Zipf | 167,464 | 11,816 (7.1%) | 11,816 (7.1%) | 0.36 N |

Every failure rate is far below `delta`: Markov's inequality is loose. In one row, at most 6.4% of the counters an item read were more than `epsilon * N` too high, where the proof allows `1 / e = 36.8%`. Zipf-like streams fail more often than uniform ones, because an item that shares a heavy item's counter in every row inherits that item's whole count. Conservative update cut the mean error at 272 x 5 from 0.153 to 0.078 of `epsilon * N` on the uniform streams, and from 0.034 to 0.019 on the Zipf-like ones. The guarantee assumes hash functions drawn at random from a pairwise independent family; this code uses one fixed hash with a seed per row, so the table is the evidence that it behaves like one.

## When to Use

- Frequencies over a stream with too many distinct items to keep a counter each: page hits, words, IP addresses, cache keys (TinyLFU in some caches keeps its use counts in a sketch like this).
- Heavy hitters: with a small heap of the items whose estimate is largest, a sketch finds the frequent items in one pass.
- Counts gathered on several machines: sketches with the same width, depth and seed merge by adding their tables.
- When an overestimate is acceptable but an underestimate is not (a rate limit that must never let a heavy user through).
- Not when you need exact counts, the list of items, or counts that go down (deletions): use a hash map, or a Count Sketch, whose median estimate handles negative updates.
- Not for small counts in a big stream: the error is relative to N, so an item seen 5 times in 10^6 updates gets an error bound of `epsilon * 10^6`.

## Count-Min Sketch vs. Alternatives

| Structure | Memory | Answers | Error |
|-----------|--------|---------|-------|
| Hash map of counters | one entry per distinct item | exact counts, and the items | none |
| Count-Min Sketch (plain) | `width * depth` counters | the count of any item | never low; at most `epsilon * N` high with probability `1 - delta` |
| Count-Min, conservative update | the same | the same | never low, and never higher than the plain update; no merge of the exact result, no deletion |
| Count Sketch | O((1 / epsilon^2) * ln(1 / delta)) counters | the count, as the median of signed counters | both directions, at most `epsilon * sqrt(sum of squared counts)` with probability `1 - delta`; allows deletions |
| Misra-Gries (k counters) | k items and counters | the frequent items | never high; at most `N / (k + 1)` low |
| Counting Bloom filter | a small counter per bit of a Bloom filter | membership, with deletion | false positives |

## Common Pitfalls

- **Reading the estimate as exact.** It is an upper bound; the true count can be anything from 0 up to it.
- **A hash without a mixing step.** With FNV-1a alone and a power-of-two width, the rows are tied together through the low bits: two items sharing a column in row 0 shared one in row 1 45% of the time instead of 12.5%.
- **Merging sketches with different seeds or sizes.** The same column then holds different items in each, and the sum means nothing. The code refuses it.
- **Merging conservative sketches and expecting the conservative sketch of the whole stream.** The merge is an upper bound, usually larger.
- **Negative counts.** The minimum is no longer an upper bound once counts can be taken back.
- **Expecting good relative error for rare items.** The bound is `epsilon * N`, the same for every item.
- **Fixed-width counters.** A 64-bit total can wrap after 2^64 counts; C++ and Go report it instead.
- **Encoding items differently in two languages.** Hashing 42 as the text `"42"` in one and as 8 bytes in another gives two different tables.

## Implementations

| Language | Folder | Main file | Notes |
|----------|--------|-----------|-------|
| Python | [`Python/`](Python/) | `count_min_sketch.py` | items are `str`, `bytes` or `int`; counters without limit; `encode_item` and `hash64` sit at module level so the tests can count the hashing |
| C++ | [`C++/`](C++/) | `count_min_sketch.cpp` | items are `std::string` bytes, integers through `intKey`; one flat `std::vector<uint64_t>`; `std::overflow_error` for the total |
| Go | [`Go/`](Go/) | `main.go` | items are `string` bytes, integers through `IntKey`; one `[]uint64`; errors wrap `ErrInvalidSize`, `ErrInvalidAccuracy`, `ErrMismatch` and `ErrOverflow` |

The three give the same columns, counters and estimates on the same input: the C++ and Go tests pin 15 hash values, 4 lists of row seeds, 16 sizes (2 of them errors), the tables, totals and estimates of 18 sketches after scripted plain and conservative updates, and 5 merges, all computed by the Python code. Python's `math.log` and Go's `math.Log` agreed on the depth for every delta compared, the exact powers `e^-k` included. `delta` (the property) is `e^(-depth)` through each language's `exp`, and Go's `math.Exp` differs from Python's in the last bit for some depths, so compare it with a tolerance.

## Practice Problems

No judge accepts an approximate count, so these practise the exact counting a sketch replaces and the small-memory summaries it is compared with.

- [Majority Element (LeetCode 169)](https://leetcode.com/problems/majority-element/): one counter and one candidate find the item above n/2 in one pass, a summary that never overestimates.
- [Frequency Tracker (LeetCode 2671)](https://leetcode.com/problems/frequency-tracker/): the exact counting a sketch approximates: add and delete occurrences, and keep a count of counts to answer whether any number occurs exactly f times.
- [Top K Frequent Elements (LeetCode 347)](https://leetcode.com/problems/top-k-frequent-elements/): the heavy hitters question, answered with a table of counts and a heap of size k.
- [Majority Element II (LeetCode 229)](https://leetcode.com/problems/majority-element-ii/): two counters (Misra-Gries with k = 2) keep every item above n/3 in O(1) memory.

## Related

- [Bloom Filter](../Bloom_Filter/): bits and k hashes for membership; read first.
- [HyperLogLog](../HyperLogLog/): counts distinct items instead of occurrences, with the same hash.
- [Hash Table](../Hash_Table/): the exact counter table that the sketch approximates.
- [Hash Set](../Hash_Set/): exact membership.
- [Reservoir Sampling](../../../Algorithms/Randomized_Algorithms/Reservoir_Sampling/): another one-pass summary of a stream.
- [LFU Cache](../../Advanced_Structures/LFU_Cache/): counts uses per key; TinyLFU keeps those counts in a sketch.
- [Hashing overview](../README.md)
