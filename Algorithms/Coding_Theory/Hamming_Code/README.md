# Hamming Code

A **Hamming code** adds `r` parity bits to `k = 2^r - r - 1` data bits, making a codeword of `n = 2^r - 1` bits, and corrects any one flipped bit. Each parity bit checks a different group of positions, and the checks that fail spell out the position of the flipped bit in binary: that number is the **syndrome**. Hamming(7, 4) (`r = 3`) is the classic one. The extended code, **SECDED** (single error correction, double error detection), adds one overall parity bit and also detects any two flipped bits. Encoding and decoding read the word once, in O(n).

## Intuition

One parity bit makes the number of 1s even. A flipped bit makes it odd, so the error is seen, but nothing says where. Hamming's idea is to use several parity bits whose groups overlap, so that every position falls into a different set of groups:

- Number the positions from 1. Parity bit `2^j` covers every position whose index has bit `j` set. Position 5 = `101` in binary is in the groups of parity bits 1 and 4, and in no other.
- A flip at position `p` breaks exactly the groups of the bits set in `p`. Write a 1 for each failing group: the pattern is `p` in binary, and the positions of the failing parity bits add up to `p`.
- The same number in one pass: the **syndrome** is the XOR of the positions that hold a 1. It is 0 for every codeword, because every group holds an even number of 1s, and a flip at `p` XORs `p` into it.

`r` checks have `2^r` outcomes: one says "no error" and the other `2^r - 1` name a position, which is why `n = 2^r - 1`. The code is **perfect**: the `2^k` codewords, each with the `n` words one flip away, account for `2^k * (n + 1) = 2^n` words, every word there is. So any word decodes to exactly one codeword, and two flips always decode to the wrong one: the syndrome of flips at `p` and `q` is `p XOR q`, a third position.

**SECDED** adds an overall parity bit at position 0 that makes the whole word even. One flip makes it odd, two flips leave it even. So an odd overall parity means one flip, at the position the syndrome names (0 for the overall bit itself), and a nonzero syndrome with even parity means two flips: SECDED reports them and does not guess.

## Visual

Hamming(7, 4), the groups of the three parity bits. `p` marks a parity bit, `d0` to `d3` the data bits in the order they are filled:

```text
position     1    2    3    4    5    6    7
binary      001  010  011  100  101  110  111
bit         p1   p2   d0   p4   d1   d2   d3

group 1      x         x         x         x       positions with bit 0 set
group 2           x    x              x    x       positions with bit 1 set
group 4                     x    x    x    x       positions with bit 2 set

a flip at 5 (101) breaks groups 1 and 4:  1 + 4 = 5
SECDED puts the overall parity bit in front, at position 0: 0 1 2 3 4 5 6 7
```

## How It Works

### The bit convention

The same in Python, C++ and Go:

1. **Positions** are numbered 1 to `n`. The parity bits sit at the powers of two `1, 2, 4, ..., 2^(r-1)`.
2. **Data bits** fill the other positions in increasing order: `data[0]` at 3, `data[1]` at 5, `data[2]` at 6, `data[3]` at 7, `data[4]` at 9, and so on.
3. **Parity bit `2^j`** covers every position whose index has bit `j` set, itself included, and makes the number of 1s in that group even.
4. **A plain codeword** is a list of `n` bits: `word[i]` holds position `i + 1`.
5. **An extended (SECDED) codeword** is a list of `n + 1` bits: `word[i]` holds position `i`, and `word[0]` is the overall parity bit. So the extended word is `[overall bit] + the plain word`.

### Encode

1. Check that `data` has `k` bits, each 0 or 1.
2. Start from `n` (or `n + 1`) zeros and put the data bits at their positions.
3. One pass: `syndrome` = the XOR of the positions holding a 1, and `ones` = how many there are. With every parity bit still 0, bit `j` of `syndrome` is the parity of group `j`'s data bits.
4. Set parity bit `2^j` to bit `j` of `syndrome`. Now every group is even, and the syndrome of the word is 0.
5. SECDED: set `word[0] = (ones + popcount(syndrome)) & 1`, the parity of the data's 1s plus the parity bits' 1s, so the whole word holds an even number of 1s.

