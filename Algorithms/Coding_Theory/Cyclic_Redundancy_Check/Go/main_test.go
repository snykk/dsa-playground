package main

import (
	"encoding/hex"
	"errors"
	"hash/crc32"
	"hash/crc64"
	"math"
	"math/bits"
	"math/rand"
	"reflect"
	"sort"
	"strings"
	"testing"
)

// The pinned cases (between the PINNED markers) were computed by the Python implementation
// (cyclic_redundancy_check.py). The rest checks long division against the shift register, the
// parametrised CRC against every published check value, against the long division and against
// Go's hash/crc32 and hash/crc64, the incremental use, the detection guarantees (exhaustive on
// CRC-8 and a toy generator, sampled on real CRC-16 and CRC-32 codewords), the forged
// collision and the edge cases.

type pinnedCrc struct {
	name  string
	data  string
	value uint64
}

type pinnedDivisionCase struct {
	message, generator, quotient, remainder string
}

type pinnedForgeCase struct {
	prefix string
	target uint32
	suffix string
}

// PINNED (generated from Python)
var pinnedCRC = []pinnedCrc{
	{"CRC-5/USB", "313233343536373839", 0x19},
	{"CRC-8/SMBUS", "313233343536373839", 0xF4},
	{"CRC-16/ARC", "313233343536373839", 0xBB3D},
	{"CRC-16/CCITT-FALSE", "313233343536373839", 0x29B1},
	{"CRC-16/XMODEM", "313233343536373839", 0x31C3},
	{"CRC-32", "313233343536373839", 0xCBF43926},
	{"CRC-32/BZIP2", "313233343536373839", 0xFC891918},
	{"CRC-32C", "313233343536373839", 0xE3069283},
	{"CRC-64/XZ", "313233343536373839", 0x995DC9BBDF1939FA},
	{"CRC-5/USB", "", 0x0},
	{"CRC-8/SMBUS", "", 0x0},
	{"CRC-16/ARC", "", 0x0},
	{"CRC-16/CCITT-FALSE", "", 0xFFFF},
	{"CRC-16/XMODEM", "", 0x0},
	{"CRC-32", "", 0x0},
	{"CRC-32/BZIP2", "", 0x0},
	{"CRC-32C", "", 0x0},
	{"CRC-64/XZ", "", 0x0},
	{"CRC-5/USB", "3a3007c9c7", 0x12},
	{"CRC-8/SMBUS", "1d77b7", 0xF6},
	{"CRC-16/ARC", "fd", 0x81C1},
	{"CRC-16/CCITT-FALSE", "f789", 0x97F8},
	{"CRC-16/XMODEM", "173f74", 0xED4B},
	{"CRC-32", "d2d6d7ad542caa7263d90f495d", 0x912E2FC5},
	{"CRC-32/BZIP2", "c0c1849e717389f1bf6b1f61752b242c30b93a03c9", 0x511CF901},
	{"CRC-32C", "0397cebda5541670346a6fc1d5ccf718bda518cddc", 0xD93F0DB6},
	{"CRC-64/XZ", "ea1e12dcf05e1fcdfd1d9b86d341a6f914132d4ade", 0xD41D5FE9FE3546CA},
	{"CRC-32", "00", 0xD202EF8D},
	{"CRC-32", "ff", 0xFF000000},
	{"CRC-32", "0000000000000000", 0x6522DF69},
	{"CRC-32", "ffffffff", 0xFFFFFFFF},
	{"CRC-32", "54686520717569636b2062726f776e20666f78206a756d7073206f76657220746865206c617a7920646f67", 0x414FA339},
}

var pinnedDivision = []pinnedDivisionCase{
	{"11010011101100", "1011", "11110001111100", "100"},
	{"", "1011", "", "000"},
	{"1", "11", "1", "1"},
	{"11010011101100100", "1011", "11110001111100000", "000"},
	{"10110", "100000111", "10110", "01100010"},
	{"11001100", "10010001", "11010111", "0100111"},
	{"01000100110010110001", "110001", "01111010000100101111", "11111"},
	{"011011110011000111010100", "10111", "011110011110100001001011", "0001"},
	{"00100011101011", "1110011", "00110101000110", "101010"},
}

var pinnedForge = []pinnedForgeCase{
	{"", 0x00000000, "9d0ad96d"},
	{"506179204d616c6c6f727920393030206575726f732e", 0x894D9C4C, "9cd22a88"},
	{"313233343536373839", 0xDEADBEEF, "e5e1d0cd"},
	{"471daab2992e569f006932", 0x3C19C840, "e8d08d61"},
}

var pinnedTable = [][2]uint32{{0x00, 0x00000000}, {0x01, 0x77073096}, {0x02, 0xEE0E612C}, {0x03, 0x990951BA}, {0x80, 0xEDB88320}, {0xCE, 0x7CDCEFB7}, {0xFF, 0x2D02EF8D}}

func bitsOfValue(value uint64, width int) []int {
	out := make([]int, width)
	for i := range out {
		out[i] = int(value >> uint(width-1-i) & 1)
	}
	return out
}

