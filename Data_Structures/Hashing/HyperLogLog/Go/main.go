// HyperLogLog (Go)
//
// A HyperLogLog estimates how many distinct items a stream holds, in m = 2^p one-byte
// registers. Each item is hashed to 64 bits; the top p bits pick a register, and the register
// keeps the largest rank it has seen, where the rank is the number of leading zeros of the
// other 64 - p bits, plus 1.
//
//   - Add(item): raise the item's register to its rank, if the rank is larger. It reports
//     whether the register rose; an item already in the sketch never changes it.
//   - Estimate(): alpha_m * m^2 / sum(2^-M[j]), and below 2.5 * m, while some register is
//     still 0, linear counting instead: m * ln(m / V), V = the registers at 0. The standard
//     error is about 1.04 / sqrt(m).
//   - Merge(other): the register-wise maximum, the sketch of the union of both streams.
//
// The hash is the Count-Min Sketch's, copied so that the topic stands alone, and the same in
// the Python and C++ versions, so the three give the same registers:
// Hash64(data, s) = Mix64(FNV1a64(data, s)), where FNV1a64 starts at the FNV offset basis XOR
// s and Mix64 is SplitMix64's finalizer. Items are strings, which in Go hold any bytes: a text
// is hashed as its UTF-8 bytes, and an integer as the 8 bytes IntKey returns.
//
// RawEstimate is computed in the order of the Python code (the sum from register 0 up, then
// ((alpha * m) * m) / sum), so it is the same float64. Linear counting calls math.Log, which is
// Go's own code and differs from the C library's log in the last bit for some inputs.
//
// Nothing can overflow: a register holds at most 65 - p <= 61, m is at most 2^16, and no count
// is kept. A precision outside 4..16 returns ErrInvalidPrecision, and a Merge of a nil sketch
// or one with a different p or seed returns ErrMismatch.
package main

import (
	"encoding/binary"
	"errors"
	"fmt"
	"math"
	"math/bits"
)

const (
	fnvOffset uint64 = 0xcbf29ce484222325
	fnvPrime  uint64 = 0x100000001b3
	// MinP and MaxP bound the precision: m = 16 to 65,536 registers.
	MinP = 4
	MaxP = 16
)

var (
	// ErrInvalidPrecision is returned for a precision p outside MinP..MaxP.
	ErrInvalidPrecision = errors.New("p must be from 4 to 16")
	// ErrMismatch is returned by Merge for a nil sketch or one with a different p or seed: its
	// registers would mean different items.
	ErrMismatch = errors.New("sketches do not match")
)

// FNV1a64 is 64-bit FNV-1a of data, started at the FNV offset basis XOR seed. Seed 0 is plain
// FNV-1a.
func FNV1a64(data string, seed uint64) uint64 {
	h := fnvOffset ^ seed
	for i := 0; i < len(data); i++ {
		h ^= uint64(data[i])
		h *= fnvPrime // multiplication wraps modulo 2^64, as FNV intends
	}
	return h
}

// Mix64 is SplitMix64's finalizer: a bijection on 64-bit values in which every input bit moves
// every output bit.
func Mix64(z uint64) uint64 {
	z = (z ^ (z >> 30)) * 0xbf58476d1ce4e5b9
	z = (z ^ (z >> 27)) * 0x94d049bb133111eb
	return z ^ (z >> 31)
}

// Hash64 is the sketch's hash: FNV-1a over the bytes, then Mix64.
func Hash64(data string, seed uint64) uint64 {
	return Mix64(FNV1a64(data, seed))
}

// IntKey returns the 8 bytes an integer item is hashed as: its two's complement, least
// significant byte first. Pass the result to Add or IndexAndRank.
func IntKey(v int64) string {
	var buf [8]byte
	binary.LittleEndian.PutUint64(buf[:], uint64(v))
	return string(buf[:])
}

func checkPrecision(p int) error {
	if p < MinP || p > MaxP {
		return fmt.Errorf("%w: got %d", ErrInvalidPrecision, p)
	}
	return nil
}

// split is SplitHash without the check of p, which must be from MinP to MaxP.
func split(h uint64, p int) (index, rank int) {
	restBits := 64 - p
	rest := h & (uint64(1)<<restBits - 1)
	// rest has p leading zeros above its 64 - p bits; the zeros after them are the run.
	return int(h >> restBits), bits.LeadingZeros64(rest) - p + 1
}

// SplitHash returns the register index (the top p bits of h) and the rank (the number of
// leading zeros of the other 64 - p bits, plus 1; 65 - p when they are all zero). It returns an
// error wrapping ErrInvalidPrecision for p outside MinP..MaxP.
func SplitHash(h uint64, p int) (index, rank int, err error) {
	if err := checkPrecision(p); err != nil {
		return 0, 0, err
	}
	index, rank = split(h, p)
	return index, rank, nil
}

// Alpha is the bias correction alpha_m: 0.673, 0.697 and 0.709 for m = 16, 32 and 64, then
// 0.7213 / (1 + 1.079 / m).
func Alpha(m int) float64 {
	switch m {
	case 16:
		return 0.673
	case 32:
		return 0.697
	case 64:
		return 0.709
	}
	return 0.7213 / (1.0 + 1.079/float64(m))
}

// HarmonicSum is sum(2^-M[j]) from j = 0 up, one addition per register; each term is exact.
func HarmonicSum(registers []uint8) float64 {
	total := 0.0
	for _, r := range registers {
		total += math.Ldexp(1, -int(r))
	}
	return total
}