### Decode

1. Check that the word has `n` (or `n + 1`) bits, each 0 or 1.
2. One pass: `syndrome` = the XOR of the positions 1 to `n` holding a 1, and for SECDED `overall` = the parity of all `n + 1` bits (plain Hamming reports `overall = 0`).
3. Decide:

| Code | syndrome | overall | Status | position | data |
|------|----------|---------|--------|----------|------|
| plain | 0 | - | no error | none | the data bits |
| plain | `s != 0` | - | corrected | `s` | after flipping position `s` back |
| SECDED | 0 | 0 | no error | none | the data bits |
| SECDED | any `s` | 1 | corrected | `s` (0 = the overall bit) | after flipping position `s` back |
| SECDED | `s != 0` | 0 | double error | none | none |

`syndrome` is always at most `n`, since every position is below `2^r`, so it always names a real position.

### What plain Hamming does with two flips

Two flips at `p` and `q` give the syndrome `p XOR q`, which is neither `p` nor `q`. Plain Hamming cannot tell it from one flip at `p XOR q`, flips that bit too, and lands on the codeword that differs from the sent one at `p`, `q` and `p XOR q`. At least one of the three is a data position (two distinct powers of two never XOR to a third), so the returned data is always wrong, with the status `corrected`. The tests check this for every codeword of Hamming(7, 4) and every pair of flips. SECDED is the fix.

### Edge cases and errors

| Input | Python | C++ | Go |
|-------|--------|-----|----|
| `r` outside 2 to 12 | `ValueError` | `std::invalid_argument` | error wrapping `ErrR` |
| `r` not an int | `TypeError` | does not compile | does not compile |
| data or word of the wrong length (empty data included) | `ValueError` | `std::invalid_argument` | error wrapping `ErrLength` |
| a value other than 0 or 1 | `ValueError` | `std::invalid_argument` | error wrapping `ErrNotBit` |

- **Supported `r`:** 2 to 12, codewords of 3 to 4095 bits (4096 with SECDED). `r = 1` would give no data bits. The upper bound keeps every single-bit error of every supported `r` inside the tests; real memory codes stay far below it (the (72, 64) code of ECC memory comes from `r = 7`).
- **The length is checked first**, then the bits, so `[2, 2, 2]` given to Hamming(7, 4) reports its length. The messages are the same in the three languages: `data has 3 bits, but Hamming(7, 4) takes 4` and `data[2] = 2 is not a bit: every bit must be 0 or 1`.
- **`r = 2`** is Hamming(3, 1), the triple repetition code: 0 becomes `000` and 1 becomes `111`, and decoding is a majority vote.
- **C++ shifts:** `1 << r` with `r = 64` or a negative `r` is undefined behaviour, so `r` is checked before any shift; the tests pass `INT_MIN` and `INT_MAX` under the sanitizers.
- **Python bits:** `True` and `False` count as bits (bool is an int) and come back as 1 and 0; `1.0` and `"1"` do not.

## Step-by-Step Trace

Encode the data `1011` with Hamming(7, 4):

| Step | Word (positions 1 to 7) | Why |
|------|-------------------------|-----|
| place the data at 3, 5, 6, 7 | `0 0 1 0 0 1 1` | parity bits start at 0 |
| XOR of the positions holding a 1 | | `3 XOR 6 XOR 7 = 2` = `010` |
| parity bit 1 = bit 0 of 2 = 0 | `0 0 1 0 0 1 1` | group 1 (3, 5, 7) holds two data 1s already |
| parity bit 2 = bit 1 of 2 = 1 | `0 1 1 0 0 1 1` | group 2 (3, 6, 7) holds three |
| parity bit 4 = bit 2 of 2 = 0 | `0 1 1 0 0 1 1` | group 4 (5, 6, 7) holds two |

The codeword is `0110011`; SECDED adds an overall bit of 0 in front (`00110011`), since the word holds four 1s.

Flip position 5 and decode `0110111`:

| Group | Positions | 1s in the received word | Check | Syndrome bit |
|-------|-----------|-------------------------|-------|--------------|
| 1 | 1, 3, 5, 7 | 3 | fails | 1 |
| 2 | 2, 3, 6, 7 | 4 | passes | 0 |
| 4 | 4, 5, 6, 7 | 3 | fails | 1 |