func valueOf(b []int) uint64 {
	var out uint64
	for _, x := range b {
		out = out<<1 | uint64(x)
	}
	return out
}

func randomBytes(rng *rand.Rand, n int) []byte {
	out := make([]byte, n)
	for i := range out {
		out[i] = byte(rng.Intn(256))
	}
	return out
}

func randomBits(rng *rand.Rand, n int) []int {
	out := make([]int, n)
	for i := range out {
		out[i] = rng.Intn(2)
	}
	return out
}

func byName(t *testing.T, name string) CrcParams {
	t.Helper()
	for _, p := range Standards {
		if p.Name == name {
			return p
		}
	}
	t.Fatalf("no standard %s", name)
	return CrcParams{}
}

func generatorBits(p CrcParams) []int { return append([]int{1}, bitsOfValue(p.Poly, p.Width)...) }

func mustDivide(t *testing.T, message, generator []int) Division {
	t.Helper()
	d, err := LongDivision(message, generator)
	if err != nil {
		t.Fatal(err)
	}
	return d
}

func mustShift(t *testing.T, message, generator []int) []int {
	t.Helper()
	r, err := ShiftRegister(message, generator)
	if err != nil {
		t.Fatal(err)
	}
	return r
}

func mustChecksum(t *testing.T, data []byte, p CrcParams) uint64 {
	t.Helper()
	v, err := Checksum(data, p)
	if err != nil {
		t.Fatal(err)
	}
	return v
}

func mustCrc(t *testing.T, p CrcParams) *Crc {
	t.Helper()
	c, err := NewCrc(p)
	if err != nil {
		t.Fatal(err)
	}
	return c
}

// ---------- polynomials over GF(2) in a uint64, bit i = the coefficient of x^i ----------

func degree(a uint64) int { return 63 - bits.LeadingZeros64(a) }

func gf2Mod(a, g uint64) uint64 {
	dg := degree(g)
	for a != 0 && degree(a) >= dg {
		a ^= g << uint(degree(a)-dg)
	}
	return a
}

// gf2MulMod multiplies two reduced polynomials (degree at most 32) and reduces by g.
func gf2MulMod(a, b, g uint64) uint64 {
	var out uint64
	for i := 0; i < 64 && b>>uint(i) != 0; i++ {
		if b>>uint(i)&1 != 0 {
			out ^= a << uint(i)
		}
	}
	return gf2Mod(out, g)
}

func gf2PowMod(base, e, g uint64) uint64 {
	out := uint64(1)
	base = gf2Mod(base, g)
	for e != 0 {
		if e&1 != 0 {
			out = gf2MulMod(out, base, g)
		}
		base = gf2MulMod(base, base, g)
		e >>= 1
	}
	return out
}

func period(g uint64) uint64 {
	e, power := uint64(1), gf2Mod(2, g)
	for power != 1 {
		power = gf2Mod(power<<1, g)
		e++
	}
	return e
}

func messageBits(data []byte, refin bool) []int {
	var out []int
	for _, b := range data {
		for k := 0; k < 8; k++ {
			shift := 7 - k
			if refin {
				shift = k
			}
			out = append(out, int(b>>uint(shift)&1))
		}
	}
	return out
}

// crcByLongDivision rebuilds the parametrised CRC from LongDivision, init XORed into the
// first Width message bits.
func crcByLongDivision(t *testing.T, data []byte, p CrcParams) uint64 {
	t.Helper()
	msg := messageBits(data, p.RefIn)
	if len(msg) < p.Width {
		t.Fatalf("message shorter than the width")
	}
	for i, b := range bitsOfValue(p.Init, p.Width) {
		msg[i] ^= b
	}
	reg := valueOf(mustDivide(t, msg, generatorBits(p)).Remainder)
	if p.RefOut {
		reg = reflectBits(reg, p.Width)
	}
	return reg ^ p.XorOut
}

// ---------- codewords on bits ----------

var (
	crc8Generator = bitsOf("100000111") // x^8 + x^2 + x + 1
	toyGenerator  = bitsOf("1011")      // x^3 + x + 1
)

func codeword(t *testing.T, message, generator []int) []int {
	t.Helper()
	return append(append([]int(nil), message...), mustShift(t, message, generator)...)
}

// syndrome is the recomputed CRC XOR the received CRC: zero when the receiver accepts.
func syndrome(t *testing.T, word, errorBits, generator []int) []int {
	t.Helper()
	r := len(generator) - 1
	received := make([]int, len(word))
	for i := range word {
		received[i] = word[i] ^ errorBits[i]
	}
	out := mustShift(t, received[:len(received)-r], generator)
	for i := 0; i < r; i++ {
		out[i] ^= received[len(received)-r+i]
	}
	return out
}

func undetected(t *testing.T, word, errorBits, generator []int) bool {
	t.Helper()
	for _, b := range syndrome(t, word, errorBits, generator) {
		if b != 0 {
			return false
		}
	}
	return true
}

