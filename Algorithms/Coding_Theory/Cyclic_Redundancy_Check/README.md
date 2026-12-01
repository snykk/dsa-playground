# Cyclic Redundancy Check

A **cyclic redundancy check** (CRC) reads a message as a polynomial over GF(2), the field `{0, 1}` where adding is XOR, and appends the remainder of dividing it by a fixed **generator** polynomial. The codeword is then a multiple of the generator, so a receiver that divides and finds a nonzero remainder knows the data changed. A generator of degree `r` gives an `r`-bit CRC that catches every single-bit error, every burst of at most `r` flipped bits and, with the right generator, every odd number of flips. **CRC-32**, the one zlib, gzip, PNG and Ethernet use, has `r = 32`: bit by bit it costs 8 register steps per byte, and with a 256-entry table one lookup per byte. A CRC detects errors; it does not correct them, and it is no protection against someone who changes the data on purpose.

## Intuition

Write the bits `1101` as the polynomial `x^3 + x^2 + 1`. Over GF(2) a coefficient is 0 or 1 and `1 + 1 = 0`, so adding two polynomials is XOR of their bits, with no carries, and subtracting is the same as adding.

- **Divide.** Take a generator `G(x)` of degree `r`, such as `x^3 + x + 1` (`1011`). Append `r` zero bits to the message `M` (that is `M(x) * x^r`) and divide by `G(x)` the way you divide numbers by hand, except that each subtraction is an XOR. The `r` bits left over are the remainder `R(x)`: the CRC.
- **Send.** The codeword is the message followed by its CRC, `M(x) x^r + R(x)`. Adding the remainder back cancels it, so the codeword is a multiple of `G(x)`, and its own remainder is 0.
- **Check.** The receiver gets `C(x) + E(x)`, where `E(x)` holds a 1 for every flipped bit. Since `C(x)` divides evenly, the remainder of what arrives is the remainder of `E(x)`: the error goes unseen exactly when `G(x)` divides `E(x)`. Choosing `G` is choosing which errors can never be multiples of it.

That one fact gives every guarantee below. A single flip is `x^i`, which no `G` with two or more terms divides. A burst of at most `r` bits is `x^i` times a polynomial of degree below `r`, which `G` cannot divide either. Everything else slips through only when it happens to be a multiple of `G`, about one pattern in `2^r`.

## Visual

The message `11010011101100` with the generator `1011` (`x^3 + x + 1`, `r = 3`): append three zeros, then put the generator under every leading 1 and XOR. A leading 0 is skipped.

```text
11010011101100 000      the message times x^3
1011                    XOR under the 1 at position 0
01100011101100 000
 1011                   position 1
00111011101100 000
  1011                  position 2
00010111101100 000
   1011                 position 3
00000001101100 000      positions 4, 5, 6 hold 0: skipped
       1011             position 7
00000000110100 000
        1011            position 8
00000000011000 000
         1011           position 9
00000000001110 000
          1011          position 10
00000000000101 000
           1011         position 11
00000000000000 100      positions 12 and 13 hold 0: done
                        remainder 100 = the CRC; quotient 11110001111100
```

The codeword `11010011101100 100` divides by `1011` with remainder `000`.

## How It Works

### Bit order and the generator

- Bits are written **highest power first**, as in long division.
- A generator as a list of bits **includes its leading 1**, the `x^r` term: `1011` is `x^3 + x + 1`, degree 3, a 3-bit CRC.
- The parametrised form (below) writes the generator as `poly`, **without** the `x^r` term, in `width` bits: CRC-32 is `width = 32`, `poly = 0x04C11DB7`, the generator `x^32 + x^26 + x^23 + x^22 + x^16 + x^12 + x^11 + x^10 + x^8 + x^7 + x^5 + x^4 + x^2 + x + 1`.
- **Reflected** means the bits in the opposite order: `0xEDB88320` is `0x04C11DB7` read backwards, the same polynomial for an algorithm that shifts right and reads each byte from its lowest bit.

