package main

import (
	"errors"
	"math"
	"math/rand"
	"reflect"
	"testing"
)

// The pinned values (between the PINNED markers) were computed by the Python implementation
// (count_min_sketch.py): hashes, row seeds, sizes, and the counters, total and estimates of
// sketches after scripted plain and conservative updates and merges. The rest checks the
// published FNV-1a and SplitMix64 values, the byte encoding of integers, the edge cases, the
// one-sided error on seeded streams, conservative against plain updates, merging, the errors
// and the 64-bit overflow of the total.

type hashCase struct {
	data            string
	seed, fnv, hash uint64
}

type rowSeedCase struct {
	seed  uint64
	seeds []uint64
}

// sizeCase: width 0 means SketchSize must return an error.
type sizeCase struct {
	epsilon, delta float64
	width, depth   int
}

// op: mode 'p' is Add, 'c' is AddConservative.
type op struct {
	mode  byte
	item  string
	count uint64
}

type query struct {
	item     string
	estimate uint64
}

type sketchCase struct {
	width, depth int
	seed         uint64
	ops          []op
	total        uint64
	table        [][]uint64
	queries      []query
}

type mergeCase struct {
	width, depth int
	seed         uint64
	a, b         []op
	total        uint64
	table        [][]uint64
}

// PINNED (generated from Python)
var pinnedHashes = []hashCase{
	{"", 0, 0xcbf29ce484222325, 0xf52a15e9a9b5e89b},
	{"a", 0, 0xaf63dc4c8601ec8c, 0x02c0bdbf481420f8},
	{"foobar", 0, 0x85944171f73967e8, 0x404da9e3b74078c2},
	{"cat", 0, 0xf5e307190ce4a327, 0xabc55d317f9d6792},
	{"cat", 1, 0x00392e1913393be8, 0x2ff571dfed0209ee},
	{"cat", 0xffffffffffffffff, 0xffc0dde6ecc26cce, 0xcaf3b6f532a23c5a},
	{IntKey(42), 0, 0xff3add6b3789daef, 0xe15f07fef55b9454},
	{IntKey(-1), 0, 0x8cf51a8bfca3883d, 0x9795737c4a2dacd5},
	{IntKey(math.MinInt64), 7, 0x4bd82317074d34e2, 0x227ee1bda7ad4019},
	{IntKey(9223372036854775807), 0, 0x8cf59a8bfca461bd, 0xa9686622d76c426b},
	{"\xc3\xa9", 0, 0x0ac21707b7181e01, 0x233403617480019e},
	{"\x00\x01\x02\x03\x04\x05\x06\x07\x08\x09\x0a\x0b\x0c\x0d\x0e\x0f\x10\x11\x12\x13\x14\x15\x16\x17\x18\x19\x1a\x1b\x1c\x1d\x1e\x1f !\x22#$%&'()*+,-./0123456789:;<=>?@ABCDEFGHIJKLMNOPQRSTUVWXYZ[\x5c]^_`abcdefghijklmnopqrstuvwxyz{|}~\x7f\x80\x81\x82\x83\x84\x85\x86\x87\x88\x89\x8a\x8b\x8c\x8d\x8e\x8f\x90\x91\x92\x93\x94\x95\x96\x97\x98\x99\x9a\x9b\x9c\x9d\x9e\x9f\xa0\xa1\xa2\xa3\xa4\xa5\xa6\xa7\xa8\xa9\xaa\xab\xac\xad\xae\xaf\xb0\xb1\xb2\xb3\xb4\xb5\xb6\xb7\xb8\xb9\xba\xbb\xbc\xbd\xbe\xbf\xc0\xc1\xc2\xc3\xc4\xc5\xc6\xc7\xc8\xc9\xca\xcb\xcc\xcd\xce\xcf\xd0\xd1\xd2\xd3\xd4\xd5\xd6\xd7\xd8\xd9\xda\xdb\xdc\xdd\xde\xdf\xe0\xe1\xe2\xe3\xe4\xe5\xe6\xe7\xe8\xe9\xea\xeb\xec\xed\xee\xef\xf0\xf1\xf2\xf3\xf4\xf5\xf6\xf7\xf8\xf9\xfa\xfb\xfc\xfd\xfe\xff", 0, 0x4242dc5249c33625, 0xef2687f0d4371fe2},
	{"hello world", 0xe220a8397b1dcdaf, 0x28f0cba44b70e68a, 0x5fffe9393bbdd0be},
	{"\x00", 0, 0xaf63bd4c8601b7df, 0x25fc6dd36ce04b20},
	{"user-123", 12345, 0xc853284fda030772, 0xa5a6b0fa9cd7ac34},
}
var pinnedRowSeeds = []rowSeedCase{
	{0, []uint64{0xe220a8397b1dcdaf, 0x6e789e6aa1b965f4, 0x06c45d188009454f}},
	{1, []uint64{0x910a2dec89025cc1, 0xbeeb8da1658eec67}},
	{0xffffffffffffffff, []uint64{0xe4d971771b652c20, 0xe99ff867dbf682c9}},
	{12345, []uint64{0x22118258a9d111a0, 0x346edce5f713f8ed, 0x1e9a57bc80e6721d}},
}
var pinnedSizes = []sizeCase{
	{0.01, 0.01, 272, 5},
	{0.1, 0.1, 28, 3},
	{0.001, 0.001, 2719, 7},
	{0.5, 0.5, 6, 1},
	{0.05, 0.05, 55, 3},
	{0.999, 0.999, 3, 1},
	{0.2, 0.36787944117144233, 14, 1},
	{0.3, 0.1353352832366127, 10, 2},
	{0.02, 0.049787068367863944, 136, 3},
	{0.07, 0.006737946999085467, 39, 5},
	{0.0001, 1e-06, 27183, 14},
	{0.0123, 0.0456, 221, 4},
	{1e-06, 0.5, 2718282, 1},
	{0.25, 1e-300, 11, 691},
	{1e-09, 0.5, 0, 0},
	{1e-06, 1e-300, 0, 0},
}
var pinnedSketches = []sketchCase{
	{8, 3, 0, []op{{'p', "cat", 3}, {'p', "ant", 2}, {'p', "emu", 1}, {'p', "yak", 1}},
		7, [][]uint64{{0, 1, 0, 3, 0, 0, 0, 3}, {0, 1, 0, 0, 0, 3, 0, 3}, {0, 0, 0, 3, 0, 0, 1, 3}},
		[]query{{"cat", 3}, {"ant", 3}, {"emu", 1}, {"yak", 1}, {"never", 0}, {IntKey(99), 0}}},
	{8, 3, 0, []op{{'c', "cat", 3}, {'c', "ant", 2}, {'c', "emu", 1}, {'c', "yak", 1}},
		7, [][]uint64{{0, 1, 0, 2, 0, 0, 0, 3}, {0, 1, 0, 0, 0, 3, 0, 2}, {0, 0, 0, 3, 0, 0, 1, 2}},
		[]query{{"cat", 3}, {"ant", 2}, {"emu", 1}, {"yak", 1}, {"never", 0}, {IntKey(99), 0}}},
	{1, 3, 0, []op{{'p', "a", 2}, {'p', "b", 5}, {'c', IntKey(7), 1}},
		8, [][]uint64{{8}, {8}, {8}},
		[]query{{"a", 8}, {"b", 8}, {IntKey(7), 8}, {"never", 8}, {IntKey(99), 8}}},
	{5, 1, 9, []op{{'p', "cat", 1}, {'p', "dog", 1}, {'p', "owl", 1}, {'p', "cat", 1}, {'c', "dog", 4}},
		8, [][]uint64{{0, 5, 0, 3, 0}},
		[]query{{"cat", 3}, {"dog", 5}, {"owl", 3}, {"never", 0}, {IntKey(99), 5}}},
	{16, 4, 0xffffffffffffffff, []op{{'p', IntKey(0), 1}, {'p', IntKey(-1), 2}, {'c', IntKey(9223372036854775807), 3}, {'p', IntKey(math.MinInt64), 4}, {'c', IntKey(0), 0}},
		10, [][]uint64{{0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 3, 0, 0, 0, 6, 0}, {0, 0, 3, 4, 0, 0, 0, 0, 2, 1, 0, 0, 0, 0, 0, 0}, {0, 1, 0, 0, 0, 0, 0, 6, 0, 0, 0, 0, 3, 0, 0, 0}, {3, 0, 1, 2, 0, 0, 0, 0, 0, 4, 0, 0, 0, 0, 0, 0}},
		[]query{{IntKey(0), 1}, {IntKey(-1), 2}, {IntKey(9223372036854775807), 3}, {IntKey(math.MinInt64), 4}, {"never", 0}, {IntKey(99), 0}}},
	{4, 2, 3, []op{{'p', "cat", 0}, {'c', "dog", 0}},
		0, [][]uint64{{0, 0, 0, 0}, {0, 0, 0, 0}},
		[]query{{"cat", 0}, {"dog", 0}, {"never", 0}, {IntKey(99), 0}}},
	{6, 3, 2, []op{{'p', "x", 0x000000e8d4a51000}, {'c', "y", 0x000000e8d4a51000}, {'p', "x", 5}},
		0x000001d1a94a2005, [][]uint64{{0, 0x000000e8d4a51005, 0, 0x000000e8d4a51000, 0, 0}, {0x000000e8d4a51000, 0, 0x000000e8d4a51005, 0, 0, 0}, {0, 0x000000e8d4a51000, 0, 0, 0, 0x000000e8d4a51005}},
		[]query{{"x", 0x000000e8d4a51005}, {"y", 0x000000e8d4a51000}, {"never", 0}, {IntKey(99), 0}}},
	{16, 1, 0xe2a214e8bbe9c675, []op{{'c', "cat", 7}, {'p', "ape", 1}, {'c', IntKey(1), 1}, {'p', "ant", 1}, {'c', "a b", 7}, {'p', "ant", 1}, {'p', IntKey(9), 7}, {'c', "owl", 7}, {'p', IntKey(14), 1}, {'c', "bee", 3}, {'p', IntKey(8), 1}, {'p', "dog", 1}, {'p', "dog", 7}, {'c', IntKey(-5), 7}, {'c', IntKey(18), 1}, {'p', "a b", 1}, {'p', "ape", 7}, {'c', "emu", 100}, {'p', "ant", 7}, {'p', IntKey(24), 0}, {'c', IntKey(22), 1}, {'p', "yak", 2}, {'c', IntKey(11), 1}, {'p', "a b", 0}, {'c', IntKey(4), 1}, {'p', "dog", 2}, {'p', "ant", 1}, {'p', IntKey(20), 100}, {'p', IntKey(20), 1}},
		277, [][]uint64{{0, 10, 8, 11, 7, 7, 18, 112, 100, 0, 0, 0, 0, 0, 1, 3}},
		[]query{{"cat", 7}, {"ape", 112}, {IntKey(1), 8}, {"ant", 18}, {"a b", 18}, {IntKey(9), 8}, {"owl", 10}, {IntKey(14), 10}, {"bee", 3}, {IntKey(8), 1}, {"dog", 11}, {IntKey(-5), 7}, {IntKey(18), 11}, {"emu", 100}, {IntKey(24), 0}, {IntKey(22), 112}, {"yak", 10}, {IntKey(11), 112}, {IntKey(4), 112}, {IntKey(20), 112}, {"never", 0}, {IntKey(99), 3}}},
	{18, 4, 0xeda54f6e28b0f89f, []op{{'p', "ant", 1}, {'p', "ape", 100}, {'c', "emu", 100}, {'p', IntKey(19), 1}, {'c', "fox", 1}, {'p', "\xc3\xbcber", 3}, {'p', "", 1}, {'p', "a b", 0}, {'c', IntKey(22), 1}, {'c', IntKey(12), 7}, {'c', IntKey(5), 3}, {'c', IntKey(7), 1}, {'c', IntKey(3), 1}, {'c', IntKey(28), 1}, {'p', "bee", 100}, {'p', IntKey(0), 3}, {'c', "fox", 2}, {'p', "ant", 2}, {'c', "ant", 1}, {'c', IntKey(26), 7}},
		336, [][]uint64{{0, 0, 1, 1, 0, 1, 0, 100, 3, 7, 7, 3, 100, 4, 100, 3, 3, 0}, {0, 0, 101, 3, 0, 4, 7, 1, 0, 0, 3, 100, 0, 0, 7, 100, 4, 1}, {1, 1, 0, 6, 0, 0, 0, 0, 0, 3, 100, 7, 0, 7, 1, 3, 0, 204}, {7, 4, 0, 4, 0, 100, 0, 7, 1, 100, 100, 0, 0, 3, 0, 0, 3, 3}},
		[]query{{"ant", 4}, {"ape", 100}, {"emu", 100}, {IntKey(19), 1}, {"fox", 3}, {"\xc3\xbcber", 3}, {"", 1}, {"a b", 1}, {IntKey(22), 1}, {IntKey(12), 7}, {IntKey(5), 3}, {IntKey(7), 1}, {IntKey(3), 3}, {IntKey(28), 1}, {"bee", 100}, {IntKey(0), 3}, {IntKey(26), 7}, {"never", 0}, {IntKey(99), 1}}},
	{20, 3, 0x24857530d5ff9e27, []op{{'p', "owl", 1}, {'c', IntKey(-5), 0}, {'c', "bee", 0}, {'c', "owl", 2}, {'c', IntKey(23), 1}, {'c', "cat", 3}, {'p', "owl", 0}, {'p', IntKey(4), 1}, {'c', "ant", 7}, {'c', IntKey(-5), 7}, {'c', IntKey(28), 3}, {'p', IntKey(18), 1}, {'p', IntKey(-2), 1}, {'p', IntKey(21), 1}, {'p', "owl", 2}, {'c', IntKey(1), 2}},
		32, [][]uint64{{9, 2, 2, 0, 0, 0, 8, 0, 0, 0, 3, 1, 0, 0, 0, 0, 0, 0, 3, 0}, {0, 0, 8, 0, 0, 1, 7, 5, 0, 0, 0, 0, 0, 0, 0, 1, 2, 4, 0, 0}, {3, 2, 0, 0, 0, 3, 1, 2, 0, 0, 5, 0, 7, 0, 1, 0, 7, 0, 0, 1}},
		[]query{{"owl", 5}, {IntKey(-5), 7}, {"bee", 0}, {IntKey(23), 1}, {"cat", 3}, {IntKey(4), 1}, {"ant", 7}, {IntKey(28), 3}, {IntKey(18), 2}, {IntKey(-2), 1}, {IntKey(21), 2}, {IntKey(1), 2}, {"never", 0}, {IntKey(99), 0}}},
	{20, 5, 0x01d0561c963e7390, []op{{'p', "emu", 7}, {'p', "bee", 1}, {'p', IntKey(20), 7}, {'c', "emu", 1}, {'c', "owl", 2}, {'c', "ant", 1}, {'p', IntKey(-4), 1}, {'p', "ape", 0}, {'c', "", 1}, {'c', "\xc3\xbcber", 0}, {'p', "yak", 1}, {'p', IntKey(10), 1}, {'p', "ape", 7}, {'c', "", 0}, {'c', IntKey(-1), 1}, {'p', IntKey(22), 1}, {'c', IntKey(-4), 3}, {'c', "owl", 100}, {'c', IntKey(12), 0}, {'p', "a b", 100}, {'c', "bee", 2}, {'c', "dog", 7}, {'c', IntKey(1), 1}, {'p', IntKey(-5), 1}, {'p', "dog", 1}, {'p', "bee", 3}, {'c', IntKey(-2), 1}, {'p', IntKey(1), 1}, {'c', IntKey(2), 1}, {'p', "ant", 3}},
		256, [][]uint64{{2, 109, 1, 107, 0, 9, 15, 0, 0, 1, 0, 0, 0, 0, 1, 0, 4, 0, 0, 1}, {6, 0, 101, 102, 4, 0, 5, 0, 1, 0, 1, 7, 0, 1, 8, 0, 0, 1, 8, 1}, {104, 6, 8, 0, 0, 2, 1, 1, 0, 0, 0, 7, 15, 0, 0, 102, 2, 1, 4, 1}, {1, 0, 4, 1, 6, 11, 0, 0, 101, 0, 8, 0, 0, 103, 0, 1, 0, 2, 7, 1}, {0, 1, 0, 0, 2, 1, 0, 1, 0, 0, 103, 0, 9, 6, 7, 0, 0, 8, 2, 104}},
		[]query{{"emu", 8}, {"bee", 6}, {IntKey(20), 7}, {"owl", 102}, {"ant", 4}, {IntKey(-4), 4}, {"ape", 7}, {"", 1}, {"\xc3\xbcber", 0}, {"yak", 1}, {IntKey(10), 1}, {IntKey(-1), 1}, {IntKey(22), 1}, {IntKey(12), 0}, {"a b", 101}, {"dog", 15}, {IntKey(1), 2}, {IntKey(-5), 1}, {IntKey(-2), 1}, {IntKey(2), 1}, {"never", 0}, {IntKey(99), 1}}},
	{8, 4, 0x2aa06c0e6ab34897, []op{{'c', IntKey(15), 1}, {'c', IntKey(6), 1}, {'c', "cat", 3}, {'p', IntKey(29), 2}, {'p', IntKey(11), 1}, {'c', IntKey(20), 3}, {'p', IntKey(20), 7}, {'p', "yak", 1}, {'c', IntKey(22), 1}, {'p', "owl", 1}, {'c', IntKey(24), 100}, {'p', "yak", 100}, {'c', "a b", 7}, {'c', "ape", 0}, {'c', "fox", 0}, {'p', "yak", 7}, {'c', IntKey(25), 2}, {'p', "cat", 3}, {'c', IntKey(-5), 1}, {'c', "ape", 0}, {'c', "a b", 2}, {'p', "bee", 1}, {'p', "emu", 2}, {'c', IntKey(17), 1}, {'p', "emu", 0}, {'c', IntKey(7), 1}, {'c', "\xc3\xbcber", 1}, {'p', "emu", 2}},
		251, [][]uint64{{1, 4, 6, 108, 101, 1, 0, 8}, {5, 7, 101, 10, 3, 118, 3, 0}, {1, 9, 104, 1, 1, 113, 0, 3}, {2, 2, 109, 105, 10, 0, 9, 7}},
		[]query{{IntKey(15), 1}, {IntKey(6), 1}, {"cat", 7}, {IntKey(29), 2}, {IntKey(11), 3}, {IntKey(20), 10}, {"yak", 108}, {IntKey(22), 1}, {"owl", 2}, {IntKey(24), 101}, {"a b", 9}, {"ape", 0}, {"fox", 0}, {IntKey(25), 3}, {IntKey(-5), 1}, {"bee", 3}, {"emu", 5}, {IntKey(17), 5}, {IntKey(7), 6}, {"\xc3\xbcber", 1}, {"never", 1}, {IntKey(99), 0}}},
	{6, 3, 0xab152e67f683f58d, []op{{'c', IntKey(17), 1}, {'p', "\xc3\xbcber", 7}, {'c', "cat", 1}, {'c', "yak", 3}, {'p', "ape", 2}, {'c', "yak", 7}},
		21, [][]uint64{{0, 1, 0, 0, 10, 3}, {1, 7, 10, 0, 2, 0}, {9, 0, 0, 10, 0, 1}},
		[]query{{IntKey(17), 1}, {"\xc3\xbcber", 7}, {"cat", 1}, {"yak", 10}, {"ape", 2}, {"never", 0}, {IntKey(99), 0}}},
	{15, 5, 0x129d7903e4b8efb8, []op{{'p', "fox", 1}, {'c', IntKey(-4), 7}, {'c', IntKey(14), 7}, {'c', IntKey(26), 2}, {'c', IntKey(3), 1}, {'p', "\xc3\xbcber", 100}},
		118, [][]uint64{{7, 2, 0, 0, 0, 0, 0, 7, 1, 0, 0, 1, 100, 0, 0}, {0, 0, 2, 0, 0, 0, 7, 0, 0, 0, 101, 0, 7, 0, 0}, {0, 1, 0, 0, 2, 1, 0, 0, 0, 7, 107, 0, 0, 0, 0}, {0, 0, 7, 0, 0, 0, 7, 0, 0, 0, 0, 100, 1, 0, 1}, {1, 0, 0, 0, 7, 0, 0, 0, 0, 0, 7, 0, 2, 101, 0}},
		[]query{{"fox", 1}, {IntKey(-4), 7}, {IntKey(14), 7}, {IntKey(26), 2}, {IntKey(3), 1}, {"\xc3\xbcber", 100}, {"never", 0}, {IntKey(99), 0}}},
	{20, 1, 0x3d17034e84aa8470, []op{{'p', "ant", 2}, {'p', "\xc3\xbcber", 7}, {'c', IntKey(23), 0}, {'p', "emu", 3}, {'c', IntKey(28), 2}, {'p', "ant", 0}, {'p', IntKey(22), 1}, {'p', IntKey(27), 1}, {'p', "a b", 1}, {'c', IntKey(26), 1}, {'c', IntKey(26), 1}, {'p', "\xc3\xbcber", 1}, {'p', "owl", 3}, {'c', IntKey(5), 1}, {'p', "ape", 100}},
		124, [][]uint64{{0, 100, 1, 3, 3, 0, 0, 1, 0, 0, 3, 8, 1, 2, 0, 0, 0, 2, 0, 0}},
		[]query{{"ant", 2}, {"\xc3\xbcber", 8}, {IntKey(23), 0}, {"emu", 3}, {IntKey(28), 3}, {IntKey(22), 1}, {IntKey(27), 1}, {"a b", 3}, {IntKey(26), 2}, {"owl", 3}, {IntKey(5), 1}, {"ape", 100}, {"never", 8}, {IntKey(99), 1}}},
	{10, 4, 0x924a93a34827be8b, []op{{'p', "cat", 7}, {'p', IntKey(17), 3}, {'c', "bee", 1}, {'p', IntKey(-3), 7}, {'p', IntKey(8), 2}, {'c', "dog", 3}, {'c', "owl", 7}, {'c', IntKey(26), 1}, {'p', IntKey(14), 0}, {'c', "ape", 100}, {'c', "dog", 2}, {'c', "a b", 1}, {'p', "yak", 0}, {'c', "yak", 0}, {'p', "bee", 1}, {'c', "ant", 3}, {'c', "fox", 1}, {'p', IntKey(12), 1}, {'c', IntKey(15), 7}, {'c', IntKey(14), 1}, {'c', IntKey(27), 7}, {'c', IntKey(12), 2}, {'c', "bee", 2}, {'c', "emu", 2}, {'c', "bee", 3}, {'p', IntKey(1), 1}, {'p', "", 0}, {'p', "", 2}, {'c', IntKey(18), 1}},
		168, [][]uint64{{0, 9, 8, 0, 0, 6, 9, 7, 102, 2}, {4, 4, 100, 0, 15, 0, 8, 3, 8, 5}, {8, 9, 1, 0, 2, 5, 100, 7, 8, 3}, {10, 7, 8, 0, 100, 10, 1, 7, 7, 2}},
		[]query{{"cat", 7}, {IntKey(17), 3}, {"bee", 7}, {IntKey(-3), 7}, {IntKey(8), 4}, {"dog", 5}, {"owl", 7}, {IntKey(26), 3}, {IntKey(14), 2}, {"ape", 100}, {"a b", 1}, {"yak", 7}, {"ant", 3}, {"fox", 2}, {IntKey(12), 4}, {IntKey(15), 8}, {IntKey(27), 7}, {"emu", 2}, {IntKey(1), 1}, {"", 4}, {IntKey(18), 6}, {"never", 5}, {IntKey(99), 0}}},
	{10, 3, 0xdaad1be512db297b, []op{{'p', "yak", 3}, {'c', IntKey(16), 3}, {'c', IntKey(8), 1}, {'p', IntKey(-1), 0}, {'c', IntKey(27), 1}, {'c', IntKey(6), 1}, {'c', "yak", 1}},
		10, [][]uint64{{0, 0, 0, 3, 0, 1, 0, 0, 4, 0}, {1, 4, 0, 0, 1, 1, 0, 0, 3, 0}, {0, 0, 0, 4, 1, 0, 3, 1, 0, 0}},
		[]query{{"yak", 4}, {IntKey(16), 3}, {IntKey(8), 1}, {IntKey(-1), 0}, {IntKey(27), 1}, {IntKey(6), 1}, {"never", 0}, {IntKey(99), 0}}},
	{3, 1, 0xb125ffcf9dac7155, []op{{'p', IntKey(-2), 2}, {'c', "a b", 100}, {'p', IntKey(10), 7}, {'p', "emu", 0}, {'c', "cat", 1}, {'c', "yak", 1}, {'c', "ant", 7}, {'p', IntKey(8), 1}, {'p', IntKey(21), 3}, {'c', "a b", 1}, {'c', "a b", 1}, {'p', IntKey(17), 3}},
		127, [][]uint64{{2, 113, 12}},
		[]query{{IntKey(-2), 2}, {"a b", 113}, {IntKey(10), 12}, {"emu", 12}, {"cat", 12}, {"yak", 113}, {"ant", 113}, {IntKey(8), 12}, {IntKey(21), 113}, {IntKey(17), 12}, {"never", 2}, {IntKey(99), 2}}},
}
var pinnedMerges = []mergeCase{
	{4, 2, 0x1dbd27326d464d3d, []op{{'c', "bee", 2}, {'c', "ant", 1}, {'p', "a b", 2}, {'p', "ape", 7}, {'p', "ant", 3}, {'c', "", 1}, {'c', "ant", 2}, {'c', "bee", 100}, {'p', IntKey(14), 2}, {'p', "fox", 0}, {'c', "\xc3\xbcber", 1}, {'p', "cat", 2}},
		[]op{{'c', IntKey(19), 7}, {'c', "a b", 7}, {'p', IntKey(30), 1}, {'c', "\xc3\xbcber", 7}, {'p', IntKey(23), 1}, {'c', IntKey(7), 0}, {'p', IntKey(-4), 3}, {'p', IntKey(29), 1}},
		150, [][]uint64{{10, 112, 11, 14}, {108, 14, 11, 2}}},
	{10, 4, 0xdd68a74637108149, []op{{'c', "fox", 7}, {'p', "fox", 7}, {'c', "dog", 0}, {'p', "emu", 0}, {'p', "ant", 0}, {'p', IntKey(10), 100}},
		[]op{{'c', IntKey(5), 7}, {'p', IntKey(11), 1}, {'c', IntKey(29), 1}, {'p', IntKey(4), 1}, {'c', "\xc3\xbcber", 3}, {'c', IntKey(28), 7}},
		134, [][]uint64{{3, 0, 14, 0, 7, 100, 0, 0, 1, 7}, {17, 0, 1, 7, 1, 100, 0, 1, 0, 7}, {0, 0, 0, 0, 100, 17, 7, 7, 2, 0}, {7, 14, 7, 100, 0, 0, 2, 1, 3, 0}}},
	{11, 2, 0x0a1c967c3ea07f2d, []op{{'p', "\xc3\xbcber", 100}, {'p', IntKey(16), 1}, {'p', IntKey(-5), 2}, {'p', "ant", 0}},
		[]op{},
		103, [][]uint64{{0, 0, 0, 2, 0, 0, 0, 0, 0, 100, 1}, {0, 0, 0, 0, 0, 1, 0, 100, 2, 0, 0}}},
	{12, 4, 0xbd2b2779d8dd0d29, []op{{'c', IntKey(19), 1}, {'p', "emu", 1}, {'c', "a b", 7}, {'p', IntKey(-2), 7}, {'c', "emu", 3}},
		[]op{{'c', "cat", 2}, {'p', "fox", 3}},
		24, [][]uint64{{7, 0, 0, 0, 2, 0, 0, 0, 0, 0, 4, 7}, {4, 0, 0, 0, 2, 1, 0, 10, 0, 7, 0, 0}, {0, 1, 0, 7, 4, 0, 0, 0, 7, 2, 3, 0}, {3, 4, 7, 0, 0, 0, 0, 0, 2, 0, 0, 7}}},
	{8, 1, 0x58fd3c67c5b3bbd4, []op{{'c', IntKey(-1), 7}, {'p', "\xc3\xbcber", 100}, {'c', IntKey(21), 1}, {'p', IntKey(-2), 7}, {'c', "a b", 2}, {'p', "", 0}, {'p', IntKey(14), 7}, {'c', "fox", 2}, {'c', "a b", 1}, {'p', "fox", 0}},
		[]op{{'c', "ant", 0}, {'c', "ape", 100}},
		227, [][]uint64{{14, 0, 200, 9, 0, 0, 0, 4}}},
}

