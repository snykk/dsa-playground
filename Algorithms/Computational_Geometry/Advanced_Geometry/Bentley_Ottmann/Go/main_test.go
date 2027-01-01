package main

import (
	"errors"
	"math"
	"math/big"
	"reflect"
	"slices"
	"testing"
)

// The pinned cases (between the PINNED markers) were computed by the Python implementation
// (bentley_ottmann.py): every intersection point with its index list, and the events, pair
// tests and comparisons, which agree because the status is the same treap. The rest checks the
// sweep against an exact brute force over all pairs (math/big fractions) on seeded random sets
// full of degenerate segments and on sets at the coordinate bound, against itself for any order
// of the input and of the ends, the order and the cut of the status, the 128-bit arithmetic,
// and the error beyond the bound.

const bound = MaxCoordinate

type pinnedCase struct {
	name          string
	segments      []Segment
	intersections []Intersection
	events        int
	checks        int
	comparisons   int
}

type pinnedCount struct {
	name        string
	family      func(seed uint64, n int) []Segment
	n           int
	k           int
	events      int
	checks      int
	comparisons int
}

// PINNED (generated from Python)
var pinnedCases = []pinnedCase{
	{"worked example",
		[]Segment{{Point{0, 0}, Point{8, 4}}, {Point{0, 3}, Point{3, 2}}, {Point{1, 6}, Point{8, 1}}, {Point{2, 0}, Point{7, 6}}},
		[]Intersection{{Fraction{24, 7}, Fraction{12, 7}, []int{0, 3}}, {Fraction{319, 67}, Fraction{222, 67}, []int{2, 3}}, {Fraction{94, 17}, Fraction{47, 17}, []int{0, 2}}},
		11, 7, 30},
	{"worked example, ends swapped",
		[]Segment{{Point{8, 4}, Point{0, 0}}, {Point{3, 2}, Point{0, 3}}, {Point{8, 1}, Point{1, 6}}, {Point{7, 6}, Point{2, 0}}},
		[]Intersection{{Fraction{24, 7}, Fraction{12, 7}, []int{0, 3}}, {Fraction{319, 67}, Fraction{222, 67}, []int{2, 3}}, {Fraction{94, 17}, Fraction{47, 17}, []int{0, 2}}},
		11, 7, 30},
	{"three through one point",
		[]Segment{{Point{0, 0}, Point{4, 4}}, {Point{0, 4}, Point{4, 0}}, {Point{0, 2}, Point{4, 2}}},
		[]Intersection{{Fraction{2, 1}, Fraction{2, 1}, []int{0, 1, 2}}},
		7, 2, 16},
	{"vertical and shared ends",
		[]Segment{{Point{3, 0}, Point{3, 6}}, {Point{0, 1}, Point{3, 3}}, {Point{3, 3}, Point{6, 1}}, {Point{1, 6}, Point{6, 4}}},
		[]Intersection{{Fraction{3, 1}, Fraction{3, 1}, []int{0, 1, 2}}, {Fraction{3, 1}, Fraction{26, 5}, []int{0, 3}}},
		8, 4, 20},
	{"a plain crossing",
		[]Segment{{Point{0, 0}, Point{4, 4}}, {Point{0, 4}, Point{4, 0}}},
		[]Intersection{{Fraction{2, 1}, Fraction{2, 1}, []int{0, 1}}},
		5, 1, 9},
	{"no crossing",
		[]Segment{{Point{0, 0}, Point{4, 0}}, {Point{0, 1}, Point{4, 2}}, {Point{1, 3}, Point{3, 3}}},
		[]Intersection{},
		6, 2, 12},
	{"end to start",
		[]Segment{{Point{0, 0}, Point{2, 0}}, {Point{2, 0}, Point{3, 1}}},
		[]Intersection{{Fraction{2, 1}, Fraction{0, 1}, []int{0, 1}}},
		3, 0, 4},
	{"a T-junction",
		[]Segment{{Point{0, 0}, Point{4, 0}}, {Point{2, 0}, Point{2, 3}}},
		[]Intersection{{Fraction{2, 1}, Fraction{0, 1}, []int{0, 1}}},
		4, 0, 7},
	{"a fan from one point",
		[]Segment{{Point{0, 0}, Point{4, 1}}, {Point{0, 0}, Point{1, 4}}, {Point{0, 0}, Point{3, 3}}, {Point{0, 0}, Point{0, 5}}, {Point{0, 0}, Point{2, -3}}},
		[]Intersection{{Fraction{0, 1}, Fraction{0, 1}, []int{0, 1, 2, 3, 4}}},
		6, 0, 19},
	{"a star through one point",
		[]Segment{{Point{-3, 0}, Point{3, 0}}, {Point{0, -3}, Point{0, 3}}, {Point{-3, -3}, Point{3, 3}}, {Point{-3, 3}, Point{3, -3}}, {Point{0, 0}, Point{5, 2}}},
		[]Intersection{{Fraction{0, 1}, Fraction{0, 1}, []int{0, 1, 2, 3, 4}}},
		10, 3, 28},
	{"overlap",
		[]Segment{{Point{0, 0}, Point{4, 2}}, {Point{2, 1}, Point{6, 3}}},
		[]Intersection{{Fraction{2, 1}, Fraction{1, 1}, []int{0, 1}}, {Fraction{4, 1}, Fraction{2, 1}, []int{0, 1}}},
		4, 0, 7},
	{"overlap, one inside the other",
		[]Segment{{Point{0, 0}, Point{6, 3}}, {Point{2, 1}, Point{4, 2}}},
		[]Intersection{{Fraction{2, 1}, Fraction{1, 1}, []int{0, 1}}, {Fraction{4, 1}, Fraction{2, 1}, []int{0, 1}}},
		4, 0, 7},
	{"overlap crossed by a third",
		[]Segment{{Point{0, 0}, Point{6, 0}}, {Point{2, 0}, Point{8, 0}}, {Point{3, 2}, Point{5, -2}}},
		[]Intersection{{Fraction{2, 1}, Fraction{0, 1}, []int{0, 1}}, {Fraction{4, 1}, Fraction{0, 1}, []int{0, 1, 2}}, {Fraction{6, 1}, Fraction{0, 1}, []int{0, 1}}},
		7, 1, 16},
	{"collinear, touching",
		[]Segment{{Point{0, 0}, Point{1, 0}}, {Point{1, 0}, Point{2, 0}}},
		[]Intersection{{Fraction{1, 1}, Fraction{0, 1}, []int{0, 1}}},
		3, 0, 4},
	{"collinear, apart",
		[]Segment{{Point{0, 0}, Point{1, 0}}, {Point{2, 0}, Point{3, 0}}},
		[]Intersection{},
		4, 0, 4},
	{"equal segments",
		[]Segment{{Point{0, 0}, Point{2, 1}}, {Point{5, 5}, Point{6, 6}}, {Point{2, 1}, Point{0, 0}}},
		[]Intersection{{Fraction{0, 1}, Fraction{0, 1}, []int{0, 2}}, {Fraction{2, 1}, Fraction{1, 1}, []int{0, 2}}},
		4, 0, 5},
	{"vertical overlap",
		[]Segment{{Point{1, 0}, Point{1, 3}}, {Point{1, 2}, Point{1, 5}}, {Point{0, 4}, Point{2, 4}}},
		[]Intersection{{Fraction{1, 1}, Fraction{2, 1}, []int{0, 1}}, {Fraction{1, 1}, Fraction{3, 1}, []int{0, 1}}, {Fraction{1, 1}, Fraction{4, 1}, []int{1, 2}}},
		7, 3, 19},
	{"crossings on a vertical",
		[]Segment{{Point{2, 0}, Point{2, 6}}, {Point{0, 5}, Point{4, 4}}, {Point{0, 1}, Point{4, 2}}, {Point{0, 3}, Point{4, 3}}},
		[]Intersection{{Fraction{2, 1}, Fraction{3, 2}, []int{0, 2}}, {Fraction{2, 1}, Fraction{3, 1}, []int{0, 3}}, {Fraction{2, 1}, Fraction{9, 2}, []int{0, 1}}},
		11, 7, 33},
	{"a point on a segment",
		[]Segment{{Point{0, 0}, Point{4, 4}}, {Point{2, 2}, Point{2, 2}}, {Point{3, 1}, Point{3, 1}}},
		[]Intersection{{Fraction{2, 1}, Fraction{2, 1}, []int{0, 1}}},
		4, 0, 6},
	{"a point twice",
		[]Segment{{Point{3, 3}, Point{3, 3}}, {Point{3, 3}, Point{3, 3}}},
		[]Intersection{{Fraction{3, 1}, Fraction{3, 1}, []int{0, 1}}},
		1, 0, 0},
	{"empty",
		[]Segment{},
		[]Intersection{},
		0, 0, 0},
	{"one segment",
		[]Segment{{Point{0, 0}, Point{1, 1}}},
		[]Intersection{},
		2, 0, 2},
	{"where doubles fail",
		[]Segment{{Point{3, 0}, Point{1, 2}}, {Point{2, 3}, Point{3, 1}}, {Point{0, 0}, Point{3, 2}}},
		[]Intersection{{Fraction{9, 5}, Fraction{6, 5}, []int{0, 2}}, {Fraction{21, 8}, Fraction{7, 4}, []int{1, 2}}},
		8, 3, 19},
	{"the bound",
		[]Segment{{Point{-1000000, -1000000}, Point{1000000, 1000000}}, {Point{-1000000, 1000000}, Point{1000000, -1000000}}},
		[]Intersection{{Fraction{0, 1}, Fraction{0, 1}, []int{0, 1}}},
		5, 1, 9},
	{"the bound, large fractions",
		[]Segment{{Point{-1000000, -1000000}, Point{1000000, 999999}}, {Point{-1000000, 1000000}, Point{999999, -1000000}}, {Point{-1000000, -999999}, Point{1000000, 1000000}}, {Point{-999999, 1000000}, Point{1000000, -999999}}},
		[]Intersection{{Fraction{-3999999000000, 7999996000001}, Fraction{1000000, 7999996000001}, []int{1, 2}}, {Fraction{-1000000, 7999996000001}, Fraction{-3999999000000, 7999996000001}, []int{0, 1}}, {Fraction{1000000, 3999999}, Fraction{2999999, 3999999}, []int{2, 3}}, {Fraction{1000000, 1333333}, Fraction{333333, 1333333}, []int{0, 3}}},
		12, 9, 41},
	{"random 0",
		[]Segment{{Point{3, 0}, Point{2, 0}}, {Point{2, 3}, Point{1, 3}}, {Point{3, 1}, Point{0, 2}}, {Point{0, 3}, Point{3, 1}}, {Point{0, 0}, Point{2, 1}}, {Point{0, 3}, Point{3, 1}}, {Point{1, 3}, Point{2, 1}}},
		[]Intersection{{Fraction{0, 1}, Fraction{3, 1}, []int{3, 5}}, {Fraction{1, 1}, Fraction{3, 1}, []int{1, 6}}, {Fraction{3, 2}, Fraction{2, 1}, []int{3, 5, 6}}, {Fraction{9, 5}, Fraction{7, 5}, []int{2, 6}}, {Fraction{2, 1}, Fraction{1, 1}, []int{4, 6}}, {Fraction{3, 1}, Fraction{1, 1}, []int{2, 3, 5}}},
		11, 9, 46},
	{"random 1",
		[]Segment{{Point{3, 0}, Point{3, 2}}, {Point{1, 0}, Point{1, 2}}, {Point{1, 2}, Point{2, 0}}, {Point{1, 3}, Point{0, 1}}, {Point{1, 1}, Point{3, 3}}},
		[]Intersection{{Fraction{1, 1}, Fraction{1, 1}, []int{1, 4}}, {Fraction{1, 1}, Fraction{2, 1}, []int{1, 2}}, {Fraction{4, 3}, Fraction{4, 3}, []int{2, 4}}},
		10, 5, 27},
	{"random 2",
		[]Segment{{Point{0, 2}, Point{0, 1}}, {Point{1, 1}, Point{1, 1}}, {Point{0, 2}, Point{0, 0}}, {Point{1, 0}, Point{0, 2}}, {Point{2, 1}, Point{1, 1}}, {Point{1, 0}, Point{1, 1}}, {Point{0, 0}, Point{0, 2}}},
		[]Intersection{{Fraction{0, 1}, Fraction{0, 1}, []int{2, 6}}, {Fraction{0, 1}, Fraction{1, 1}, []int{0, 2, 6}}, {Fraction{0, 1}, Fraction{2, 1}, []int{0, 2, 3, 6}}, {Fraction{1, 1}, Fraction{0, 1}, []int{3, 5}}, {Fraction{1, 1}, Fraction{1, 1}, []int{1, 4, 5}}},
		6, 0, 12},
	{"random 3",
		[]Segment{{Point{1, 2}, Point{2, 0}}, {Point{1, 2}, Point{1, 3}}, {Point{3, 3}, Point{2, 0}}, {Point{3, 1}, Point{0, 3}}, {Point{1, 3}, Point{2, 0}}, {Point{2, 0}, Point{3, 3}}},
		[]Intersection{{Fraction{1, 1}, Fraction{2, 1}, []int{0, 1}}, {Fraction{1, 1}, Fraction{7, 3}, []int{1, 3}}, {Fraction{1, 1}, Fraction{3, 1}, []int{1, 4}}, {Fraction{9, 7}, Fraction{15, 7}, []int{3, 4}}, {Fraction{2, 1}, Fraction{0, 1}, []int{0, 2, 4, 5}}, {Fraction{27, 11}, Fraction{15, 11}, []int{2, 3, 5}}, {Fraction{3, 1}, Fraction{3, 1}, []int{2, 5}}},
		9, 5, 31},
	{"random 4",
		[]Segment{{Point{3, 1}, Point{0, 1}}, {Point{2, 2}, Point{0, 3}}, {Point{3, 3}, Point{3, 1}}, {Point{3, 1}, Point{0, 1}}, {Point{0, 3}, Point{2, 3}}},
		[]Intersection{{Fraction{0, 1}, Fraction{1, 1}, []int{0, 3}}, {Fraction{0, 1}, Fraction{3, 1}, []int{1, 4}}, {Fraction{3, 1}, Fraction{1, 1}, []int{0, 2, 3}}},
		6, 2, 16},
	{"random 5",
		[]Segment{{Point{3, 3}, Point{0, 0}}, {Point{4, 3}, Point{4, 3}}, {Point{3, 2}, Point{2, 5}}, {Point{3, 0}, Point{4, 3}}, {Point{2, 2}, Point{6, 4}}, {Point{5, 4}, Point{5, 4}}, {Point{2, 2}, Point{4, 5}}},
		[]Intersection{{Fraction{2, 1}, Fraction{2, 1}, []int{0, 4, 6}}, {Fraction{8, 3}, Fraction{3, 1}, []int{2, 6}}, {Fraction{11, 4}, Fraction{11, 4}, []int{0, 2}}, {Fraction{20, 7}, Fraction{17, 7}, []int{2, 4}}, {Fraction{4, 1}, Fraction{3, 1}, []int{1, 3, 4}}},
		13, 9, 39},
	{"random 6",
		[]Segment{{Point{4, 4}, Point{4, 3}}, {Point{4, 4}, Point{4, 3}}, {Point{2, 2}, Point{2, 0}}, {Point{3, 4}, Point{4, 4}}, {Point{0, 0}, Point{4, 4}}},
		[]Intersection{{Fraction{2, 1}, Fraction{2, 1}, []int{2, 4}}, {Fraction{4, 1}, Fraction{3, 1}, []int{0, 1}}, {Fraction{4, 1}, Fraction{4, 1}, []int{0, 1, 3, 4}}},
		6, 3, 13},
	{"random 7",
		[]Segment{{Point{2, 1}, Point{3, 1}}, {Point{0, 2}, Point{0, 2}}, {Point{6, 4}, Point{1, 6}}, {Point{4, 5}, Point{1, 4}}, {Point{0, 1}, Point{4, 4}}},
		[]Intersection{{Fraction{41, 11}, Fraction{54, 11}, []int{2, 3}}},
		10, 4, 23},
	{"random 8",
		[]Segment{{Point{0, 2}, Point{0, 2}}, {Point{0, 2}, Point{0, 0}}, {Point{1, 2}, Point{2, 1}}, {Point{1, 0}, Point{0, 0}}, {Point{2, 0}, Point{1, 1}}},
		[]Intersection{{Fraction{0, 1}, Fraction{0, 1}, []int{1, 3}}, {Fraction{0, 1}, Fraction{2, 1}, []int{0, 1}}},
		7, 1, 11},
	{"random 9",
		[]Segment{{Point{1, 0}, Point{1, 2}}, {Point{0, 0}, Point{0, 0}}, {Point{1, 1}, Point{2, 2}}, {Point{1, 2}, Point{0, 1}}, {Point{0, 1}, Point{1, 0}}},
		[]Intersection{{Fraction{0, 1}, Fraction{1, 1}, []int{3, 4}}, {Fraction{1, 1}, Fraction{0, 1}, []int{0, 4}}, {Fraction{1, 1}, Fraction{1, 1}, []int{0, 2}}, {Fraction{1, 1}, Fraction{2, 1}, []int{0, 3}}},
		6, 2, 13},
	{"random 10",
		[]Segment{{Point{3, 3}, Point{3, 3}}, {Point{1, 2}, Point{1, 1}}, {Point{2, 0}, Point{1, 3}}},
		[]Intersection{},
		5, 0, 4},
	{"random 11",
		[]Segment{{Point{2, 6}, Point{3, 2}}, {Point{2, 5}, Point{5, 0}}, {Point{5, 5}, Point{1, 1}}, {Point{5, 0}, Point{2, 5}}},
		[]Intersection{{Fraction{2, 1}, Fraction{5, 1}, []int{1, 3}}, {Fraction{17, 7}, Fraction{30, 7}, []int{0, 1, 3}}, {Fraction{14, 5}, Fraction{14, 5}, []int{0, 2}}, {Fraction{25, 8}, Fraction{25, 8}, []int{1, 2, 3}}, {Fraction{5, 1}, Fraction{0, 1}, []int{1, 3}}},
		9, 4, 26},
	{"random 12",
		[]Segment{{Point{1, 2}, Point{2, 1}}, {Point{2, 0}, Point{1, 0}}, {Point{1, 0}, Point{0, 1}}, {Point{1, 2}, Point{2, 1}}, {Point{1, 0}, Point{1, 2}}, {Point{2, 2}, Point{1, 1}}, {Point{1, 2}, Point{1, 0}}},
		[]Intersection{{Fraction{1, 1}, Fraction{0, 1}, []int{1, 2, 4, 6}}, {Fraction{1, 1}, Fraction{1, 1}, []int{4, 5, 6}}, {Fraction{1, 1}, Fraction{2, 1}, []int{0, 3, 4, 6}}, {Fraction{3, 2}, Fraction{3, 2}, []int{0, 3, 5}}, {Fraction{2, 1}, Fraction{1, 1}, []int{0, 3}}},
		8, 3, 25},
	{"random 13",
		[]Segment{{Point{6, 6}, Point{6, 6}}, {Point{5, 4}, Point{3, 3}}, {Point{5, 2}, Point{2, 6}}, {Point{4, 6}, Point{0, 5}}, {Point{4, 3}, Point{4, 2}}, {Point{1, 2}, Point{2, 4}}, {Point{5, 0}, Point{1, 4}}},
		[]Intersection{{Fraction{5, 3}, Fraction{10, 3}, []int{5, 6}}, {Fraction{44, 19}, Fraction{106, 19}, []int{2, 3}}, {Fraction{43, 11}, Fraction{38, 11}, []int{1, 2}}},
		16, 14, 55},
	{"large 0",
		[]Segment{{Point{-999963, -563285}, Point{999948, 512136}}, {Point{-999933, -103257}, Point{999970, -74178}}, {Point{-999954, 519581}, Point{999950, -205882}}, {Point{-999967, 707554}, Point{999935, 583336}}, {Point{-999974, 700263}, Point{999998, 744186}}},
		[]Intersection{{Fraction{-51183595432781122, 56045702907}, Fraction{13117826906833535, 18681900969}, []int{3, 4}}, {Fraction{-126282858878433084, 1046291136097}, Fraction{-94660793993839248, 1046291136097}, []int{0, 1}}, {Fraction{729609472415066190, 3601600193377}, Fraction{300241534312628606, 3601600193377}, []int{0, 2}}, {Fraction{982171387584815422, 1509010838505}, Fraction{-4429448202319122, 55889290315}, []int{1, 2}}},
		14, 13, 48},
	{"large 1",
		[]Segment{{Point{-999935, 218087}, Point{999970, -239048}}, {Point{-999904, 427926}, Point{999940, -684368}}, {Point{-999985, 889555}, Point{999926, 451462}}, {Point{-999929, -482872}, Point{999964, -23834}}, {Point{-999981, 862438}, Point{999911, -187210}}},
		[]Intersection{{Fraction{-47087885380895840, 131028364513}, Fraction{253798725736798, 3541307149}, []int{0, 1}}, {Fraction{1881647699906960, 11813809679}, Fraction{-17928502006512754, 82696667753}, []int{1, 3}}, {Fraction{64761596427644200, 122150231863}, Fraction{-16082806227995454, 122150231863}, []int{0, 3}}, {Fraction{295444560631570574, 377151263945}, Fraction{-27740150966280126, 377151263945}, []int{3, 4}}},
		14, 13, 60},
	{"large 2",
		[]Segment{{Point{-999931, -294470}, Point{999950, -953464}}, {Point{-999941, 78877}, Point{999947, 22837}}, {Point{-999927, -565169}, Point{999944, -405333}}, {Point{-999987, 239403}, Point{999965, 477281}}, {Point{-999930, -29087}, Point{999942, -833554}}},
		[]Intersection{{Fraction{-554779961864700577, 1637555969290}, Fraction{-419483274514759131, 818777984645}, []int{0, 2}}, {Fraction{215706650632941390, 1928481764749}, Fraction{-918559058851716473, 1928481764749}, []int{2, 4}}},
		12, 11, 50},
}

