package main

import (
	"errors"
	"fmt"
	"math"
	"math/bits"
	"reflect"
	"strconv"
	"testing"
)

// The pinned values (between the PINNED markers) were computed by the Python implementation
// (hyperloglog.py): hashes with their register and rank, splits of hashes, alpha_m, linear
// counting, and the registers, raw estimate and estimate of whole sketches and merges. The raw
// estimate is compared exactly; linear counting calls math.Log, which is Go's own code and
// differs from the C library's log in the last bit for some inputs, so it is compared within
// one unit in the last place. The rest checks the published FNV-1a values, IntKey's bytes, the
// split against the hash's bit string, duplicates, the edge cases, the switch to linear
// counting, the error on seeded streams, merging and the errors.

type hashCase struct {
	data            string
	seed, hash      uint64
	index4, rank4   int
	index14, rank14 int
}

type splitCase struct {
	h              uint64
	p, index, rank int
}

type alphaCase struct {
	p                       int
	alpha, stdErr, emptyRaw float64
}

type linearCase struct {
	m, zeros int
	value    float64
}

// segment: kind 's' adds the items, 'r' the strings prefix + i, 'n' the integers i (IntKey).
type segment struct {
	kind         byte
	items        []string
	prefix       string
	start, count int64
}

// summary: fingerprint is Hash64 of the registers as bytes; registers is nil when m > 64.
type summary struct {
	fingerprint    uint64
	nonzero, zeros int
	raw, estimate  float64
	linear         bool
	registers      []uint8
}

type sketchCase struct {
	p      int
	seed   uint64
	stream []segment
	want   summary
}

type mergeCase struct {
	p    int
	seed uint64
	a, b []segment
	want summary
}

