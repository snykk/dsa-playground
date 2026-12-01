// Cyclic Redundancy Check (Go)
//
// A CRC treats a message as a polynomial over GF(2), where adding is XOR: the bits 1101 are
// x^3 + x^2 + 1. To protect a message M(x) with a generator G(x) of degree r, append r zero bits,
// divide by G(x) and keep the remainder: those r bits are the CRC. The codeword is then a
// multiple of G(x), and a nonzero remainder at the receiver means the data changed.
//
// The same three steps as the Python and C++ versions:
//   - LongDivision: the teaching form, on bits, the generator XORed in under every leading 1;
//   - ShiftRegister: the same remainder from an r-bit register, one message bit per clock;
//   - the parametrised CRC of the Rocksoft model (width, poly, init, refin, refout, xorout):
//     Crc and Checksum, bit by bit; and CRC-32 (zlib, gzip, PNG, Ethernet) bitwise and with a
//     256-entry table, plus CRC32Forge, which finds the 4 bytes that give any chosen CRC-32.
//
// Bits are written highest power first and a generator includes its leading x^r term (1011 is
// x^3 + x + 1). CrcParams.Poly leaves that term out: CRC-32 is width 32, poly 0x04C11DB7, and
// 0xEDB88320 is the same polynomial reflected. Widths run from 1 to 64 in a uint64 register; a
// Poly, Init, XorOut or Check wider than the CRC is reported, not masked. Invalid input returns
// an error wrapping ErrGenerator, ErrNotBit, ErrWidth or ErrValue.
package main

import (
	"errors"
	"fmt"
	"strings"
)

// MaxWidth is the widest CRC (and the highest generator degree for ShiftRegister): 64 bits.
const MaxWidth = 64

// CRC-32 without its x^32 term: normal form (highest power first) and reflected.
const (
	CRC32Poly          uint32 = 0x04C11DB7
	CRC32PolyReflected uint32 = 0xEDB88320
)

var (
	// ErrGenerator is returned for a generator shorter than 2 bits, one that does not start
	// with 1, or (ShiftRegister) one of degree above 64.
	ErrGenerator = errors.New("invalid generator")
	// ErrNotBit is returned for a value other than 0 or 1.
	ErrNotBit = errors.New("not a bit")
	// ErrWidth is returned for a width outside 1..64.
	ErrWidth = errors.New("unsupported width")
	// ErrValue is returned for a Poly, Init, XorOut, Check or value wider than the CRC.
	ErrValue = errors.New("value too wide")
)

// Division is the result of LongDivision; both are written highest power first.
type Division struct {
	// Quotient has one bit per message bit: 1 where the generator was XORed in under it.
	Quotient []int
	// Remainder is the r bits left after the last subtraction: the CRC.
	Remainder []int
}

// CrcParams is a CRC in the Rocksoft model, the format of the catalogue of standard CRCs.
type CrcParams struct {
	Name   string
	Width  int    // 1 to 64
	Poly   uint64 // the generator without its x^Width term
	Init   uint64 // the register before the first bit
	RefIn  bool   // read each byte from its lowest bit
	RefOut bool   // reverse the register before the final XOR
	XorOut uint64 // XORed into the register at the end
	Check  uint64 // the published CRC of "123456789"; not used to compute
}

