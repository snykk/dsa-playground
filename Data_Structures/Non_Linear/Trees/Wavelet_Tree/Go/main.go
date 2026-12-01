// Wavelet Tree
//
// A static structure over an array that answers order and counting questions about any range
// a[left..right] in O(log sigma) time, where sigma is the number of distinct values: the k-th
// smallest value, how often a value occurs in a prefix or a range, and how many values fall in a
// value range [lo, hi].
//
// The alphabet (the same in Python, C++ and Go):
//
//   - coordinate compression: Alphabet = the sorted distinct values, and the code of a value is
//     its position there, 0..sigma-1. Only codes are stored;
//   - Height() = ceil(log2(sigma)) levels (0 when sigma <= 1); level d reads bit Height()-1-d of
//     the codes, the top bit first.
//
// The levels, stored level by level so that a node is a contiguous run of its level:
//
//   - level 0 holds the codes in array order, as one node;
//   - a 0 bit sends a value to the left child (the smaller half of the node's codes), a 1 bit to
//     the right child;
//   - the next level is a stable partition of each node: its values with bit 0, in their order,
//     then its values with bit 1, in their order. So level d is the array stably sorted by the
//     top d bits of the codes;
//   - each level keeps its Bits and Zeros[level][i], the number of 0 bits among its first i
//     positions (n + 1 counts), so one step down reads a few counts: O(1) per level.
//
// Errors wrap one of two sentinels: ErrIndex (an index outside 0..n-1, left > right, or an end
// outside 0..n) and ErrRank (k outside 1..right-left+1). A value range with lo > hi is empty and
// counts 0. The values are only compared, never added, and every count is at most n, so nothing
// can overflow: math.MinInt64 and math.MaxInt64 are ordinary values.
package main

import (
	"errors"
	"fmt"
	"sort"
)

// ErrIndex is wrapped when an index or an end is out of range, or left > right.
var ErrIndex = errors.New("index out of range")

// ErrRank is wrapped when k is outside 1..right-left+1.
var ErrRank = errors.New("k out of range")

// WaveletTree answers range order statistics and counts over a static array.
// Read Alphabet, Bits and Zeros; do not write them.
type WaveletTree struct {
	Alphabet []int64   // the sorted distinct values: code c stands for Alphabet[c]
	Bits     [][]uint8 // Bits[level][i]: bit Height()-1-level of the code at position i of that level
	Zeros    [][]int   // Zeros[level][i]: the 0 bits among Bits[level][0..i-1]; n + 1 counts
	n        int
	height   int
}

// levelsFor returns ceil(log2(sigma)), the bits a code needs; 0 when sigma <= 1.
func levelsFor(sigma int) int {
	levels := 0
	for 1<<levels < sigma {
		levels++
	}
	return levels
}

// partition returns the next level: each node's codes with bit shift 0, in their order, then
// those with 1. A node is a run of codes with equal bits above shift; the runs stay in order.
func partition(codes []int, shift int) []int {
	out := make([]int, 0, len(codes))
	for start := 0; start < len(codes); {
		node := codes[start] >> (shift + 1)
		end := start
		for end < len(codes) && codes[end]>>(shift+1) == node {
			end++
		}
		for _, c := range codes[start:end] {
			if (c>>shift)&1 == 0 {
				out = append(out, c)
			}
		}
		for _, c := range codes[start:end] {
			if (c>>shift)&1 == 1 {
				out = append(out, c)
			}
		}
		start = end
	}
	return out
}

// toChild returns where a position of the node starting at nodeLo lands one level down, on the
// side bit. zerosNode and zerosPosition are the prefix counts at nodeLo and at position; nodeMid
// is where the right child starts.
func toChild(nodeLo, nodeMid, zerosNode, position, zerosPosition, bit int) int {
	zerosBefore := zerosPosition - zerosNode
	if bit == 0 {
		return nodeLo + zerosBefore
	}
	return nodeMid + (position - nodeLo - zerosBefore)
}