func place(pattern []int, at, length int) []int {
	out := make([]int, length)
	copy(out[at:], pattern)
	return out
}

func burstPatterns(size int) [][]int {
	if size == 1 {
		return [][]int{{1}}
	}
	var out [][]int
	for inside := 0; inside < 1<<uint(size-2); inside++ {
		p := append([]int{1}, bitsOfValue(uint64(inside), size-2)...)
		out = append(out, append(p, 1))
	}
	return out
}

// ---------- codewords on bytes ----------

func flipBit(word []byte, k int, reflected bool) {
	shift := 7 - k%8
	if reflected {
		shift = k % 8
	}
	word[k/8] ^= 1 << uint(shift)
}

func crc32Codeword(data []byte) []byte {
	c := CRC32TableDriven(data, 0)
	return append(append([]byte(nil), data...), byte(c), byte(c>>8), byte(c>>16), byte(c>>24))
}

func crc32Accepts(word []byte) bool {
	n := len(word)
	got := uint32(word[n-4]) | uint32(word[n-3])<<8 | uint32(word[n-2])<<16 | uint32(word[n-1])<<24
	return CRC32TableDriven(word[:n-4], 0) == got
}

func ccittCodeword(t *testing.T, data []byte) []byte {
	c := mustChecksum(t, data, CRC16CCITTFalse)
	return append(append([]byte(nil), data...), byte(c>>8), byte(c))
}

func ccittAccepts(t *testing.T, word []byte) bool {
	n := len(word)
	return mustChecksum(t, word[:n-2], CRC16CCITTFalse) == uint64(word[n-2])<<8|uint64(word[n-1])
}

func TestLongDivision(t *testing.T) {
	d := mustDivide(t, bitsOf("11010011101100"), bitsOf("1011"))
	if bitsText(d.Quotient) != "11110001111100" || bitsText(d.Remainder) != "100" {
		t.Fatalf("worked example: %v", d)
	}
	if got := bitsText(mustShift(t, bitsOf("11010011101100"), bitsOf("1011"))); got != "100" {
		t.Fatalf("shift register: %s", got)
	}
	empty := mustDivide(t, []int{}, bitsOf("1011"))
	if len(empty.Quotient) != 0 || bitsText(empty.Remainder) != "000" {
		t.Fatalf("empty: %v", empty)
	}
	if got := bitsText(mustShift(t, nil, crc8Generator)); got != "00000000" {
		t.Fatalf("empty shift register: %s", got)
	}
	rng := rand.New(rand.NewSource(1))
	for i := 0; i < 300; i++ {
		gen := append([]int{1}, randomBits(rng, 1+rng.Intn(16))...)
		msg := randomBits(rng, rng.Intn(41))
		d := mustDivide(t, msg, gen)
		r := len(gen) - 1
		if len(d.Quotient) != len(msg) || len(d.Remainder) != r {
			t.Fatalf("lengths: %v", d)
		}
		var product uint64
		q, g := valueOf(d.Quotient), valueOf(gen)
		for k := 0; k < 64; k++ {
			if q>>uint(k)&1 != 0 {
				product ^= g << uint(k)
			}
		}
		if valueOf(msg)<<uint(r) != product^valueOf(d.Remainder) {
			t.Fatalf("message * x^r != quotient * generator + remainder for %v / %v", msg, gen)
		}
		word := append(append([]int(nil), msg...), d.Remainder...)
		if !reflect.DeepEqual(mustDivide(t, word, gen).Remainder, make([]int, r)) {
			t.Fatalf("the codeword leaves a remainder")
		}
	}
	for i := 0; i < 100; i++ {
		msg := randomBits(rng, rng.Intn(41))
		ones := 0
		for _, b := range msg {
			ones += b
		}
		if !reflect.DeepEqual(mustDivide(t, msg, []int{1, 1}).Remainder, []int{ones % 2}) || !reflect.DeepEqual(mustShift(t, msg, []int{1, 1}), []int{ones % 2}) {
			t.Fatalf("x + 1 is not the parity of %v", msg)
		}
	}
}

func TestShiftRegisterEqualsLongDivision(t *testing.T) {
	for _, g := range []string{"11", "1011", "10011", "100000111", "110"} {
		gen := bitsOf(g)
		for n := 0; n <= 10; n++ {
			for m := 0; m < 1<<uint(n); m++ {
				msg := bitsOfValue(uint64(m), n)
				if !reflect.DeepEqual(mustShift(t, msg, gen), mustDivide(t, msg, gen).Remainder) {
					t.Fatalf("%v / %s", msg, g)
				}
			}
		}
	}
	rng := rand.New(rand.NewSource(4))
	for i := 0; i < 500; i++ {
		gen := append([]int{1}, randomBits(rng, 1+rng.Intn(64))...)
		msg := randomBits(rng, rng.Intn(201))
		if !reflect.DeepEqual(mustShift(t, msg, gen), mustDivide(t, msg, gen).Remainder) {
			t.Fatalf("%v / %v", msg, gen)
		}
	}
}