// END PINNED

func mustSketch(t *testing.T, width, depth int, seed uint64) *CountMinSketch {
	t.Helper()
	s, err := NewCountMinSketch(width, depth, seed)
	if err != nil {
		t.Fatalf("NewCountMinSketch(%d, %d, %d): %v", width, depth, seed, err)
	}
	return s
}

func runOps(t *testing.T, s *CountMinSketch, ops []op) {
	t.Helper()
	for _, o := range ops {
		var err error
		if o.mode == 'p' {
			err = s.Add(o.item, o.count)
		} else {
			err = s.AddConservative(o.item, o.count)
		}
		if err != nil {
			t.Fatalf("op %c %q %d: %v", o.mode, o.item, o.count, err)
		}
	}
}

func TestPinnedHashes(t *testing.T) {
	for _, c := range pinnedHashes {
		if got := FNV1a64(c.data, c.seed); got != c.fnv {
			t.Errorf("FNV1a64(%q, %#x) = %#x, want %#x", c.data, c.seed, got, c.fnv)
		}
		if got := Hash64(c.data, c.seed); got != c.hash {
			t.Errorf("Hash64(%q, %#x) = %#x, want %#x", c.data, c.seed, got, c.hash)
		}
	}
}

func TestPinnedRowSeeds(t *testing.T) {
	for _, c := range pinnedRowSeeds {
		if got := RowSeeds(c.seed, len(c.seeds)); !reflect.DeepEqual(got, c.seeds) {
			t.Errorf("RowSeeds(%#x, %d) = %#x, want %#x", c.seed, len(c.seeds), got, c.seeds)
		}
	}
}