var pinnedWork = []pinnedCount{
	{"apart", apart, 64, 0, 128, 171, 982},
	{"apart", apart, 1024, 0, 2048, 3044, 32110},
	{"scattered", scattered, 64, 41, 169, 228, 1037},
	{"scattered", scattered, 1024, 1110, 3158, 5159, 34570},
	{"crossed", crossed, 16, 64, 96, 127, 568},
	{"crossed", crossed, 128, 4096, 4352, 8191, 56548},
}

// END PINNED

/* ---------- inputs, the same in the Python and C++ tests ---------- */

type lcg struct{ state uint64 }

func (r *lcg) rangeOf(lo, hi int64) int64 {
	r.state = r.state*6364136223846793005 + 1442695040888963407
	return lo + int64((r.state>>33)%uint64(hi-lo+1))
}

func (r *lcg) shuffled(n int) []int {
	out := make([]int, n)
	for k := range out {
		out[k] = k
	}
	for k := n - 1; k > 0; k-- {
		j := r.rangeOf(0, int64(k))
		out[k], out[j] = out[j], out[k]
	}
	return out
}

// apart has k = 0: every segment in its own horizontal band, with overlapping x ranges.
func apart(seed uint64, n int) []Segment {
	r := &lcg{seed}
	var segs []Segment
	for _, band := range r.shuffled(n) {
		x := r.rangeOf(0, bound/2)
		x2 := x + r.rangeOf(1, bound/2)
		segs = append(segs, Segment{Point{x, 3 * int64(band)}, Point{x2, 3*int64(band) + 1}})
	}
	return segs
}