func TestParametrisedCrc(t *testing.T) {
	if len(Standards) != 9 {
		t.Fatalf("%d standards", len(Standards))
	}
	for _, p := range Standards {
		if got := mustChecksum(t, []byte("123456789"), p); got != p.Check {
			t.Errorf("%s: 0x%X, published 0x%X", p.Name, got, p.Check)
		}
	}
	if r, _ := Reflect(uint64(CRC32Poly), 32); r != uint64(CRC32PolyReflected) {
		t.Fatalf("reflect(0x04C11DB7) = 0x%X", r)
	}
	rng := rand.New(rand.NewSource(7))
	for _, p := range Standards {
		for n := p.Width/8 + 1; n < p.Width/8+12; n++ {
			data := randomBytes(rng, n)
			if mustChecksum(t, data, p) != crcByLongDivision(t, data, p) {
				t.Fatalf("%s: checksum and long division differ on %x", p.Name, data)
			}
		}
		want := p.Init
		if p.RefOut {
			want = reflectBits(want, p.Width)
		}
		if got := mustChecksum(t, nil, p); got != want^p.XorOut {
			t.Fatalf("%s of the empty input: 0x%X", p.Name, got)
		}
	}
	if mustChecksum(t, nil, CRC32) != 0 || mustChecksum(t, []byte{}, CRC16CCITTFalse) != 0xFFFF {
		t.Fatal("empty CRC-32 or CRC-16/CCITT-FALSE")
	}
	parity := CrcParams{"CRC-1", 1, 1, 0, false, false, 0, 1}
	for n := 0; n < 30; n++ {
		data := randomBytes(rng, n)
		ones := 0
		for _, b := range data {
			ones += bits.OnesCount8(b)
		}
		if mustChecksum(t, data, parity) != uint64(ones%2) {
			t.Fatal("width 1 is not the parity")
		}
	}
	for _, width := range []int{1, 3, 5, 7, 12, 31, 33, 63} {
		mask := uint64(1)<<uint(width) - 1
		p := CrcParams{"custom", width, rng.Uint64()&mask | 1, rng.Uint64() & mask, rng.Intn(2) == 1, rng.Intn(2) == 1, rng.Uint64() & mask, 0}
		for n := width/8 + 1; n < width/8+5; n++ {
			data := randomBytes(rng, n)
			v := mustChecksum(t, data, p)
			if v != crcByLongDivision(t, data, p) || v>>uint(width) != 0 {
				t.Fatalf("width %d", width)
			}
		}
	}
	msg := messageBits([]byte("123456789"), true)
	for i := 0; i < 32; i++ {
		msg[i] ^= 1
	}
	rem := mustDivide(t, msg, append([]int{1}, bitsOfValue(0x04C11DB7, 32)...)).Remainder
	if reflectBits(valueOf(rem), 32)^0xFFFFFFFF != 0xCBF43926 {
		t.Fatal("CRC-32 is not the long division of the reflected message")
	}
}

func TestAgainstGoStandardLibrary(t *testing.T) {
	rng := rand.New(rand.NewSource(5))
	castagnoli := crc32.MakeTable(crc32.Castagnoli)
	ecma := crc64.MakeTable(crc64.ECMA)
	for _, n := range []int{0, 1, 2, 3, 7, 8, 9, 31, 64, 100, 1000, 4096} {
		data := randomBytes(rng, n)
		want := crc32.ChecksumIEEE(data)
		if CRC32Bitwise(data, 0) != want || CRC32TableDriven(data, 0) != want || mustChecksum(t, data, CRC32) != uint64(want) {
			t.Fatalf("CRC-32 differs from hash/crc32 at %d bytes", n)
		}
		if mustChecksum(t, data, CRC32C) != uint64(crc32.Checksum(data, castagnoli)) {
			t.Fatalf("CRC-32C differs from hash/crc32 Castagnoli at %d bytes", n)
		}
		if mustChecksum(t, data, CRC64XZ) != crc64.Checksum(data, ecma) {
			t.Fatalf("CRC-64/XZ differs from hash/crc64 ECMA at %d bytes", n)
		}
		start := rng.Uint32()
		if CRC32TableDriven(data, start) != crc32.Update(start, crc32.IEEETable, data) {
			t.Fatalf("chained CRC-32 differs at %d bytes", n)
		}
	}
	for i, entry := range crc32.IEEETable {
		if CRC32Table[i] != entry {
			t.Fatalf("table entry %d", i)
		}
	}
}