func TestPinnedSizes(t *testing.T) {
	for _, c := range pinnedSizes {
		w, d, err := SketchSize(c.epsilon, c.delta)
		if c.width == 0 {
			if !errors.Is(err, ErrInvalidSize) {
				t.Errorf("SketchSize(%v, %v) = %d, %d, %v; want ErrInvalidSize", c.epsilon, c.delta, w, d, err)
			}
			continue
		}
		if err != nil || w != c.width || d != c.depth {
			t.Errorf("SketchSize(%v, %v) = %d, %d, %v; want %d, %d", c.epsilon, c.delta, w, d, err, c.width, c.depth)
		}
	}
}

func TestPinnedSketches(t *testing.T) {
	for i, c := range pinnedSketches {
		s := mustSketch(t, c.width, c.depth, c.seed)
		runOps(t, s, c.ops)
		if s.Total() != c.total {
			t.Errorf("case %d: Total = %d, want %d", i, s.Total(), c.total)
		}
		if got := s.Table(); !reflect.DeepEqual(got, c.table) {
			t.Errorf("case %d: Table = %v, want %v", i, got, c.table)
		}
		for _, q := range c.queries {
			if got := s.Estimate(q.item); got != q.estimate {
				t.Errorf("case %d: Estimate(%q) = %d, want %d", i, q.item, got, q.estimate)
			}
		}
	}
}

