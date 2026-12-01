# HyperLogLog -- Python Implementation

The sketch with its registers, the raw estimate with the switch to linear counting, merging, and the FNV-1a plus SplitMix64 hash copied from the Count-Min Sketch, the same in the C++ and Go versions. See the [topic README](../README.md) for the idea, a trace and the measured error.

## Files

| File | Contents |
|------|----------|
| `hyperloglog.py` | `fnv1a64`, `mix64`, `hash64`, `int_key`, `encode_item`, `split_hash`, `alpha`, `harmonic_sum`, `linear_counting`, the `HyperLogLog` class, the constants (`MIN_P`, `MAX_P` and the hash's), and a demo `main()` |
| `hyperloglog_test.py` | 28 `unittest` tests: the published FNV-1a values and the Count-Min Sketch's hash, imported from its folder, on 613 items and 8 seeds; the bytes of each kind of item and the item errors; the low seed bit that acts as a first byte bit; `split_hash` against the hash's bit string for every p, its edges and errors; a uniform index and a geometric rank by chi-squared; the empty sketch, one item, the worked example, the registers against a direct computation, the largest register, duplicates and the order of the stream; which branch the estimate takes, including every register set below `2.5 * m`; the largest estimate; `alpha_m` and the standard error; invalid p and seeds; the standard deviation of the error against `1.04 / sqrt(m)` over 150 seeded streams per p; linear counting against the raw estimate at small counts; where the switch happens; no shared 64-bit hash among 200,000 items; merging; a count of the work each operation does; a pinned raw estimate |

## API

| Member | Description | Time |
|--------|-------------|------|
| `HyperLogLog(p, seed=0)` | an empty sketch of `m = 2^p` registers; `ValueError` if `p` is outside `MIN_P .. MAX_P` (4 to 16) or `seed` outside 0 .. 2^64 - 1, `TypeError` if `p` is not an `int` | O(m) |
| `add(item)` | hash once and raise the item's register to its rank if the rank is larger; returns `True` if the register rose | O(1) plus the hash |
| `estimate()` | linear counting when `raw_estimate() <= 2.5 * m` and a register is 0, `raw_estimate()` otherwise; 0.0 for an empty sketch | O(m) |
| `merge(other)` | the register-wise maximum; `ValueError` if `p` or `seed` differs, `TypeError` if `other` is not a sketch | O(m) |
| `index_and_rank(item)` | the item's register and rank, without adding it | O(1) plus the hash |
| `add_hash(h)` | add by a hash computed with `hash64` and this sketch's seed; `ValueError` for `h` outside 0 .. 2^64 - 1 | O(1) |
| `raw_estimate()` | `alpha(m) * m * m / harmonic_sum(registers)`, in that order | O(m) |
| `zero_registers()` | V, the registers still at 0 | O(m) |
| `p`, `m`, `seed`, `registers` | the precision, `2^p`, the seed, and the registers (a list of `m` ints from 0 to `65 - p`) | O(1) |
| `standard_error` | `1.04 / sqrt(m)` | O(1) |
| `split_hash(h, p)` | `(index, rank)`: the top `p` bits, and the leading zeros of the other `64 - p` bits plus 1 (`65 - p` when they are all 0); `ValueError` for `p` outside 4 .. 16 or `h` outside 0 .. 2^64 - 1 | O(1) |
| `alpha(m)` | 0.673, 0.697, 0.709 for m = 16, 32, 64, then `0.7213 / (1 + 1.079 / m)` | O(1) |
| `harmonic_sum(registers)`, `linear_counting(m, zeros)` | `sum(2^-M[j])` added from register 0 up, and `m * ln(m / zeros)` | O(m), O(1) |
| `hash64(data, seed=0)` | `mix64(fnv1a64(data, seed))` | O(len(data)) |
| `int_key(value)`, `encode_item(item)` | the bytes an item is hashed as; `OverflowError` for an `int` outside the signed 64-bit range, `TypeError` for a type other than `str`, `bytes` or `int` | O(len) |

```python
sketch = HyperLogLog(4)                  # 16 registers, seed 0
for item in ["cat", "dog", "owl", "ant", "emu", "pig", "rat", "cat", "eel", "dog"]:
    sketch.add(item)
sketch.registers                         # [0, 0, 2, 0, 2, 0, 0, 0, 3, 0, 1, 0, 0, 0, 1, 6]
sketch.estimate()                        # 7.52: linear counting, 16 * ln(16 / 10); 8 distinct items
sketch.raw_estimate()                    # 14.80
sketch.add("cat")                        # False: a duplicate changes nothing
sketch.index_and_rank("ant")             # (15, 6)
split_hash(0, 4)                         # (0, 61)
HyperLogLog(14).standard_error           # 0.008125
```

## Python-Specific Notes

- **Items.** A `str` is hashed as its UTF-8 bytes, `bytes` and `bytearray` as they are, and an `int` as 8 bytes by `int_key`: `int.to_bytes(8, "little", signed=True)`. So `"cat"` and `b"cat"` are one item and `1` and `"1"` are two. An `int` outside -2^63 .. 2^63 - 1 raises `OverflowError`, because C++ and Go take a signed 64-bit integer; `True` raises `TypeError`.
- **The sum is a loop.** `harmonic_sum` adds `math.ldexp(1.0, -r)` register by register, from register 0 up. The built-in `sum()` would be shorter, but from Python 3.12 it compensates rounding errors for floats, so it can return a different last bit from the plain loops of the C++ and Go versions; the loop keeps the raw estimate the same double in all three.
- **The rank from `bit_length`.** The rest of the hash is `h & (2^(64 - p) - 1)`, and its leading zeros are `(64 - p) - rest.bit_length()`, which is `64 - p` for a rest of 0, so the rank is `65 - p` without a special case.
- **Arithmetic modulo 2^64.** The hash masks with `MASK64 = 2^64 - 1` after each multiplication, which gives the wrap-around that C++ and Go `uint64` arithmetic does by itself. Nothing else can overflow: a register holds at most 61.
- **Module-level helpers.** `encode_item` and `hash64` (once per add), `harmonic_sum` (once per estimate) and `linear_counting` (only on that branch) are module functions, so the tests patch them with counting wrappers. An `add` that hashed twice, once for the index and once for the rank, or an `estimate` that summed the registers twice, would fail that test.
- **`add_hash`** lets one hash serve several sketches, as the error measurements in the topic README do for up to six values of p at once. The caller must hash with the sketch's seed, or a merge with a sketch filled by `add` would mix two hash functions.

## How to Run

```bash
cd "Data_Structures/Hashing/HyperLogLog/Python"
python3 -m unittest hyperloglog_test
python3 hyperloglog.py
```

## Key Takeaways

- A register keeps the largest rank of its items, so duplicates and order change nothing and merging is a maximum.
- The raw estimate fails when most registers are empty; linear counting takes over there.
- A 64-bit hash needs no large-range correction, and a fixed order of float operations gives the same estimate in every language.