// NewWaveletTree builds the levels of values. O(n log sigma): one stable partition per level.
func NewWaveletTree(values []int64) *WaveletTree {
	alphabet := append([]int64(nil), values...)
	sort.Slice(alphabet, func(i, j int) bool { return alphabet[i] < alphabet[j] })
	distinct := alphabet[:0]
	for i, v := range alphabet {
		if i == 0 || v != alphabet[i-1] {
			distinct = append(distinct, v)
		}
	}
	t := &WaveletTree{Alphabet: distinct, n: len(values), height: levelsFor(len(distinct))}
	current := make([]int, len(values))
	for i, v := range values {
		current[i] = t.codeOf(v)
	}
	for level := 0; level < t.height; level++ {
		shift := t.height - 1 - level
		row := make([]uint8, len(current))
		prefix := make([]int, len(current)+1)
		for i, c := range current {
			row[i] = uint8((c >> shift) & 1)
			prefix[i+1] = prefix[i] + 1 - int(row[i])
		}
		t.Bits = append(t.Bits, row)
		t.Zeros = append(t.Zeros, prefix)
		current = partition(current, shift)
	}
	return t
}

// Len is n, the length of the array.
func (t *WaveletTree) Len() int { return t.n }

// Sigma is the number of distinct values.
func (t *WaveletTree) Sigma() int { return len(t.Alphabet) }

// Height is the number of levels, ceil(log2(Sigma())).
func (t *WaveletTree) Height() int { return t.height }

// codeOf returns the first code whose value is >= value (Sigma() when there is none).
func (t *WaveletTree) codeOf(value int64) int {
	return sort.Search(len(t.Alphabet), func(c int) bool { return t.Alphabet[c] >= value })
}

// exactCode returns the code of value, or -1 when value is not in the array.
func (t *WaveletTree) exactCode(value int64) int {
	c := t.codeOf(value)
	if c < len(t.Alphabet) && t.Alphabet[c] == value {
		return c
	}
	return -1
}

func (t *WaveletTree) checkIndex(index int) error {
	if index < 0 || index >= t.n {
		return fmt.Errorf("index %d out of range for size %d: %w", index, t.n, ErrIndex)
	}
	return nil
}

func (t *WaveletTree) checkRange(left, right int) error {
	if err := t.checkIndex(left); err != nil {
		return err
	}
	if err := t.checkIndex(right); err != nil {
		return err
	}
	if left > right {
		return fmt.Errorf("left %d is greater than right %d: %w", left, right, ErrIndex)
	}
	return nil
}

// Access returns values[index], read back from the bits. O(log sigma).
func (t *WaveletTree) Access(index int) (int64, error) {
	if err := t.checkIndex(index); err != nil {
		return 0, err
	}
	code, nodeLo, nodeHi, pos := 0, 0, t.n, index
	for level := 0; level < t.height; level++ {
		z := t.Zeros[level]
		bit := int(t.Bits[level][pos])
		zNode, zPos, zEnd := z[nodeLo], z[pos], z[nodeHi]
		nodeMid := nodeLo + (zEnd - zNode)
		pos = toChild(nodeLo, nodeMid, zNode, pos, zPos, bit)
		if bit == 1 {
			nodeLo = nodeMid
			code |= 1 << (t.height - 1 - level)
		} else {
			nodeHi = nodeMid
		}
	}
	return t.Alphabet[code], nil
}

// Values returns the whole array, read back from the bits. O(n log sigma).
func (t *WaveletTree) Values() []int64 {
	out := make([]int64, t.n)
	for i := range out {
		out[i], _ = t.Access(i)
	}
	return out
}

// countCode returns how often code occurs among positions lo..hi-1 of level 0: follow its bits.
func (t *WaveletTree) countCode(lo, hi, code int) int {
	nodeLo, nodeHi := 0, t.n
	for level := 0; level < t.height; level++ {
		z := t.Zeros[level]
		bit := (code >> (t.height - 1 - level)) & 1
		zNode, zLo, zHi, zEnd := z[nodeLo], z[lo], z[hi], z[nodeHi]
		nodeMid := nodeLo + (zEnd - zNode)
		lo = toChild(nodeLo, nodeMid, zNode, lo, zLo, bit)
		hi = toChild(nodeLo, nodeMid, zNode, hi, zHi, bit)
		if bit == 1 {
			nodeLo = nodeMid
		} else {
			nodeHi = nodeMid
		}
	}
	return hi - lo
}

// countLess returns how many codes below code lie among positions lo..hi-1: where its bit is 1,
// the values that go left are smaller. No walk for code 0 or code 2^height.
func (t *WaveletTree) countLess(lo, hi, code int) int {
	if code <= 0 {
		return 0
	}
	if code >= 1<<t.height {
		return hi - lo
	}
	count, nodeLo, nodeHi := 0, 0, t.n
	for level := 0; level < t.height; level++ {
		z := t.Zeros[level]
		bit := (code >> (t.height - 1 - level)) & 1
		zNode, zLo, zHi, zEnd := z[nodeLo], z[lo], z[hi], z[nodeHi]
		nodeMid := nodeLo + (zEnd - zNode)
		if bit == 1 {
			count += zHi - zLo
		}
		lo = toChild(nodeLo, nodeMid, zNode, lo, zLo, bit)
		hi = toChild(nodeLo, nodeMid, zNode, hi, zHi, bit)
		if bit == 1 {
			nodeLo = nodeMid
		} else {
			nodeHi = nodeMid
		}
	}
	return count
}