### 1. Long division, the teaching form

`long_division(message, generator)`:

1. `r = len(generator) - 1`; `bits = message + [0] * r`.
2. For `i` from 0 to `n - 1`: if `bits[i]` is 1, XOR the generator into `bits[i .. i + r]` and set quotient bit `i` to 1; if it is 0, skip (quotient bit 0).
3. Return the quotient (`n` bits) and the remainder, `bits[n .. n + r - 1]`.

It costs O(n r): up to `n` subtractions of `r + 1` bits each.

### 2. The shift register

`shift_register(message, generator)` gets the same remainder without appending zeros. An `r`-bit register starts at 0; each clock reads one message bit:

```text
feedback = (top bit of the register) XOR (the message bit)
register = (register << 1), keeping r bits
if feedback: register ^= poly           (the generator without its x^r term)
```

Feeding the message bit into the feedback is the same as letting it reach the top `r` clocks later, which is what the appended zeros did. After the last bit the register holds the remainder: O(n) clocks of O(1) each. The tests check that it equals the long division on every message of up to 10 bits for five generators and on 500 random ones.

### 3. The parametrised CRC

Real CRCs add four settings to the register, the **Rocksoft model** used by the catalogue of standard CRCs:

| Parameter | Meaning |
|-----------|---------|
| `width` | the number of CRC bits, the degree `r` of the generator; 1 to 64 here |
| `poly` | the generator without its `x^width` term |
| `init` | the register before the first bit (0 in the plain division) |
| `refin` | read each byte from its lowest bit (`True`) or its highest (`False`) |
| `refout` | reverse the register's bits at the end |
| `xorout` | XOR this into the register at the end |
| `check` | the published CRC of the nine ASCII bytes `123456789`, to test an implementation |

`init` does not change what is detected: a register that starts at `init` gives the same remainder as the plain long division of the message with `init` XORed into its first `width` bits. The tests check that identity for every standard below. A nonzero `init` makes leading zero bytes count: CRC-16/XMODEM (`init` 0) gives a message the same CRC with or without zero bytes in front, CRC-16/CCITT-FALSE (`init` `0xFFFF`) does not. `xorout` is XORed into the final value; for CRC-32 it makes the CRC of no bytes 0.

| Name | width | poly | init | refin, refout | xorout | check | `(x + 1)` divides `G` |
|------|-------|------|------|---------------|--------|-------|-----------------------|
| CRC-5/USB | 5 | `0x05` | `0x1F` | yes, yes | `0x1F` | `0x19` | no |
| CRC-8/SMBUS | 8 | `0x07` | `0x00` | no, no | `0x00` | `0xF4` | yes |
| CRC-16/ARC | 16 | `0x8005` | `0x0000` | yes, yes | `0x0000` | `0xBB3D` | yes |
| CRC-16/CCITT-FALSE | 16 | `0x1021` | `0xFFFF` | no, no | `0x0000` | `0x29B1` | yes |
| CRC-16/XMODEM | 16 | `0x1021` | `0x0000` | no, no | `0x0000` | `0x31C3` | yes |
| **CRC-32** | 32 | `0x04C11DB7` | `0xFFFFFFFF` | yes, yes | `0xFFFFFFFF` | `0xCBF43926` | no |
| CRC-32/BZIP2 | 32 | `0x04C11DB7` | `0xFFFFFFFF` | no, no | `0xFFFFFFFF` | `0xFC891918` | no |
| CRC-32C | 32 | `0x1EDC6F41` | `0xFFFFFFFF` | yes, yes | `0xFFFFFFFF` | `0xE3069283` | yes |
| CRC-64/XZ | 64 | `0x42F0E1EBA9EA3693` | all ones | yes, yes | all ones | `0x995DC9BBDF1939FA` | yes |

