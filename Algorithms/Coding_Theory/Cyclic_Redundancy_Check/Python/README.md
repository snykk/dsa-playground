# Cyclic Redundancy Check -- Python Implementation

The CRC in three steps, each checked against the one before: long division on bits, the shift register, and the parametrised CRC of the Rocksoft model with nine standard CRCs, plus CRC-32 bitwise and table-driven and a forged collision. See the [topic README](../README.md) for the bit order, the traces and what a CRC detects.

## Files

| File | Contents |
|------|----------|
| `cyclic_redundancy_check.py` | `Division`, `long_division`, `shift_register`, `reflect`, `CrcParams` and the nine standards in `STANDARDS`, the `Crc` class, `checksum`, `CRC32_POLY`, `CRC32_POLY_REFLECTED`, `make_crc32_table` and `CRC32_TABLE`, `crc32_bitwise`, `crc32_table_driven`, `crc32_forge`; the module-level helpers `_subtract`, `_shift_in` and `_reflected_step`; a demo `main()` |
| `cyclic_redundancy_check_test.py` | 63 `unittest` tests: the worked division, the identity message times `x^r` = quotient times generator + remainder, long division against the shift register on every message up to 10 bits and 500 random ones; every published check value, the parametrised CRC against the long division and against `zlib`, `binascii.crc_hqx` and an `.xz` file's CRC-64; the incremental use at every split; CRC-32 bitwise and table-driven against `zlib.crc32` on 137 seeded inputs up to 10007 bytes; the table for every byte value; the residue, the linearity and the gzip trailer; the forged collision; the detection guarantees, exhaustive on CRC-8 and on `x^3 + x + 1`, sampled on CRC-16 and CRC-32 codewords; the errors; a count of the clocks and lookups; the 52 values the C++ and Go tests pin |

## API

| Call | Result |
|------|--------|
| `long_division(message, generator)` | `Division(quotient, remainder)`, lists of bits, highest power first; the generator includes its leading 1; O(n r) |
| `shift_register(message, generator)` | the remainder as a list of `r` bits, equal to `long_division(...).remainder`; generators of degree 1 to 64; O(n) |
| `reflect(value, width)` | the low `width` bits of `value` in the opposite order; `width` 1 to 64 |
| `CrcParams(name, width, poly, init, refin, refout, xorout, check)` | a named tuple; `CRC5_USB`, `CRC8_SMBUS`, `CRC16_ARC`, `CRC16_CCITT_FALSE`, `CRC16_XMODEM`, `CRC32`, `CRC32_BZIP2`, `CRC32C`, `CRC64_XZ`, all in `STANDARDS` |
| `Crc(params)` | a running CRC: `update(data)` returns the object, `value()` the CRC so far without changing the state; O(8 n) |
| `checksum(data, params)` | `Crc(params).update(data).value()` |
| `crc32_bitwise(data, value=0)` | CRC-32, 8 clocks per byte; `value` is the CRC of earlier data, as in `zlib.crc32` |
| `crc32_table_driven(data, value=0)` | CRC-32, one lookup in `CRC32_TABLE` per byte |
| `make_crc32_table()` | the 256 entries of `CRC32_TABLE` |
| `crc32_forge(prefix, target)` | the 4 bytes that, appended to `prefix`, give the CRC-32 `target` |

Errors: `ValueError` for a bit other than 0 or 1, a generator shorter than 2 bits or starting with 0, a degree above 64 in `shift_register`, a width outside 1 to 64, and a `poly`, `init`, `xorout`, `check`, `value` or `target` that does not fit; `TypeError` for data that is not bytes-like and a width that is not an int.

```python
long_division([1, 1, 0, 1, 0, 0, 1, 1, 1, 0, 1, 1, 0, 0], [1, 0, 1, 1])
# Division(quotient=[1, 1, 1, 1, 0, 0, 0, 1, 1, 1, 1, 1, 0, 0], remainder=[1, 0, 0])
checksum(b"123456789", CRC16_CCITT_FALSE)                  # 0x29B1
crc32_table_driven(b"56789", crc32_table_driven(b"1234"))  # 0xCBF43926
crc32_forge(b"Pay Mallory 900 euros.", 0x894D9C4C)         # b'\x9c\xd2*\x88'
```

## Python-Specific Notes

- **Unbounded integers.** Python could hold a register of any width, but `width` stays 1 to 64 and `shift_register` stops at degree 64, as in C++ and Go, so the three languages accept the same inputs. A value wider than the CRC raises `ValueError` instead of being masked, which a C++ or Go cast would do silently.
- **Bytes-like data.** `bytes`, `bytearray` and `memoryview` work (the data is read through `memoryview(data).cast("B")`); a `str` raises `TypeError`, since a CRC is defined on bytes and the text's encoding is the caller's choice.
- **Bits.** `True` and `False` count as bits and come back as 1 and 0; `1.0` and `"1"` do not.
- **Counting the work.** `_subtract`, `_shift_in` and `_reflected_step` are module-level, and `crc32_table_driven` reads `CRC32_TABLE` at each call, so the tests swap in counting versions: `n` lookups and no clock for the table-driven CRC-32, `8 n` clocks for the bitwise one.
- **Speed.** On the machine the numbers were measured on, the table-driven CRC-32 takes about 110 nanoseconds per byte and the bitwise one about ten times as long; `zlib.crc32`, in C, is the one to use for real data.

## How to Run

```bash
cd "Algorithms/Coding_Theory/Cyclic_Redundancy_Check/Python"
python3 -m unittest cyclic_redundancy_check_test
python3 cyclic_redundancy_check.py
```

## Key Takeaways

- The CRC is the remainder of a polynomial division over GF(2), where subtracting is XOR.
- The shift register and the table are the same division, one bit or one byte per step.
- Six parameters define a standard CRC; the check value of `123456789` tells whether all six match.
