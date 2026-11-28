package main

import (
	"errors"
	"math"
	"math/bits"
	"math/rand"
	"reflect"
	"sort"
	"strconv"
	"strings"
	"testing"
)

// The pinned cases (between the PINNED markers) were computed by the Python implementation
// (hamming_code.py). The rest checks the bit convention, Encode against a reference built group
// by group, every single and double error on every codeword of Hamming(7, 4) and of the
// extended (8, 4) code, every single-bit error for each r from 2 to 12, the minimum distance by
// brute force, the rate and the edge cases.

type pinnedCase struct {
	r        int
	extended bool
	data     string
	flips    []int
	codeword string
	status   Status
	position int
	decoded  string
	syndrome int
	overall  int
}

// PINNED (generated from Python)
var pinned = []pinnedCase{
	{3, false, "1011", []int{}, "0110011", NoError, -1, "1011", 0, 0},
	{3, false, "1011", []int{5}, "0110011", Corrected, 5, "1011", 5, 0},
	{3, false, "1011", []int{1}, "0110011", Corrected, 1, "1011", 1, 0},
	{3, false, "1011", []int{7}, "0110011", Corrected, 7, "1011", 7, 0},
	{3, false, "1011", []int{2, 6}, "0110011", Corrected, 4, "1001", 4, 0},
	{3, false, "1011", []int{1, 2}, "0110011", Corrected, 3, "0011", 3, 0},
	{3, false, "1011", []int{3, 5, 6}, "0110011", NoError, -1, "0101", 0, 0},
	{3, false, "0000", []int{4}, "0000000", Corrected, 4, "0000", 4, 0},
	{3, false, "1111", []int{3}, "1111111", Corrected, 3, "1111", 3, 0},
	{3, true, "1011", []int{}, "00110011", NoError, -1, "1011", 0, 0},
	{3, true, "1011", []int{0}, "00110011", Corrected, 0, "1011", 0, 1},
	{3, true, "1011", []int{5}, "00110011", Corrected, 5, "1011", 5, 1},
	{3, true, "1011", []int{2, 6}, "00110011", DoubleError, -1, "", 4, 0},
	{3, true, "1011", []int{0, 7}, "00110011", DoubleError, -1, "", 7, 0},
	{3, true, "1011", []int{1, 2, 3}, "00110011", Corrected, 0, "0011", 0, 1},
	{3, true, "1011", []int{0, 1, 2, 3}, "00110011", NoError, -1, "0011", 0, 0},
	{3, true, "0000", []int{6}, "00000000", Corrected, 6, "0000", 6, 1},
	{2, false, "0", []int{}, "000", NoError, -1, "0", 0, 0},
	{2, false, "1", []int{2}, "111", Corrected, 2, "1", 2, 0},
	{2, false, "1", []int{1, 3}, "111", Corrected, 2, "0", 2, 0},
	{2, true, "1", []int{0}, "1111", Corrected, 0, "1", 0, 1},
	{2, true, "1", []int{1, 3}, "1111", DoubleError, -1, "", 2, 0},
	{4, false, "10110011100", []int{11}, "001001110011100", Corrected, 11, "10110011100", 11, 0},
	{4, false, "11111111111", []int{8, 9}, "111111111111111", Corrected, 1, "11110111111", 1, 0},
	{4, true, "10110011100", []int{15}, "1001001110011100", Corrected, 15, "10110011100", 15, 1},
	{4, true, "10110011100", []int{3, 12}, "1001001110011100", DoubleError, -1, "", 15, 0},
	{5, false, "11111111111111111111111111", []int{31}, "1111111111111111111111111111111", Corrected, 31, "11111111111111111111111111", 31, 0},
	{5, true, "00000000000000000000000000", []int{16, 17}, "00000000000000000000000000000000", DoubleError, -1, "", 1, 0},
	{5, true, "00111001010111000111100100", []int{1}, "01100011110010100111000111100100", Corrected, 1, "00111001010111000111100100", 1, 1},
	{3, true, "1111", []int{3, 5}, "11111111", DoubleError, -1, "", 6, 0},
	{3, false, "1110", []int{}, "0010110", NoError, -1, "1110", 0, 0},
	{3, true, "0001", []int{}, "01101001", NoError, -1, "0001", 0, 0},
	{2, true, "0", []int{3}, "0000", Corrected, 3, "0", 3, 1},
	{4, false, "00000011110", []int{6}, "000100000011110", Corrected, 6, "00000011110", 6, 0},
	{2, false, "1", []int{1, 2, 3}, "111", NoError, -1, "0", 0, 0},
	{2, false, "1", []int{1}, "111", Corrected, 1, "1", 1, 0},
	{2, true, "0", []int{2}, "0000", Corrected, 2, "0", 2, 1},
	{5, false, "11000010000111100110110010", []int{3}, "1010100100100001111100110110010", Corrected, 3, "11000010000111100110110010", 3, 0},
	{4, false, "00000111110", []int{3}, "010100010111110", Corrected, 3, "00000111110", 3, 0},
	{3, true, "0101", []int{2, 7}, "10100101", DoubleError, -1, "", 5, 0},
	{4, false, "00100110111", []int{3}, "110001010110111", Corrected, 3, "00100110111", 3, 0},
	{4, false, "00100101010", []int{8, 11}, "010101010101010", Corrected, 3, "10100111010", 3, 0},
	{2, true, "0", []int{1}, "0000", Corrected, 1, "0", 1, 1},
	{4, false, "00101110111", []int{5, 14}, "010001001110111", Corrected, 11, "01101100101", 11, 0},
}