Every check value comes out of the code, in all three languages. Beyond that, the Python tests compare CRC-32 with `zlib.crc32`, CRC-16/XMODEM and CRC-16/CCITT-FALSE with `binascii.crc_hqx` (initial value 0 and `0xFFFF`), and CRC-64/XZ with the check field of an `.xz` file written by `lzma`; the Go tests compare CRC-32, CRC-32C and CRC-64/XZ with `hash/crc32` and `hash/crc64`. The catalogue also calls CRC-32 `CRC-32/ISO-HDLC`, CRC-16/CCITT-FALSE `CRC-16/IBM-3740` and CRC-32C `CRC-32/ISCSI`.

`Crc(params)` keeps a running register: `update(data)` feeds more bytes and `value()` applies `refout` and `xorout` to a copy, so the same object can be read and fed again. `checksum(data, params)` is the one-call form. Each bit is one clock: O(8 n) for `n` bytes.

### 4. CRC-32, bitwise and table-driven

zlib's CRC-32 is the reflected form of the parametrised CRC-32: the register shifts right, a byte enters at the low end, and the generator is `0xEDB88320`.

```text
crc32_bitwise(data, value=0):
    crc = value XOR 0xFFFFFFFF
    for byte in data:
        crc ^= byte
        repeat 8 times: crc = (crc >> 1) XOR 0xEDB88320 if crc is odd, else crc >> 1
    return crc XOR 0xFFFFFFFF
```

Eight clocks only ever look at the low byte of the register, so their effect can be computed once per byte value: `table[i]` is the register after 8 clocks from `i`. Then

```text
crc32_table_driven(data, value=0):
    crc = value XOR 0xFFFFFFFF
    for byte in data:
        crc = (crc >> 8) XOR table[(crc XOR byte) AND 0xFF]
    return crc XOR 0xFFFFFFFF
```

The table has 256 entries of 32 bits, built once in 2048 clocks; `table[1] = 0x77073096`, `table[128] = 0xEDB88320`, `table[255] = 0x2D02EF8D`. The tests check that the table-driven CRC equals the bitwise one for every byte value from several starting values, and both equal `zlib.crc32` on 137 seeded random inputs from 0 to 10007 bytes, the empty one included.

**Incremental use.** `value` is the CRC of the data before, so `crc32(b, crc32(a)) == crc32(a + b)`, the way `zlib.crc32(data, value)` chains. For any parameters, `Crc.update` does the same. The tests split data at every position and compare with one call, in the three languages.

**Checking a codeword.** zlib appends the CRC-32 least significant byte first. The CRC-32 of a message followed by its own CRC is always `0x2144DF1C`, so a receiver can check the whole codeword at once.

### What a CRC always detects

The receiver misses an error `E(x)` exactly when `G(x)` divides it. With `G` of degree `r` and a constant term 1:

| Error | Always detected? | Why | Checked by running |
|-------|------------------|-----|--------------------|
| one flipped bit | yes | `E = x^i`; `G` has at least two terms, so it divides no `x^i` | every bit of a 255-bit CRC-8 codeword and of a 68-byte CRC-32 codeword |
| two flipped bits | yes, if the codeword has at most `e` bits | `E = x^j (x^d + 1)` with `d < e`, and `e`, the **period** of `G`, is the smallest `d` with `G` dividing `x^d + 1` | CRC-8/SMBUS has period 127: all 8001 pairs in a 127-bit codeword are caught, and at 128 bits exactly one, the first and the last bit, is missed |
| any odd number of flips | yes, if `(x + 1)` divides `G` | then every multiple of `G` has an even number of terms | all 32768 odd-weight errors on a 16-bit CRC-8 codeword (2^19 on 20 bits in C++ and Go) |
| a burst of at most `r` bits | yes | `E = x^i B(x)` with `B` of degree below `r` | all 7423 bursts of 1 to 8 bits at every position of a 64-bit CRC-8 codeword |
| a burst of `r + 1` bits | misses 1 in `2^(r-1)` | `B` must equal `G` itself | CRC-8: 1 of the 128 bursts of 9 bits |
| a longer burst | misses 1 in `2^r` | `B = G Q` for the `2^(b-r-2)` polynomials `Q` with both ends 1 | CRC-8: `2^(b-10)` of the `2^(b-2)` bursts of `b` bits, for every `b` from 10 to 16 (18 in C++ and Go) |
| anything | misses about 1 in `2^r` | the multiples of `G` among all patterns | 255 of the 65535 nonzero errors on a 16-bit CRC-8 codeword |

