# HyperLogLog

A HyperLogLog estimates how many distinct items a stream holds, in m = 2^p small registers, however long the stream is. Each item is hashed to 64 bits: the top p bits pick a register, and the register keeps the longest run of leading zeros it has seen in the other 64 - p bits, plus one. A harmonic mean over the registers turns those runs into a count, with a standard error of about `1.04 / sqrt(m)`: 26% with 16 registers, 1.6% with 4,096, 0.81% with 16,384. An add costs one hash and O(1); the estimate and a merge cost O(m).

The [Count-Min Sketch](../Count_Min_Sketch/) estimates how often each item came; this sketch estimates how many different items came, and hashes them with the same function.

## Intuition

Flip a coin until it lands heads, and remember the longest run of tails that came first. Someone whose longest run is 10 has probably played on the order of 2^10 games: a run of exactly k tails comes with probability 2^-(k+1). A hash works like the coin: its bits look random, so a hash that starts with k zeros comes once in about 2^(k+1) distinct items, and a duplicate gives the same hash and so changes nothing.

One run is a noisy count: a single lucky item can double it. So the top p bits of the hash split the stream into m sub-streams, one per register, each register keeps the best run of its own sub-stream, and the estimate averages the registers with a harmonic mean, which one lucky register cannot pull up much.

Invariant: every register holds the largest rank, over the items routed to it, and only that. So the registers depend only on the set of distinct items, not on their order or how often they repeat: adding an item twice changes nothing, and the register-wise maximum of two sketches is the sketch of the union of their streams.

Why the formula: register j holds `M[j]`, so `2^M[j]` estimates the size of its sub-stream. Their harmonic mean is `m / Z` with `Z = sum(2^-M[j])`, times m sub-streams gives `m^2 / Z`, and a constant `alpha_m` removes the bias of that estimate: 0.673 for m = 16, 0.697 for 32, 0.709 for 64, and `0.7213 / (1 + 1.079 / m)` from m = 128 (Flajolet, Fusy, Gandouet and Meunier, 2007).

## Visual

```text
p = 4 (16 registers), seed 0, after adding  cat dog owl ant emu pig rat cat eel dog

item  hash64               index | rest of the hash        register  rank
cat   0xabc55d317f9d6792   1010  | 1011 1100 0101 ...      10        1    no leading zero
dog   0x82e76f0678a0c26f   1000  | 0010 1110 0111 ...       8        3    two leading zeros
ant   0xf07f835520feae8d   1111  | 0000 0111 1111 ...      15        6    five leading zeros
pig   0x4c233bd2a2f45bf7   0100  | 1100 0010 0011 ...       4        1    register 4 holds 2 already

register:  0  1  2  3  4  5  6  7  8  9 10 11 12 13 14 15
value:     0  0  2  0  2  0  0  0  3  0  1  0  0  0  1  6

Z   = 10 * 2^0 + 2^-2 + 2^-2 + 2^-3 + 2^-1 + 2^-1 + 2^-6 = 11.640625    (10 registers at 0)
raw = 0.673 * 16 * 16 / 11.640625 = 14.80     at most 2.5 * 16 = 40, and V = 10 registers are 0, so
estimate = 16 * ln(16 / 10) = 7.52            the stream has 8 distinct items
```

## Operations

| Operation | Description | Time |
|-----------|-------------|------|
| `HyperLogLog(p, seed)` | an empty sketch of m = 2^p registers, all 0; p from 4 to 16 | O(m) |
| `add(item)` | hash once, raise the item's register to the item's rank if the rank is larger; returns whether it rose | O(1) plus the hash |
| `estimate()` | the raw estimate, or linear counting when it is at most `2.5 * m` and a register is 0 | O(m) |
| `merge(other)` | the register-wise maximum with a sketch of the same p and seed | O(m) |
| `index_and_rank(item)` | the item's register and rank, without adding it | O(1) plus the hash |
| `add_hash(h)` | add by a 64-bit hash computed with `hash64` and the sketch's seed | O(1) |
| `raw_estimate()`, `zero_registers()` | `alpha_m * m^2 / Z` and V, the registers still at 0 | O(m) |
| `standard_error` | `1.04 / sqrt(m)` | O(1) |