// PINNED (generated from Python)
var pinnedHashes = []hashCase{
	{"", 0, 0xf52a15e9a9b5e89b, 15, 2, 15690, 1},
	{"a", 0, 0x02c0bdbf481420f8, 0, 3, 176, 3},
	{"cat", 0, 0xabc55d317f9d6792, 10, 1, 10993, 2},
	{"cat", 1, 0x2ff571dfed0209ee, 2, 1, 3069, 2},
	{"bat", 0, 0x2ff571dfed0209ee, 2, 1, 3069, 2},
	{"ant", 0, 0xf07f835520feae8d, 15, 6, 15391, 1},
	{"cat", 0xffffffffffffffff, 0xcaf3b6f532a23c5a, 12, 1, 12988, 1},
	{IntKey(42), 0, 0xe15f07fef55b9454, 14, 4, 14423, 1},
	{IntKey(-1), 0, 0x9795737c4a2dacd5, 9, 2, 9701, 2},
	{IntKey(math.MinInt64), 7, 0x227ee1bda7ad4019, 2, 3, 2207, 1},
	{IntKey(9223372036854775807), 0, 0xa9686622d76c426b, 10, 1, 10842, 4},
	{"\xc3\xbcber", 0, 0x3cff78364355f1a2, 3, 1, 3903, 1},
	{"\x00\x01\x02\x03\x04\x05\x06\x07\x08\x09\x0a\x0b\x0c\x0d\x0e\x0f\x10\x11\x12\x13\x14\x15\x16\x17\x18\x19\x1a\x1b\x1c\x1d\x1e\x1f !\x22#$%&'()*+,-./0123456789:;<=>?@ABCDEFGHIJKLMNOPQRSTUVWXYZ[\x5c]^_`abcdefghijklmnopqrstuvwxyz{|}~\x7f\x80\x81\x82\x83\x84\x85\x86\x87\x88\x89\x8a\x8b\x8c\x8d\x8e\x8f\x90\x91\x92\x93\x94\x95\x96\x97\x98\x99\x9a\x9b\x9c\x9d\x9e\x9f\xa0\xa1\xa2\xa3\xa4\xa5\xa6\xa7\xa8\xa9\xaa\xab\xac\xad\xae\xaf\xb0\xb1\xb2\xb3\xb4\xb5\xb6\xb7\xb8\xb9\xba\xbb\xbc\xbd\xbe\xbf\xc0\xc1\xc2\xc3\xc4\xc5\xc6\xc7\xc8\xc9\xca\xcb\xcc\xcd\xce\xcf\xd0\xd1\xd2\xd3\xd4\xd5\xd6\xd7\xd8\xd9\xda\xdb\xdc\xdd\xde\xdf\xe0\xe1\xe2\xe3\xe4\xe5\xe6\xe7\xe8\xe9\xea\xeb\xec\xed\xee\xef\xf0\xf1\xf2\xf3\xf4\xf5\xf6\xf7\xf8\xf9\xfa\xfb\xfc\xfd\xfe\xff", 0, 0xef2687f0d4371fe2, 14, 1, 15305, 1},
	{"\x00", 0, 0x25fc6dd36ce04b20, 2, 2, 2431, 4},
	{"user-123", 12345, 0xa5a6b0fa9cd7ac34, 10, 2, 10601, 1},
}
var pinnedSplits = []splitCase{
	{0, 4, 0, 61},
	{0xffffffffffffffff, 4, 15, 1},
	{1, 4, 0, 60},
	{0x0800000000000000, 4, 0, 1},
	{0x0fffffffffffffff, 4, 0, 1},
	{0, 16, 0, 49},
	{0xffffffffffffffff, 16, 65535, 1},
	{1, 16, 0, 48},
	{0x0000800000000000, 16, 0, 1},
	{0x0000ffffffffffff, 16, 0, 1},
	{0x0000003cbb59bff7, 6, 0, 21},
	{0x0000009dd8904f07, 10, 0, 15},
	{0x0008cdbc90ca4589, 12, 0, 1},
	{411288093, 6, 0, 30},
	{0x000000024b9005b8, 5, 0, 26},
	{544502711, 6, 0, 29},
}
var pinnedAlphas = []alphaCase{
	{4, 0.673, 0.26, 10.768},
	{5, 0.697, 0.18384776310850234, 22.304},
	{6, 0.709, 0.13, 45.376},
	{7, 0.7152704932638152, 0.09192388155425117, 91.55462313776835},
	{8, 0.7182725932495458, 0.065, 183.87778387188374},
	{9, 0.7197831133217303, 0.045961940777125586, 368.5289540207259},
	{10, 0.7205407583220416, 0.0325, 737.8337365217706},
	{11, 0.7209201792610241, 0.022980970388562793, 1476.4445271265774},
	{12, 0.7211100396160289, 0.01625, 2953.6667222672545},
	{13, 0.7212050072994537, 0.011490485194281396, 5908.111419797125},
	{14, 0.7212525005219688, 0.008125, 11817.000968551936},
	{15, 0.7212762494789677, 0.005745242597140698, 23634.780142926815},
	{16, 0.7212881245439701, 0.0040625, 47270.33853011362},
}
var pinnedLinear = []linearCase{
	{16, 16, 0.0},
	{16, 15, 1.0326163382011386},
	{16, 10, 7.52005806793177},
	{16, 1, 44.3614195558365},
	{1024, 700, 389.5208658493936},
	{4096, 1, 34069.57021888243},
	{65536, 12345, 109402.42245581833},
	{65536, 65535, 1.0000076294721387},
}
var pinnedSketches = []sketchCase{
	{4, 0, []segment{{kind: 's', items: []string{"cat", "dog", "owl", "ant", "emu", "pig", "rat", "cat", "eel", "dog"}}},
		summary{0xa02c80bc7fcd7bb6, 6, 10, 14.800579865771812, 7.52005806793177, true, []uint8{0, 0, 2, 0, 2, 0, 0, 0, 3, 0, 1, 0, 0, 0, 1, 6}}},
	{4, 0, []segment{},
		summary{0x68752350ae1d483f, 0, 16, 10.768, 0.0, true, []uint8{0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0}}},
	{4, 3, []segment{{kind: 's', items: []string{"cat"}}},
		summary{0x1af7b85a5eef58e4, 1, 15, 11.115354838709678, 1.0326163382011386, true, []uint8{0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1}}},
	{4, 326, []segment{{kind: 'r', prefix: "w", start: 0, count: 42}},
		summary{0xfae41624c53aed7f, 16, 0, 33.61717073170732, 33.61717073170732, false, []uint8{2, 1, 1, 1, 1, 1, 5, 3, 3, 5, 1, 1, 1, 4, 2, 2}}},
	{5, 1, []segment{{kind: 'n', start: 0, count: 100}},
		summary{0x17657eeb1c0fa276, 32, 0, 104.64365851737838, 104.64365851737838, false, []uint8{4, 12, 3, 1, 5, 3, 3, 7, 1, 4, 1, 2, 4, 1, 1, 4, 3, 3, 1, 6, 3, 6, 3, 1, 3, 2, 2, 2, 3, 1, 2, 3}}},
	{6, 7, []segment{{kind: 'r', prefix: "item-", start: 0, count: 200}},
		summary{0xac3605844422023c, 62, 2, 203.7363708518528, 203.7363708518528, false, []uint8{1, 5, 3, 1, 4, 2, 1, 1, 4, 3, 3, 3, 1, 2, 6, 3, 2, 4, 3, 4, 2, 3, 3, 2, 3, 1, 1, 0, 8, 1, 1, 2, 4, 1, 2, 4, 2, 2, 0, 3, 2, 2, 4, 4, 3, 2, 13, 6, 3, 4, 4, 1, 5, 2, 3, 5, 4, 4, 3, 3, 4, 1, 3, 4}}},
	{6, 0, []segment{{kind: 's', items: []string{IntKey(0), IntKey(-1), IntKey(9223372036854775807), IntKey(math.MinInt64), "", "\xc3\xbcber", "a b", IntKey(42), "42"}}},
		summary{0x65b29b47c05bc4ec, 9, 55, 50.92057424657534, 9.699193480140856, true, []uint8{0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 3, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 2, 0, 0, 0, 0, 1, 0, 0, 0, 5, 2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 3, 0, 0, 2, 0, 2, 0, 0, 2, 0, 0}}},
	{7, 0xffffffffffffffff, []segment{{kind: 'r', prefix: "k", start: 0, count: 500}},
		summary{0x068ad86a2542e9cf, 128, 0, 509.6728631944605, 509.6728631944605, false, nil}},
	{8, 0, []segment{{kind: 'r', prefix: "d", start: 0, count: 50}, {kind: 'r', prefix: "d", start: 0, count: 50}, {kind: 'r', prefix: "d", start: 0, count: 50}, {kind: 'r', prefix: "d", start: 0, count: 50}, {kind: 'r', prefix: "d", start: 0, count: 50}, {kind: 'r', prefix: "d", start: 0, count: 50}, {kind: 'r', prefix: "d", start: 0, count: 50}, {kind: 'r', prefix: "d", start: 0, count: 50}, {kind: 'r', prefix: "d", start: 0, count: 50}, {kind: 'r', prefix: "d", start: 0, count: 50}, {kind: 'r', prefix: "d", start: 0, count: 50}, {kind: 'r', prefix: "d", start: 0, count: 50}, {kind: 'r', prefix: "d", start: 0, count: 50}, {kind: 'r', prefix: "d", start: 0, count: 50}, {kind: 'r', prefix: "d", start: 0, count: 50}, {kind: 'r', prefix: "d", start: 0, count: 50}, {kind: 'r', prefix: "d", start: 0, count: 50}, {kind: 'r', prefix: "d", start: 0, count: 50}, {kind: 'r', prefix: "d", start: 0, count: 50}, {kind: 'r', prefix: "d", start: 0, count: 50}},
		summary{0x7389182ab6bd6d4a, 44, 212, 209.22658594047803, 48.27933947073279, true, nil}},
	{8, 2, []segment{{kind: 'r', prefix: "x", start: 0, count: 5000}},
		summary{0xf3aac881bf4df980, 256, 0, 4949.425790667531, 4949.425790667531, false, nil}},
	{9, 0, []segment{{kind: 'r', prefix: "y", start: 0, count: 1300}},
		summary{0xdd9e27e400166e8f, 479, 33, 1401.476861474541, 1401.476861474541, false, nil}},
	{10, 0, []segment{{kind: 'r', prefix: "item-", start: 0, count: 1000}},
		summary{0xed5cd344341cd275, 635, 389, 1342.193245369507, 991.1218810685509, true, nil}},
	{10, 12345, []segment{{kind: 'n', start: -15000, count: 30000}},
		summary{0x2408ee6c01995073, 1024, 0, 28520.55060548782, 28520.55060548782, false, nil}},
	{11, 99, []segment{{kind: 'r', prefix: "user-", start: 0, count: 20000}, {kind: 'n', start: 0, count: 500}},
		summary{0x0b31296c89708d21, 2048, 0, 20475.14754099509, 20475.14754099509, false, nil}},
	{12, 0, []segment{{kind: 'r', prefix: "item-", start: 0, count: 100000}},
		summary{0x5e5e797a021f3d4f, 4096, 0, 99706.65593695533, 99706.65593695533, false, nil}},
	{13, 5, []segment{{kind: 'n', start: 0, count: 50000}},
		summary{0xaa677827f4b6dcc0, 8169, 23, 49535.29363240747, 49535.29363240747, false, nil}},
	{14, 0, []segment{{kind: 'r', prefix: "item-", start: 0, count: 10000}},
		summary{0xd0c500e6cac71f02, 7437, 8947, 17289.33694114186, 9912.106488490203, true, nil}},
	{14, 0, []segment{{kind: 'r', prefix: "item-", start: 0, count: 100000}},
		summary{0xa555d621fbfb4e3b, 16345, 39, 99865.14820813415, 99865.14820813415, false, nil}},
	{15, 77, []segment{{kind: 'r', prefix: "z", start: 0, count: 150000}},
		summary{0x480e071aeaa90490, 32443, 325, 151376.34025383097, 151376.34025383097, false, nil}},
	{16, 0, []segment{{kind: 'r', prefix: "item-", start: 0, count: 50000}},
		summary{0x2da7d3cba4c06e11, 34963, 30573, 75622.00656146741, 49970.04286114671, true, nil}},
	{16, 1, []segment{{kind: 'r', prefix: "q", start: 0, count: 300000}},
		summary{0x948c7f620f4b1f3f, 64869, 667, 300428.3905572662, 300428.3905572662, false, nil}},
	{11, 0xbbe9c6751d524905, []segment{{kind: 'r', prefix: "a", start: 14, count: 10482}},
		summary{0x3d8698e618aea8bb, 2038, 10, 9985.853562654278, 9985.853562654278, false, nil}},
	{10, 0x5c22c46963e968fd, []segment{{kind: 'r', prefix: "c.", start: 884, count: 5709}},
		summary{0x374a0757e4c7ff71, 1019, 5, 5711.313893620739, 5711.313893620739, false, nil}},
	{4, 0xbe84762b3b9be05d, []segment{{kind: 'r', prefix: "b-", start: 98, count: 83}},
		summary{0xfe4ca4e8cab2e2ff, 15, 1, 63.64462914862915, 63.64462914862915, false, []uint8{6, 7, 2, 2, 6, 3, 0, 8, 3, 5, 2, 4, 2, 4, 2, 7}}},
	{11, 0x7b81e5e0309e6043, []segment{{kind: 'r', prefix: "b-", start: 368, count: 11748}},
		summary{0x61555213c0954e05, 2038, 10, 11513.29054976447, 11513.29054976447, false, nil}},
	{4, 0x1f95e90587134be1, []segment{{kind: 'r', prefix: "a", start: 898, count: 84}},
		summary{0xd2723d2e6fbe0128, 15, 1, 67.49155011476664, 67.49155011476664, false, []uint8{3, 3, 0, 5, 2, 5, 2, 6, 5, 8, 2, 3, 9, 2, 5, 5}}},
}
var pinnedMerges = []mergeCase{
	{8, 0, []segment{{kind: 'r', prefix: "a", start: 0, count: 1000}},
		[]segment{{kind: 'r', prefix: "a", start: 500, count: 1500}},
		summary{0xad8f0531625f45f0, 256, 0, 2054.7971002114837, 2054.7971002114837, false, nil}},
	{4, 0, []segment{{kind: 's', items: []string{"cat", "dog", "owl", "ant", "emu", "pig", "rat", "cat", "eel", "dog"}}},
		[]segment{},
		summary{0xa02c80bc7fcd7bb6, 6, 10, 14.800579865771812, 7.52005806793177, true, []uint8{0, 0, 2, 0, 2, 0, 0, 0, 3, 0, 1, 0, 0, 0, 1, 6}}},
	{12, 9, []segment{{kind: 'n', start: 0, count: 20000}},
		[]segment{{kind: 'n', start: 10000, count: 30000}},
		summary{0x79dcfe78a59f08f7, 4095, 1, 38881.65485053273, 38881.65485053273, false, nil}},
	{6, 99, []segment{{kind: 's', items: []string{"cat", "dog"}}},
		[]segment{{kind: 's', items: []string{"owl", "cat"}}, {kind: 'r', prefix: "m", start: 0, count: 300}},
		summary{0xf1eca2d7b5fd2994, 63, 1, 299.29161996779385, 299.29161996779385, false, []uint8{5, 3, 4, 5, 2, 4, 1, 1, 1, 2, 5, 3, 2, 3, 3, 8, 6, 2, 5, 5, 1, 5, 5, 2, 7, 4, 5, 8, 7, 4, 6, 1, 2, 4, 4, 3, 6, 8, 4, 2, 5, 4, 3, 2, 0, 4, 2, 4, 4, 2, 3, 1, 4, 4, 5, 3, 2, 5, 2, 4, 3, 2, 5, 8}}},
	{14, 3, []segment{{kind: 'r', prefix: "u", start: 0, count: 5000}},
		[]segment{{kind: 'r', prefix: "v", start: 0, count: 60000}},
		summary{0x42a12b49a6d7b55b, 16056, 328, 64857.31835772487, 64857.31835772487, false, nil}},
}