// The standard CRCs, with their published check values.
var (
	CRC5USB         = CrcParams{"CRC-5/USB", 5, 0x05, 0x1F, true, true, 0x1F, 0x19}
	CRC8SMBUS       = CrcParams{"CRC-8/SMBUS", 8, 0x07, 0x00, false, false, 0x00, 0xF4}
	CRC16ARC        = CrcParams{"CRC-16/ARC", 16, 0x8005, 0x0000, true, true, 0x0000, 0xBB3D}
	CRC16CCITTFalse = CrcParams{"CRC-16/CCITT-FALSE", 16, 0x1021, 0xFFFF, false, false, 0x0000, 0x29B1}
	CRC16XModem     = CrcParams{"CRC-16/XMODEM", 16, 0x1021, 0x0000, false, false, 0x0000, 0x31C3}
	CRC32           = CrcParams{"CRC-32", 32, 0x04C11DB7, 0xFFFFFFFF, true, true, 0xFFFFFFFF, 0xCBF43926}
	CRC32BZIP2      = CrcParams{"CRC-32/BZIP2", 32, 0x04C11DB7, 0xFFFFFFFF, false, false, 0xFFFFFFFF, 0xFC891918}
	CRC32C          = CrcParams{"CRC-32C", 32, 0x1EDC6F41, 0xFFFFFFFF, true, true, 0xFFFFFFFF, 0xE3069283}
	CRC64XZ         = CrcParams{"CRC-64/XZ", 64, 0x42F0E1EBA9EA3693, 0xFFFFFFFFFFFFFFFF, true, true, 0xFFFFFFFFFFFFFFFF, 0x995DC9BBDF1939FA}
	Standards       = []CrcParams{CRC5USB, CRC8SMBUS, CRC16ARC, CRC16CCITTFalse, CRC16XModem, CRC32, CRC32BZIP2, CRC32C, CRC64XZ}
)

func checkBits(bits []int, what string) error {
	for i, b := range bits {
		if b != 0 && b != 1 {
			return fmt.Errorf("%s[%d] = %d is not a bit: every bit must be 0 or 1: %w", what, i, b, ErrNotBit)
		}
	}
	return nil
}

// checkGenerator checks the bits first, then the length (degree 1 or more), then the leading 1.
func checkGenerator(generator []int) error {
	if err := checkBits(generator, "generator"); err != nil {
		return err
	}
	if len(generator) < 2 {
		return fmt.Errorf("the generator has %d bits, but a generator needs at least 2 (degree 1 or more): %w", len(generator), ErrGenerator)
	}
	if generator[0] != 1 {
		return fmt.Errorf("the generator starts with 0, but its first bit is the x^%d term and must be 1: %w", len(generator)-1, ErrGenerator)
	}
	return nil
}

func checkWidth(width int) error {
	if width < 1 || width > MaxWidth {
		return fmt.Errorf("width = %d: a CRC here is 1 to %d bits wide: %w", width, MaxWidth, ErrWidth)
	}
	return nil
}

// checkFits reports a value wider than the CRC instead of masking it; width is already checked.
func checkFits(value uint64, width int, what string) error {
	if width < 64 && value>>uint(width) != 0 {
		return fmt.Errorf("%s = 0x%X does not fit in %d bits: %w", what, value, width, ErrValue)
	}
	return nil
}

// maskOf is all ones in the low width bits; 1<<64 is 0 in Go, so width 64 is handled apart.
func maskOf(width int) uint64 {
	if width == 64 {
		return ^uint64(0)
	}
	return uint64(1)<<uint(width) - 1
}

// shiftIn is one clock of the register: the bit falling out of the top, XORed with the
// incoming bit, decides whether poly is XORed in after the shift.
func shiftIn(reg uint64, bit int, top, mask, poly uint64) uint64 {
	feedback := bit
	if reg&top != 0 {
		feedback ^= 1
	}
	reg = (reg << 1) & mask
	if feedback == 1 {
		reg ^= poly
	}
	return reg
}

// LongDivision divides message(x) * x^r by generator(x) over GF(2), on bits: O(n r). The
// message gets r zeros appended; for each message bit from the left, a running 1 means XOR the
// generator in under it (quotient bit 1), a 0 means skip it. The r bits left are the remainder,
// the CRC. The generator is checked first, then the message.
func LongDivision(message, generator []int) (Division, error) {
	if err := checkGenerator(generator); err != nil {
		return Division{}, err
	}
	if err := checkBits(message, "message"); err != nil {
		return Division{}, err
	}
	r, n := len(generator)-1, len(message)
	bits := make([]int, n+r)
	copy(bits, message)
	quotient := make([]int, n)
	for i := 0; i < n; i++ {
		if bits[i] == 1 {
			quotient[i] = 1
			for j, g := range generator {
				bits[i+j] ^= g
			}
		}
	}
	return Division{Quotient: quotient, Remainder: bits[n:]}, nil
}