func TestPinnedMerges(t *testing.T) {
	for i, c := range pinnedMerges {
		a := mustSketch(t, c.width, c.depth, c.seed)
		b := mustSketch(t, c.width, c.depth, c.seed)
		runOps(t, a, c.a)
		runOps(t, b, c.b)
		if err := a.Merge(b); err != nil {
			t.Fatalf("case %d: Merge: %v", i, err)
		}
		if a.Total() != c.total || !reflect.DeepEqual(a.Table(), c.table) {
			t.Errorf("case %d: merged Total %d, Table %v; want %d, %v", i, a.Total(), a.Table(), c.total, c.table)
		}
	}
}

func TestPublishedValues(t *testing.T) {
	// The FNV-1a 64-bit test vectors: seed 0 leaves the offset basis as it is.
	for data, want := range map[string]uint64{"": 0xcbf29ce484222325, "a": 0xaf63dc4c8601ec8c, "foobar": 0x85944171f73967e8} {
		if got := FNV1a64(data, 0); got != want {
			t.Errorf("FNV1a64(%q, 0) = %#x, want %#x", data, got, want)
		}
	}
	// The seed is XORed into the offset basis.
	for _, seed := range []uint64{1, 0xdeadbeef, math.MaxUint64} {
		if got := FNV1a64("", seed); got != 0xcbf29ce484222325^seed {
			t.Errorf("FNV1a64(\"\", %#x) = %#x", seed, got)
		}
	}
	// SplitMix64 started at 0 (Vigna's reference code).
	want := []uint64{0xe220a8397b1dcdaf, 0x6e789e6aa1b965f4, 0x06c45d188009454f}
	if got := RowSeeds(0, 3); !reflect.DeepEqual(got, want) {
		t.Errorf("RowSeeds(0, 3) = %#x, want %#x", got, want)
	}
	if got := RowSeeds(0, 0); len(got) != 0 {
		t.Errorf("RowSeeds(0, 0) = %v, want empty", got)
	}
	if Mix64(0) != 0 {
		t.Errorf("Mix64(0) = %#x, want 0", Mix64(0))
	}
}