// END PINNED

// withinOneULP: equal, or one unit in the last place apart, the most two logarithms differed.
func withinOneULP(got, want float64) bool {
	return got == want || got == math.Nextafter(want, math.Inf(1)) || got == math.Nextafter(want, math.Inf(-1))
}

func mustNew(t *testing.T, p int, seed uint64) *HyperLogLog {
	t.Helper()
	s, err := NewHyperLogLog(p, seed)
	if err != nil {
		t.Fatalf("NewHyperLogLog(%d, %d): %v", p, seed, err)
	}
	return s
}

func feed(s *HyperLogLog, stream []segment) {
	for _, seg := range stream {
		switch seg.kind {
		case 's':
			for _, item := range seg.items {
				s.Add(item)
			}
		case 'r':
			for i := seg.start; i < seg.start+seg.count; i++ {
				s.Add(seg.prefix + strconv.FormatInt(i, 10))
			}
		default:
			for i := seg.start; i < seg.start+seg.count; i++ {
				s.Add(IntKey(i))
			}
		}
	}
}

func checkSummary(t *testing.T, s *HyperLogLog, want summary, where string) {
	t.Helper()
	if got := Hash64(string(s.Registers()), 0); got != want.fingerprint {
		t.Errorf("%s: register fingerprint %#x, want %#x", where, got, want.fingerprint)
	}
	if s.ZeroRegisters() != want.zeros || s.M()-s.ZeroRegisters() != want.nonzero {
		t.Errorf("%s: %d registers at 0, want %d", where, s.ZeroRegisters(), want.zeros)
	}
	if got := s.RawEstimate(); got != want.raw {
		t.Errorf("%s: RawEstimate() = %v, want exactly %v", where, got, want.raw)
	}
	linear := s.RawEstimate() <= 2.5*float64(s.M()) && s.ZeroRegisters() > 0
	if linear != want.linear {
		t.Errorf("%s: linear counting %v, want %v", where, linear, want.linear)
	}
	got := s.Estimate()
	if want.linear && !withinOneULP(got, want.estimate) || !want.linear && got != want.estimate {
		t.Errorf("%s: Estimate() = %v, want %v", where, got, want.estimate)
	}
	if want.registers != nil && !reflect.DeepEqual(s.Registers(), want.registers) {
		t.Errorf("%s: registers %v, want %v", where, s.Registers(), want.registers)
	}
}

