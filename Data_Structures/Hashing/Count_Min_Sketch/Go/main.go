// Count-Min Sketch (Go)
//
// A Count-Min Sketch estimates how often each item occurs in a stream, in a fixed table of
// depth rows of width counters, however many distinct items the stream holds. Each row has its
// own hash function, which sends an item to one counter of that row.
//
//   - Add(item, count): add count to the item's counter in every row.
//   - Estimate(item): the smallest of the item's depth counters. A counter holds the item's own
//     count plus the counts of the items that collide with it, so the estimate is never below
//     the true count.
//   - AddConservative(item, count): raise each of the item's counters only up to the new
//     minimum, Estimate(item) + count.
//   - Merge(other): add the counters of a sketch with the same width, depth and seed.
//
// With width = ceil(e / epsilon) and depth = ceil(ln(1 / delta)) (SketchSize), the overestimate
// is at most epsilon * N (N = Total, the sum of all counts) with probability at least 1 - delta.
//
// The hash is the one of the Python and C++ versions, so the three give the same counters:
// Hash64(data, s) = Mix64(FNV1a64(data, s)), where FNV1a64 starts at the FNV offset basis XOR s
// and Mix64 is SplitMix64's finalizer. Row r uses RowSeeds(seed, depth)[r], the r-th output of
// SplitMix64 started at seed, and the item's column in row r is Hash64(item, row seed) % width.
// Items are strings, which in Go hold any bytes: a text is hashed as its UTF-8 bytes, and an
// integer as the 8 bytes IntKey returns.
//
// Counters and the total are uint64. An Add, AddConservative or Merge that would push the total
// past 2^64 - 1 returns an error wrapping ErrOverflow and changes nothing, instead of wrapping
// around. Invalid sizes return ErrInvalidSize or ErrInvalidAccuracy, and a Merge of a different
// or nil sketch returns ErrMismatch.
package main

import (
	"encoding/binary"
	"errors"
	"fmt"
	"math"
)

const (
	fnvOffset   uint64 = 0xcbf29ce484222325
	fnvPrime    uint64 = 0x100000001b3
	goldenGamma uint64 = 0x9e3779b97f4a7c15
	// MaxCells is the largest table, in counters, that NewCountMinSketch accepts: 2^30 (8 GiB
	// of uint64 counters). A larger one is refused with ErrInvalidSize instead of failing in
	// the allocator.
	MaxCells = 1 << 30
)