func floorSqrt(v int64) int64 {
	r := int64(math.Sqrt(float64(v)))
	for r*r > v {
		r--
	}
	for (r+1)*(r+1) <= v {
		r++
	}
	return r
}

// scattered has k about n: random segments whose reach shrinks like 1 / sqrt(n).
func scattered(seed uint64, n int) []Segment {
	r := &lcg{seed}
	reach := min(bound/2, floorSqrt(27*bound*bound/(4*int64(n))))
	segs := make([]Segment, n)
	for k := range segs {
		x := r.rangeOf(-bound/2, bound/2)
		y := r.rangeOf(-bound/2, bound/2)
		dx := r.rangeOf(-reach, reach)
		dy := r.rangeOf(-reach, reach)
		segs[k] = Segment{Point{x, y}, Point{x + dx, y + dy}}
	}
	return segs
}

// crossed has k = n^2 / 4: n / 2 flat segments from side to side, each crossing n / 2 steep
// ones.
func crossed(seed uint64, n int) []Segment {
	r := &lcg{seed}
	gap := 2 * bound / int64(n/2)
	var segs []Segment
	for _, steep := range []bool{false, true} {
		for _, band := range r.shuffled(n / 2) {
			u := -bound + int64(band)*gap + r.rangeOf(0, gap/2)
			v := -bound + int64(band)*gap + r.rangeOf(0, gap/2)
			if steep {
				segs = append(segs, Segment{Point{u, -bound}, Point{v, bound}})
			} else {
				segs = append(segs, Segment{Point{-bound, u}, Point{bound, v}})
			}
		}
	}
	return segs
}

