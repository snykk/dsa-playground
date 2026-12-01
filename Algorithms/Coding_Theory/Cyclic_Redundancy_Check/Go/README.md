# Cyclic Redundancy Check -- Go Implementation

The CRC in three steps, as in Python: long division on bits, the shift register, and the parametrised CRC of the Rocksoft model with nine standard CRCs, plus CRC-32 bitwise and table-driven and a forged collision, with errors instead of exceptions. See the [topic README](../README.md) for the bit order, the traces and what a CRC detects.

## Files

| File | Contents |
|------|----------|
| `main.go` | `MaxWidth`, `CRC32Poly`, `CRC32PolyReflected`, the errors `ErrGenerator`, `ErrNotBit`, `ErrWidth` and `ErrValue`, `Division`, `CrcParams` and the nine standards in `Standards`, `LongDivision`, `ShiftRegister`, `Reflect`, `Crc` with `NewCrc`, `Update`, `Value` and `Params`, `Checksum`, `MakeCRC32Table` and `CRC32Table`, `CRC32Bitwise`, `CRC32TableDriven`, `CRC32Forge`, and a demo in `main` |
| `main_test.go` | the 52 values the Python code computes; the worked division and the identity message times `x^r` = quotient times generator + remainder; long division against the shift register; every check value and the parametrised CRC against the long division; CRC-32, CRC-32C and CRC-64/XZ against `hash/crc32` and `hash/crc64`; the incremental use at every split; bitwise against table-driven for every byte value; the residue and the linearity; the forged collision; the detection guarantees, exhaustive on CRC-8 and on `x^3 + x + 1`, sampled on CRC-16 and CRC-32 codewords; the errors |
| `go.mod` | module file (Go 1.21) |

## API

| Function | Description |
|----------|-------------|
| `LongDivision(message, generator []int) (Division, error)` | `Quotient` and `Remainder`, bits highest power first; the generator includes its leading 1; O(n r) |
| `ShiftRegister(message, generator []int) ([]int, error)` | the remainder from a 64-bit register; generators of degree 1 to 64; O(n) |
| `Reflect(value uint64, width int) (uint64, error)` | the low `width` bits in the opposite order |
| `CrcParams{Name, Width, Poly, Init, RefIn, RefOut, XorOut, Check}` | `CRC5USB`, `CRC8SMBUS`, `CRC16ARC`, `CRC16CCITTFalse`, `CRC16XModem`, `CRC32`, `CRC32BZIP2`, `CRC32C`, `CRC64XZ`, all in `Standards` |
| `NewCrc(p CrcParams) (*Crc, error)`, `(*Crc).Update(data []byte) *Crc`, `(*Crc).Value() uint64` | a running CRC; `Value` leaves the state alone; O(8 n) |
| `Checksum(data []byte, p CrcParams) (uint64, error)` | the CRC of `data` |
| `CRC32Bitwise(data []byte, crc uint32) uint32` | CRC-32, 8 clocks per byte; `crc` is the CRC of earlier data, 0 to start |
| `CRC32TableDriven(data []byte, crc uint32) uint32` | CRC-32, one lookup in `CRC32Table` per byte |
| `MakeCRC32Table() [256]uint32` | the table |
| `CRC32Forge(prefix []byte, target uint32) []byte` | the 4 bytes that give the CRC-32 `target` |

Errors wrap one of four sentinels, so callers test them with `errors.Is`: `ErrNotBit` for a bit other than 0 or 1; `ErrGenerator` for a generator shorter than 2 bits, starting with 0, or of degree above 64 in `ShiftRegister`; `ErrWidth` for a width outside 1 to 64; `ErrValue` for a `Poly`, `Init`, `XorOut`, `Check` or value that does not fit in `Width` bits. The message starts like the Python one: `poly = 0x1FF does not fit in 8 bits: value too wide`.

## Go-Specific Notes

- **Width 64.** In Go `uint64(1) << 64` is 0 rather than undefined, which would still give a wrong mask, so `maskOf` returns `^uint64(0)` for width 64. The tests run CRC-64/XZ, a generator of degree 64 and the widths `math.MinInt` and `math.MaxInt`.
- **The standard library agrees.** `hash/crc32` (IEEE and Castagnoli) and `hash/crc64` (ECMA) compute CRC-32, CRC-32C and CRC-64/XZ; the tests compare all three, and `CRC32Table` with `crc32.IEEETable` entry by entry.
- **Unsigned types.** `uint32` for CRC-32 and `uint64` for the parametrised CRC, so no value leaves its width; the checks only reject parameters wider than the CRC.
- `CRC32Forge` returns a new 4-byte slice; `Update` returns the same `*Crc`, so calls chain.

## How to Run

```bash
go test ./...
go run .
```

## Key Takeaways

- `errors.Is(err, ErrValue)` and its siblings tell the kinds of bad input apart.
- Go's own `hash/crc32` and `hash/crc64` are the same CRCs as this code, bit for bit.
- The table-driven CRC-32 is one lookup per byte; the forged suffix shows why a CRC is no defence against tampering.