var (
	// ErrInvalidSize is returned for a width or depth below 1, or a table of more than
	// MaxCells counters (also when SketchSize would need one).
	ErrInvalidSize = errors.New("invalid sketch size")
	// ErrInvalidAccuracy is returned when epsilon or delta is not strictly between 0 and 1.
	ErrInvalidAccuracy = errors.New("epsilon and delta must be strictly between 0 and 1")
	// ErrMismatch is returned by Merge for a nil sketch or one with a different width, depth or
	// seed: its columns would mean different items.
	ErrMismatch = errors.New("sketches do not match")
	// ErrOverflow is returned when an operation would push the total past 2^64 - 1.
	ErrOverflow = errors.New("the total count would overflow 64 bits")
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

// RowSeeds returns the first depth outputs of SplitMix64 started at seed: one seed per row.
func RowSeeds(seed uint64, depth int) []uint64 {
	seeds := make([]uint64, 0, max(depth, 0))
	state := seed
	for i := 0; i < depth; i++ {
		state += goldenGamma
		seeds = append(seeds, Mix64(state))
	}
	return seeds
}

// IntKey returns the 8 bytes an integer item is hashed as: its two's complement, least
// significant byte first. Pass the result to Add, AddConservative, Estimate or Columns.
func IntKey(v int64) string {
	var buf [8]byte
	binary.LittleEndian.PutUint64(buf[:], uint64(v))
	return string(buf[:])
}

// SketchSize returns width = ceil(e / epsilon) and depth = ceil(ln(1 / delta)), for an error of
// at most epsilon * N with probability at least 1 - delta. It returns an error wrapping
// ErrInvalidAccuracy unless both are strictly between 0 and 1 (NaN included), and one wrapping
// ErrInvalidSize when the table would have more than MaxCells counters. The sizes are checked
// as floats before they are rounded, so an infinite e / epsilon or ln(1 / delta) is refused too.
func SketchSize(epsilon, delta float64) (width, depth int, err error) {
	if !(epsilon > 0 && epsilon < 1) {
		return 0, 0, fmt.Errorf("%w: epsilon = %v", ErrInvalidAccuracy, epsilon)
	}
	if !(delta > 0 && delta < 1) {
		return 0, 0, fmt.Errorf("%w: delta = %v", ErrInvalidAccuracy, delta)
	}
	widthReal := math.E / epsilon
	depthReal := math.Log(1.0 / delta)
	if widthReal > MaxCells || depthReal > MaxCells {
		return 0, 0, fmt.Errorf("%w: epsilon = %v, delta = %v need more than %d counters", ErrInvalidSize, epsilon, delta, MaxCells)
	}
	width = int(math.Ceil(widthReal))
	depth = int(math.Ceil(depthReal))
	if width > MaxCells/depth {
		return 0, 0, fmt.Errorf("%w: epsilon = %v, delta = %v need %d x %d counters, more than %d", ErrInvalidSize, epsilon, delta, width, depth, MaxCells)
	}
	return width, depth, nil
}

// CountMinSketch is depth rows of width uint64 counters, stored row by row in one slice.
type CountMinSketch struct {
	width, depth int
	seed         uint64
	rowSeeds     []uint64
	cells        []uint64
	total        uint64
}

// NewCountMinSketch returns an empty sketch. It returns an error wrapping ErrInvalidSize if
// width or depth is below 1 or width * depth is more than MaxCells.
func NewCountMinSketch(width, depth int, seed uint64) (*CountMinSketch, error) {
	if width < 1 || depth < 1 {
		return nil, fmt.Errorf("%w: width = %d and depth = %d must be at least 1", ErrInvalidSize, width, depth)
	}
	// width > MaxCells/depth is width * depth > MaxCells, without forming a product that could
	// overflow int.
	if width > MaxCells/depth {
		return nil, fmt.Errorf("%w: %d x %d counters is more than %d", ErrInvalidSize, width, depth, MaxCells)
	}
	return &CountMinSketch{
		width:    width,
		depth:    depth,
		seed:     seed,
		rowSeeds: RowSeeds(seed, depth),
		cells:    make([]uint64, width*depth),
	}, nil
}

// NewFromError returns the empty sketch sized by SketchSize(epsilon, delta).
func NewFromError(epsilon, delta float64, seed uint64) (*CountMinSketch, error) {
	width, depth, err := SketchSize(epsilon, delta)
	if err != nil {
		return nil, err
	}
	return NewCountMinSketch(width, depth, seed)
}

// Width is the number of counters in a row.
func (s *CountMinSketch) Width() int { return s.width }

// Depth is the number of rows.
func (s *CountMinSketch) Depth() int { return s.depth }

// Seed is the seed the row seeds come from.
func (s *CountMinSketch) Seed() uint64 { return s.seed }

// Total is N, the sum of every count added, merges included.
func (s *CountMinSketch) Total() uint64 { return s.total }

// RowSeeds returns a copy of the row seeds.
func (s *CountMinSketch) RowSeeds() []uint64 { return append([]uint64(nil), s.rowSeeds...) }

// Epsilon is e / width: the overestimate stays within Epsilon * Total with probability at
// least 1 - Delta.
func (s *CountMinSketch) Epsilon() float64 { return math.E / float64(s.width) }

// Delta is e^(-depth): the chance that one query misses the Epsilon * Total bound is at most this.
func (s *CountMinSketch) Delta() float64 { return math.Exp(-float64(s.depth)) }

// Columns returns the item's column in each row: Hash64(item, row seed) % width.
func (s *CountMinSketch) Columns(item string) []int {
	cols := make([]int, s.depth)
	for row, rs := range s.rowSeeds {
		cols[row] = int(Hash64(item, rs) % uint64(s.width))
	}
	return cols
}

// checkTotal returns an error wrapping ErrOverflow if adding count would push the total past
// 2^64 - 1. Every counter is at most the total (a plain update adds count to one counter per
// row and to the total; a conservative one raises counters to at most min + count), so when
// the total cannot overflow, no counter can.
func (s *CountMinSketch) checkTotal(count uint64) error {
	if count > math.MaxUint64-s.total {
		return fmt.Errorf("%w: total %d + count %d", ErrOverflow, s.total, count)
	}
	return nil
}

// Add is the plain update: it adds count to the item's counter in every row. O(depth). A count
// of 0 changes nothing. Counts are unsigned, so a negative count cannot be passed. Returns an
// error wrapping ErrOverflow, and changes nothing, if the total would pass 2^64 - 1.
func (s *CountMinSketch) Add(item string, count uint64) error {
	if err := s.checkTotal(count); err != nil {
		return err
	}
	for row, col := range s.Columns(item) {
		s.cells[row*s.width+col] += count
	}
	s.total += count
	return nil
}

// AddConservative is the conservative update: it raises each of the item's counters only up to
// Estimate(item) + count; a counter already at or above that keeps its value. The columns are
// hashed once and serve both the minimum and the update. Same errors as Add.
func (s *CountMinSketch) AddConservative(item string, count uint64) error {
	if err := s.checkTotal(count); err != nil {
		return err
	}
	cols := s.Columns(item)
	target := s.minimum(cols) + count // minimum <= total, so this cannot overflow either
	for row, col := range cols {
		if c := &s.cells[row*s.width+col]; *c < target {
			*c = target
		}
	}
	s.total += count
	return nil
}

func (s *CountMinSketch) minimum(cols []int) uint64 {
	least := uint64(math.MaxUint64)
	for row, col := range cols {
		least = min(least, s.cells[row*s.width+col])
	}
	return least
}

// Estimate is the smallest of the item's counters: never below its true count, and 0 on an
// empty sketch.
func (s *CountMinSketch) Estimate(item string) uint64 {
	return s.minimum(s.Columns(item))
}

// Merge adds other's counters and total into s: O(width * depth), no hashing. It returns an
// error wrapping ErrMismatch for a nil sketch or a different width, depth or seed, and one
// wrapping ErrOverflow if the total would pass 2^64 - 1; either way s is unchanged. A sketch
// may merge itself, which doubles every counter.
func (s *CountMinSketch) Merge(other *CountMinSketch) error {
	if other == nil {
		return fmt.Errorf("%w: cannot merge a nil sketch", ErrMismatch)
	}
	if other.width != s.width || other.depth != s.depth || other.seed != s.seed {
		return fmt.Errorf("%w: (width, depth, seed) = (%d, %d, %d) and (%d, %d, %d)",
			ErrMismatch, s.width, s.depth, s.seed, other.width, other.depth, other.seed)
	}
	if err := s.checkTotal(other.total); err != nil {
		return err
	}
	for i := range s.cells {
		s.cells[i] += other.cells[i]
	}
	s.total += other.total
	return nil
}

// Counter returns the counter at (row, col). It panics if either is out of range, as a slice
// index would.
func (s *CountMinSketch) Counter(row, col int) uint64 {
	if row < 0 || row >= s.depth || col < 0 || col >= s.width {
		panic(fmt.Sprintf("Counter(%d, %d) is out of range for %d rows of %d counters", row, col, s.depth, s.width))
	}
	return s.cells[row*s.width+col]
}

// Table returns a copy of the counters, one slice per row.
func (s *CountMinSketch) Table() [][]uint64 {
	table := make([][]uint64, s.depth)
	for row := range table {
		table[row] = append([]uint64(nil), s.cells[row*s.width:(row+1)*s.width]...)
	}
	return table
}

func main() {
	sketch, _ := NewCountMinSketch(8, 3, 0)
	stream := []struct {
		item  string
		count uint64
	}{{"cat", 3}, {"dog", 2}, {"owl", 1}, {"cat", 1}}
	for _, e := range stream {
		_ = sketch.Add(e.item, e.count)
	}
	fmt.Println("width 8, depth 3, seed 0, total", sketch.Total())
	for _, row := range sketch.Table() {
		fmt.Println(" ", row)
	}
	for _, item := range []string{"cat", "dog", "owl", "fox"} {
		fmt.Printf("Estimate(%q) = %d, columns %v\n", item, sketch.Estimate(item), sketch.Columns(item))
	}
	w, d, _ := SketchSize(0.01, 0.01)
	fmt.Printf("SketchSize(0.01, 0.01) = %d, %d\n", w, d)

	full, _ := NewCountMinSketch(4, 2, 0)
	_ = full.Add("x", math.MaxUint64)
	fmt.Println("Add after a total of 2^64 - 1:", full.Add("y", 1))
}