func mustCode(t *testing.T, r int, extended bool) *HammingCode {
	t.Helper()
	c, err := NewHammingCode(r, extended)
	if err != nil {
		t.Fatal(err)
	}
	return c
}

func mustEncode(t *testing.T, c *HammingCode, data []int) []int {
	t.Helper()
	w, err := c.Encode(data)
	if err != nil {
		t.Fatal(err)
	}
	return w
}

func mustDecode(t *testing.T, c *HammingCode, word []int) DecodeResult {
	t.Helper()
	res, err := c.Decode(word)
	if err != nil {
		t.Fatal(err)
	}
	return res
}

func bitsOf(s string) []int {
	out := make([]int, len(s))
	for i := range s {
		out[i] = int(s[i] - '0')
	}
	return out
}

func firstPosition(c *HammingCode) int {
	if c.Extended() {
		return 0
	}
	return 1
}

func flipped(c *HammingCode, word []int, positions ...int) []int {
	out := append([]int(nil), word...)
	for _, p := range positions {
		out[p-firstPosition(c)] ^= 1
	}
	return out
}

func allData(k int) [][]int {
	var out [][]int
	for m := 0; m < 1<<k; m++ {
		d := make([]int, k)
		for i := range d {
			d[i] = (m >> i) & 1
		}
		out = append(out, d)
	}
	return out
}

func randomData(rng *rand.Rand, k int) []int {
	d := make([]int, k)
	for i := range d {
		d[i] = rng.Intn(2)
	}
	return d
}

// referenceEncode encodes from the definition, one parity group at a time; no syndrome trick.
func referenceEncode(r int, data []int, extended bool) []int {
	n := 1<<r - 1
	at := make([]int, n+1)
	var dataPositions []int
	for p := 1; p <= n; p++ {
		if p&(p-1) != 0 {
			dataPositions = append(dataPositions, p)
		}
	}
	for i, b := range data {
		at[dataPositions[i]] = b
	}
	for j := 0; j < r; j++ {
		ones := 0
		for _, q := range dataPositions {
			if (q>>j)&1 == 1 {
				ones += at[q]
			}
		}
		at[1<<j] = ones % 2
	}
	plain := at[1:]
	if !extended {
		return plain
	}
	return append([]int{weight(plain) % 2}, plain...)
}

// groupChecks sets bit j when group j (the positions 1..n with bit j set) holds an odd number of 1s.
func groupChecks(c *HammingCode, word []int) int {
	out := 0
	for j := 0; j < c.R(); j++ {
		ones := 0
		for p := 1; p <= c.N(); p++ {
			if (p>>j)&1 == 1 {
				ones += word[p-firstPosition(c)]
			}
		}
		out |= (ones % 2) << j
	}
	return out
}

