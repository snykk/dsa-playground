# HyperLogLog -- C++ Implementation

A HyperLogLog over byte strings, with one-byte registers, the raw estimate and linear counting, and merging. It uses the same hash as the Python and Go versions and computes the raw estimate in the same order, so the three give the same registers and the same double. See the [topic README](../README.md) for the idea, a trace and the measured error.

## Files

| File | Contents |
|------|----------|
| `hyperloglog.cpp` | `fnv1a64`, `mix64`, `hash64`, `intKey`, `Split`, `splitHash`, `alpha`, `harmonicSum`, `linearCounting`, the `HyperLogLog` class, `MIN_P` and `MAX_P`, and a demo `main()` (compiled out with `-DIS_TEST_BUILD`) |
| `hyperloglog_test.cpp` | assert-based tests: the values the Python code computes (15 hashes with their register and rank at p = 4 and 14, 16 splits, `alpha_m`, the standard error and the empty raw estimate for every p from 4 to 16, 8 linear counts, 26 sketches and 5 merges with a hash of their registers, the registers at 0, the raw estimate, exactly, and the estimate, within one unit in the last place for linear counting); the published FNV-1a values; the bytes of `intKey`; `splitHash` against the hash's bit string for every p; the empty sketch, one item, duplicates and the largest estimate; the registers against a direct computation; which branch the estimate takes; the error on seeded streams against `1.04 / sqrt(m)` and linear counting at small counts; merging; the errors |

## API

| Member | Description |
|--------|-------------|
| `uint64_t hash64(const std::string& data, uint64_t seed = 0)` | `mix64(fnv1a64(data, seed))`, the sketch's hash |
| `uint64_t fnv1a64(const std::string& data, uint64_t seed = 0)`, `uint64_t mix64(uint64_t z)` | 64-bit FNV-1a started at the offset basis XOR `seed`, and SplitMix64's finalizer |
| `std::string intKey(int64_t value)` | the 8 bytes an integer item is hashed as: two's complement, least significant byte first |
| `Split splitHash(uint64_t h, int p)` | `{index, rank}`: the top `p` bits, and the leading zeros of the other `64 - p` bits plus 1 (`65 - p` when they are all 0); throws `std::invalid_argument` for `p` outside 4..16 |
| `double alpha(size_t m)`, `double harmonicSum(const std::vector<uint8_t>&)`, `double linearCounting(size_t m, size_t zeros)` | `alpha_m`, `sum(2^-M[j])` from register 0 up, and `m * ln(m / zeros)` |
| `HyperLogLog(int p, uint64_t seed = 0)` | an empty sketch of `2^p` registers; throws `std::invalid_argument` for `p` outside 4..16 |
| `bool add(const std::string& item)` | hash once and raise the item's register to its rank; returns whether it rose; O(1) plus the hash |
| `bool addHash(uint64_t h)` | add by a hash computed with `hash64` and this sketch's seed |
| `Split indexAndRank(const std::string& item) const` | the item's register and rank, without adding it |
| `double estimate() const` | linear counting when `rawEstimate() <= 2.5 * m` and a register is 0, `rawEstimate()` otherwise; 0.0 for an empty sketch; O(m) |
| `double rawEstimate() const`, `size_t zeroRegisters() const` | `((alpha_m * m) * m) / harmonicSum`, and V, the registers at 0; O(m) |
| `void merge(const HyperLogLog& other)` | the register-wise maximum; throws `std::invalid_argument` if `p` or the seed differs; O(m) |
| `p()`, `m()`, `seed()`, `registers()`, `standardError()` | the precision, `2^p`, the seed, the registers (`const std::vector<uint8_t>&`) and `1.04 / sqrt(m)` |

```cpp
HyperLogLog sketch(4);                 // 16 registers, seed 0
for (const std::string item : {"cat", "dog", "owl", "ant", "emu", "pig", "rat", "cat", "eel", "dog"}) sketch.add(item);
sketch.estimate();                     // 7.52: 16 * ln(16 / 10)
sketch.add("cat");                     // false: a duplicate
sketch.add(intKey(42));                // an integer item
splitHash(0, 4);                       // {0, 61}
```

## C++-Specific Notes

- **Items are byte strings.** A `std::string` holds any bytes, `'\0'` included, so text is hashed as the bytes it holds: UTF-8 when the source is UTF-8. An integer goes through `intKey`, which builds its bytes with shifts, so the result does not depend on the machine's byte order. `intKey(1)` and `"1"` are different items, as in Python and Go.
- **The rank by a loop over the bits.** `splitHash` walks from bit `63 - p` down until it finds a 1, which is portable C++17 (`std::countl_zero` is C++20, and `__builtin_clzll` is undefined for 0). A rest of 0 runs the loop to its end and gives `65 - p`.
- **The same double as Python.** `rawEstimate` is `alpha(m()) * md * md / harmonicSum(registers_)`, which C++ evaluates left to right, and `harmonicSum` adds `std::ldexp(1.0, -r)` from register 0 up. No expression has the form `a * b + c`, so no compiler can fuse one into a multiply-add, and the result is the same with Clang on arm64 and GCC on x86-64. `linearCounting` calls `std::log`, which is the C library's: glibc's and Apple's agree with each other on all but 190 of the 131,056 possible inputs, and are never more than one unit in the last place apart, so the tests compare linear counting with that tolerance.
- **Nothing to overflow.** A register is a `uint8_t` and holds at most 61; `m` is at most 2^16; no count is kept. The hash's `uint64_t` arithmetic wraps modulo 2^64 by definition, as FNV-1a and SplitMix64 expect; signed overflow would be undefined behaviour. The sanitizer build (`-fsanitize=address,undefined`) runs the whole test.
- **Errors.** An invalid `p` (in the constructor or `splitHash`) and a merge of a different `p` or seed throw `std::invalid_argument`; a refused merge writes nothing. A seed, a hash and an integer item cannot be out of range: they are `uint64_t`, `uint64_t` and `int64_t`.

## How to Run

```bash
g++ -std=c++17 -O2 -Wall -DIS_TEST_BUILD hyperloglog_test.cpp -o test && ./test
g++ -std=c++17 -O2 -Wall hyperloglog.cpp -o demo && ./demo
```

## Key Takeaways

- One byte per register is enough: a rank is at most 65 - p.
- Keep the order of float operations fixed, and avoid `a * b + c`, to get the same double as another language.
- Compare a value that goes through `std::log` within one unit in the last place.