Names are Python's; C++ uses `indexAndRank`, `addHash`, `rawEstimate`, `zeroRegisters` and `standardError()`, Go `NewHyperLogLog`, `Add`, `IndexAndRank`, `AddHash`, `Estimate`, `RawEstimate`, `ZeroRegisters`, `Merge` and `StandardError()`.

### The hash

The same function as the [Count-Min Sketch](../Count_Min_Sketch/)'s, copied into each language so that this topic stands on its own; the Python test checks that the two topics give the same 64-bit value for 613 items and 8 seeds.

1. **The bytes of an item.** A string is hashed as its UTF-8 bytes, an integer as the 8 bytes of its signed 64-bit two's complement, least significant byte first (`int_key`, `intKey`, `IntKey`). So 1 and `"1"` are different items. Python also takes `bytes` as they are, and raises `OverflowError` for an integer outside -2^63 .. 2^63 - 1.
2. **FNV-1a with the seed**: `h = 0xcbf29ce484222325 ^ seed`, then for each byte `b`: `h = (h ^ b) * 0x100000001b3 mod 2^64`.
3. **The mixing step**: `hash64 = mix64(h)`, SplitMix64's finalizer (`z = (z ^ (z >> 30)) * 0xbf58476d1ce4e5b9`, `z = (z ^ (z >> 27)) * 0x94d049bb133111eb`, `z ^ (z >> 31)`, all modulo 2^64).

The sketch hashes every item with its own seed (0 by default), so `hash64("cat")` is `0xabc55d317f9d6792`, the value the Count-Min Sketch pins for `"cat"` and seed 0.

The mixing step is not optional here. FNV-1a's top bits come from the carries of its multiplications, and keys that differ only in their last characters share them: with FNV-1a alone and seed 2^40, the 50,000 keys `"item-0"` to `"item-49999"` reached only 557 of the 1,024 registers at p = 10, and the sketch estimated 804 of them (over the 20 seeds 2^40 to 2^40 + 19 the mean error was -98.4%). With `mix64` the same keys reach all 1,024 registers and the mean error was -0.8%.

### Index and rank

`index = h >> (64 - p)`, the top p bits. `rest = h & (2^(64 - p) - 1)`, the other 64 - p bits, and `rank = (64 - p) - bit_length(rest) + 1`: the number of leading zeros of `rest` in its 64 - p bits, plus 1. When `rest` is 0 the rank is `65 - p` (61 at p = 4, 49 at p = 16), the largest value a register can hold, so a register fits in one byte. Over seeded inputs the index is uniform and rank k comes with probability `2^-k` (chi-squared tests in the Python test).

### add(item)

Hash the item once, split the hash, and set `M[index] = rank` if `rank > M[index]`. The return value says whether the register rose. An item the sketch has seen gives the same hash, the same register and the same rank, so it never changes anything; neither does the order of the stream. A new item can leave the sketch unchanged too: `pig` above goes to register 4, which already holds 2 from `emu`.

### estimate()

1. `Z = sum(2^-M[j])`, added from register 0 up. Each term is an exact power of two.
2. `raw = alpha_m * m^2 / Z`, computed as `((alpha_m * m) * m) / Z`.
3. **Small range.** If `raw <= 2.5 * m` and `V > 0` registers are still 0, return linear counting, `m * ln(m / V)`; otherwise return `raw`.

When most registers are 0 the raw estimate is far off: an empty sketch has `Z = m` and `raw = alpha_m * m` (10.8 at p = 4, 2,954 at p = 12). Linear counting reads the empty registers instead: each of n distinct items misses a given register with probability `1 - 1/m`, so about `m * e^(-n / m)` registers stay empty, and solving for n gives `m * ln(m / V)`. Consequences:

- **An empty sketch estimates 0**: `V = m` and `ln(1) = 0`.
- **One item** gives `m * ln(m / (m - 1))`: 1.03 at p = 4, 1.0005 at p = 10.
- **Every register at 65 - p** gives `alpha_m * 2^65`, 2.48 * 10^19 at p = 4, more than 2^64: the registers do not cap the count below the hash's range.
- **Every register above 0** while `raw <= 2.5 * m`: no linear counting is possible, so the raw estimate is returned. It happens at p = 4 for 28 of 400 seeded streams; seed 326 with `"w0"` to `"w41"` fills all 16 registers with a raw estimate of 33.6.

