// Hamming Code (Go)
//
// A Hamming code adds r parity bits to k = 2^r - r - 1 data bits, making a codeword of
// n = 2^r - 1 bits, and corrects any one flipped bit. Hamming(7, 4) (r = 3) is the classic one.
// The extended code (SECDED) adds one overall parity bit, n + 1 bits in all, and also detects
// any two flipped bits.
//
// The bit convention, the same as the Python and C++ versions:
//   - positions 1..n; the parity bits sit at the powers of two 1, 2, 4, ..., 2^(r-1), and the
//     data bits fill the other positions in increasing order (data[0] at 3, data[1] at 5, ...);
//   - the parity bit at 2^j covers every position whose index has bit j set, itself included;
//   - a plain codeword is n bits, word[i] holding position i + 1; an extended codeword is n + 1
//     bits, word[i] holding position i, with the overall parity bit at word[0].
//
// The syndrome is the XOR of the positions 1..n that hold a 1: 0 for a codeword, and the
// flipped position after one flip. Encoding and decoding read the word once, in O(n).
//
// Supported r: 2 to 12 (MinR to MaxR), codewords of 3 to 4095 bits. Invalid input returns an
// error wrapping ErrR, ErrLength or ErrNotBit.
package main

import (
	"errors"
	"fmt"
	"strings"
)

const (
	// MinR is the smallest supported number of parity bits: Hamming(3, 1).
	MinR = 2
	// MaxR is the largest: Hamming(4095, 4083).
	MaxR = 12
)

var (
	// ErrR is returned by NewHammingCode for r outside MinR..MaxR.
	ErrR = errors.New("r is outside the supported range")
	// ErrLength is returned for data or a word of the wrong length.
	ErrLength = errors.New("wrong number of bits")
	// ErrNotBit is returned for a value other than 0 or 1.
	ErrNotBit = errors.New("not a bit")
)

// Status is what Decode found.
type Status int

const (
	// NoError: the word is a codeword.
	NoError Status = iota
	// Corrected: one bit was flipped back, at DecodeResult.Position.
	Corrected
	// DoubleError: SECDED saw two flips; it detects them but does not correct them.
	DoubleError
)

// String returns "no error", "corrected" or "double error", the words the Python version uses.
func (s Status) String() string {
	switch s {
	case NoError:
		return "no error"
	case Corrected:
		return "corrected"
	default:
		return "double error"
	}
}

// DecodeResult is the result of Decode.
type DecodeResult struct {
	Status Status
	// Position is the bit flipped back: 1..n, or 0 for the overall bit of SECDED; -1 when no
	// bit was flipped (no error, or a double error that SECDED only detects).
	Position int
	// Data is the k data bits after the correction; nil for a detected double error.
	Data []int
	// Syndrome is the XOR of the positions 1..n that hold a 1 in the received word.
	Syndrome int
	// Overall is, for SECDED, the parity of all n + 1 received bits; always 0 for plain Hamming.
	Overall int
}

// HammingCode is the Hamming code with r parity bits, plain or extended (SECDED).
type HammingCode struct {
	r, n, k, length int
	extended        bool
	first           int // the position of word[0]: 1 for plain, 0 for SECDED
	parity, data    []int
	name            string
}

// NewHammingCode returns the code with r parity bits; NewHammingCode(3, false) is
// Hamming(7, 4). It returns an error wrapping ErrR for r outside MinR..MaxR, checked before
// 1 << r is formed.
func NewHammingCode(r int, extended bool) (*HammingCode, error) {
	if r < MinR || r > MaxR {
		return nil, fmt.Errorf("r = %d: this code supports r from %d to %d (codewords of %d to %d bits): %w",
			r, MinR, MaxR, 1<<MinR-1, 1<<MaxR-1, ErrR)
	}
	c := &HammingCode{r: r, n: 1<<r - 1, extended: extended}
	c.k = c.n - r
	c.length, c.first = c.n, 1
	c.name = fmt.Sprintf("Hamming(%d, %d)", c.n, c.k)
	if extended {
		c.length, c.first = c.n+1, 0
		c.name = fmt.Sprintf("extended Hamming(%d, %d)", c.n+1, c.k)
	}
	for j := 0; j < r; j++ {
		c.parity = append(c.parity, 1<<j)
	}
	for p := 1; p <= c.n; p++ {
		if p&(p-1) != 0 {
			c.data = append(c.data, p)
		}
	}
	return c, nil
}

// R is the number of parity bits.
func (c *HammingCode) R() int { return c.r }

// N is 2^r - 1, the length of a plain codeword.
func (c *HammingCode) N() int { return c.n }

// K is 2^r - r - 1, the number of data bits.
func (c *HammingCode) K() int { return c.k }

// Extended reports whether this is the SECDED code.
func (c *HammingCode) Extended() bool { return c.extended }

// Length is the number of bits in a codeword: n, or n + 1 for SECDED.
func (c *HammingCode) Length() int { return c.length }

// Rate is k / n, or k / (n + 1) for SECDED.
func (c *HammingCode) Rate() float64 { return float64(c.k) / float64(c.length) }

// Name is "Hamming(7, 4)" or "extended Hamming(8, 4)".
func (c *HammingCode) Name() string { return c.name }

// ParityPositions returns 1, 2, 4, ..., 2^(r-1).
func (c *HammingCode) ParityPositions() []int { return append([]int(nil), c.parity...) }