// LinearCounting is m * ln(m / V): the expected number of distinct items that leave V of m
// registers at 0.
func LinearCounting(m, zeros int) float64 {
	md := float64(m)
	return md * math.Log(md/float64(zeros))
}

// HyperLogLog is m = 2^p registers, each the largest rank seen among the items routed to it.
type HyperLogLog struct {
	p         int
	seed      uint64
	registers []uint8
}

// NewHyperLogLog returns an empty sketch, every register 0. It returns an error wrapping
// ErrInvalidPrecision for p outside MinP..MaxP.
func NewHyperLogLog(p int, seed uint64) (*HyperLogLog, error) {
	if err := checkPrecision(p); err != nil {
		return nil, err
	}
	return &HyperLogLog{p: p, seed: seed, registers: make([]uint8, 1<<p)}, nil
}

// P is the precision: the number of hash bits that pick a register.
func (s *HyperLogLog) P() int { return s.p }

// M is the number of registers, 2^p.
func (s *HyperLogLog) M() int { return len(s.registers) }

// Seed is the seed the sketch hashes with.
func (s *HyperLogLog) Seed() uint64 { return s.seed }

// Registers returns a copy of the registers, each from 0 to 65 - p.
func (s *HyperLogLog) Registers() []uint8 { return append([]uint8(nil), s.registers...) }

// StandardError is 1.04 / sqrt(m): the relative standard error for large counts.
func (s *HyperLogLog) StandardError() float64 { return 1.04 / math.Sqrt(float64(s.M())) }

// IndexAndRank returns the item's register and rank: SplitHash(Hash64(item, seed), p).
func (s *HyperLogLog) IndexAndRank(item string) (index, rank int) {
	return split(Hash64(item, s.seed), s.p)
}

// AddHash adds an item by its hash, which the caller computed with Hash64 and this sketch's
// seed (to hash once for several sketches). It reports whether a register rose.
func (s *HyperLogLog) AddHash(h uint64) bool {
	index, rank := split(h, s.p)
	if uint8(rank) <= s.registers[index] {
		return false
	}
	s.registers[index] = uint8(rank)
	return true
}

// Add hashes the item once and raises its register to its rank. O(1) plus the hash. It
// reports whether the register rose: adding an item the sketch has seen returns false.
func (s *HyperLogLog) Add(item string) bool {
	return s.AddHash(Hash64(item, s.seed))
}

// ZeroRegisters is V, the number of registers still at 0.
func (s *HyperLogLog) ZeroRegisters() int {
	zeros := 0
	for _, r := range s.registers {
		if r == 0 {
			zeros++
		}
	}
	return zeros
}

// RawEstimate is alpha_m * m^2 / sum(2^-M[j]), computed as ((alpha_m * m) * m) / HarmonicSum.
// O(m).
func (s *HyperLogLog) RawEstimate() float64 {
	md := float64(s.M())
	return Alpha(s.M()) * md * md / HarmonicSum(s.registers)
}

// Estimate is the estimated number of distinct items: linear counting when the raw estimate is
// at most 2.5 * m and some register is 0 (0 for an empty sketch), the raw estimate otherwise.
// No large-range correction is needed with a 64-bit hash. O(m).
func (s *HyperLogLog) Estimate() float64 {
	raw := s.RawEstimate()
	if raw <= 2.5*float64(s.M()) {
		if zeros := s.ZeroRegisters(); zeros > 0 {
			return LinearCounting(s.M(), zeros)
		}
	}
	return raw
}

// Merge takes the register-wise maximum with other: the sketch of the union of both streams.
// O(m), no hashing. It returns an error wrapping ErrMismatch, and changes nothing, for a nil
// sketch or a different p or seed. A sketch may merge itself, which changes nothing.
func (s *HyperLogLog) Merge(other *HyperLogLog) error {
	if other == nil {
		return fmt.Errorf("%w: cannot merge a nil sketch", ErrMismatch)
	}
	if other.p != s.p || other.seed != s.seed {
		return fmt.Errorf("%w: (p, seed) = (%d, %d) and (%d, %d)", ErrMismatch, s.p, s.seed, other.p, other.seed)
	}
	for j, r := range other.registers {
		s.registers[j] = max(s.registers[j], r)
	}
	return nil
}

func main() {
	sketch, _ := NewHyperLogLog(4, 0)
	for _, word := range []string{"cat", "dog", "owl", "fox", "bee", "ant", "cat", "dog"} {
		index, rank := sketch.IndexAndRank(word)
		state := "unchanged"
		if sketch.Add(word) {
			state = "raised"
		}
		fmt.Printf("Add(%q): register %d, rank %d, %s\n", word, index, rank, state)
	}
	fmt.Println("registers", sketch.Registers())
	fmt.Printf("estimate %.3f for 6 distinct items\n", sketch.Estimate())

	big, _ := NewHyperLogLog(12, 0)
	for i := 0; i < 100000; i++ {
		big.Add(fmt.Sprintf("item-%d", i))
	}
	fmt.Printf("p = 12: estimate %.1f for 100000 distinct items, standard error %.4f\n", big.Estimate(), big.StandardError())
	_, err := NewHyperLogLog(17, 0)
	fmt.Println("NewHyperLogLog(17, 0):", err)
}