func TestIncremental(t *testing.T) {
	rng := rand.New(rand.NewSource(10))
	for _, p := range Standards {
		data := randomBytes(rng, 24)
		whole := mustChecksum(t, data, p)
		for cut := 0; cut <= len(data); cut++ {
			if got := mustCrc(t, p).Update(data[:cut]).Update(data[cut:]).Value(); got != whole {
				t.Fatalf("%s split at %d", p.Name, cut)
			}
		}
	}
	running := mustCrc(t, CRC16CCITTFalse).Update([]byte("1234"))
	if running.Value() != mustChecksum(t, []byte("1234"), CRC16CCITTFalse) || running.Update([]byte("56789")).Value() != 0x29B1 || running.Value() != 0x29B1 {
		t.Fatal("Value disturbed the running CRC")
	}
	data := randomBytes(rng, 64)
	whole := CRC32TableDriven(data, 0)
	for cut := 0; cut <= len(data); cut++ {
		if CRC32Bitwise(data[cut:], CRC32Bitwise(data[:cut], 0)) != whole || CRC32TableDriven(data[cut:], CRC32TableDriven(data[:cut], 0)) != whole {
			t.Fatalf("CRC-32 split at %d", cut)
		}
	}
	if CRC32TableDriven([]byte("56789"), CRC32TableDriven([]byte("1234"), 0)) != 0xCBF43926 {
		t.Fatal("123456789 in two pieces")
	}
}

func TestCRC32(t *testing.T) {
	if CRC32Bitwise([]byte("123456789"), 0) != 0xCBF43926 || CRC32TableDriven([]byte("123456789"), 0) != 0xCBF43926 {
		t.Fatal("check value")
	}
	if CRC32Bitwise(nil, 0) != 0 || CRC32TableDriven([]byte{}, 0) != 0 {
		t.Fatal("empty input")
	}
	rng := rand.New(rand.NewSource(13))
	for n := 0; n < 300; n++ {
		data := randomBytes(rng, n)
		start := rng.Uint32()
		if CRC32Bitwise(data, 0) != CRC32TableDriven(data, 0) || CRC32Bitwise(data, start) != CRC32TableDriven(data, start) {
			t.Fatalf("bitwise and table-driven differ at %d bytes", n)
		}
	}
	if MakeCRC32Table() != CRC32Table {
		t.Fatal("MakeCRC32Table")
	}
	var tops []int
	for i, entry := range CRC32Table {
		reg := uint32(i)
		for k := 0; k < 8; k++ {
			if reg&1 != 0 {
				reg = reg>>1 ^ 0xEDB88320
			} else {
				reg >>= 1
			}
		}
		if entry != reg {
			t.Fatalf("entry %d", i)
		}
		tops = append(tops, int(entry>>24))
	}
	sort.Ints(tops)
	for i, top := range tops {
		if top != i {
			t.Fatal("the top bytes are not all different")
		}
	}
	for _, start := range []uint32{0, 0xFFFFFFFF, 0x12345678, 0xCBF43926, 0x80000001} {
		for b := 0; b < 256; b++ {
			one := []byte{byte(b)}
			if CRC32TableDriven(one, start) != CRC32Bitwise(one, start) {
				t.Fatalf("byte %d from 0x%X", b, start)
			}
		}
	}
	if CRC32TableDriven([]byte("The quick brown fox jumps over the lazy dog"), 0) != 0x414FA339 || CRC32TableDriven([]byte("IEND"), 0) != 0xAE426082 {
		t.Fatal("known values")
	}
	for n := 0; n < 40; n++ {
		if CRC32TableDriven(crc32Codeword(randomBytes(rng, n)), 0) != 0x2144DF1C {
			t.Fatal("residue")
		}
	}
	for n := 0; n < 40; n++ {
		a, b, c := randomBytes(rng, n), randomBytes(rng, n), randomBytes(rng, n)
		mixed := make([]byte, n)
		for i := range mixed {
			mixed[i] = a[i] ^ b[i] ^ c[i]
		}
		if CRC32TableDriven(mixed, 0) != CRC32TableDriven(a, 0)^CRC32TableDriven(b, 0)^CRC32TableDriven(c, 0) {
			t.Fatal("linearity")
		}
	}
}

func TestForge(t *testing.T) {
	sent := []byte("Pay Alice 100 euros.")
	prefix := []byte("Pay Mallory 900 euros.")
	forged := append(append([]byte(nil), prefix...), CRC32Forge(prefix, CRC32TableDriven(sent, 0))...)
	if string(forged) == string(sent) || CRC32TableDriven(forged, 0) != CRC32TableDriven(sent, 0) || crc32.ChecksumIEEE(forged) != crc32.ChecksumIEEE(sent) {
		t.Fatal("collision")
	}
	rng := rand.New(rand.NewSource(19))
	for n := 0; n < 24; n++ {
		p := randomBytes(rng, n)
		for _, target := range []uint32{0, 0xFFFFFFFF, rng.Uint32()} {
			suffix := CRC32Forge(p, target)
			whole := append(append([]byte(nil), p...), suffix...)
			if len(suffix) != 4 || crc32.ChecksumIEEE(whole) != target {
				t.Fatalf("forge %x to 0x%X", p, target)
			}
		}
	}
}