The one pass gives the same number: the 1s are at 2, 3, 5, 6, 7, and `2 XOR 3 XOR 5 XOR 6 XOR 7 = 5 = 1 + 4`. The decoder flips position 5 back and returns `corrected` at 5 with the data `1011`.

Two flips, at 2 and 6:

- **Plain Hamming(7, 4):** the syndrome is `2 XOR 6 = 4`, so the decoder flips position 4 and returns `corrected` at 4 with the data `1001`. `1011` was sent.
- **SECDED (8, 4):** the syndrome is 4 but the overall parity is even (two flips), so it returns `double error` and no data.
- **SECDED, a flip at 0:** syndrome 0, overall parity odd: `corrected` at position 0, the data untouched.

## Complexity

| Operation | Time | Space |
|-----------|------|-------|
| `HammingCode(r)` | O(n), to list the positions | O(n) |
| `encode` | O(n): one pass over the word, plus `r` parity bits | O(n) for the codeword |
| `syndrome`, `decode` | O(n): one pass, then one flip and the `k` data bits | O(n) for the copy |

Counted with the Python code: `encode` and `decode` each call the scan once, reading `n` (or `n + 1`) bits, for every `r` from 2 to 12, not once per parity group, which would read about `r * n / 2` bits. On the machine these numbers were measured on, Python decodes a 63-bit word in about 7.5 microseconds and a 4095-bit word in about 350, close to 90 nanoseconds per bit at every size.

The **rate** `k / n` grows towards 1 with `r`, because the parity costs only `r` bits:

| r | Code | Rate | SECDED | Rate |
|---|------|------|--------|------|
| 2 | (3, 1) | 0.333 | (4, 1) | 0.25 |
| 3 | (7, 4) | 0.571 | (8, 4) | 0.5 |
| 4 | (15, 11) | 0.733 | (16, 11) | 0.688 |
| 5 | (31, 26) | 0.839 | (32, 26) | 0.813 |
| 6 | (63, 57) | 0.905 | (64, 57) | 0.891 |
| 7 | (127, 120) | 0.945 | (128, 120) | 0.938 |
| 8 | (255, 247) | 0.969 | (256, 247) | 0.965 |
| 12 | (4095, 4083) | 0.997 | (4096, 4083) | 0.997 |

The **minimum distance**, computed by brute force over every pair of codewords for `r` from 2 to 4, is 3 for plain Hamming and 4 for SECDED. Hamming(7, 4) has one codeword of weight 0, seven of weight 3, seven of weight 4 and one of weight 7; the extended (8, 4) code has 14 of weight 4 between `00000000` and `11111111`.

## When to Use

- Random, independent bit flips that are rare enough for one per block: memory (ECC RAM uses SECDED), caches, registers, small links.
- When decoding must be fast and simple in hardware: the syndrome is a few XOR trees, and the fix is one flipped bit.
- SECDED whenever a silent miscorrection is worse than an error report, which is almost always.
- A 64-bit word needs `r = 7` (the smallest `r` with `k >= 64`): 64 data bits, 7 parity bits and the overall bit make the (72, 64) layout of ECC memory, a shortened code that this implementation does not build (it fills all `k` data positions).
- Not for bursts that flip neighbouring bits (scratches, lost packets): use Reed-Solomon on bytes, or interleave several Hamming codewords. Not when flips are frequent: past one per block, plain Hamming makes things worse.

## Hamming Code vs. Alternatives

| Code | Rate | Minimum distance | Corrects | Detects |
|------|------|------------------|----------|---------|
| one parity bit (8 bits, 7 of data) | 7/8 | 2 | nothing | any odd number of flips |
| triple repetition (Hamming with `r = 2`) | 1/3 | 3 | 1 bit | |
| Hamming(7, 4) | 4/7 | 3 | 1 bit | (or 2 flips, if it never corrects) |
| SECDED (8, 4) | 1/2 | 4 | 1 bit | 2 flips |
| Hamming(127, 120) | 0.945 | 3 | 1 bit per 127 | |
| Reed-Solomon (n, k) over bytes | k/n | n - k + 1 symbols | (n - k)/2 bytes, any bits inside them | more byte errors, usually |
| Cyclic Redundancy Check | high | depends on the polynomial | nothing | every burst no longer than its check bits, and most others |