func weight(w []int) int {
	ones := 0
	for _, b := range w {
		ones += b
	}
	return ones
}

func distance(a, b []int) int {
	d := 0
	for i := range a {
		if a[i] != b[i] {
			d++
		}
	}
	return d
}

func TestConvention(t *testing.T) {
	c := mustCode(t, 3, false)
	if c.R() != 3 || c.N() != 7 || c.K() != 4 || c.Length() != 7 || c.Name() != "Hamming(7, 4)" {
		t.Fatalf("Hamming(7, 4) parameters: %d %d %d %d %q", c.R(), c.N(), c.K(), c.Length(), c.Name())
	}
	if !reflect.DeepEqual(c.ParityPositions(), []int{1, 2, 4}) || !reflect.DeepEqual(c.DataPositions(), []int{3, 5, 6, 7}) {
		t.Fatal("positions", c.ParityPositions(), c.DataPositions())
	}
	if mustCode(t, 3, true).Name() != "extended Hamming(8, 4)" {
		t.Fatal(mustCode(t, 3, true).Name())
	}
	if got := mustEncode(t, c, []int{1, 0, 1, 1}); !reflect.DeepEqual(got, []int{0, 1, 1, 0, 0, 1, 1}) {
		t.Fatal(got)
	}
	if got := mustEncode(t, mustCode(t, 3, true), []int{1, 0, 1, 1}); !reflect.DeepEqual(got, []int{0, 0, 1, 1, 0, 0, 1, 1}) {
		t.Fatal(got)
	}
	for r := MinR; r <= MaxR; r++ {
		for _, ext := range []bool{false, true} {
			code := mustCode(t, r, ext)
			n := 1<<r - 1
			want := n
			if ext {
				want = n + 1
			}
			if code.N() != n || code.K() != n-r || code.Length() != want || len(code.DataPositions()) != code.K() {
				t.Fatalf("r = %d: %d %d %d", r, code.N(), code.K(), code.Length())
			}
		}
	}
	// The getters return copies.
	c.ParityPositions()[0] = 99
	if c.ParityPositions()[0] != 1 {
		t.Fatal("ParityPositions exposes the code's slice")
	}
}

func TestEncodeAgainstReference(t *testing.T) {
	for r := 2; r <= 4; r++ {
		for _, ext := range []bool{false, true} {
			c := mustCode(t, r, ext)
			for _, d := range allData(c.K()) {
				if got := mustEncode(t, c, d); !reflect.DeepEqual(got, referenceEncode(r, d, ext)) {
					t.Fatalf("r = %d, %v: %v", r, d, got)
				}
			}
		}
	}
	rng := rand.New(rand.NewSource(2))
	for r := 5; r <= MaxR; r++ {
		for _, ext := range []bool{false, true} {
			c := mustCode(t, r, ext)
			for k := 0; k < 3; k++ {
				d := randomData(rng, c.K())
				w := mustEncode(t, c, d)
				s, _ := c.Syndrome(w)
				if !reflect.DeepEqual(w, referenceEncode(r, d, ext)) || groupChecks(c, w) != 0 || s != 0 || (ext && weight(w)%2 != 0) {
					t.Fatalf("r = %d, extended = %v", r, ext)
				}
			}
		}
	}
}

func TestFailingGroupsAddUpToTheSyndrome(t *testing.T) {
	rng := rand.New(rand.NewSource(4))
	for r := MinR; r <= 7; r++ {
		for _, ext := range []bool{false, true} {
			c := mustCode(t, r, ext)
			for k := 0; k < 40; k++ {
				w := randomData(rng, c.Length())
				failing := groupChecks(c, w)
				sum := 0
				for _, p := range c.ParityPositions() {
					if failing&p != 0 {
						sum += p
					}
				}
				if s, _ := c.Syndrome(w); s != failing || mustDecode(t, c, w).Syndrome != sum {
					t.Fatalf("r = %d: syndrome %d, failing groups %b", r, s, failing)
				}
			}
		}
	}
}