// directSplit reads (index, rank) off the bit string of h: the reference for SplitHash.
func directSplit(h uint64, p int) (int, int) {
	bitString := fmt.Sprintf("%064b", h)
	index, _ := strconv.ParseUint(bitString[:p], 2, 64)
	for k := p; k < 64; k++ {
		if bitString[k] == '1' {
			return int(index), k - p + 1
		}
	}
	return int(index), 65 - p
}

// rng is SplitMix64 as a random source: deterministic streams for the property tests.
type rng struct{ state uint64 }

func (r *rng) next() uint64 {
	r.state += 0x9e3779b97f4a7c15
	return Mix64(r.state)
}

func TestPinnedHashes(t *testing.T) {
	for _, c := range pinnedHashes {
		if got := Hash64(c.data, c.seed); got != c.hash {
			t.Errorf("Hash64(%q, %d) = %#x, want %#x", c.data, c.seed, got, c.hash)
		}
		i4, r4, _ := SplitHash(c.hash, 4)
		i14, r14, _ := SplitHash(c.hash, 14)
		if i4 != c.index4 || r4 != c.rank4 || i14 != c.index14 || r14 != c.rank14 {
			t.Errorf("SplitHash(%#x): (%d, %d) and (%d, %d)", c.hash, i4, r4, i14, r14)
		}
		if i, r := mustNew(t, 14, c.seed).IndexAndRank(c.data); i != c.index14 || r != c.rank14 {
			t.Errorf("IndexAndRank(%q) = (%d, %d)", c.data, i, r)
		}
	}
	for _, c := range pinnedSplits {
		if i, r, err := SplitHash(c.h, c.p); err != nil || i != c.index || r != c.rank {
			t.Errorf("SplitHash(%#x, %d) = (%d, %d, %v), want (%d, %d)", c.h, c.p, i, r, err, c.index, c.rank)
		}
	}
}