// ShiftRegister returns the same remainder from an r-bit register, one message bit per clock
// and no zeros appended: O(n). Generators of degree 1 to 64.
func ShiftRegister(message, generator []int) ([]int, error) {
	if err := checkGenerator(generator); err != nil {
		return nil, err
	}
	if err := checkBits(message, "message"); err != nil {
		return nil, err
	}
	r := len(generator) - 1
	if r > MaxWidth {
		return nil, fmt.Errorf("the generator has degree %d, but the register holds at most %d bits: %w", r, MaxWidth, ErrGenerator)
	}
	var poly uint64
	for _, g := range generator[1:] {
		poly = poly<<1 | uint64(g)
	}
	top, mask := uint64(1)<<uint(r-1), maskOf(r)
	var reg uint64
	for _, bit := range message {
		reg = shiftIn(reg, bit, top, mask, poly)
	}
	out := make([]int, r)
	for i := range out {
		out[i] = int(reg >> uint(r-1-i) & 1)
	}
	return out, nil
}

// Reflect returns the low width bits of value in the opposite order. It returns an error for a
// width outside 1..64 or a value that does not fit in width bits.
func Reflect(value uint64, width int) (uint64, error) {
	if err := checkWidth(width); err != nil {
		return 0, err
	}
	if err := checkFits(value, width, "value"); err != nil {
		return 0, err
	}
	return reflectBits(value, width), nil
}

func reflectBits(value uint64, width int) uint64 {
	var out uint64
	for i := 0; i < width; i++ {
		out = out<<1 | value&1
		value >>= 1
	}
	return out
}

// Crc is a running CRC with any parameters: Update with data in pieces, read Value at any
// time. One clock per bit, O(8 n).
type Crc struct {
	params    CrcParams
	top, mask uint64
	reg       uint64
}

// NewCrc checks the parameters: an error wrapping ErrWidth for a width outside 1..64, or
// ErrValue for a Poly, Init, XorOut or Check that does not fit in Width bits.
func NewCrc(p CrcParams) (*Crc, error) {
	if err := checkWidth(p.Width); err != nil {
		return nil, err
	}
	for _, f := range []struct {
		name  string
		value uint64
	}{{"poly", p.Poly}, {"init", p.Init}, {"xorout", p.XorOut}, {"check", p.Check}} {
		if err := checkFits(f.value, p.Width, f.name); err != nil {
			return nil, err
		}
	}
	return &Crc{params: p, top: uint64(1) << uint(p.Width-1), mask: maskOf(p.Width), reg: p.Init}, nil
}

// Update feeds bytes and returns the Crc, so calls chain.
func (c *Crc) Update(data []byte) *Crc {
	for _, b := range data {
		byteValue := uint64(b)
		if c.params.RefIn {
			byteValue = reflectBits(byteValue, 8)
		}
		for i := 7; i >= 0; i-- {
			c.reg = shiftIn(c.reg, int(byteValue>>uint(i)&1), c.top, c.mask, c.params.Poly)
		}
	}
	return c
}

// Value is the CRC of everything fed so far; the running state does not change.
func (c *Crc) Value() uint64 {
	reg := c.reg
	if c.params.RefOut {
		reg = reflectBits(reg, c.params.Width)
	}
	return reg ^ c.params.XorOut
}

// Params returns the parameters.
func (c *Crc) Params() CrcParams { return c.params }

// Checksum is the CRC of data with the given parameters.
func Checksum(data []byte, p CrcParams) (uint64, error) {
	c, err := NewCrc(p)
	if err != nil {
		return 0, err
	}
	return c.Update(data).Value(), nil
}

// reflectedStep is one clock of the reflected CRC-32 register: shift right, and XOR 0xEDB88320
// when the bit shifted out was 1.
func reflectedStep(reg uint32) uint32 {
	if reg&1 != 0 {
		return reg>>1 ^ CRC32PolyReflected
	}
	return reg >> 1
}

// MakeCRC32Table builds the 256 entries: table[i] is the register after 8 clocks from i.
func MakeCRC32Table() [256]uint32 {
	var table [256]uint32
	for i := range table {
		reg := uint32(i)
		for k := 0; k < 8; k++ {
			reg = reflectedStep(reg)
		}
		table[i] = reg
	}
	return table
}