The periods, computed by the tests: 127 for CRC-8/SMBUS, 32767 for both 16-bit generators, and `2^32 - 1` for CRC-32, whose generator is primitive (`x^(2^32 - 1) = 1` modulo `G`, and `x^((2^32 - 1)/p)` is not 1 for each prime `p` of `2^32 - 1 = 3 * 5 * 17 * 257 * 65537`). So CRC-32 catches every two-bit error in a codeword of up to `2^32 - 1` bits, and CRC-16/CCITT-FALSE in one of up to 32767 bits: with 4094 data bytes and 2 CRC bytes (32768 bits), flips at the first and the last bit, 32767 apart, go unseen, as the tests show.

Which generators have `(x + 1)` as a factor is the last column of the table above: `G(1) = 0` exactly when `G` has an even number of terms. CRC-32's generator has 15 terms, so it gives no odd-error guarantee; `x^3 + x + 1` shows what can go wrong, because the generator itself, shifted anywhere, is a 3-bit error it cannot see.

### What a CRC does not do

- **It does not correct.** The receiver learns the remainder of the error, not its position, and different errors leave the same remainder: in a 255-bit CRC-8 codeword a flip at bit `i` and a flip at bit `i + 127` look the same, because `x^127 + 1` is a multiple of the generator. On short codewords a remainder can name one flipped bit: `x^3 + x + 1` on 7-bit codewords gives 7 different remainders for the 7 single flips and minimum distance 3, the cyclic form of the Hamming(7, 4) code. The CRCs here only answer one question, whether the data is accepted.
- **It is not a cryptographic hash.** The CRC is linear: for messages of equal length, `crc32(a XOR b XOR c) = crc32(a) XOR crc32(b) XOR crc32(c)`. So anyone can make any message have any CRC-32 by appending four chosen bytes. `crc32_forge(prefix, target)` runs four table steps backwards from the target register (each table entry's top byte is different, so it names the index) and returns those bytes:

```text
crc32("Pay Alice 100 euros.")                            = 0x894D9C4C
crc32("Pay Mallory 900 euros." + bytes 9C D2 2A 88)      = 0x894D9C4C
```

### Edge cases and errors

| Input | Python | C++ | Go |
|-------|--------|-----|----|
| a generator shorter than 2 bits, or one that starts with 0 | `ValueError` | `std::invalid_argument` | error wrapping `ErrGenerator` |
| a bit other than 0 or 1, in the message or the generator | `ValueError` | `std::invalid_argument` | error wrapping `ErrNotBit` |
| `shift_register` with a generator of degree above 64 | `ValueError` | `std::invalid_argument` | error wrapping `ErrGenerator` |
| `width` outside 1 to 64 | `ValueError` (`TypeError` if not an int) | `std::invalid_argument` | error wrapping `ErrWidth` |
| `poly`, `init`, `xorout` or `check` wider than `width` bits | `ValueError` | `std::invalid_argument` | error wrapping `ErrValue` |
| `reflect(value, width)` with a value wider than `width` | `ValueError` | `std::invalid_argument` | error wrapping `ErrValue` |
| a CRC-32 `value` or `target` outside 0 to `0xFFFFFFFF` | `ValueError` | cannot happen (`uint32_t`) | cannot happen (`uint32`) |
| data that is not bytes (a `str`, a list) | `TypeError` | cannot happen (`std::string_view`) | cannot happen (`[]byte`) |

- **Empty input.** The long division of an empty message is `r` zeros with an empty quotient. The parametrised CRC of no bytes is `init`, reflected if `refout`, XOR `xorout`: 0 for CRC-32, `0xFFFF` for CRC-16/CCITT-FALSE.
- **Width 1** with `poly = 1` is the generator `x + 1`: the CRC is the parity of the bits.
- **Width 64.** The register is a 64-bit word in C++ and Go, so `1 << 64` is never formed: its mask is all ones, set apart. A value wider than `width` is reported, not masked, the same way in the three languages: `poly = 0x1FF does not fit in 8 bits`.
- **The order of the checks.** The generator first (its bits, its length, its leading 1), then the message. `long_division` accepts any degree; `shift_register` stops at 64, the size of the C++ and Go register.
- **Python bits.** `True` and `False` count as bits, as in the Hamming code topic; `1.0` and `"1"` do not. Data may be `bytes`, `bytearray` or `memoryview`.

## Step-by-Step Trace

The long division in the Visual section, step by step (the bits are the running dividend, message part and appended part):

| Step | Leading bit | Action | Running bits after |
|------|-------------|--------|--------------------|
| 0 | 1 | XOR `1011` at 0 | `01100011101100 000` |
| 1 | 1 | XOR at 1 | `00111011101100 000` |
| 2 | 1 | XOR at 2 | `00010111101100 000` |
| 3 | 1 | XOR at 3 | `00000001101100 000` |
| 4, 5, 6 | 0 | skip | unchanged |
| 7 | 1 | XOR at 7 | `00000000110100 000` |
| 8 | 1 | XOR at 8 | `00000000011000 000` |
| 9 | 1 | XOR at 9 | `00000000001110 000` |
| 10 | 1 | XOR at 10 | `00000000000101 000` |
| 11 | 1 | XOR at 11 | `00000000000000 100` |
| 12, 13 | 0 | skip | the remainder is `100` |

The shift register gets `100` too, without the appended zeros.

The table-driven CRC-32 of the ASCII bytes `123456789`:

| Byte | Register before | Index = low byte XOR byte | `table[index]` | Register after = (before >> 8) XOR entry |
|------|-----------------|---------------------------|----------------|-------------------------------------------|
| `1` (0x31) | `0xFFFFFFFF` | `0xFF XOR 0x31 = 0xCE` | `0x7CDCEFB7` | `0x7C231048` |
| `2` (0x32) | `0x7C231048` | `0x48 XOR 0x32 = 0x7A` | `0xB0D09822` | `0xB0ACBB32` |
| `3` (0x33) | `0xB0ACBB32` | `0x32 XOR 0x33 = 0x01` | `0x77073096` | `0x77B79C2D` |
| `4` (0x34) | `0x77B79C2D` | `0x2D XOR 0x34 = 0x19` | `0x646BA8C0` | `0x641C1F5C` |
| `5` (0x35) | `0x641C1F5C` | `0x5C XOR 0x35 = 0x69` | `0x346ED9FC` | `0x340AC5E3` |
| `6` (0x36) | `0x340AC5E3` | `0xE3 XOR 0x36 = 0xD5` | `0xF6B9265B` | `0xF68D2C9E` |
| `7` (0x37) | `0xF68D2C9E` | `0x9E XOR 0x37 = 0xA9` | `0xAF0A1B4C` | `0xAFFC9660` |
| `8` (0x38) | `0xAFFC9660` | `0x60 XOR 0x38 = 0x58` | `0x65B0D9C6` | `0x651F2550` |
| `9` (0x39) | `0x651F2550` | `0x50 XOR 0x39 = 0x69` | `0x346ED9FC` | `0x340BC6D9` |

The final XOR gives `0x340BC6D9 XOR 0xFFFFFFFF = 0xCBF43926`, the published check value. The bitwise CRC reaches the same register after the first byte, `0x7C231048`, in 8 clocks instead of one lookup.

## Complexity

| Operation | Time | Space |
|-----------|------|-------|
| `long_division` | O(n r): one subtraction of `r + 1` bits per 1 in the quotient | O(n + r) |
| `shift_register` | O(n) clocks | O(r) |
| `Crc.update`, `checksum` | O(8 n) clocks for `n` bytes | O(1) |
| `crc32_bitwise` | O(8 n) clocks | O(1) |
| `make_crc32_table` | 2048 clocks, once | 256 entries |
| `crc32_table_driven` | O(n): one lookup per byte | O(1) beyond the table |
| `crc32_forge` | O(len(prefix)), then 4 backward steps | O(1) |

The Python tests count the work through the module-level helpers: `crc32_table_driven` makes exactly `n` table lookups and no clock, `crc32_bitwise` and `checksum` make `8 n` clocks, the table costs `256 * 8` clocks once and nothing per call, and `long_division` subtracts once per 1 in the quotient. On the machine these numbers were measured on, Python's table-driven CRC-32 takes about 110 nanoseconds per byte and the bitwise one about ten times as long; `zlib.crc32`, written in C, is more than a hundred times faster than both.

## When to Use

- **Detecting accidental damage** in storage and on links: frames, packets, files. Damage that flips neighbouring bits, a burst, is always caught when it spans at most `r` bits.
- **Cheap in hardware and software:** a shift register with a few XOR gates, or one table lookup per byte.
- **Streaming:** the CRC is updated piece by piece, so data never needs to be held in memory at once.
- **Choose the standard the other side uses.** The parameters must match exactly; the check value of `123456789` tells you whether they do.
- Not for **correcting** errors: use a Hamming code for one flipped bit, or Reed-Solomon for damaged bytes. Not for **authenticating** data: anyone can forge a CRC, so use a cryptographic hash or a message authentication code.

## Cyclic Redundancy Check vs. Alternatives

| Method | Check bits | Detects | Corrects | Safe against forgery |
|--------|-----------|---------|----------|----------------------|
| one parity bit (CRC with `G = x + 1`) | 1 | any odd number of flips | nothing | no |
| sum of the bytes, mod 256 | 8 | a single changed byte, but not two bytes swapped | nothing | no |
| CRC-8 | 8 | every burst of up to 8 bits, every odd number of flips (SMBUS), two flips within 127 bits | nothing | no |
| CRC-32 | 32 | every burst of up to 32 bits, two flips within `2^32 - 1` bits | nothing | no |
| Hamming code, SECDED | `r + 1` per `2^r - r - 1` bits | two flips per block | one flip per block | no |
| Reed-Solomon over bytes | `n - k` bytes | more damaged bytes, usually | `(n - k)/2` bytes | no |

A CRC with `G = x + 1` is a parity bit, and `x^3 + x + 1` on 7-bit codewords is the cyclic Hamming(7, 4) code. The sum of bytes cannot see two bytes trade places, because addition does not depend on order; the CRC multiplies each byte by a different power of `x`, so it does.

## Common Pitfalls

1. **Mixing the normal and the reflected form.** `0x04C11DB7` with a left-shifting register and `0xEDB88320` with a right-shifting one are the same CRC-32; mixing them gives another CRC.
2. **Forgetting `init` or `xorout`.** CRC-32/BZIP2 uses CRC-32's polynomial, `init` and `xorout` but no reflection, and gives `0xFC891918`, not `0xCBF43926`. Match all six parameters; the check value tells you when one is off.
3. **"CRC-16/CCITT" is several CRCs.** With the polynomial `0x1021`, initial value `0xFFFF` gives `0x29B1` (CCITT-FALSE) and initial value 0 gives `0x31C3` (XMODEM).
4. **The byte order of the appended CRC.** zlib's CRC-32 goes least significant byte first; then the CRC of the whole codeword is `0x2144DF1C`. CRC-16/CCITT-FALSE, which is not reflected, goes most significant byte first, and then the CRC of the whole codeword is 0.
5. **Expecting odd-error detection from CRC-32.** Its generator has no `(x + 1)` factor. CRC-32C and the 16-bit CRCs above have one.
6. **Long frames.** The two-bit guarantee holds only up to the period of the generator: 32767 bits for the 16-bit CRCs.
7. **Chaining with the register instead of the CRC.** Pass the previous CRC (`value`), which the function turns back into its register; passing the raw register starts from the wrong state.
8. **Using a CRC as a security check.** `crc32_forge` gives any message any CRC-32 by appending four bytes.

## Implementations

| Language | Folder | Main file | Notes |
|----------|--------|-----------|-------|
| Python | [Python/](Python/) | `cyclic_redundancy_check.py` | `long_division` (a `Division` named tuple), `shift_register`, `reflect`, `CrcParams` with nine standards in `STANDARDS`, the `Crc` class with `update` and `value`, `checksum`, `crc32_bitwise`, `crc32_table_driven` with `CRC32_TABLE`, `crc32_forge`; the helpers `_shift_in`, `_reflected_step` and `_subtract` sit at module level so the tests can count them |
| C++ | [C++/](C++/) | `cyclic_redundancy_check.cpp` | `longDivision` (`Division`), `shiftRegister`, `reflect`, `CrcParams` and `kStandards`, the `Crc` class, `checksum`, `crc32Bitwise`, `crc32TableDriven` with `kCrc32Table`, `crc32Forge`; `uint64_t` registers and `uint32_t` for CRC-32; throws `std::invalid_argument` |
| Go | [Go/](Go/) | `main.go` | `LongDivision`, `ShiftRegister`, `Reflect`, `CrcParams` and `Standards`, `NewCrc` with `Update` and `Value`, `Checksum`, `CRC32Bitwise`, `CRC32TableDriven` with `CRC32Table`, `CRC32Forge`; `uint64` registers and `uint32` for CRC-32; errors wrap `ErrGenerator`, `ErrNotBit`, `ErrWidth`, `ErrValue` |

The three agree bit for bit: the C++ and Go tests pin 52 values computed by the Python code (the CRC of `123456789`, of no bytes and of random data for every standard, more CRC-32 values, nine long divisions, four forged suffixes and seven table entries), and every language checks the long division against the shift register, the check values, the incremental use, the forged collision and the detection guarantees.

## Practice Problems

- [Reverse Bits (LeetCode 190)](https://leetcode.com/problems/reverse-bits/): reverse the 32 bits of a word, what `refin` and `refout` do and what turns `0x04C11DB7` into `0xEDB88320`.
- [Binary Prefix Divisible By 5 (LeetCode 1018)](https://leetcode.com/problems/binary-prefix-divisible-by-5/): keep only the remainder as each bit arrives, the shift register's idea, with integers mod 5 instead of polynomials.
- [Xor Pyramid Peak (CSES 2419)](https://cses.fi/problemset/task/2419): each row up is the row below times `(1 + x)` over GF(2), so the top is the XOR of the numbers whose coefficient in `(1 + x)^(n-1)` is 1.
- [XOR Sum of Arrays (AtCoder ABC 274 Ex)](https://atcoder.jp/contests/abc274/tasks/abc274_h): compare XORs of subarrays with a hash that is linear over XOR, as a CRC is: polynomials over GF(2) reduced by a fixed polynomial.

## Related

- [Hamming Code](../Hamming_Code/): the previous topic of this category; it corrects one flipped bit, where a CRC only detects, and a CRC with a primitive generator on a short codeword is a cyclic Hamming code.
- [Galois Field GF(2^8)](../Galois_Field/): the same polynomials over GF(2), reduced by a fixed polynomial of degree 8 to make a field of bytes.
- [Reed-Solomon Codes](../Reed_Solomon/): also a remainder of polynomial division, over GF(2^8), with enough check bytes to repair damage.
- [Bit Manipulation](../../../Problem_Patterns/Bit_Manipulation/): shifts, XOR, masks and bit reversal, the operations a CRC is made of.