func TestIntKey(t *testing.T) {
	cases := map[int64]string{
		0:             "\x00\x00\x00\x00\x00\x00\x00\x00",
		42:            "\x2a\x00\x00\x00\x00\x00\x00\x00",
		256:           "\x00\x01\x00\x00\x00\x00\x00\x00",
		-1:            "\xff\xff\xff\xff\xff\xff\xff\xff",
		math.MaxInt64: "\xff\xff\xff\xff\xff\xff\xff\x7f",
		math.MinInt64: "\x00\x00\x00\x00\x00\x00\x00\x80",
	}
	for v, want := range cases {
		if got := IntKey(v); got != want {
			t.Errorf("IntKey(%d) = %q, want %q", v, got, want)
		}
	}
	s := mustSketch(t, 64, 4, 0)
	if reflect.DeepEqual(s.Columns(IntKey(1)), s.Columns("1")) {
		t.Errorf("the integer 1 and the text \"1\" should be different items")
	}
}

func TestEmptySketch(t *testing.T) {
	s := mustSketch(t, 10, 4, 0)
	if s.Total() != 0 || s.Width() != 10 || s.Depth() != 4 || s.Seed() != 0 {
		t.Fatalf("new sketch: total %d, %d x %d, seed %d", s.Total(), s.Width(), s.Depth(), s.Seed())
	}
	for _, row := range s.Table() {
		for _, c := range row {
			if c != 0 {
				t.Fatalf("new sketch has a nonzero counter: %v", s.Table())
			}
		}
	}
	for _, item := range []string{"cat", "", "\x00", IntKey(0), IntKey(-7)} {
		if got := s.Estimate(item); got != 0 {
			t.Errorf("Estimate(%q) on an empty sketch = %d", item, got)
		}
	}
}