// CRC32Table is the table CRC32TableDriven reads.
var CRC32Table = MakeCRC32Table()

// indexOfTop: the top byte of CRC32Table[i] is different for every i, so it names i.
var indexOfTop = func() [256]uint8 {
	var out [256]uint8
	for i, entry := range CRC32Table {
		out[entry>>24] = uint8(i)
	}
	return out
}()

// CRC32Bitwise is CRC-32 one bit at a time, O(8 n): the register starts at crc XOR 0xFFFFFFFF,
// takes each byte into its low bits and clocks 8 times; the result is the register XOR
// 0xFFFFFFFF. crc is the CRC of the data before (0 to start), so
// CRC32Bitwise(b, CRC32Bitwise(a, 0)) == CRC32Bitwise(a+b, 0).
func CRC32Bitwise(data []byte, crc uint32) uint32 {
	reg := crc ^ 0xFFFFFFFF
	for _, b := range data {
		reg ^= uint32(b)
		for k := 0; k < 8; k++ {
			reg = reflectedStep(reg)
		}
	}
	return reg ^ 0xFFFFFFFF
}

// CRC32TableDriven is CRC-32 with one table lookup per byte, O(n); equal to CRC32Bitwise.
func CRC32TableDriven(data []byte, crc uint32) uint32 {
	reg := crc ^ 0xFFFFFFFF
	for _, b := range data {
		reg = reg>>8 ^ CRC32Table[byte(reg)^b]
	}
	return reg ^ 0xFFFFFFFF
}

// CRC32Forge returns the 4 bytes that, appended to prefix, make the CRC-32 equal target: run
// four zero-byte table steps backwards from the target register (the top byte of an entry
// names its index), then XOR with the register after the prefix. O(len(prefix)).
func CRC32Forge(prefix []byte, target uint32) []byte {
	start := CRC32TableDriven(prefix, 0) ^ 0xFFFFFFFF
	reg := target ^ 0xFFFFFFFF
	for k := 0; k < 4; k++ {
		index := uint32(indexOfTop[reg>>24])
		reg = (reg^CRC32Table[index])<<8 | index
	}
	p := reg ^ start
	return []byte{byte(p), byte(p >> 8), byte(p >> 16), byte(p >> 24)}
}

func bitsText(bits []int) string {
	var b strings.Builder
	for _, x := range bits {
		b.WriteByte(byte('0' + x))
	}
	return b.String()
}

func bitsOf(s string) []int {
	out := make([]int, len(s))
	for i := range s {
		out[i] = int(s[i] - '0')
	}
	return out
}

func main() {
	message, generator := bitsOf("11010011101100"), bitsOf("1011")
	div, _ := LongDivision(message, generator)
	fmt.Printf("long division: %s + 000 divided by 1011 -> quotient %s, remainder %s\n", bitsText(message), bitsText(div.Quotient), bitsText(div.Remainder))
	rem, _ := ShiftRegister(message, generator)
	fmt.Printf("shift register: remainder %s\n", bitsText(rem))

	data := []byte("123456789")
	fmt.Printf("CRC-32 of \"123456789\": bitwise 0x%08X, table-driven 0x%08X\n", CRC32Bitwise(data, 0), CRC32TableDriven(data, 0))
	for _, p := range Standards {
		v, _ := Checksum(data, p)
		digits := (p.Width + 3) / 4
		fmt.Printf("%-20s check 0x%0*X (published 0x%0*X)\n", p.Name, digits, v, digits, p.Check)
	}
	fmt.Printf("in two pieces: 0x%08X\n", CRC32TableDriven([]byte("56789"), CRC32TableDriven([]byte("1234"), 0)))

	sent := []byte("Pay Alice 100 euros.")
	prefix := []byte("Pay Mallory 900 euros.")
	forged := append(append([]byte(nil), prefix...), CRC32Forge(prefix, CRC32TableDriven(sent, 0))...)
	fmt.Printf("%q and %q: both have CRC-32 0x%08X 0x%08X\n", sent, forged, CRC32TableDriven(sent, 0), CRC32TableDriven(forged, 0))
}