A code with minimum distance `d` corrects `t` flips and detects `s >= t` more when `t + s < d`: distance 3 is enough for "correct 1" or "detect 2", and distance 4 for both.

## Common Pitfalls

1. **Counting positions from 0.** The syndrome trick needs positions 1 to `n`; in a plain word, `word[i]` is position `i + 1`. In a SECDED word, `word[i]` is position `i`, and position 0 is the overall bit.
2. **Another bit order.** Some texts put the parity bits at the end, or use a systematic `[data | parity]` matrix form. Those are the same code up to a reordering of the positions, but the bits differ, so encoder and decoder must use one convention.
3. **Trusting plain Hamming with two flips.** It reports `corrected` and returns wrong data, every time.
4. **SECDED is not a 3-error detector.** Three flips leave the parity odd and are miscorrected; four flips go unseen when they form a codeword, which is 14 of the 70 patterns in the (8, 4) code.
5. **Ignoring position 0.** In SECDED, syndrome 0 with odd parity means the overall bit itself flipped; the data is fine.
6. **Checking groups one by one.** It works, but reads each bit once per group it belongs to; the XOR of the positions holding a 1 gives all `r` checks in one pass.
7. **Shifting by an unchecked `r`.** In C++ `1 << 64` is undefined behaviour; check the range first.

## Implementations

| Language | Folder | Main file | Notes |
|----------|--------|-----------|-------|
| Python | [Python/](Python/) | `hamming_code.py` | `HammingCode(r, extended)` with `encode`, `syndrome`, `decode` and `rate`; `decode` returns a `DecodeResult` named tuple with a `Status` enum; `position` and `data` are `None` when nothing applies; the one-pass helper `_scan` sits at module level so the tests can count it |
| C++ | [C++/](C++/) | `hamming_code.cpp` | `HammingCode` class with `encode`, `syndrome`, `decode`, `rate`; `DecodeResult` with `Status` and `std::optional` data; `position` is -1 when none; throws `std::invalid_argument` |
| Go | [Go/](Go/) | `main.go` | `NewHammingCode(r, extended)` and methods `Encode`, `Syndrome`, `Decode`, `Rate`; `DecodeResult.Data` is nil and `Position` -1 when none; errors wrap `ErrR`, `ErrLength`, `ErrNotBit` |

The three agree bit for bit: the C++ and Go tests pin 44 cases computed by the Python code (codewords for `r` from 2 to 5, plain and SECDED, and the decode result after zero to four flips), and every language checks every single and double error on every codeword of Hamming(7, 4) and of the (8, 4) code, every single-bit error for each `r` from 2 to 12, and the minimum distance by brute force.

## Practice Problems

- [Hamming Distance (LeetCode 461)](https://leetcode.com/problems/hamming-distance/): the distance between two words is the popcount of their XOR.
- [Hamming Distance (CSES 2136)](https://cses.fi/problemset/task/2136): the minimum distance of a set of bit strings, the number that says what a code can correct.
- [Bad Juice (AtCoder ABC 337 E)](https://atcoder.jp/contests/abc337/tasks/abc337_e): friend `j` tastes the bottles whose index has bit `j` set, so the sick friends spell the bad bottle in binary, a syndrome.
- [Codes (Kattis codes)](https://open.kattis.com/problems/codes): the minimum distance of a binary linear code given by its generator matrix, as the lightest nonzero codeword.

## Related

- [Galois Field GF(2^8)](../Galois_Field/): arithmetic on bytes; a Hamming code needs only GF(2), where adding is XOR.
- [Reed-Solomon Codes](../Reed_Solomon/): corrects whole bytes, several at a time, with polynomials over GF(2^8).
- [Bit Manipulation](../../../Problem_Patterns/Bit_Manipulation/): XOR, popcount and testing bit `j` of an index, the operations the code is made of.
- [Cyclic Redundancy Check](../Cyclic_Redundancy_Check/): the next topic of this category, which detects bursts instead of correcting one bit.