func TestHamming74Exhaustive(t *testing.T) {
	c := mustCode(t, 3, false)
	undetected := 0
	for _, d := range allData(4) {
		sent := mustEncode(t, c, d)
		if res := mustDecode(t, c, sent); !reflect.DeepEqual(res, DecodeResult{NoError, -1, d, 0, 0}) {
			t.Fatal(res)
		}
		for p := 1; p <= 7; p++ {
			if res := mustDecode(t, c, flipped(c, sent, p)); !reflect.DeepEqual(res, DecodeResult{Corrected, p, d, p, 0}) {
				t.Fatal(d, p, res)
			}
		}
		// Two flips: the syndrome p ^ q names a third position, and the data comes out wrong.
		for p := 1; p <= 7; p++ {
			for q := p + 1; q <= 7; q++ {
				res := mustDecode(t, c, flipped(c, sent, p, q))
				landed := mustEncode(t, c, res.Data)
				if res.Status != Corrected || res.Position != p^q || reflect.DeepEqual(res.Data, d) ||
					!reflect.DeepEqual(landed, flipped(c, sent, p, q, p^q)) || distance(landed, sent) != 3 {
					t.Fatal(d, p, q, res)
				}
				for x := q + 1; x <= 7; x++ {
					res := mustDecode(t, c, flipped(c, sent, p, q, x))
					if reflect.DeepEqual(res.Data, d) {
						t.Fatal("three flips gave the right data", d, p, q, x)
					}
					if res.Status == NoError {
						undetected++
					}
				}
			}
		}
	}
	if undetected != 16*7 {
		t.Fatal("undetected triples:", undetected)
	}
}

func TestExtended84Exhaustive(t *testing.T) {
	c := mustCode(t, 3, true)
	for _, d := range allData(4) {
		sent := mustEncode(t, c, d)
		if res := mustDecode(t, c, sent); weight(sent)%2 != 0 || !reflect.DeepEqual(res, DecodeResult{NoError, -1, d, 0, 0}) {
			t.Fatal(res)
		}
		for p := 0; p <= 7; p++ {
			if res := mustDecode(t, c, flipped(c, sent, p)); !reflect.DeepEqual(res, DecodeResult{Corrected, p, d, p, 1}) {
				t.Fatal(d, p, res)
			}
			for q := p + 1; q <= 7; q++ {
				if res := mustDecode(t, c, flipped(c, sent, p, q)); !reflect.DeepEqual(res, DecodeResult{DoubleError, -1, nil, p ^ q, 0}) {
					t.Fatal(d, p, q, res)
				}
				for x := q + 1; x <= 7; x++ {
					res := mustDecode(t, c, flipped(c, sent, p, q, x))
					if res.Status != Corrected || res.Position != p^q^x || reflect.DeepEqual(res.Data, d) {
						t.Fatal("triple", d, p, q, x, res)
					}
				}
			}
		}
	}
	sent := mustEncode(t, c, []int{1, 0, 1, 1})
	counts := map[Status]int{}
	for m := 0; m < 256; m++ {
		if bits.OnesCount(uint(m)) != 4 {
			continue
		}
		var flips []int
		for p := 0; p < 8; p++ {
			if (m>>p)&1 == 1 {
				flips = append(flips, p)
			}
		}
		counts[mustDecode(t, c, flipped(c, sent, flips...)).Status]++
	}
	if counts[NoError] != 14 || counts[DoubleError] != 56 {
		t.Fatal("four flips:", counts)
	}
}

func TestEveryCodewordForSmallR(t *testing.T) {
	for r := 2; r <= 4; r++ {
		for _, ext := range []bool{false, true} {
			c := mustCode(t, r, ext)
			for _, d := range allData(c.K()) {
				sent := mustEncode(t, c, d)
				if mustDecode(t, c, sent).Status != NoError {
					t.Fatal(r, d)
				}
				for p := firstPosition(c); p <= c.N(); p++ {
					res := mustDecode(t, c, flipped(c, sent, p))
					if res.Status != Corrected || res.Position != p || !reflect.DeepEqual(res.Data, d) {
						t.Fatal(r, ext, d, p, res)
					}
				}
				if !ext {
					continue
				}
				for p := 0; p <= c.N(); p++ {
					for q := p + 1; q <= c.N(); q++ {
						if res := mustDecode(t, c, flipped(c, sent, p, q)); res.Status != DoubleError || res.Data != nil {
							t.Fatal(r, d, p, q, res)
						}
					}
				}
			}
		}
	}
}

