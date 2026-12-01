# Hamming Code -- Python Implementation

The Hamming code with `r` parity bits, plain or extended (SECDED): `encode`, `syndrome` and `decode`, each in one pass over the word. See the [topic README](../README.md) for the bit convention, a trace and the edge cases.

## Files

| File | Contents |
|------|----------|
| `hamming_code.py` | `MIN_R`, `MAX_R`, the `Status` enum, the `DecodeResult` named tuple, the `HammingCode` class, the module-level helpers `_scan` (the one pass) and `_check_bits`, and a demo `main()` |
| `hamming_code_test.py` | 38 `unittest` tests: the bit convention for every `r`; `encode` against a reference built group by group; failing groups that add up to the syndrome; every single, double and triple flip on every codeword of Hamming(7, 4) and of the (8, 4) code, and every four-flip pattern of one (8, 4) codeword; every codeword and single flip for `r` up to 4, every double flip with SECDED; every single flip for each `r` from 2 to 12; the minimum distance by brute force; the rates; the errors; a count of the passes over the word; the 44 cases the C++ and Go tests pin |

## API

| Call | Result |
|------|--------|
| `HammingCode(r=3, extended=False)` | the code: attributes `r`, `n`, `k`, `extended`, `length` (`n` or `n + 1`), `name` (`"Hamming(7, 4)"`, `"extended Hamming(8, 4)"`), `parity_positions`, `data_positions`; `TypeError` if `r` is not an int, `ValueError` if it is outside 2 to 12 |
| `code.rate` | `k / length` |
| `code.encode(data)` | the codeword as a list of `length` ints; `ValueError` for `data` of the wrong length or a value that is not 0 or 1; O(n) |
| `code.syndrome(word)` | the XOR of the positions 1 to `n` holding a 1; `ValueError` like `decode`; O(n) |
| `code.decode(word)` | `DecodeResult(status, position, data, syndrome, overall)`; `position` is `None` unless a bit was flipped back, `data` is `None` for a detected double error; the input is not changed; O(n) |

```python
code = HammingCode(3)
code.encode([1, 0, 1, 1])                 # [0, 1, 1, 0, 0, 1, 1]
code.decode([0, 1, 1, 0, 1, 1, 1])        # DecodeResult(Status.CORRECTED, 5, [1, 0, 1, 1], 5, 0)
code.decode([0, 0, 1, 0, 0, 0, 1])        # flips at 2 and 6: CORRECTED at 4, data [1, 0, 0, 1] (wrong)
HammingCode(3, True).decode([0, 0, 0, 1, 0, 0, 0, 1])   # DOUBLE_ERROR, position None, data None, syndrome 4
```

## Python-Specific Notes

- `Status` is an `Enum` whose values are the words the other languages print: `"no error"`, `"corrected"`, `"double error"`.
- A bit is an `int` (or a `bool`) equal to 0 or 1: `True` and `False` are accepted and come back as 1 and 0; `1.0`, `"1"` and `None` raise `ValueError`. Any sequence works as input, a tuple included.
- The checks and the scan run in C where they can: `set(bits) <= {0, 1}` and `set(map(type, bits))` validate a word, and `compress(count(first), bits)` lists the positions holding a 1 for `reduce(xor, ...)`. A Python loop only runs to name the first bad index.
- `_scan(bits, first)` and `_check_bits` are module-level functions, so the tests replace `_scan` with a counting wrapper and check that `encode` and `decode` read the word once.
- Integers have no limit, but `r` is still limited to 2 to 12, as in C++ and Go.

## How to Run

```bash
cd "Algorithms/Coding_Theory/Hamming_Code/Python"
python3 -m unittest hamming_code_test
python3 hamming_code.py
```

## Key Takeaways

- The syndrome is the XOR of the positions holding a 1: 0 for a codeword, the flipped position after one flip.
- Plain Hamming turns two flips into a wrong correction; SECDED's overall parity bit tells one flip from two.
- One pass over the word is enough to encode and to decode.