func TestDetection(t *testing.T) {
	rng := rand.New(rand.NewSource(20))
	for _, gen := range [][]int{crc8Generator, toyGenerator, {1, 1}} {
		word := codeword(t, randomBits(rng, 255), gen)
		for k := range word {
			if undetected(t, word, place([]int{1}, k, len(word)), gen) {
				t.Fatalf("single flip at %d missed by %v", k, gen)
			}
		}
	}
	data64 := randomBytes(rng, 64)
	for k := 0; k < 8*68; k++ {
		word := crc32Codeword(data64)
		flipBit(word, k, true)
		if crc32Accepts(word) {
			t.Fatalf("CRC-32 missed a flip at %d", k)
		}
	}
	if period(0x107) != 127 || period(0xB) != 7 || period(0x11021) != 32767 || period(0x18005) != 32767 {
		t.Fatal("periods")
	}
	g32 := uint64(1)<<32 | uint64(CRC32Poly)
	n32 := uint64(math.MaxUint32)
	if 3*5*17*257*65537 != n32 || gf2PowMod(2, n32, g32) != 1 {
		t.Fatal("x^(2^32 - 1) != 1")
	}
	for _, p := range []uint64{3, 5, 17, 257, 65537} {
		if gf2PowMod(2, n32/p, g32) == 1 {
			t.Fatalf("CRC-32 is not primitive: p = %d", p)
		}
	}
	for _, length := range []int{127, 128} {
		word := codeword(t, randomBits(rng, length-8), crc8Generator)
		var missed [][2]int
		for i := 0; i < length; i++ {
			for j := i + 1; j < length; j++ {
				e := make([]int, length)
				e[i], e[j] = 1, 1
				if undetected(t, word, e, crc8Generator) {
					missed = append(missed, [2]int{i, j})
				}
			}
		}
		want := [][2]int(nil)
		if length == 128 {
			want = [][2]int{{0, 127}}
		}
		if !reflect.DeepEqual(missed, want) {
			t.Fatalf("length %d: missed %v", length, missed)
		}
	}
	word16 := ccittCodeword(t, randomBytes(rng, 4094))
	if len(word16)*8 != 32768 {
		t.Fatal("codeword length")
	}
	far := append([]byte(nil), word16...)
	flipBit(far, 0, false)
	flipBit(far, 32767, false)
	near := append([]byte(nil), word16...)
	flipBit(near, 1, false)
	flipBit(near, 32767, false)
	if !ccittAccepts(t, far) || ccittAccepts(t, near) {
		t.Fatal("CRC-16 at its period")
	}
	data256 := randomBytes(rng, 256)
	for i := 0; i < 1500; i++ {
		word := crc32Codeword(data256)
		perm := rng.Perm(8 * len(word))
		flipBit(word, perm[0], true)
		flipBit(word, perm[1], true)
		if crc32Accepts(word) {
			t.Fatal("CRC-32 missed two flips")
		}
	}
	withXPlus1 := map[string]bool{"CRC-8/SMBUS": true, "CRC-16/ARC": true, "CRC-16/CCITT-FALSE": true, "CRC-16/XMODEM": true, "CRC-32C": true, "CRC-64/XZ": true}
	for _, p := range Standards {
		if (bits.OnesCount64(p.Poly)+1)%2 == 0 != withXPlus1[p.Name] {
			t.Fatalf("%s: (x + 1) factor", p.Name)
		}
	}
	oddWord := codeword(t, randomBits(rng, 12), crc8Generator)
	odd := 0
	for e := uint64(1); e < 1<<20; e++ {
		if bits.OnesCount64(e)%2 == 1 {
			odd++
			if undetected(t, oddWord, bitsOfValue(e, 20), crc8Generator) {
				t.Fatalf("odd error 0x%X missed", e)
			}
		}
	}
	if odd != 1<<19 {
		t.Fatal("odd count")
	}
	data64b := randomBytes(rng, 64)
	for i := 0; i < 500; i++ {
		word := ccittCodeword(t, data64b)
		count := []int{3, 5, 7, 9, 21}[rng.Intn(5)]
		for _, k := range rng.Perm(8 * len(word))[:count] {
			flipBit(word, k, false)
		}
		if ccittAccepts(t, word) {
			t.Fatal("CRC-16 missed an odd error")
		}
	}
	toyWord := codeword(t, randomBits(rng, 20), toyGenerator)
	for at := 0; at+4 <= len(toyWord); at++ {
		if !undetected(t, toyWord, place(toyGenerator, at, len(toyWord)), toyGenerator) {
			t.Fatal("x^3 + x + 1 saw itself")
		}
	}
	if bits.OnesCount64(g32) != 15 {
		t.Fatal("CRC-32 terms")
	}
	burstWord := codeword(t, randomBits(rng, 56), crc8Generator)
	tried := 0
	for size := 1; size <= 8; size++ {
		for _, p := range burstPatterns(size) {
			for at := 0; at+size <= 64; at++ {
				tried++
				if undetected(t, burstWord, place(p, at, 64), crc8Generator) {
					t.Fatalf("burst of %d at %d missed", size, at)
				}
			}
		}
	}
	if tried != 7423 {
		t.Fatalf("%d bursts", tried)
	}
	data100 := randomBytes(rng, 100)
	for i := 0; i < 1500; i++ {
		for _, reflected := range []bool{true, false} {
			var word []byte
			var size int
			if reflected {
				word, size = crc32Codeword(data100), 1+rng.Intn(32)
			} else {
				word, size = ccittCodeword(t, data100), 1+rng.Intn(16)
			}
			at := rng.Intn(8*len(word) - size + 1)
			for k := at; k < at+size; k++ {
				if k == at || k == at+size-1 || rng.Intn(2) == 1 {
					flipBit(word, k, reflected)
				}
			}
			if (reflected && crc32Accepts(word)) || (!reflected && ccittAccepts(t, word)) {
				t.Fatalf("burst of %d missed", size)
			}
		}
	}
	longWord := codeword(t, randomBits(rng, 32), crc8Generator)
	for size := 9; size <= 18; size++ {
		patterns := burstPatterns(size)
		missed := 0
		for _, p := range patterns {
			if undetected(t, longWord, place(p, 5, 40), crc8Generator) {
				missed++
			}
		}
		want := 1
		if size > 9 {
			want = 1 << uint(size-10)
		}
		if len(patterns) != 1<<uint(size-2) || missed != want {
			t.Fatalf("bursts of %d: %d of %d missed", size, missed, len(patterns))
		}
	}
	allWord := codeword(t, bitsOf("01101001"), crc8Generator)
	missedAll := 0
	for e := uint64(1); e < 1<<16; e++ {
		if undetected(t, allWord, bitsOfValue(e, 16), crc8Generator) {
			missedAll++
		}
	}
	if missedAll != 255 {
		t.Fatalf("%d of 65535 errors missed", missedAll)
	}
}