func TestOneItemIsExact(t *testing.T) {
	for _, mode := range []byte{'p', 'c'} {
		s := mustSketch(t, 5, 3, 0)
		runOps(t, s, []op{{mode, "cat", 4}, {mode, "cat", 1}})
		if s.Estimate("cat") != 5 || s.Total() != 5 {
			t.Errorf("mode %c: Estimate = %d, Total = %d; want 5, 5", mode, s.Estimate("cat"), s.Total())
		}
	}
}

func TestWidthOneCountsEverything(t *testing.T) {
	s := mustSketch(t, 1, 3, 0)
	runOps(t, s, []op{{'p', "a", 2}, {'p', "b", 5}, {'p', IntKey(7), 1}})
	for _, item := range []string{"a", "b", IntKey(7), "never"} {
		if got := s.Estimate(item); got != 8 {
			t.Errorf("width 1: Estimate(%q) = %d, want 8", item, got)
		}
	}
}

func TestCountZeroChangesNothing(t *testing.T) {
	s := mustSketch(t, 8, 3, 0)
	runOps(t, s, []op{{'p', "cat", 2}})
	before := s.Table()
	runOps(t, s, []op{{'p', "dog", 0}, {'c', "cat", 0}, {'c', "owl", 0}})
	if !reflect.DeepEqual(s.Table(), before) || s.Total() != 2 {
		t.Errorf("count 0 changed the sketch: %v, total %d", s.Table(), s.Total())
	}
}