func TestEverySingleErrorForEveryR(t *testing.T) {
	rng := rand.New(rand.NewSource(6))
	for r := MinR; r <= MaxR; r++ {
		for _, ext := range []bool{false, true} {
			c := mustCode(t, r, ext)
			rounds := 3
			if r >= 10 {
				rounds = 1
			}
			for k := 0; k < rounds; k++ {
				d := randomData(rng, c.K())
				word := mustEncode(t, c, d)
				for p := firstPosition(c); p <= c.N(); p++ {
					word[p-firstPosition(c)] ^= 1
					res := mustDecode(t, c, word)
					if res.Status != Corrected || res.Position != p || !reflect.DeepEqual(res.Data, d) {
						t.Fatalf("r = %d, extended = %v, position %d: %v at %d", r, ext, p, res.Status, res.Position)
					}
					word[p-firstPosition(c)] ^= 1
				}
			}
		}
	}
}

func TestSampledDoubleErrorsForEveryR(t *testing.T) {
	rng := rand.New(rand.NewSource(7))
	for r := MinR; r <= MaxR; r++ {
		c, plain := mustCode(t, r, true), mustCode(t, r, false)
		d := randomData(rng, c.K())
		sent, sentPlain := mustEncode(t, c, d), mustEncode(t, plain, d)
		for k := 0; k < 60; k++ {
			p, q := rng.Intn(c.N()+1), rng.Intn(c.N()+1)
			if p == q {
				continue
			}
			if res := mustDecode(t, c, flipped(c, sent, p, q)); res.Status != DoubleError {
				t.Fatal(r, p, q, res)
			}
			if p == 0 || q == 0 {
				continue
			}
			res := mustDecode(t, plain, flipped(plain, sentPlain, p, q))
			if res.Status != Corrected || res.Position != p^q || reflect.DeepEqual(res.Data, d) {
				t.Fatal("plain", r, p, q, res)
			}
		}
	}
}

func TestMinimumDistance(t *testing.T) {
	minimum := func(c *HammingCode) int {
		var words [][]int
		for _, d := range allData(c.K()) {
			words = append(words, mustEncode(t, c, d))
		}
		best := math.MaxInt
		for i := range words {
			for j := i + 1; j < len(words); j++ {
				if dd := distance(words[i], words[j]); dd < best {
					best = dd
				}
			}
		}
		return best
	}
	for r := 2; r <= 4; r++ {
		if got := minimum(mustCode(t, r, false)); got != 3 {
			t.Fatal("plain", r, got)
		}
		if got := minimum(mustCode(t, r, true)); got != 4 {
			t.Fatal("SECDED", r, got)
		}
	}
	var weights []int
	for _, d := range allData(4) {
		weights = append(weights, weight(mustEncode(t, mustCode(t, 3, false), d)))
	}
	sort.Ints(weights)
	if !reflect.DeepEqual(weights, []int{0, 3, 3, 3, 3, 3, 3, 3, 4, 4, 4, 4, 4, 4, 4, 7}) {
		t.Fatal(weights)
	}
}

func TestRate(t *testing.T) {
	previous := 0.0
	for r := MinR; r <= MaxR; r++ {
		plain, secded := mustCode(t, r, false), mustCode(t, r, true)
		k := float64(int(1)<<r - r - 1)
		if plain.Rate() != k/float64(int(1)<<r-1) || secded.Rate() != k/float64(int(1)<<r) {
			t.Fatal(r, plain.Rate(), secded.Rate())
		}
		if plain.Rate() <= previous || secded.Rate() >= plain.Rate() {
			t.Fatal("rates", r)
		}
		previous = plain.Rate()
	}
	if math.Abs(mustCode(t, 3, false).Rate()-4.0/7) > 1e-12 || mustCode(t, 3, true).Rate() != 0.5 || mustCode(t, 12, false).Rate() <= 0.997 {
		t.Fatal("known rates")
	}
}

