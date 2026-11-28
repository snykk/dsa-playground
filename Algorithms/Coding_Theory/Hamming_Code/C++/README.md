# Hamming Code -- C++ Implementation

The Hamming code with `r` parity bits, plain or extended (SECDED), as a `HammingCode` class: `encode`, `syndrome` and `decode` in one pass each. See the [topic README](../README.md) for the bit convention, a trace and the edge cases.

## Files

| File | Contents |
|------|----------|
| `hamming_code.cpp` | `kMinR`, `kMaxR`, `Status` and `statusName`, `DecodeResult`, the `HammingCode` class, and a demo `main()` (compiled out with `-DIS_TEST_BUILD`) |
| `hamming_code_test.cpp` | assert-based tests: the 44 cases the Python code computes (codewords and decode results for `r` from 2 to 5); the bit convention for every `r`; `encode` against a reference built group by group; failing groups that add up to the syndrome; every single, double and triple flip on every codeword of Hamming(7, 4) and of the (8, 4) code, and the four-flip patterns of one (8, 4) codeword; every codeword and single flip for `r` up to 4; every single flip for each `r` from 2 to 12; the minimum distance by brute force; the rates; the errors |

## API

| Member | Description |
|--------|-------------|
| `explicit HammingCode(int r = 3, bool extended = false)` | throws `std::invalid_argument` for `r` outside 2 to 12, before any shift by `r` |
| `int r() const`, `n()`, `k()`, `length()`, `bool extended() const` | the parameters; `length()` is `n` or `n + 1` |
| `double rate() const` | `k / length` |
| `const std::string& name() const` | `"Hamming(7, 4)"` or `"extended Hamming(8, 4)"` |
| `const std::vector<int>& parityPositions() const`, `dataPositions()` | `1, 2, 4, ...` and the other positions, increasing |
| `std::vector<int> encode(const std::vector<int>& data) const` | the codeword; throws `std::invalid_argument` for the wrong length or a value other than 0 or 1; O(n) |
| `int syndrome(const std::vector<int>& word) const` | the XOR of the positions 1 to `n` holding a 1; O(n) |
| `DecodeResult decode(const std::vector<int>& word) const` | `status`, `position` (-1 when none), `data` (`std::optional<std::vector<int>>`, empty for a double error), `syndrome`, `overall`; O(n) |
| `const char* statusName(Status)` | `"no error"`, `"corrected"` or `"double error"` |

## C++-Specific Notes

- **Shifts.** `1 << r` on an `int` is undefined behaviour once `r` reaches 32, the width of `int`, and for a negative `r`, so the constructor checks the range before it computes `n`. The tests pass `INT_MIN`, `-1`, 31, 32, 64 and `INT_MAX`; the sanitizer build in CI runs the same tests.
- **No overflow.** `n` is at most 4095, so positions, the syndrome and the lengths fit in `int`.
- **`std::optional` data.** A double error leaves `data` empty instead of returning bits that cannot be trusted; `*res.data` reads it after checking `res.status`.
- `decode` takes the word by const reference and copies it once (except for a double error), so it can flip the bit back without changing the caller's word.
- The test compiles with GCC 14 and Clang, with and without `-fsanitize=address,undefined`.

## How to Run

```bash
g++ -std=c++17 -O2 -Wall -DIS_TEST_BUILD hamming_code_test.cpp -o test && ./test
g++ -std=c++17 -O2 hamming_code.cpp -o demo && ./demo
```

## Key Takeaways

- Check `r` before shifting by it.
- The syndrome is an XOR over the positions holding a 1; one pass gives every parity check at once.
- Return no data for a double error rather than data that looks valid.