// DataPositions returns the other positions of 1..n, increasing: data[i] goes to the i-th.
func (c *HammingCode) DataPositions() []int { return append([]int(nil), c.data...) }

// scan reads a word whose bits[i] sits at position c.first + i once: the XOR of the positions
// holding a 1, and the number of 1s mod 2.
func (c *HammingCode) scan(bits []int) (syndrome, parity int) {
	for i, b := range bits {
		if b != 0 {
			syndrome ^= c.first + i
			parity ^= 1
		}
	}
	return syndrome, parity
}

// checkBits checks the length first, then every value; the messages match the Python version.
func (c *HammingCode) checkBits(bits []int, length int, what string) error {
	if len(bits) != length {
		return fmt.Errorf("%s has %d bits, but %s takes %d: %w", what, len(bits), c.name, length, ErrLength)
	}
	for i, b := range bits {
		if b != 0 && b != 1 {
			return fmt.Errorf("%s[%d] = %d is not a bit: every bit must be 0 or 1: %w", what, i, b, ErrNotBit)
		}
	}
	return nil
}

// Encode returns the codeword of k data bits, in one pass: place the data with every parity
// bit at 0, take the syndrome, and set parity bit 2^j to its bit j. SECDED then sets word[0]
// so that the whole word has an even number of 1s.
func (c *HammingCode) Encode(data []int) ([]int, error) {
	if err := c.checkBits(data, c.k, "data"); err != nil {
		return nil, err
	}
	word := make([]int, c.length)
	for i, b := range data {
		word[c.data[i]-c.first] = b
	}
	syndrome, ones := c.scan(word)
	for j := 0; j < c.r; j++ {
		bit := (syndrome >> j) & 1
		word[1<<j-c.first] = bit
		ones += bit // the data's ones, then the parity bits' ones
	}
	if c.extended {
		word[0] = ones & 1
	}
	return word, nil
}

// Syndrome returns the XOR of the positions 1..n that hold a 1: 0 for a codeword.
func (c *HammingCode) Syndrome(word []int) (int, error) {
	if err := c.checkBits(word, c.length, "word"); err != nil {
		return 0, err
	}
	syndrome, _ := c.scan(word)
	return syndrome, nil
}

// Decode corrects up to one flipped bit, and with SECDED detects two, in one pass. Plain
// Hamming flips the bit the syndrome names, so two flips at p and q make it flip p ^ q and
// return wrong data as Corrected. SECDED: syndrome 0 and even parity is no error; odd parity
// is one flip at the syndrome (0 = the overall bit); a nonzero syndrome with even parity is a
// double error, detected and not corrected (Data is nil). The input is not modified.
func (c *HammingCode) Decode(word []int) (DecodeResult, error) {
	if err := c.checkBits(word, c.length, "word"); err != nil {
		return DecodeResult{}, err
	}
	syndrome, parity := c.scan(word)
	res := DecodeResult{Status: NoError, Position: -1, Syndrome: syndrome}
	if c.extended {
		res.Overall = parity
	}
	if c.extended && syndrome != 0 && parity == 0 {
		res.Status = DoubleError
		return res, nil
	}
	flip := -1
	if syndrome != 0 || res.Overall != 0 {
		res.Status, res.Position = Corrected, syndrome
		flip = syndrome - c.first
	}
	res.Data = make([]int, c.k)
	for i, p := range c.data {
		res.Data[i] = word[p-c.first]
		if p-c.first == flip {
			res.Data[i] ^= 1
		}
	}
	return res, nil
}

func bitsText(bits []int) string {
	var b strings.Builder
	for _, x := range bits {
		b.WriteByte(byte('0' + x))
	}
	return b.String()
}

func main() {
	code, _ := NewHammingCode(3, false)
	data := []int{1, 0, 1, 1}
	sent, _ := code.Encode(data)
	fmt.Printf("%s: data %s -> codeword %s (positions 1..7)\n", code.Name(), bitsText(data), bitsText(sent))
	received := append([]int(nil), sent...)
	received[5-1] ^= 1
	res, _ := code.Decode(received)
	fmt.Printf("flip position 5: %s -> syndrome %d, %s at %d, data %s\n", bitsText(received), res.Syndrome, res.Status, res.Position, bitsText(res.Data))

	secded, _ := NewHammingCode(3, true)
	twice, _ := secded.Encode(data)
	fmt.Printf("%s: codeword %s (positions 0..7)\n", secded.Name(), bitsText(twice))
	twice[2] ^= 1
	twice[6] ^= 1
	res, _ = secded.Decode(twice)
	fmt.Printf("flip positions 2 and 6: syndrome %d, overall %d -> %s\n", res.Syndrome, res.Overall, res.Status)

	plain := append([]int(nil), sent...)
	plain[2-1] ^= 1
	plain[6-1] ^= 1
	res, _ = code.Decode(plain)
	fmt.Printf("plain %s, the same two flips: %s at %d, data %s (sent %s)\n", code.Name(), res.Status, res.Position, bitsText(res.Data), bitsText(data))

	for r := MinR; r <= MaxR; r++ {
		c, _ := NewHammingCode(r, false)
		fmt.Printf("r = %d: %s, rate %.4f\n", r, c.Name(), c.Rate())
	}
}