**No large-range correction.** The 2007 paper used a 32-bit hash and corrected estimates above `2^32 / 30`, about 143 million, with `-2^32 * ln(1 - E / 2^32)`: there, distinct items start to share a hash, and the sketch can only count distinct hashes. Among n distinct items the expected fraction lost to shared hashes is about `n / 2^(bits + 1)`:

| n | Lost with a 32-bit hash | Lost with a 64-bit hash |
|---|-------------------------|-------------------------|
| 10^8 | 1.16% | 2.7 * 10^-12 |
| 1.43 * 10^8 (`2^32 / 30`) | 1.65% | 3.9 * 10^-12 |
| 10^9 | 10.8% | 2.7 * 10^-11 |
| 10^12 | 99.6% | 2.7 * 10^-8 |
| 10^15 | all but 4.3 * 10^-6 | 2.7 * 10^-5 |

With 64 bits the loss stays below the smallest standard error this code offers (0.41% at p = 16) until about 1.5 * 10^17 items, and the 64-bit form of the correction changes an estimate of 10^12 by a factor of 2.7 * 10^-8. Measured: 4,000,000 distinct keys gave 4,000,000 distinct 64-bit hashes (4.3 * 10^-7 collisions expected), while their top 32 bits collided for 1,873 keys (1,862 expected).

### The estimate is the same double in Python, C++ and Go

The raw estimate uses only additions, multiplications and divisions, in the order above, on exactly representable values, so the three languages return the same double, and the C++ and Go tests compare it exactly. The sum is an explicit loop: from Python 3.12 the built-in `sum()` of floats compensates rounding errors, which a plain loop in C++ and Go does not.

Linear counting calls each platform's logarithm, which is not always correctly rounded. Compared on every input it can receive (p from 4 to 16 and V from 1 to m: 131,056 values of `m * ln(m / V)`), seven builds never differed by more than one unit in the last place: Python 3.9 and C++ (Apple clang 21) on macOS arm64, Python 3.12 and C++ (GCC 14, glibc 2.41) on Linux x86-64, Go 1.25 on macOS arm64, Go 1.24 on Linux x86-64, and Node 24. Apple's libm and glibc disagreed on 190 values, the C libraries and Go on 9,111 to 9,509. So the C++ and Go tests compare linear counting within one unit in the last place; of the 13 linear-counting values they pin, Go differs from Python on one, `16 * ln(16 / 10)`, the estimate of the trace below. Which branch is taken never depends on the logarithm.

### Merge

`merge(other)` sets `M[j] = max(M[j], other.M[j])` for every register: the result is exactly the sketch of the union of the two streams (tested on seeded streams with overlapping items), whatever the order. Both sketches must have the same p and seed, or a register would mean different items; otherwise it raises `ValueError` (C++ `std::invalid_argument`, Go `ErrMismatch`, which Go also returns for `nil`). Merging an empty sketch, a sketch of a subset or the sketch itself changes nothing.

### Errors and limits

| Input | Python | C++ | Go |
|-------|--------|-----|----|
| p outside 4 .. 16 | `ValueError` (`TypeError` if not an `int`) | `std::invalid_argument` | `ErrInvalidPrecision` |
| `split_hash` with p outside 4 .. 16 | `ValueError` | `std::invalid_argument` | `ErrInvalidPrecision` |
| a seed or a hash outside 0 .. 2^64 - 1 | `ValueError` | not expressible (`uint64_t`) | not expressible (`uint64`) |
| an integer item outside -2^63 .. 2^63 - 1 | `OverflowError` | not expressible (`int64_t`) | not expressible (`int64`) |
| merging a different p or seed | `ValueError` (`TypeError` if not a sketch) | `std::invalid_argument` | `ErrMismatch` |

p stops at 4 because `alpha_m` is defined from m = 16, and at 16 because 65,536 registers already give a standard error of 0.41%. Nothing can overflow: a register holds at most 61, m is at most 2^16, and no count is kept. The hash wraps modulo 2^64 on purpose.