func TestColumnsInRange(t *testing.T) {
	for _, size := range [][2]int{{1, 1}, {3, 5}, {272, 5}, {1000, 7}} {
		s := mustSketch(t, size[0], size[1], 77)
		for i := 0; i < 500; i++ {
			cols := s.Columns(IntKey(int64(i)))
			if len(cols) != size[1] {
				t.Fatalf("%v: %d columns", size, len(cols))
			}
			for _, c := range cols {
				if c < 0 || c >= size[0] {
					t.Fatalf("%v: column %d out of range", size, c)
				}
			}
		}
	}
}

// uniformStream and zipfStream are seeded streams of item names: every item equally likely, or a
// few heavy items and a long tail (P(item i) proportional to 1 / (i + 1)^1.1).
func uniformStream(r *rand.Rand, updates, items int) []string {
	out := make([]string, updates)
	for i := range out {
		out[i] = "u" + IntKey(int64(r.Intn(items)))
	}
	return out
}

func zipfStream(r *rand.Rand, updates, items int) []string {
	z := rand.NewZipf(r, 1.1, 1, uint64(items-1))
	out := make([]string, updates)
	for i := range out {
		out[i] = "z" + IntKey(int64(z.Uint64()))
	}
	return out
}

func buildSketch(t *testing.T, stream []string, width, depth int, seed uint64, mode byte) *CountMinSketch {
	s := mustSketch(t, width, depth, seed)
	for _, item := range stream {
		runOps(t, s, []op{{mode, item, 1}})
	}
	return s
}

func TestNeverUnderestimates(t *testing.T) {
	sizes := [][2]int{{4, 2}, {16, 3}, {50, 4}, {7, 1}}
	for trial := 0; trial < 8; trial++ {
		r := rand.New(rand.NewSource(int64(500 + trial)))
		size := sizes[trial%len(sizes)]
		for _, stream := range [][]string{uniformStream(r, 1500, 300), zipfStream(r, 1500, 300)} {
			truth := map[string]uint64{}
			for _, item := range stream {
				truth[item]++
			}
			for _, mode := range []byte{'p', 'c'} {
				s := buildSketch(t, stream, size[0], size[1], uint64(trial), mode)
				if s.Total() != uint64(len(stream)) {
					t.Fatalf("Total = %d, want %d", s.Total(), len(stream))
				}
				for item, count := range truth {
					if got := s.Estimate(item); got < count {
						t.Fatalf("mode %c: Estimate(%q) = %d below the true count %d", mode, item, got, count)
					}
				}
			}
		}
	}
}

func TestConservativeNeverAbovePlain(t *testing.T) {
	for trial := 0; trial < 4; trial++ {
		r := rand.New(rand.NewSource(int64(900 + trial)))
		stream := uniformStream(r, 1200, 200)
		if trial%2 == 1 {
			stream = zipfStream(r, 1200, 200)
		}
		plain := mustSketch(t, 12, 3, uint64(trial))
		cons := mustSketch(t, 12, 3, uint64(trial))
		for _, item := range stream {
			runOps(t, plain, []op{{'p', item, 1}})
			runOps(t, cons, []op{{'c', item, 1}})
			for row := 0; row < 3; row++ {
				for col := 0; col < 12; col++ {
					if cons.Counter(row, col) > plain.Counter(row, col) {
						t.Fatalf("trial %d: conservative counter (%d, %d) = %d above plain %d", trial, row, col, cons.Counter(row, col), plain.Counter(row, col))
					}
				}
			}
		}
		better := 0
		for _, item := range stream {
			if cons.Estimate(item) < plain.Estimate(item) {
				better++
			}
		}
		if better == 0 {
			t.Errorf("trial %d: conservative update never gave a smaller estimate", trial)
		}
	}
}

func TestMergeEqualsConcatenatedStream(t *testing.T) {
	for trial := 0; trial < 5; trial++ {
		r := rand.New(rand.NewSource(int64(300 + trial)))
		first, second := zipfStream(r, 700, 120), uniformStream(r, 500, 120)
		a := buildSketch(t, first, 24, 4, uint64(trial), 'p')
		b := buildSketch(t, second, 24, 4, uint64(trial), 'p')
		whole := buildSketch(t, append(append([]string{}, first...), second...), 24, 4, uint64(trial), 'p')
		if err := a.Merge(b); err != nil {
			t.Fatal(err)
		}
		if !reflect.DeepEqual(a.Table(), whole.Table()) || a.Total() != whole.Total() {
			t.Errorf("trial %d: merged sketch differs from the sketch of the whole stream", trial)
		}
	}
}