// randomSegments is n random segments on a (span + 1) x (span + 1) grid: shared ends, vertical
// and horizontal ones, overlaps and several through a point are frequent; some have length 0
// or are repeated.
func randomSegments(r *lcg, n int, span int64) []Segment {
	var segs []Segment
	for k := 0; k < n; k++ {
		a := Point{r.rangeOf(0, span), 0}
		a.Y = r.rangeOf(0, span)
		b := a
		if r.rangeOf(0, 99) >= 7 {
			b.X = r.rangeOf(0, span)
			b.Y = r.rangeOf(0, span)
		}
		segs = append(segs, Segment{a, b})
	}
	if len(segs) > 0 && r.rangeOf(0, 99) < 15 {
		s := segs[r.rangeOf(0, int64(len(segs))-1)]
		segs = append(segs, Segment{s.B, s.A})
	}
	return segs
}

/* ---------- independent reference, for any coordinates ---------- */

type bigPoint struct{ x, y *big.Rat }

func rat(v int64) *big.Rat { return new(big.Rat).SetInt64(v) }

// contains: p on the closed segment s, by a zero cross product and the bounding box.
func contains(s Segment, p bigPoint) bool {
	between := func(a, b int64, v *big.Rat) bool {
		return rat(min(a, b)).Cmp(v) <= 0 && v.Cmp(rat(max(a, b))) <= 0
	}
	if !between(s.A.X, s.B.X, p.x) || !between(s.A.Y, s.B.Y, p.y) {
		return false
	}
	left := new(big.Rat).Sub(p.y, rat(s.A.Y))
	right := new(big.Rat).Sub(p.x, rat(s.A.X))
	return left.Mul(left, rat(s.B.X-s.A.X)).Cmp(right.Mul(right, rat(s.B.Y-s.A.Y))) == 0
}