func TestPinnedEstimates(t *testing.T) {
	for _, c := range pinnedAlphas {
		empty := mustNew(t, c.p, 0)
		if Alpha(empty.M()) != c.alpha || empty.StandardError() != c.stdErr || empty.RawEstimate() != c.emptyRaw || empty.Estimate() != 0 {
			t.Errorf("p = %d: alpha %v, standard error %v, raw %v, estimate %v", c.p, Alpha(empty.M()), empty.StandardError(), empty.RawEstimate(), empty.Estimate())
		}
	}
	for _, c := range pinnedLinear {
		if got := LinearCounting(c.m, c.zeros); !withinOneULP(got, c.value) {
			t.Errorf("LinearCounting(%d, %d) = %v, want %v", c.m, c.zeros, got, c.value)
		}
	}
	for n, c := range pinnedSketches {
		s := mustNew(t, c.p, c.seed)
		feed(s, c.stream)
		checkSummary(t, s, c.want, fmt.Sprintf("sketch %d (p = %d)", n, c.p))
	}
	for n, c := range pinnedMerges {
		a, b := mustNew(t, c.p, c.seed), mustNew(t, c.p, c.seed)
		feed(a, c.a)
		feed(b, c.b)
		if err := a.Merge(b); err != nil {
			t.Fatal(err)
		}
		checkSummary(t, a, c.want, fmt.Sprintf("merge %d (p = %d)", n, c.p))
	}
}

