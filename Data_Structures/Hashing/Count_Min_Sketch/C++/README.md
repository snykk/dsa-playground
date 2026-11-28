# Count-Min Sketch -- C++ Implementation

A Count-Min Sketch over byte strings, with plain and conservative updates, merging, and 64-bit counters that report an overflow instead of wrapping. It uses the same hash as the Python and Go versions, so the three hold the same counters. See the [topic README](../README.md) for the idea, a trace and the measured error bound.

## Files

| File | Contents |
|------|----------|
| `count_min_sketch.cpp` | `fnv1a64`, `mix64`, `hash64`, `rowSeeds`, `intKey`, `SketchSize`, `sketchSize`, the `CountMinSketch` class and a demo `main()` (compiled out with `-DIS_TEST_BUILD`) |
| `count_min_sketch_test.cpp` | assert-based tests: the values the Python code computes (15 hashes, 4 lists of row seeds, 16 sizes of which 2 are errors, 18 whole sketches with their tables, totals and estimates, and 5 merges); the published FNV-1a and SplitMix64 values; the bytes of `intKey`; the empty sketch, one item, width 1, duplicates and count 0; never an underestimate on seeded uniform and Zipf-like streams, plain and conservative; every conservative counter at or below the plain one after every update; merging; the errors; the overflow of the total |

## API

| Member | Description |
|--------|-------------|
| `uint64_t fnv1a64(const std::string& data, uint64_t seed = 0)` | 64-bit FNV-1a, started at the offset basis `0xcbf29ce484222325` XOR `seed` |
| `uint64_t mix64(uint64_t z)` | SplitMix64's finalizer |
| `uint64_t hash64(const std::string& data, uint64_t seed = 0)` | `mix64(fnv1a64(data, seed))`, the sketch's hash |
| `std::vector<uint64_t> rowSeeds(uint64_t seed, size_t depth)` | the first `depth` outputs of SplitMix64 started at `seed` |
| `std::string intKey(int64_t value)` | the 8 bytes an integer item is hashed as: two's complement, least significant byte first |
| `SketchSize sketchSize(double epsilon, double delta)` | `{ceil(e / epsilon), ceil(ln(1 / delta))}`; throws `std::invalid_argument` unless both are in (0, 1), or for more than 2^30 counters |
| `CountMinSketch(size_t width, size_t depth, uint64_t seed = 0)` | an empty sketch; throws `std::invalid_argument` for a width or depth of 0, or more than 2^30 counters |
| `static CountMinSketch fromError(double epsilon, double delta, uint64_t seed = 0)` | the sketch sized by `sketchSize` |
| `width()`, `depth()`, `seed()`, `total()`, `rowSeeds()` | the parameters, N (every count added, merges included) and the row seeds |
| `double epsilon() const`, `double delta() const` | `e / width` and `e^(-depth)`, the guarantee this sketch gives |
| `std::vector<size_t> columns(const std::string& item) const` | the item's column in each row, `hash64(item, row seed) % width`; O(depth) |
| `void add(const std::string& item, uint64_t count = 1)` | plain update; O(depth) |
| `void addConservative(const std::string& item, uint64_t count = 1)` | raise the item's counters only up to `estimate + count`; O(depth) |
| `uint64_t estimate(const std::string& item) const` | the smallest of the item's counters, never below the true count; O(depth) |
| `void merge(const CountMinSketch& other)` | add another sketch's counters and total; throws `std::invalid_argument` if the width, depth or seed differs; O(width * depth) |
| `uint64_t counter(size_t row, size_t col) const` | one counter; throws `std::out_of_range` outside the table |
| `std::vector<std::vector<uint64_t>> table() const` | a copy of the counters, one vector per row |

`add`, `addConservative` and `merge` throw `std::overflow_error` when the total would pass 2^64 - 1, and leave the sketch unchanged.

```cpp
CountMinSketch sketch(8, 3);           // width 8, depth 3, seed 0
sketch.add("cat", 3);
sketch.add(intKey(42));                // an integer item
sketch.estimate("cat");                // 3
CountMinSketch big = CountMinSketch::fromError(0.01, 0.01);   // 272 x 5
```

## C++-Specific Notes

- **Items are byte strings.** A `std::string` holds any bytes, `'\0'` included (`std::string("a\0b", 3)` is three bytes), so text is hashed as the bytes it holds: UTF-8 when the source is UTF-8. An integer goes through `intKey`, which builds its bytes with shifts, so the result does not depend on the machine's byte order. `intKey(1)` and `"1"` are different items, as in Python and Go.
- **Unsigned arithmetic wraps by definition.** FNV-1a's multiply and SplitMix64's additions rely on arithmetic modulo 2^64, which `uint64_t` gives for free; signed overflow would be undefined behaviour. The sanitizer build (`-fsanitize=address,undefined`) runs the whole test.
- **The overflow check looks only at the total.** Before an add of `count`, `count > UINT64_MAX - total` throws `std::overflow_error`. No counter is ever above the total: a plain counter is a sum of some of the counts added, and a conservative one is at most the previous total plus the count. So once the total fits, every counter fits, and a refused add or merge has written nothing. A total of exactly 2^64 - 1 is accepted.
- **Counts are unsigned.** A negative count cannot be expressed: `add("x", -1)` converts -1 to 2^64 - 1, without a warning under `-Wall` (`-Wsign-conversion` warns). On a sketch whose total is above 0 the overflow check then rejects it; on an empty sketch it is taken as a count of 2^64 - 1. Python raises `ValueError` for a negative count instead.
- **Sizes are checked before they are converted.** `sketchSize` compares `e / epsilon` and `ln(1 / delta)` with 2^30 as doubles, then rounds and converts: converting a double above 2^64, or an infinity, to an integer is undefined behaviour. The constructor tests `width > 2^30 / depth`, which is `width * depth > 2^30` without forming a product that could wrap.
- **One flat table.** The counters live in one `std::vector<uint64_t>`, row `r` and column `c` at `r * width + c`. `table()` copies them out as rows; `counter(row, col)` reads one.
- `e` is the literal `2.718281828459045`, the double that Python's `math.e` and Go's `math.E` hold, and `ln` is `std::log(1.0 / delta)`, as in the other two languages. The 16 pinned sizes agree, among them `delta = e^-1, e^-2, e^-3, e^-5`, where `ln(1 / delta)` sits on an integer.

## How to Run

```bash
g++ -std=c++17 -O2 -Wall -DIS_TEST_BUILD count_min_sketch_test.cpp -o test && ./test
g++ -std=c++17 -O2 -Wall count_min_sketch.cpp -o demo && ./demo
```

## Key Takeaways

- Let `uint64_t` do the arithmetic modulo 2^64 that FNV-1a and SplitMix64 need.
- Check the total before writing: no counter can exceed it, so one test guards every counter.
- Convert a double to an integer only after checking its range.