// Rank returns how often value occurs in values[0..end-1]; 0 <= end <= n. O(log sigma).
func (t *WaveletTree) Rank(value int64, end int) (int, error) {
	if end < 0 || end > t.n {
		return 0, fmt.Errorf("end %d out of range 0..%d: %w", end, t.n, ErrIndex)
	}
	code := t.exactCode(value)
	if code < 0 {
		return 0, nil
	}
	return t.countCode(0, end, code), nil
}

// CountEqual returns how often value occurs in values[left..right], inclusive. O(log sigma).
func (t *WaveletTree) CountEqual(left, right int, value int64) (int, error) {
	if err := t.checkRange(left, right); err != nil {
		return 0, err
	}
	code := t.exactCode(value)
	if code < 0 {
		return 0, nil
	}
	return t.countCode(left, right+1, code), nil
}

// CountRange returns how many of values[left..right] satisfy lo <= value <= hi; lo > hi is an
// empty value range and counts 0. O(log sigma).
func (t *WaveletTree) CountRange(left, right int, lo, hi int64) (int, error) {
	if err := t.checkRange(left, right); err != nil {
		return 0, err
	}
	codeLo := t.codeOf(lo) // the first code >= lo
	codeHi := sort.Search(len(t.Alphabet), func(c int) bool { return t.Alphabet[c] > hi })
	if codeLo >= codeHi {
		return 0, nil // no value of the alphabet lies in lo..hi, which covers lo > hi
	}
	return t.countLess(left, right+1, codeHi) - t.countLess(left, right+1, codeLo), nil
}

// KthSmallest returns the k-th smallest (k = 1 is the minimum) of values[left..right],
// duplicates counted. O(log sigma).
func (t *WaveletTree) KthSmallest(left, right, k int) (int64, error) {
	if err := t.checkRange(left, right); err != nil {
		return 0, err
	}
	if k < 1 || k > right-left+1 {
		return 0, fmt.Errorf("k = %d: a[%d..%d] has %d values: %w", k, left, right, right-left+1, ErrRank)
	}
	code, nodeLo, nodeHi, lo, hi := 0, 0, t.n, left, right+1
	for level := 0; level < t.height; level++ {
		z := t.Zeros[level]
		zNode, zLo, zHi, zEnd := z[nodeLo], z[lo], z[hi], z[nodeHi]
		nodeMid := nodeLo + (zEnd - zNode)
		zerosInRange := zHi - zLo
		bit := 0
		if k > zerosInRange {
			bit = 1
			k -= zerosInRange
			code |= 1 << (t.height - 1 - level)
		}
		lo = toChild(nodeLo, nodeMid, zNode, lo, zLo, bit)
		hi = toChild(nodeLo, nodeMid, zNode, hi, zHi, bit)
		if bit == 1 {
			nodeLo = nodeMid
		} else {
			nodeHi = nodeMid
		}
	}
	return t.Alphabet[code], nil
}

func main() {
	arr := []int64{3, 1, 4, 1, 5, 9, 2, 6}
	tree := NewWaveletTree(arr)
	fmt.Println("array:", arr)
	fmt.Printf("alphabet: %v  sigma = %d  levels = %d\n", tree.Alphabet, tree.Sigma(), tree.Height())
	for level, row := range tree.Bits {
		fmt.Printf("level %d bits: %v  zeros: %v\n", level, row, tree.Zeros[level])
	}
	third, _ := tree.KthSmallest(2, 6, 3)
	fmt.Printf("KthSmallest(2, 6, 3) = %d (a[2..6] sorted: [1 2 4 5 9])\n", third)
	rank, _ := tree.Rank(1, 4)
	count, _ := tree.CountRange(1, 6, 2, 5)
	empty, _ := tree.CountRange(0, 7, 5, 2)
	fmt.Printf("Rank(1, 4) = %d, CountRange(1, 6, 2, 5) = %d, CountRange(0, 7, 5, 2) = %d\n", rank, count, empty)
	if _, err := tree.KthSmallest(2, 6, 6); err != nil {
		fmt.Println("KthSmallest(2, 6, 6):", err)
	}
}