func TestPublishedValues(t *testing.T) {
	cases := map[string]uint64{"": 0xcbf29ce484222325, "a": 0xaf63dc4c8601ec8c, "foobar": 0x85944171f73967e8}
	for data, want := range cases {
		if got := FNV1a64(data, 0); got != want {
			t.Errorf("FNV1a64(%q) = %#x, want %#x", data, got, want)
		}
	}
	if FNV1a64("", math.MaxUint64) != fnvOffset^math.MaxUint64 || Mix64(0) != 0 {
		t.Error("the seed is xored into the offset basis, and Mix64(0) = 0")
	}
	if Hash64("cat", 1) != Hash64("bat", 0) {
		t.Error("a low seed bit is a first byte bit")
	}
}

func TestIntKey(t *testing.T) {
	if IntKey(42) != "\x2a\x00\x00\x00\x00\x00\x00\x00" || IntKey(-1) != "\xff\xff\xff\xff\xff\xff\xff\xff" || IntKey(math.MinInt64) != "\x00\x00\x00\x00\x00\x00\x00\x80" {
		t.Error("IntKey bytes")
	}
	if Hash64(IntKey(1), 0) == Hash64("1", 0) {
		t.Error("the integer 1 and the text 1 are different items")
	}
}

func TestSplitAgainstBits(t *testing.T) {
	r := rng{64}
	for p := MinP; p <= MaxP; p++ {
		hs := []uint64{0, 1, math.MaxUint64, 1 << 63, 1<<(64-p) - 1, 1 << (64 - p), 1 << (63 - p)}
		for i := 0; i < 300; i++ {
			hs = append(hs, r.next()>>(r.next()%64))
		}
		for _, h := range hs {
			gi, gr, err := SplitHash(h, p)
			wi, wr := directSplit(h, p)
			if err != nil || gi != wi || gr != wr {
				t.Fatalf("SplitHash(%#x, %d) = (%d, %d, %v), want (%d, %d)", h, p, gi, gr, err, wi, wr)
			}
		}
		if _, rank, _ := SplitHash(0, p); rank != 65-p {
			t.Errorf("p = %d: the rest all zero gives rank %d", p, rank)
		}
		if _, rank, _ := SplitHash(1, p); rank != 64-p {
			t.Errorf("p = %d: only the last bit gives rank %d", p, rank)
		}
	}
	if bits.LeadingZeros64(0) != 64 {
		t.Error("LeadingZeros64(0) is 64, which split relies on")
	}
}