// bruteForce tests all pairs: Cramer's rule on the line equations a x + b y = c, and for
// parallel segments the ends of the shared part, which are ends of one of the two.
func bruteForce(segs []Segment) []Intersection {
	var points []bigPoint
	line := func(s Segment) (a, b, c *big.Int) {
		a, b = big.NewInt(s.B.Y-s.A.Y), big.NewInt(s.A.X-s.B.X)
		c = new(big.Int).Mul(a, big.NewInt(s.A.X))
		return a, b, c.Add(c, new(big.Int).Mul(b, big.NewInt(s.A.Y)))
	}
	det := func(a, b, c, d *big.Int) *big.Int {
		v := new(big.Int).Mul(a, d)
		return v.Sub(v, new(big.Int).Mul(b, c))
	}
	for i, s := range segs {
		for _, t := range segs[i+1:] {
			a1, b1, c1 := line(s)
			a2, b2, c2 := line(t)
			var candidates []bigPoint
			if d := det(a1, b1, a2, b2); d.Sign() != 0 {
				candidates = append(candidates, bigPoint{new(big.Rat).SetFrac(det(c1, b1, c2, b2), d), new(big.Rat).SetFrac(det(a1, c1, a2, c2), d)})
			} else {
				for _, e := range []Point{s.A, s.B, t.A, t.B} {
					candidates = append(candidates, bigPoint{rat(e.X), rat(e.Y)})
				}
			}
			for _, p := range candidates {
				if contains(s, p) && contains(t, p) {
					points = append(points, p)
				}
			}
		}
	}
	compare := func(p, q bigPoint) int {
		if c := p.x.Cmp(q.x); c != 0 {
			return c
		}
		return p.y.Cmp(q.y)
	}
	slices.SortFunc(points, compare)
	points = slices.CompactFunc(points, func(p, q bigPoint) bool { return compare(p, q) == 0 })
	var out []Intersection
	for _, p := range points {
		r := Intersection{X: Fraction{p.x.Num().Int64(), p.x.Denom().Int64()}, Y: Fraction{p.y.Num().Int64(), p.y.Denom().Int64()}}
		for i, s := range segs {
			if contains(s, p) {
				r.Segments = append(r.Segments, i)
			}
		}
		out = append(out, r)
	}
	return out
}