func TestMergeEdgeCases(t *testing.T) {
	s := buildSketch(t, []string{"cat", "dog", "cat"}, 8, 3, 0, 'p')
	before := s.Table()
	if err := s.Merge(mustSketch(t, 8, 3, 0)); err != nil || !reflect.DeepEqual(s.Table(), before) {
		t.Fatalf("merging an empty sketch: %v, %v", err, s.Table())
	}
	if err := s.Merge(s); err != nil {
		t.Fatal(err)
	}
	for row := range before {
		for col := range before[row] {
			if s.Counter(row, col) != 2*before[row][col] {
				t.Fatalf("self-merge did not double counter (%d, %d)", row, col)
			}
		}
	}
	if s.Total() != 6 {
		t.Fatalf("self-merge: Total = %d, want 6", s.Total())
	}
	doubled := s.Table()
	others := []*CountMinSketch{mustSketch(t, 9, 3, 0), mustSketch(t, 8, 2, 0), mustSketch(t, 8, 3, 1), nil}
	for _, other := range others {
		if err := s.Merge(other); !errors.Is(err, ErrMismatch) {
			t.Errorf("Merge(%v): %v, want ErrMismatch", other, err)
		}
	}
	if !reflect.DeepEqual(s.Table(), doubled) || s.Total() != 6 {
		t.Errorf("a failed Merge changed the sketch")
	}
}

func TestInvalidSizes(t *testing.T) {
	for _, size := range [][2]int{{0, 3}, {3, 0}, {-1, 3}, {3, -2}, {1 << 20, 1 << 11}, {MaxCells + 1, 1}, {math.MaxInt, 2}} {
		if s, err := NewCountMinSketch(size[0], size[1], 0); !errors.Is(err, ErrInvalidSize) || s != nil {
			t.Errorf("NewCountMinSketch(%d, %d): %v, want ErrInvalidSize", size[0], size[1], err)
		}
	}
	for _, c := range [][2]float64{{0, 0.1}, {1, 0.1}, {-0.5, 0.1}, {1.5, 0.1}, {math.NaN(), 0.1}, {0.1, 0}, {0.1, 1}, {0.1, -1}, {0.1, math.NaN()}} {
		if _, _, err := SketchSize(c[0], c[1]); !errors.Is(err, ErrInvalidAccuracy) {
			t.Errorf("SketchSize(%v, %v): %v, want ErrInvalidAccuracy", c[0], c[1], err)
		}
		if s, err := NewFromError(c[0], c[1], 0); !errors.Is(err, ErrInvalidAccuracy) || s != nil {
			t.Errorf("NewFromError(%v, %v): %v, want ErrInvalidAccuracy", c[0], c[1], err)
		}
	}
	// 5e-324 makes e / epsilon and ln(1 / delta) infinite: refused before rounding.
	for _, c := range [][2]float64{{1e-9, 0.5}, {5e-324, 0.5}, {0.5, 5e-324}, {1e-6, 1e-300}} {
		if _, _, err := SketchSize(c[0], c[1]); !errors.Is(err, ErrInvalidSize) {
			t.Errorf("SketchSize(%v, %v): %v, want ErrInvalidSize", c[0], c[1], err)
		}
	}
}

func TestFromError(t *testing.T) {
	s, err := NewFromError(0.01, 0.01, 3)
	if err != nil {
		t.Fatal(err)
	}
	if s.Width() != 272 || s.Depth() != 5 || s.Seed() != 3 {
		t.Fatalf("NewFromError(0.01, 0.01, 3): %d x %d, seed %d", s.Width(), s.Depth(), s.Seed())
	}
	if s.Epsilon() > 0.01 || s.Delta() > 0.01 || math.Abs(s.Epsilon()-math.E/272) > 1e-15 || math.Abs(s.Delta()-math.Exp(-5)) > 1e-15 {
		t.Errorf("Epsilon = %v, Delta = %v", s.Epsilon(), s.Delta())
	}
	if !reflect.DeepEqual(s.RowSeeds(), RowSeeds(3, 5)) {
		t.Errorf("RowSeeds() = %#x", s.RowSeeds())
	}
}

func TestOverflowIsReported(t *testing.T) {
	s := mustSketch(t, 4, 2, 0)
	if err := s.Add("x", math.MaxUint64-1); err != nil {
		t.Fatal(err)
	}
	if err := s.Add("x", 1); err != nil {
		t.Fatal(err)
	}
	if s.Estimate("x") != math.MaxUint64 || s.Total() != math.MaxUint64 {
		t.Fatalf("Estimate = %d, Total = %d; want 2^64 - 1", s.Estimate("x"), s.Total())
	}
	before := s.Table()
	if err := s.Add("y", 1); !errors.Is(err, ErrOverflow) {
		t.Errorf("Add past 2^64 - 1: %v, want ErrOverflow", err)
	}
	if err := s.AddConservative("y", 1); !errors.Is(err, ErrOverflow) {
		t.Errorf("AddConservative past 2^64 - 1: %v, want ErrOverflow", err)
	}
	if err := s.Add("y", 0); err != nil {
		t.Errorf("Add with count 0 at a full total: %v", err)
	}
	other := mustSketch(t, 4, 2, 0)
	if err := other.Add("z", 1); err != nil {
		t.Fatal(err)
	}
	if err := s.Merge(other); !errors.Is(err, ErrOverflow) {
		t.Errorf("Merge past 2^64 - 1: %v, want ErrOverflow", err)
	}
	if err := s.Merge(s); !errors.Is(err, ErrOverflow) {
		t.Errorf("self-Merge past 2^64 - 1: %v, want ErrOverflow", err)
	}
	if !reflect.DeepEqual(s.Table(), before) || s.Total() != math.MaxUint64 {
		t.Errorf("a refused operation changed the sketch: %v, total %d", s.Table(), s.Total())
	}
	// The other side of a refused merge is untouched too.
	if err := other.Merge(s); !errors.Is(err, ErrOverflow) || other.Total() != 1 {
		t.Errorf("other.Merge(full): %v, total %d", err, other.Total())
	}
}

func TestCounterPanicsOutOfRange(t *testing.T) {
	s := mustSketch(t, 4, 2, 0)
	for _, rc := range [][2]int{{-1, 0}, {2, 0}, {0, 4}, {0, -1}} {
		func() {
			defer func() {
				if recover() == nil {
					t.Errorf("Counter(%d, %d) did not panic", rc[0], rc[1])
				}
			}()
			s.Counter(rc[0], rc[1])
		}()
	}
}