func TestEmptyOneAndDuplicates(t *testing.T) {
	for p := MinP; p <= MaxP; p++ {
		s := mustNew(t, p, 0)
		if s.P() != p || s.M() != 1<<p || s.Seed() != 0 || s.ZeroRegisters() != s.M() || s.Estimate() != 0 {
			t.Errorf("empty sketch at p = %d", p)
		}
	}
	one := mustNew(t, 10, 3)
	index, rank := one.IndexAndRank("cat")
	if !one.Add("cat") || int(one.Registers()[index]) != rank || one.ZeroRegisters() != 1023 {
		t.Error("one item raises one register to its rank")
	}
	if one.Estimate() != LinearCounting(1024, 1023) || math.Abs(one.Estimate()-1) > 0.001 {
		t.Errorf("one item: Estimate() = %v", one.Estimate())
	}
	s := mustNew(t, 8, 0)
	for i := 0; i < 300; i++ {
		s.Add("d" + strconv.Itoa(i%97))
	}
	before, estimate := s.Registers(), s.Estimate()
	for i := 0; i < 97; i++ {
		if s.Add("d" + strconv.Itoa(i)) {
			t.Fatalf("a duplicate raised a register")
		}
	}
	if !reflect.DeepEqual(s.Registers(), before) || s.Estimate() != estimate {
		t.Error("duplicates changed the sketch")
	}
	for p := MinP; p <= MaxP; p++ {
		full := mustNew(t, p, 0)
		if !full.AddHash(0) || full.AddHash(0) || int(full.Registers()[0]) != 65-p {
			t.Errorf("p = %d: AddHash(0) raises register 0 to 65 - p once", p)
		}
		for j := 1; j < full.M(); j++ {
			full.AddHash(uint64(j) << (64 - p))
		}
		if full.ZeroRegisters() != 0 || full.Estimate() != Alpha(full.M())*math.Ldexp(1, 65) || full.Estimate() <= math.Ldexp(1, 64) {
			t.Errorf("p = %d: the largest estimate %v is not alpha_m * 2^65", p, full.Estimate())
		}
	}
}

func TestRegistersMatchADirectComputation(t *testing.T) {
	r := rng{2026}
	for trial := 0; trial < 6; trial++ {
		p := 4 + int(r.next()%13)
		seed := uint64(0)
		if trial%2 == 1 {
			seed = r.next()
		}
		s := mustNew(t, p, seed)
		want := make([]uint8, 1<<p)
		for i := 0; i < 3000; i++ {
			item := IntKey(int64(r.next()%2000) - 1000)
			if r.next()%2 == 1 {
				item = "w" + strconv.FormatUint(r.next()%1000, 10)
			}
			s.Add(item)
			index, rank := directSplit(Hash64(item, seed), p)
			want[index] = max(want[index], uint8(rank))
		}
		if !reflect.DeepEqual(s.Registers(), want) {
			t.Errorf("p = %d, seed %d: registers differ from the bit strings", p, seed)
		}
	}
}

func TestEstimateBranches(t *testing.T) {
	seen := map[string]int{}
	r := rng{31}
	for stream := 0; stream < 60; stream++ {
		p := 7
		if stream < 50 {
			p = 4
		}
		s := mustNew(t, p, r.next())
		m := float64(s.M())
		for i := 0; i < 8*s.M(); i++ {
			s.Add("b" + strconv.Itoa(i))
			raw, zeros := s.RawEstimate(), s.ZeroRegisters()
			switch {
			case raw <= 2.5*m && zeros > 0:
				seen["linear"]++
				if s.Estimate() != LinearCounting(s.M(), zeros) {
					t.Fatal("linear counting below 2.5 m")
				}
			default:
				if raw <= 2.5*m {
					seen["raw, no zero register"]++
				} else {
					seen["raw"]++
				}
				if s.Estimate() != raw {
					t.Fatal("the raw estimate otherwise")
				}
			}
		}
	}
	if len(seen) != 3 {
		t.Errorf("not every branch ran: %v", seen)
	}
}