func same(a, b []Intersection) bool {
	return len(a) == len(b) && (len(a) == 0 || reflect.DeepEqual(a, b))
}

func find(t *testing.T, segs []Segment) []Intersection {
	t.Helper()
	found, err := FindIntersections(segs)
	if err != nil {
		t.Fatalf("%v: %v", segs, err)
	}
	return found
}

/* ---------- tests ---------- */

func TestPinnedCases(t *testing.T) {
	if len(pinnedCases) != 42 {
		t.Fatalf("%d pinned cases", len(pinnedCases))
	}
	for _, c := range pinnedCases {
		r, err := BentleyOttmann(c.segments)
		if err != nil {
			t.Fatal(c.name, err)
		}
		if !same(r.Intersections, c.intersections) {
			t.Errorf("%s: got %v, want %v", c.name, r.Intersections, c.intersections)
		}
		if r.Events != c.events || r.Checks != c.checks || r.Comparisons != c.comparisons {
			t.Errorf("%s: %d events, %d checks, %d comparisons, want %d, %d, %d", c.name, r.Events, r.Checks, r.Comparisons, c.events, c.checks, c.comparisons)
		}
		if brute := bruteForce(c.segments); !same(brute, c.intersections) {
			t.Errorf("%s: the brute force finds %v, want %v", c.name, brute, c.intersections)
		}
	}
}

func TestPinnedWork(t *testing.T) {
	if len(pinnedWork) == 0 {
		t.Fatal("no pinned counts")
	}
	for _, c := range pinnedWork {
		r, err := BentleyOttmann(c.family(1, c.n))
		if err != nil {
			t.Fatal(err)
		}
		if len(r.Intersections) != c.k || r.Events != c.events || r.Checks != c.checks || r.Comparisons != c.comparisons {
			t.Errorf("%s %d: %d, %d, %d, %d, want %d, %d, %d, %d", c.name, c.n, len(r.Intersections), r.Events, r.Checks, r.Comparisons, c.k, c.events, c.checks, c.comparisons)
		}
		if float64(r.Comparisons) >= 2.5*float64(r.Events)*math.Log2(float64(c.n)) {
			t.Errorf("%s %d: %d comparisons for %d events", c.name, c.n, r.Comparisons, r.Events)
		}
	}
}