## Step-by-Step Trace

`HyperLogLog(4)` (seed 0), the stream of the Visual. The rest of the hash is shown up to its first 1.

| Step | hash64 | Index bits, rest | Register, rank | Register before, after | V | Raw | Estimate |
|------|--------|------------------|----------------|------------------------|---|-----|----------|
| `add(cat)` | `0xabc55d317f9d6792` | `1010`, `1` | 10, 1 | 0, 1 | 15 | 11.12 | 1.03 |
| `add(dog)` | `0x82e76f0678a0c26f` | `1000`, `001` | 8, 3 | 0, 3 | 14 | 11.78 | 2.14 |
| `add(owl)` | `0xef5f9626b527e615` | `1110`, `1` | 14, 1 | 0, 1 | 13 | 12.20 | 3.32 |
| `add(ant)` | `0xf07f835520feae8d` | `1111`, `000001` | 15, 6 | 0, 6 | 12 | 13.11 | 4.60 |
| `add(emu)` | `0x44077dfe75cb00f2` | `0100`, `01` | 4, 2 | 0, 2 | 11 | 13.90 | 6.00 |
| `add(pig)` | `0x4c233bd2a2f45bf7` | `0100`, `1` | 4, 1 | 2, 2 (1 is not larger) | 11 | 13.90 | 6.00 |
| `add(rat)` | `0xf326023debfd9f2e` | `1111`, `001` | 15, 3 | 6, 6 | 11 | 13.90 | 6.00 |
| `add(cat)` | `0xabc55d317f9d6792` | `1010`, `1` | 10, 1 | 1, 1 (a duplicate) | 11 | 13.90 | 6.00 |
| `add(eel)` | `0x2684a50f60dc90e1` | `0010`, `01` | 2, 2 | 0, 2 | 10 | 14.80 | 7.52 |
| `add(dog)` | `0x82e76f0678a0c26f` | `1000`, `001` | 8, 3 | 3, 3 (a duplicate) | 10 | 14.80 | 7.52 |

Every estimate here is linear counting, `16 * ln(16 / V)`: the raw estimate stays far below `2.5 * 16 = 40`. After 8 distinct items the estimate is 7.52 and the raw estimate 14.80. `pig` and `rat` are new items that change nothing, because their registers already hold a larger rank; linear counting misses them, and the larger ranks of the other registers make up for such items on average.

## Complexity

| Quantity | Cost | Why |
|----------|------|-----|
| `add`, `index_and_rank` | O(1) plus one hash, O(L) for an item of L bytes | one hash, one split, one register |
| `estimate`, `raw_estimate`, `zero_registers` | O(m) | one pass over the registers; a logarithm only for linear counting |
| `merge` | O(m) | one maximum per register, no hashing |
| space | m registers: m bytes in C++ and Go | 6 bits would do (a register holds at most 61); Python keeps a list of m ints |

Counted with the Python code: `add` and `index_and_rank` encode the item once and hash it once at p = 4, 10 and 16, after 0 to 400 items; `estimate` sums the registers once and takes a logarithm only on the linear-counting branch; `merge` hashes nothing. An `add` took 2.1 to 2.7 microseconds at p = 4, 10 and 16 after 10^3, 10^4 and 10^5 items. `estimate` took 0.42, 1.65 and 5.85 ms at m = 4,096, 16,384 and 65,536, and `merge` 0.25, 0.84 and 2.94 ms.

**The error, measured.** Trial t adds the distinct items `"t<t>-0"`, `"t<t>-1"`, ... to a sketch with seed t and reads the estimate at about 40 counts n from 1 to 10^5 (1,000 trials) or 10^6 (200 trials). The table pools the counts from 10 m on, where the raw estimate is used:

| p | m | 1.04 / sqrt(m) | Trials | Counts n | Standard deviation of estimate / n - 1: mean over the counts (range) | Mean of estimate / n - 1 (range over the counts) |
|---|---|----------------|--------|----------|----------------------------------------------------------------------|--------------------|
| 4 | 16 | 0.260 | 1,000 | 160 to 10^5 (33) | 0.278 (0.267 to 0.291) | -0.35% to +1.71% |
| 6 | 64 | 0.130 | 1,000 | 640 to 10^5 (26) | 0.130 (0.123 to 0.136) | -1.39% to -0.02% |
| 8 | 256 | 0.0650 | 1,000 | 2,560 to 10^5 (19) | 0.0644 (0.0626 to 0.0662) | -0.44% to +0.03% |
| 10 | 1,024 | 0.0325 | 1,000 | 10,240 to 10^5 (12) | 0.0317 (0.0308 to 0.0325) | -0.22% to -0.06% |
| 12 | 4,096 | 0.0163 | 200 | 40,960 to 10^6 (15) | 0.0157 (0.0145 to 0.0164) | -0.12% to +0.19% |
| 14 | 16,384 | 0.0081 | 200 | 163,840 to 10^6 (8) | 0.0076 (0.0072 to 0.0081) | -0.06% to +0.01% |
| 16 | 65,536 | 0.0041 | 200 | 655,360 and 10^6 | 0.0041 (0.0039 to 0.0043) | -0.024% to -0.002% |

From p = 6 on, the standard deviation is within 7% of `1.04 / sqrt(m)`; at p = 4 it is 7% above, as the paper's constant for m = 16 (1.106 instead of 1.04) predicts. The sampling error of these figures is about 2% with 1,000 trials and 5% with 200. Just past the switch the raw estimate is biased: at n = 2.5 m the mean error was +2.4% to +2.5% at p = 12, 14 and 16, and +1.0% to +1.1% at 3 m; HyperLogLog++ removes it with a table of measured biases, which this code does not have.

**Linear counting, measured.** Root mean square of `estimate / n - 1` with the switch to linear counting, against the raw estimate, on the same trials:

| p | n = m / 2 | n = m | n = 2 m |
|---|-----------|-------|---------|
| 4 | 0.192 against 0.881 | 0.239 against 0.300 | 0.265 against 0.203 |
| 8 | 0.048 against 0.974 | 0.054 against 0.315 | 0.067 against 0.072 |
| 12 | 0.012 against 0.981 | 0.013 against 0.316 | 0.017 against 0.057 |
| 16 | 0.0029 against 0.981 | 0.0030 against 0.316 | 0.0041 against 0.056 |

Up to n = m the raw estimate is 26% to 98% too high on average, and linear counting removes most of that (all but 6% at p = 4, all but 0.5% from p = 8 on). At n = 2 m linear counting is still better from p = 8 on; at p = 4 the raw estimate already does better there, and the switch at `2.5 * m` is a compromise.

## When to Use

- Counting distinct users, IP addresses, search queries or keys in a stream, when a set of them all would not fit in memory: p = 14 counts any number of distinct items with 16 KB and an error near 0.8%.
- Counts over many slices that must be combined: one sketch per day or per server, merged into a week or a cluster by taking maxima. Redis's `PFADD`, `PFCOUNT` and `PFMERGE` work this way.
- Not when the count must be exact, or is small: below a few thousand items a hash set costs little and is exact.
- Not for intersections: `|A| + |B| - |A union B|` subtracts two estimates whose errors scale with the large sets, so a small intersection drowns in them.
- Not for how often each item came (use a Count-Min Sketch), nor for listing the items, nor for deletions.

## HyperLogLog vs. Alternatives

| Method | Memory | Error | Combines by |
|--------|--------|-------|-------------|
| Hash set | one entry per distinct item | none | the union of the sets |
| Linear counting alone (a bitmap of m bits) | m bits, which must grow with n | small while n is below a few m; useless once every bit is set | OR of the bitmaps |
| LogLog | m registers | larger than HyperLogLog for the same m (a geometric mean of the registers) | maximum |
| HyperLogLog (this code) | m registers of one byte | about `1.04 / sqrt(m)` | maximum |
| HyperLogLog++ | a sparse list for small counts, then m 6-bit registers | the same, with a bias table near `2.5 * m` | maximum |
| K minimum values | the k smallest hash values | about `1 / sqrt(k)` | the k smallest of the union; also estimates intersections |