func TestAccuracy(t *testing.T) {
	for _, p := range []int{4, 6, 8, 10} {
		m := 1 << p
		target := 1.04 / math.Sqrt(float64(m))
		var errs []float64
		for trial := uint64(0); trial < 200; trial++ {
			s := mustNew(t, p, 1000*uint64(p)+trial)
			prefix := "t" + strconv.FormatUint(trial, 10) + "-"
			for i := 1; i <= 40*m; i++ {
				s.Add(prefix + strconv.Itoa(i-1))
				if i == 10*m || i == 20*m || i == 40*m {
					errs = append(errs, s.Estimate()/float64(i)-1)
				}
			}
		}
		mean, variance := 0.0, 0.0
		for _, e := range errs {
			mean += e
		}
		mean /= float64(len(errs))
		for _, e := range errs {
			variance += (e - mean) * (e - mean)
		}
		sd := math.Sqrt(variance / float64(len(errs)-1))
		if math.Abs(sd/target-1) > 0.15 || math.Abs(mean) > 0.35*target {
			t.Errorf("p = %d: mean %+.4f, standard deviation %.4f, 1.04 / sqrt(m) = %.4f", p, mean, sd, target)
		}
	}
	for _, n := range []int{16, 64, 256} {
		rawErr, estErr := 0.0, 0.0
		for trial := uint64(0); trial < 40; trial++ {
			s := mustNew(t, 8, 5000+trial)
			for i := 0; i < n; i++ {
				s.Add("s" + strconv.FormatUint(trial, 10) + "-" + strconv.Itoa(i))
			}
			rawErr += math.Abs(s.RawEstimate()/float64(n) - 1)
			estErr += math.Abs(s.Estimate()/float64(n) - 1)
		}
		if estErr/40 >= 0.05 || rawErr/40 <= 0.3 {
			t.Errorf("n = %d: mean error %.3f with linear counting, %.3f raw", n, estErr/40, rawErr/40)
		}
	}
}

func TestMerge(t *testing.T) {
	r := rng{5}
	for trial := 0; trial < 5; trial++ {
		p, seed := 4+2*trial, r.next()
		a, b, whole, firstAgain := mustNew(t, p, seed), mustNew(t, p, seed), mustNew(t, p, seed), mustNew(t, p, seed)
		for i := 0; i < 2000; i++ {
			item := "u" + strconv.FormatUint(r.next()%3000, 10)
			a.Add(item)
			whole.Add(item)
			firstAgain.Add(item)
		}
		for i := 0; i < 2000; i++ {
			item := IntKey(int64(r.next() % 5000))
			b.Add(item)
			whole.Add(item)
		}
		if err := a.Merge(b); err != nil || !reflect.DeepEqual(a.Registers(), whole.Registers()) || a.Estimate() != whole.Estimate() {
			t.Errorf("p = %d: the merge is not the sketch of the union (%v)", p, err)
		}
		if err := b.Merge(firstAgain); err != nil || !reflect.DeepEqual(b.Registers(), whole.Registers()) {
			t.Errorf("p = %d: merge in the other order", p)
		}
	}
	s := mustNew(t, 6, 0)
	s.Add("cat")
	s.Add("dog")
	before := s.Registers()
	if err := s.Merge(mustNew(t, 6, 0)); err != nil {
		t.Fatal(err)
	}
	if err := s.Merge(s); err != nil {
		t.Fatal(err)
	}
	if !reflect.DeepEqual(s.Registers(), before) {
		t.Error("merging an empty sketch or itself changed something")
	}
	for _, other := range []*HyperLogLog{mustNew(t, 7, 0), mustNew(t, 6, 1), mustNew(t, 5, 1), nil} {
		if err := s.Merge(other); !errors.Is(err, ErrMismatch) {
			t.Errorf("Merge with another p or seed: %v, want ErrMismatch", err)
		}
	}
	if !reflect.DeepEqual(s.Registers(), before) {
		t.Error("a refused merge changed something")
	}
}

func TestInvalidPrecision(t *testing.T) {
	for _, p := range []int{0, 1, 3, 17, 64, -4} {
		if s, err := NewHyperLogLog(p, 0); s != nil || !errors.Is(err, ErrInvalidPrecision) {
			t.Errorf("NewHyperLogLog(%d, 0) = %v, %v", p, s, err)
		}
		if _, _, err := SplitHash(5, p); !errors.Is(err, ErrInvalidPrecision) {
			t.Errorf("SplitHash(5, %d): %v", p, err)
		}
	}
	if mustNew(t, 4, math.MaxUint64).Seed() != math.MaxUint64 {
		t.Error("the largest seed")
	}
	if math.Abs(mustNew(t, 14, 0).StandardError()-0.008125) > 1e-12 {
		t.Error("1.04 / sqrt(16384)")
	}
}