func TestWhatACrcDoesNot(t *testing.T) {
	rng := rand.New(rand.NewSource(29))
	word := codeword(t, randomBits(rng, 247), crc8Generator)
	for i := 0; i < 128; i++ {
		one := syndrome(t, word, place([]int{1}, i, 255), crc8Generator)
		if valueOf(one) == 0 || !reflect.DeepEqual(one, syndrome(t, word, place([]int{1}, i+127, 255), crc8Generator)) {
			t.Fatalf("flips at %d and %d", i, i+127)
		}
	}
	var words [][]int
	for m := 0; m < 16; m++ {
		words = append(words, codeword(t, bitsOfValue(uint64(m), 4), toyGenerator))
	}
	best := 99
	for a := range words {
		for b := a + 1; b < len(words); b++ {
			d := 0
			for i := range words[a] {
				if words[a][i] != words[b][i] {
					d++
				}
			}
			if d < best {
				best = d
			}
		}
	}
	var seen []int
	for k := 0; k < 7; k++ {
		seen = append(seen, int(valueOf(syndrome(t, make([]int, 7), place([]int{1}, k, 7), toyGenerator))))
	}
	sort.Ints(seen)
	if best != 3 || !reflect.DeepEqual(seen, []int{1, 2, 3, 4, 5, 6, 7}) {
		t.Fatalf("cyclic Hamming(7, 4): distance %d, syndromes %v", best, seen)
	}
}