func whole(x, y int64, segments ...int) Intersection {
	return Intersection{Fraction{x, 1}, Fraction{y, 1}, segments}
}

func TestDegenerateCases(t *testing.T) {
	cases := []struct {
		name     string
		segments []Segment
		want     []Intersection
	}{
		{"overlap: the ends of the shared part", []Segment{{Point{0, 0}, Point{4, 2}}, {Point{2, 1}, Point{6, 3}}}, []Intersection{whole(2, 1, 0, 1), whole(4, 2, 0, 1)}},
		{"a third segment inside an overlap", []Segment{{Point{0, 0}, Point{6, 0}}, {Point{2, 0}, Point{8, 0}}, {Point{3, 0}, Point{3, 2}}}, []Intersection{whole(2, 0, 0, 1), whole(3, 0, 0, 1, 2), whole(6, 0, 0, 1)}},
		{"equal segments", []Segment{{Point{0, 0}, Point{2, 1}}, {Point{2, 1}, Point{0, 0}}}, []Intersection{whole(0, 0, 0, 1), whole(2, 1, 0, 1)}},
		{"points at the ends", []Segment{{Point{0, 0}, Point{4, 4}}, {Point{4, 4}, Point{4, 4}}, {Point{0, 0}, Point{0, 0}}}, []Intersection{whole(0, 0, 0, 2), whole(4, 4, 0, 1)}},
		{"a point twice", []Segment{{Point{3, 3}, Point{3, 3}}, {Point{3, 3}, Point{3, 3}}}, []Intersection{whole(3, 3, 0, 1)}},
		{"a point alone", []Segment{{Point{1, 1}, Point{1, 1}}}, nil},
		{"on a vertical segment, bottom to top", []Segment{{Point{2, 0}, Point{2, 6}}, {Point{0, 5}, Point{4, 4}}, {Point{0, 1}, Point{4, 2}}}, []Intersection{{Fraction{2, 1}, Fraction{3, 2}, []int{0, 2}}, {Fraction{2, 1}, Fraction{9, 2}, []int{0, 1}}}},
		{"no segments", nil, nil},
	}
	for _, c := range cases {
		if got := find(t, c.segments); !same(got, c.want) {
			t.Errorf("%s: got %v, want %v", c.name, got, c.want)
		}
	}
	if r, err := BentleyOttmann(nil); err != nil || r.Events != 0 || r.Checks != 0 || r.Comparisons != 0 {
		t.Errorf("no segments: %v, %v", r, err)
	}
}

func TestAgainstBruteForce(t *testing.T) {
	r := &lcg{1}
	spans := []int64{1, 2, 3, 4, 6}
	several, none := 0, 0
	for k := 0; k < 4000; k++ {
		n := int(r.rangeOf(0, 9))
		segs := randomSegments(r, n, spans[r.rangeOf(0, 4)])
		want := bruteForce(segs)
		got, err := BentleyOttmann(segs)
		if err != nil || !same(got.Intersections, want) {
			t.Fatalf("%v: got %v, want %v (%v)", segs, got.Intersections, want, err)
		}
		if got.Checks > 2*got.Events {
			t.Fatalf("%v: %d checks for %d events", segs, got.Checks, got.Events)
		}
		if len(want) == 0 {
			none++
		}
		if slices.ContainsFunc(want, func(p Intersection) bool { return len(p.Segments) > 2 }) {
			several++
		}
	}
	if several < 1300 || none < 300 {
		t.Errorf("only %d sets with three through a point and %d with no intersection", several, none)
	}
}

func TestAgainstBruteForceAtTheBound(t *testing.T) {
	r := &lcg{4}
	crossings := 0
	var largest int64
	for k := 0; k < 200; k++ {
		var segs []Segment
		for j := 0; j < 6; j++ {
			y1, y2 := r.rangeOf(-bound, bound), r.rangeOf(-bound, bound)
			if j%2 == 1 {
				segs = append(segs, Segment{Point{-bound + r.rangeOf(0, 9), y1}, Point{bound - r.rangeOf(0, 9), y2}})
			} else {
				segs = append(segs, Segment{Point{y1, bound}, Point{y2, -bound}})
			}
		}
		got := find(t, segs)
		if want := bruteForce(segs); !same(got, want) {
			t.Fatalf("%v: got %v, want %v", segs, got, want)
		}
		for _, p := range got {
			crossings++
			largest = max(largest, p.X.Num, -p.X.Num, p.Y.Num, -p.Y.Num)
			if p.X.Den > 8*bound*bound || p.Y.Den > 8*bound*bound {
				t.Fatalf("denominator beyond the derivation: %v", p)
			}
		}
	}
	if crossings < 1500 || largest < 1e18 {
		t.Errorf("%d crossings, largest numerator %d", crossings, largest)
	}
}

