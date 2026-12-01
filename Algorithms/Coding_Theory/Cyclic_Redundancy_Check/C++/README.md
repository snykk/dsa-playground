# Cyclic Redundancy Check -- C++ Implementation

The CRC in three steps, as in Python: long division on bits, the shift register, and the parametrised CRC of the Rocksoft model with nine standard CRCs, plus CRC-32 bitwise and table-driven and a forged collision. See the [topic README](../README.md) for the bit order, the traces and what a CRC detects.

## Files

| File | Contents |
|------|----------|
| `cyclic_redundancy_check.cpp` | `kMaxWidth`, `kCrc32Poly`, `kCrc32PolyReflected`, `Division`, `CrcParams` and the nine standards in `kStandards`, `longDivision`, `shiftRegister`, `reflect`, the `Crc` class, `checksum`, `makeCrc32Table` and `kCrc32Table`, `crc32Bitwise`, `crc32TableDriven`, `crc32Forge`, helpers in `crc_detail`, and a demo `main()` (compiled out with `-DIS_TEST_BUILD`) |
| `cyclic_redundancy_check_test.cpp` | assert-based tests: the 52 values the Python code computes (CRCs of every standard, long divisions, forged suffixes, table entries); the worked division and the identity message times `x^r` = quotient times generator + remainder; long division against the shift register; every check value and the parametrised CRC against the long division; the incremental use at every split; bitwise against table-driven for every byte value; the residue and the linearity; the forged collision; the detection guarantees, exhaustive on CRC-8 and on `x^3 + x + 1`, sampled on CRC-16 and CRC-32 codewords; the errors |

## API

| Member | Description |
|--------|-------------|
| `Division longDivision(const std::vector<int>& message, const std::vector<int>& generator)` | `quotient` and `remainder`, bits highest power first; the generator includes its leading 1; O(n r) |
| `std::vector<int> shiftRegister(const std::vector<int>& message, const std::vector<int>& generator)` | the remainder from a 64-bit register; generators of degree 1 to 64; O(n) |
| `uint64_t reflect(uint64_t value, int width)` | the low `width` bits in the opposite order |
| `struct CrcParams { std::string name; int width; uint64_t poly, init; bool refin, refout; uint64_t xorout, check; }` | `kCrc5Usb`, `kCrc8Smbus`, `kCrc16Arc`, `kCrc16CcittFalse`, `kCrc16Xmodem`, `kCrc32`, `kCrc32Bzip2`, `kCrc32c`, `kCrc64Xz`, all in `kStandards` |
| `explicit Crc(const CrcParams&)`, `Crc& update(std::string_view)`, `uint64_t value() const` | a running CRC; `value()` leaves the state alone; O(8 n) |
| `uint64_t checksum(std::string_view data, const CrcParams&)` | `Crc(params).update(data).value()` |
| `uint32_t crc32Bitwise(std::string_view data, uint32_t crc = 0)` | CRC-32, 8 clocks per byte; `crc` is the CRC of earlier data |
| `uint32_t crc32TableDriven(std::string_view data, uint32_t crc = 0)` | CRC-32, one lookup in `kCrc32Table` per byte |
| `std::array<uint32_t, 256> makeCrc32Table()` | the table |
| `std::string crc32Forge(std::string_view prefix, uint32_t target)` | the 4 bytes that give the CRC-32 `target` |

Errors throw `std::invalid_argument` with the same messages as Python: a bit other than 0 or 1, a generator shorter than 2 bits or starting with 0, a degree above 64 in `shiftRegister`, a width outside 1 to 64, and a `poly`, `init`, `xorout`, `check` or `value` that does not fit in `width` bits.

## C++-Specific Notes

- **Width 64 without undefined behaviour.** The register is a `uint64_t`; the mask of a 64-bit CRC is `~uint64_t{0}`, set apart, because `uint64_t{1} << 64` is undefined. The top bit is `uint64_t{1} << (width - 1)`, formed only after the width is checked. The tests run CRC-64/XZ, a generator of degree 64 in `shiftRegister`, and the widths `INT_MIN` and `INT_MAX`.
- **Report, do not mask.** A `poly` of `0x1FF` for an 8-bit CRC throws `poly = 0x1FF does not fit in 8 bits` instead of losing its top bit.
- **`uint32_t` for CRC-32.** The CRC-32 functions and the table use `uint32_t`, so their values cannot leave 32 bits and no range check is needed; the parametrised CRC returns a `uint64_t`.
- **Bytes.** Data is a `std::string_view`; each `char` is read as `unsigned char`, so bytes above 127 and zero bytes inside the data work. The tests build data with embedded zeros.
- **GCC and Clang.** On Linux `uint64_t` is `unsigned long` and on macOS `unsigned long long`; the code never mixes the two in a braced list or in `std::min`, and the test compiles with GCC 14 and Clang, with and without `-fsanitize=address,undefined`.

## How to Run

```bash
g++ -std=c++17 -O2 -Wall -DIS_TEST_BUILD cyclic_redundancy_check_test.cpp -o test && ./test
g++ -std=c++17 -O2 cyclic_redundancy_check.cpp -o demo && ./demo
```

## Key Takeaways

- Handle width 64 apart: a shift by the full width of the type is undefined behaviour.
- The table-driven CRC-32 equals the bitwise one for every byte value; the table is the 8 clocks done in advance.
- Report a parameter wider than the CRC rather than masking it.