func TestEdgeCases(t *testing.T) {
	msg := []int{1, 0, 1}
	cases := []struct {
		gen  []int
		want error
		text string
	}{
		{[]int{}, ErrGenerator, "the generator has 0 bits, but a generator needs at least 2 (degree 1 or more)"},
		{nil, ErrGenerator, "the generator has 0 bits"},
		{[]int{1}, ErrGenerator, "the generator has 1 bits, but a generator needs at least 2"},
		{[]int{0, 1, 1}, ErrGenerator, "the generator starts with 0, but its first bit is the x^2 term and must be 1"},
		{[]int{1, 2, 1}, ErrNotBit, "generator[1] = 2 is not a bit: every bit must be 0 or 1"},
	}
	for _, c := range cases {
		_, err1 := LongDivision(msg, c.gen)
		_, err2 := ShiftRegister(msg, c.gen)
		for _, err := range []error{err1, err2} {
			if !errors.Is(err, c.want) || !strings.Contains(err.Error(), c.text) {
				t.Fatalf("%v: %v", c.gen, err)
			}
		}
	}
	for _, bad := range []int{2, -1, math.MaxInt, math.MinInt} {
		_, err1 := LongDivision([]int{1, bad, 0}, []int{1, 0, 1, 1})
		_, err2 := ShiftRegister([]int{1, bad, 0}, []int{1, 0, 1, 1})
		for _, err := range []error{err1, err2} {
			if !errors.Is(err, ErrNotBit) || !strings.HasPrefix(err.Error(), "message[1] = ") {
				t.Fatalf("%d: %v", bad, err)
			}
		}
	}
	if _, err := LongDivision([]int{2}, []int{0, 1}); !strings.Contains(err.Error(), "the generator starts with 0") {
		t.Fatal("the generator is checked first")
	}
	wide := make([]int, 66)
	wide[0], wide[65] = 1, 1
	if len(mustDivide(t, msg, wide).Remainder) != 65 {
		t.Fatal("long division of degree 65")
	}
	if _, err := ShiftRegister(msg, wide); !errors.Is(err, ErrGenerator) || !strings.Contains(err.Error(), "the generator has degree 65, but the register holds at most 64 bits") {
		t.Fatalf("degree 65: %v", err)
	}
	g64 := generatorBits(CRC64XZ)
	if !reflect.DeepEqual(mustShift(t, bitsOf("1101"), g64), mustDivide(t, bitsOf("1101"), g64).Remainder) {
		t.Fatal("degree 64")
	}
	for _, width := range []int{0, -1, 65, 128, math.MinInt, math.MaxInt} {
		_, err := NewCrc(CrcParams{"bad", width, 1, 0, false, false, 0, 0})
		if !errors.Is(err, ErrWidth) || !strings.HasPrefix(err.Error(), "width = ") || !strings.Contains(err.Error(), "a CRC here is 1 to 64 bits wide") {
			t.Fatalf("width %d: %v", width, err)
		}
		if _, err := Reflect(0, width); !errors.Is(err, ErrWidth) {
			t.Fatalf("Reflect width %d", width)
		}
	}
	tooWide := []struct {
		edit func(*CrcParams)
		text string
	}{
		{func(p *CrcParams) { p.Poly = 0x1FF }, "poly = 0x1FF does not fit in 8 bits"},
		{func(p *CrcParams) { p.Init = 0x100 }, "init = 0x100 does not fit in 8 bits"},
		{func(p *CrcParams) { p.XorOut = math.MaxUint64 }, "xorout = 0xFFFFFFFFFFFFFFFF does not fit in 8 bits"},
		{func(p *CrcParams) { p.Check = 0x100 }, "check = 0x100 does not fit in 8 bits"},
	}
	for _, c := range tooWide {
		p := CRC8SMBUS
		c.edit(&p)
		if _, err := Checksum(nil, p); !errors.Is(err, ErrValue) || !strings.HasPrefix(err.Error(), c.text) {
			t.Fatalf("%s: %v", c.text, err)
		}
	}
	if _, err := Reflect(16, 4); !errors.Is(err, ErrValue) || !strings.HasPrefix(err.Error(), "value = 0x10 does not fit in 4 bits") {
		t.Fatalf("reflect 16 in 4 bits: %v", err)
	}
	for _, c := range []struct {
		value, want uint64
		width       int
	}{
		{math.MaxUint64, math.MaxUint64, 64}, {1, 1 << 63, 64}, {0x1, 0x8, 4}, {0xD, 0xB, 4}, {1, 1, 1},
	} {
		if got, err := Reflect(c.value, c.width); err != nil || got != c.want {
			t.Fatalf("Reflect(0x%X, %d) = 0x%X, %v", c.value, c.width, got, err)
		}
	}
	if CRC32TableDriven(nil, 0xFFFFFFFF) != 0xFFFFFFFF {
		t.Fatal("largest start value")
	}
	p := CRC64XZ
	p.Poly = math.MaxUint64
	if mustCrc(t, p).Value() != mustChecksum(t, nil, p) {
		t.Fatal("64-bit poly of all ones")
	}
	if CRC32TableDriven(make([]byte, 8), 0) != 0x6522DF69 || CRC32TableDriven([]byte{0xFF}, 0) != 0xFF000000 {
		t.Fatal("zero bytes and a high byte")
	}
}

func TestPinned(t *testing.T) {
	if len(pinnedCRC)+len(pinnedDivision)+len(pinnedForge)+len(pinnedTable) < 40 {
		t.Fatal("too few pinned cases")
	}
	for _, c := range pinnedCRC {
		data, _ := hex.DecodeString(c.data)
		if got := mustChecksum(t, data, byName(t, c.name)); got != c.value {
			t.Errorf("%s(%s) = 0x%X, Python 0x%X", c.name, c.data, got, c.value)
		}
		if c.name == "CRC-32" && (uint64(CRC32Bitwise(data, 0)) != c.value || uint64(CRC32TableDriven(data, 0)) != c.value) {
			t.Errorf("CRC-32(%s)", c.data)
		}
	}
	for _, c := range pinnedDivision {
		d := mustDivide(t, bitsOf(c.message), bitsOf(c.generator))
		if bitsText(d.Quotient) != c.quotient || bitsText(d.Remainder) != c.remainder || bitsText(mustShift(t, bitsOf(c.message), bitsOf(c.generator))) != c.remainder {
			t.Errorf("%s / %s", c.message, c.generator)
		}
	}
	for _, c := range pinnedForge {
		prefix, _ := hex.DecodeString(c.prefix)
		suffix := CRC32Forge(prefix, c.target)
		if hex.EncodeToString(suffix) != c.suffix || CRC32TableDriven(append(prefix, suffix...), 0) != c.target {
			t.Errorf("forge %s", c.prefix)
		}
	}
	for _, c := range pinnedTable {
		if CRC32Table[c[0]] != c[1] {
			t.Errorf("table[%d]", c[0])
		}
	}
}