## Common Pitfalls

- **Reading the estimate as exact.** The standard error is `1.04 / sqrt(m)`: about one estimate in three is further off than that, one in twenty more than twice that.
- **A hash without a mixing step.** FNV-1a's top bits are nearly the same for similar keys: 50,000 keys `"item-0"` to `"item-49999"` were estimated at 804 at p = 10.
- **Merging sketches with different p or seeds.** A register then means different items in each, and the maximum means nothing. The code refuses it.
- **Using the raw estimate at small counts.** An almost empty sketch reports about `0.72 * m`; linear counting fixes it.
- **Summing the registers with Python's `sum()`.** From Python 3.12 it rounds differently from a plain loop, so Python, C++ and Go would disagree in the last bits.
- **Comparing linear counting exactly across languages.** Their logarithms differ in the last bit for some inputs.
- **Seeds that differ only in their lowest byte.** The seed is XORed into FNV's start value, where the first byte goes next, so seed 1 hashes `"cat"` as seed 0 hashes `"bat"`, and the 20 seeds 2^40 to 2^40 + 19 gave one and the same estimate for the integers 0 to 49,999 at p = 10 (two different ones at p = 14). Within one sketch this does not matter; for independent sketches, take seeds that differ in their high bits.
- **Keeping a 32-bit hash.** It needs the large-range correction and still loses most of the count past a few billion items; a 64-bit hash does not.

## Implementations

| Language | Folder | Main file | Notes |
|----------|--------|-----------|-------|
| Python | [`Python/`](Python/) | `hyperloglog.py` | items are `str`, `bytes` or `int`; registers are a list of ints; `encode_item`, `hash64`, `harmonic_sum` and `linear_counting` sit at module level so the tests can count the work |
| C++ | [`C++/`](C++/) | `hyperloglog.cpp` | items are `std::string` bytes, integers through `intKey`; registers are a `std::vector<uint8_t>`; `std::invalid_argument` for p and merges |
| Go | [`Go/`](Go/) | `main.go` | items are `string` bytes, integers through `IntKey`; registers are a `[]uint8`; `SplitHash` returns an error; errors wrap `ErrInvalidPrecision` and `ErrMismatch` |

The three give the same registers and estimates on the same input: the C++ and Go tests pin 15 hashes with their register and rank at p = 4 and 14, 16 splits, the `alpha_m`, standard error and empty raw estimate of every p from 4 to 16, 8 linear counts, 26 sketches (registers or a hash of them, the registers at 0, the raw estimate and the estimate) and 5 merges, all computed by the Python code. The raw estimates are compared exactly, linear counting within one unit in the last place.

## Practice Problems

No judge accepts an approximate count, so these practise the exact distinct counting that HyperLogLog replaces.

- [Distinct Numbers (CSES 1621)](https://cses.fi/problemset/task/1621): the exact count a HyperLogLog estimates, with a set of every value.
- [Count Number of Distinct Integers After Reverse Operations (LeetCode 2442)](https://leetcode.com/problems/count-number-of-distinct-integers-after-reverse-operations/): the distinct count of the union of two streams, the numbers and their reverses, which a merge answers for sketches.
- [Distinct Values Subarrays II (CSES 2428)](https://cses.fi/problemset/task/2428): count the subarrays with at most k distinct values, keeping a window's distinct count with a map of counts.
- [Distinct Values Queries (CSES 1734)](https://cses.fi/problemset/task/1734): the distinct count of many ranges, answered offline with a Fenwick tree over the last occurrence of each value.

## Related

- [Count-Min Sketch](../Count_Min_Sketch/): the frequency sketch whose hash this topic uses; read first.
- [Bloom Filter](../Bloom_Filter/): bits and k hashes for membership, another fixed-size summary of a set.
- [Hash Set](../Hash_Set/): the exact distinct count, in memory that grows with it.
- [Bit Manipulation](../../../Problem_Patterns/Bit_Manipulation/): shifts, masks and the bit length that split a hash into an index and a rank.
- [Reservoir Sampling](../../../Algorithms/Randomized_Algorithms/Reservoir_Sampling/): another one-pass summary of a stream.
- [Hashing overview](../README.md)