func TestEdgeCases(t *testing.T) {
	for _, r := range []int{1, 0, -1, 13, 63, 64, 1000, math.MinInt, math.MaxInt} {
		for _, ext := range []bool{false, true} {
			c, err := NewHammingCode(r, ext)
			if c != nil || !errors.Is(err, ErrR) || !strings.Contains(err.Error(), "supports r from 2 to 12 (codewords of 3 to 4095 bits)") {
				t.Fatal(r, err)
			}
		}
	}
	c := mustCode(t, 3, false)
	secded := mustCode(t, 3, true)
	for _, d := range [][]int{nil, {}, {1, 0, 1}, {1, 0, 1, 1, 0}} {
		if _, err := c.Encode(d); !errors.Is(err, ErrLength) || !strings.HasPrefix(err.Error(), "data has "+strconv.Itoa(len(d))+" bits, but Hamming(7, 4) takes 4") {
			t.Fatal(d, err)
		}
	}
	for _, bad := range []int{2, -1, math.MaxInt} {
		if _, err := c.Encode([]int{1, 0, bad, 1}); !errors.Is(err, ErrNotBit) || !strings.HasPrefix(err.Error(), "data[2] = "+strconv.Itoa(bad)+" is not a bit: every bit must be 0 or 1") {
			t.Fatal(bad, err)
		}
	}
	if _, err := c.Encode([]int{2, 2, 2}); !errors.Is(err, ErrLength) {
		t.Fatal("the length is checked first:", err)
	}
	word := mustEncode(t, c, []int{1, 0, 1, 1})
	if _, err := secded.Decode(word); !errors.Is(err, ErrLength) || !strings.HasPrefix(err.Error(), "word has 7 bits, but extended Hamming(8, 4) takes 8") {
		t.Fatal(err)
	}
	if _, err := c.Decode(append([]int{0}, word...)); !strings.HasPrefix(err.Error(), "word has 8 bits, but Hamming(7, 4) takes 7") {
		t.Fatal(err)
	}
	if _, err := c.Syndrome(word[:6]); !errors.Is(err, ErrLength) {
		t.Fatal(err)
	}
	bad := append([]int(nil), word...)
	bad[6] = 3
	if _, err := c.Decode(bad); !errors.Is(err, ErrNotBit) || !strings.HasPrefix(err.Error(), "word[6] = 3 is not a bit") {
		t.Fatal(err)
	}
	// Decode leaves its input alone.
	received := flipped(c, word, 5)
	keep := append([]int(nil), received...)
	if res := mustDecode(t, c, received); !reflect.DeepEqual(res.Data, []int{1, 0, 1, 1}) || !reflect.DeepEqual(received, keep) {
		t.Fatal(res, received)
	}
	// r = 2 is the triple repetition code: one flip loses the vote, two flips win it.
	tiny := mustCode(t, 2, false)
	if !reflect.DeepEqual(mustEncode(t, tiny, []int{1}), []int{1, 1, 1}) || !reflect.DeepEqual(mustDecode(t, tiny, []int{1, 0, 1}).Data, []int{1}) ||
		!reflect.DeepEqual(mustDecode(t, tiny, []int{1, 0, 0}).Data, []int{0}) {
		t.Fatal("repetition code")
	}
	if s, _ := c.Syndrome([]int{0, 1, 1, 0, 1, 1, 1}); s != 5 {
		t.Fatal(s)
	}
	if NoError.String() != "no error" || Corrected.String() != "corrected" || DoubleError.String() != "double error" {
		t.Fatal("status names")
	}
}

func TestPinned(t *testing.T) {
	if len(pinned) < 40 {
		t.Fatal(len(pinned))
	}
	for _, pc := range pinned {
		c := mustCode(t, pc.r, pc.extended)
		sent := mustEncode(t, c, bitsOf(pc.data))
		if got := bitsText(sent); got != pc.codeword {
			t.Fatalf("%+v: codeword %s", pc, got)
		}
		res := mustDecode(t, c, flipped(c, sent, pc.flips...))
		decoded := ""
		if res.Data != nil {
			decoded = bitsText(res.Data)
		}
		if res.Status != pc.status || res.Position != pc.position || decoded != pc.decoded || res.Syndrome != pc.syndrome || res.Overall != pc.overall {
			t.Fatalf("%+v: got %v %d %q %d %d", pc, res.Status, res.Position, decoded, res.Syndrome, res.Overall)
		}
	}
}