func TestAnyOrderOfTheInputAndOfTheEnds(t *testing.T) {
	r := &lcg{2}
	for k := 0; k < 2000; k++ {
		n := int(r.rangeOf(2, 8))
		segs := randomSegments(r, n, 2+r.rangeOf(0, 2))
		order := r.shuffled(len(segs))
		moved := make([]Segment, len(segs))
		for j, i := range order {
			moved[j] = segs[i]
			if r.rangeOf(0, 1) == 1 {
				moved[j] = Segment{segs[i].B, segs[i].A}
			}
		}
		back := find(t, moved)
		for _, p := range back {
			for j, i := range p.Segments {
				p.Segments[j] = order[i]
			}
			slices.Sort(p.Segments)
		}
		if want := find(t, segs); !same(back, want) {
			t.Fatalf("%v: got %v, want %v", segs, back, want)
		}
	}
}

func TestStatus(t *testing.T) {
	// Horizontal segments added at random heights: the treap lists them by height, a cut finds
	// the one through a point and its two neighbours, and the searches stay logarithmic.
	const n = 2000
	r := &lcg{3}
	var segs []Segment
	for _, h := range r.shuffled(n) {
		segs = append(segs, Segment{Point{0, 2 * int64(h)}, Point{10, 2 * int64(h)}})
	}
	status := newStatusTreap(segs)
	for i, s := range segs {
		if _, through, _ := status.cut(endPoint(s.A)); len(through) != 0 {
			t.Fatalf("segment %d: %v through its left end", i, through)
		}
		status.join([]int{i})
	}
	order := status.inOrder()
	if len(order) != n || float64(status.comparisons) >= 2.5*n*math.Log2(n) {
		t.Fatalf("%d segments, %d comparisons", len(order), status.comparisons)
	}
	for k := 0; k+1 < n; k++ {
		if segs[order[k]].A.Y != 2*int64(k) {
			t.Fatalf("position %d holds height %d", k, segs[order[k]].A.Y)
		}
		below, through, above := status.cut(eventPoint{10, 4*int64(k) + 1, 2}) // just above order[k]
		if below != order[k] || len(through) != 0 || above != order[k+1] {
			t.Fatalf("between %d and %d: %d, %v, %d", k, k+1, below, through, above)
		}
		status.join(nil)
		below, through, above = status.cut(eventPoint{5, 2 * int64(k), 1})
		wantBelow := -1
		if k > 0 {
			wantBelow = order[k-1]
		}
		if below != wantBelow || !slices.Equal(through, order[k:k+1]) || above != order[k+1] {
			t.Fatalf("at %d: %d, %v, %d", k, below, through, above)
		}
		status.join(through)
	}
	if !slices.Equal(status.inOrder(), order) {
		t.Error("the status changed")
	}
}

func TestInt128(t *testing.T) {
	value := func(p int128) *big.Int {
		v := new(big.Int).SetUint64(p.hi)
		v.Lsh(v, 64).Add(v, new(big.Int).SetUint64(p.lo))
		if int64(p.hi) < 0 {
			v.Sub(v, new(big.Int).Lsh(big.NewInt(1), 128))
		}
		return v
	}
	r := &lcg{5}
	values := []int64{0, 1, -1, 2, -2, math.MaxInt64, -math.MaxInt64, 8e18, -8e18, 8e12, -8e12, 1 << 32, -1 << 32}
	for k := 0; k < 40; k++ {
		values = append(values, r.rangeOf(-2e9, 2e9)*r.rangeOf(-2e9, 2e9))
	}
	for _, a := range values {
		for _, b := range values {
			want := new(big.Int).Mul(big.NewInt(a), big.NewInt(b))
			if got := value(mul(a, b)); got.Cmp(want) != 0 || mul(a, b).sign() != want.Sign() {
				t.Fatalf("%d * %d = %v, want %v", a, b, got, want)
			}
			p, q := mul(a, 8e12), mul(b, 8e12)
			sum := new(big.Int).Add(value(p), value(q))
			difference := new(big.Int).Sub(value(p), value(q))
			if value(p.add(q)).Cmp(sum) != 0 || value(p.sub(q)).Cmp(difference) != 0 || p.sub(q).sign() != difference.Sign() {
				t.Fatalf("sum or difference of %d and %d times 8e12", a, b)
			}
		}
	}
}

func TestErrors(t *testing.T) {
	for _, s := range []Segment{
		{Point{bound + 1, 0}, Point{0, 0}},
		{Point{0, -bound - 1}, Point{0, 0}},
		{Point{0, 0}, Point{math.MinInt64, 0}},
		{Point{0, 0}, Point{0, math.MaxInt64}},
	} {
		if _, err := BentleyOttmann([]Segment{{Point{0, 0}, Point{1, 1}}, s}); !errors.Is(err, ErrCoordinateRange) {
			t.Errorf("%v: %v", s, err)
		}
		if found, err := FindIntersections([]Segment{s}); !errors.Is(err, ErrCoordinateRange) || found != nil {
			t.Errorf("%v: %v, %v", s, found, err)
		}
	}
	_, err := BentleyOttmann([]Segment{{Point{0, 0}, Point{1, 1}}, {Point{0, bound + 1}, Point{1, 1}}})
	if want := "segment 1 ((0, 1000001), (1, 1)): coordinate outside -10^6..10^6"; err == nil || err.Error() != want {
		t.Errorf("got %v, want %s", err, want)
	}
	if got := find(t, []Segment{{Point{-bound, -bound}, Point{bound, bound}}, {Point{-bound, bound}, Point{bound, -bound}}}); !same(got, []Intersection{whole(0, 0, 0, 1)}) {
		t.Errorf("at the bound: %v", got)
	}
}
