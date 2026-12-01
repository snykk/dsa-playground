// Wavelet Tree
//
// A static structure over an array that answers order and counting questions about any range
// a[left..right] in O(log sigma) time, where sigma is the number of distinct values: the k-th
// smallest value, how often a value occurs in a prefix or a range, and how many values fall in a
// value range [lo, hi].
//
// The alphabet (the same in Python, C++ and Go):
//
// - coordinate compression: alphabet = the sorted distinct values, and the code of a value is its
//   position there, 0..sigma-1. Only codes are stored;
// - height = ceil(log2(sigma)) levels (0 when sigma <= 1); level d reads bit height - 1 - d of
//   the codes, the top bit first.
//
// The levels, stored level by level so that a node is a contiguous run of its level:
//
// - level 0 holds the codes in array order, as one node;
// - a 0 bit sends a value to the left child (the smaller half of the node's codes), a 1 bit to
//   the right child;
// - the next level is a stable partition of each node: its values with bit 0, in their order,
//   then its values with bit 1, in their order. So level d is the array stably sorted by the top
//   d bits of the codes;
// - each level keeps its bits and zeros[i], the number of 0 bits among its first i positions
//   (n + 1 counts), so one step down reads a few counts: O(1) per level.
//
// Errors: an index outside 0..n-1, left > right and an end outside 0..n throw
// std::out_of_range; k outside 1..right-left+1 throws std::invalid_argument. A value range with
// lo > hi is empty and counts 0. The values are only compared, never added, and every count is
// at most n, so nothing can overflow: LLONG_MIN and LLONG_MAX are ordinary values.
#include <algorithm>
#include <cstddef>
#include <cstdint>
#include <iostream>
#include <stdexcept>
#include <string>
#include <vector>

namespace wavelet_detail {

// ceil(log2(sigma)): the bits a code needs; 0 when sigma <= 1.
inline int levelsFor(int sigma) {
    int levels = 0;
    while ((1LL << levels) < sigma) ++levels;
    return levels;
}

// The next level: each node's codes with bit `shift` 0, in their order, then those with 1. A node
// is a run of codes with equal bits above `shift`; the runs stay in their order.
inline std::vector<int> partition(const std::vector<int>& codes, int shift) {
    std::vector<int> out;
    out.reserve(codes.size());
    std::size_t start = 0;
    while (start < codes.size()) {
        const int node = codes[start] >> (shift + 1);
        std::size_t end = start;
        while (end < codes.size() && (codes[end] >> (shift + 1)) == node) ++end;
        for (std::size_t i = start; i < end; ++i) {
            if (((codes[i] >> shift) & 1) == 0) out.push_back(codes[i]);
        }
        for (std::size_t i = start; i < end; ++i) {
            if (((codes[i] >> shift) & 1) == 1) out.push_back(codes[i]);
        }
        start = end;
    }
    return out;
}

// Where a position of the node starting at nodeLo lands one level down, on the side `bit`.
// zerosNode and zerosPosition are the prefix counts at nodeLo and at position; nodeMid is where
// the right child starts.
inline int toChild(int nodeLo, int nodeMid, int zerosNode, int position, int zerosPosition, int bit) {
    const int zerosBefore = zerosPosition - zerosNode;
    return bit == 0 ? nodeLo + zerosBefore : nodeMid + (position - nodeLo - zerosBefore);
}

}  // namespace wavelet_detail

class WaveletTree {
public:
    // The levels of values. O(n log sigma): one stable partition of n codes per level.
    explicit WaveletTree(const std::vector<long long>& values)
        : n_(static_cast<int>(values.size())), alphabet_(values) {
        std::sort(alphabet_.begin(), alphabet_.end());
        alphabet_.erase(std::unique(alphabet_.begin(), alphabet_.end()), alphabet_.end());
        height_ = wavelet_detail::levelsFor(sigma());
        std::vector<int> current(values.size());
        for (std::size_t i = 0; i < values.size(); ++i) current[i] = codeOf(values[i]);
        for (int level = 0; level < height_; ++level) {
            const int shift = height_ - 1 - level;
            std::vector<unsigned char> row(values.size());
            std::vector<int> prefix(values.size() + 1, 0);
            for (std::size_t i = 0; i < current.size(); ++i) {
                row[i] = static_cast<unsigned char>((current[i] >> shift) & 1);
                prefix[i + 1] = prefix[i] + (row[i] == 0 ? 1 : 0);
            }
            bits_.push_back(std::move(row));
            zeros_.push_back(std::move(prefix));
            current = wavelet_detail::partition(current, shift);
        }
    }

    // values[index], read back from the bits. O(log sigma).
    long long access(int index) const {
        checkIndex(index);
        int code = 0, nodeLo = 0, nodeHi = n_, pos = index;
        for (int level = 0; level < height_; ++level) {
            const std::vector<int>& z = zeros_[level];
            const int bit = bits_[level][pos];
            const int zNode = z[nodeLo], zPos = z[pos], zEnd = z[nodeHi];
            const int nodeMid = nodeLo + (zEnd - zNode);
            pos = wavelet_detail::toChild(nodeLo, nodeMid, zNode, pos, zPos, bit);
            if (bit) {
                nodeLo = nodeMid;
                code |= 1 << (height_ - 1 - level);
            } else {
                nodeHi = nodeMid;
            }
        }
        return alphabet_[code];
    }

    // The whole array, read back from the bits. O(n log sigma).
    std::vector<long long> toVector() const {
        std::vector<long long> out;
        out.reserve(n_);
        for (int i = 0; i < n_; ++i) out.push_back(access(i));
        return out;
    }

    // How often value occurs in values[0..end-1]; 0 <= end <= n. O(log sigma).
    int rank(long long value, int end) const {
        if (end < 0 || end > n_) {
            throw std::out_of_range("end " + std::to_string(end) + " out of range 0.." + std::to_string(n_));
        }
        const int code = exactCode(value);
        return code < 0 ? 0 : countCode(0, end, code);
    }

    // How often value occurs in values[left..right], inclusive. O(log sigma).
    int countEqual(int left, int right, long long value) const {
        checkRange(left, right);
        const int code = exactCode(value);
        return code < 0 ? 0 : countCode(left, right + 1, code);
    }

    // How many of values[left..right] satisfy lo <= value <= hi. lo > hi counts 0. O(log sigma).
    int countRange(int left, int right, long long lo, long long hi) const {
        checkRange(left, right);
        const int codeLo = codeOf(lo);  // the first code >= lo
        const int codeHi = static_cast<int>(std::upper_bound(alphabet_.begin(), alphabet_.end(), hi) - alphabet_.begin());
        if (codeLo >= codeHi) return 0;  // no value of the alphabet lies in lo..hi, which covers lo > hi
        return countLess(left, right + 1, codeHi) - countLess(left, right + 1, codeLo);
    }

    // The k-th smallest (k = 1 is the minimum) of values[left..right], duplicates counted.
    long long kthSmallest(int left, int right, long long k) const {
        checkRange(left, right);
        if (k < 1 || k > right - left + 1) {
            throw std::invalid_argument("k = " + std::to_string(k) + ": a[" + std::to_string(left) + ".." +
                                        std::to_string(right) + "] has " + std::to_string(right - left + 1) + " values");
        }
        int code = 0, nodeLo = 0, nodeHi = n_, lo = left, hi = right + 1;
        long long rest = k;
        for (int level = 0; level < height_; ++level) {
            const std::vector<int>& z = zeros_[level];
            const int zNode = z[nodeLo], zLo = z[lo], zHi = z[hi], zEnd = z[nodeHi];
            const int nodeMid = nodeLo + (zEnd - zNode);
            const int zerosInRange = zHi - zLo;
            const int bit = rest <= zerosInRange ? 0 : 1;
            if (bit) {
                rest -= zerosInRange;
                code |= 1 << (height_ - 1 - level);
            }
            lo = wavelet_detail::toChild(nodeLo, nodeMid, zNode, lo, zLo, bit);
            hi = wavelet_detail::toChild(nodeLo, nodeMid, zNode, hi, zHi, bit);
            if (bit) nodeLo = nodeMid;
            else nodeHi = nodeMid;
        }
        return alphabet_[code];
    }

    int length() const { return n_; }
    int sigma() const { return static_cast<int>(alphabet_.size()); }
    // The number of levels, ceil(log2(sigma)).
    int height() const { return height_; }
    const std::vector<long long>& alphabet() const { return alphabet_; }
    const std::vector<std::vector<unsigned char>>& bits() const { return bits_; }
    const std::vector<std::vector<int>>& zeros() const { return zeros_; }

private:
    int n_;
    int height_ = 0;
    std::vector<long long> alphabet_;
    std::vector<std::vector<unsigned char>> bits_;
    std::vector<std::vector<int>> zeros_;

    // The first code whose value is >= value (sigma when there is none).
    int codeOf(long long value) const {
        return static_cast<int>(std::lower_bound(alphabet_.begin(), alphabet_.end(), value) - alphabet_.begin());
    }

    // The code of value, or -1 when value is not in the array.
    int exactCode(long long value) const {
        const int code = codeOf(value);
        return code < sigma() && alphabet_[code] == value ? code : -1;
    }

    // How often code occurs among positions lo..hi-1 of level 0: follow its bits down.
    int countCode(int lo, int hi, int code) const {
        int nodeLo = 0, nodeHi = n_;
        for (int level = 0; level < height_; ++level) {
            const std::vector<int>& z = zeros_[level];
            const int bit = (code >> (height_ - 1 - level)) & 1;
            const int zNode = z[nodeLo], zLo = z[lo], zHi = z[hi], zEnd = z[nodeHi];
            const int nodeMid = nodeLo + (zEnd - zNode);
            lo = wavelet_detail::toChild(nodeLo, nodeMid, zNode, lo, zLo, bit);
            hi = wavelet_detail::toChild(nodeLo, nodeMid, zNode, hi, zHi, bit);
            if (bit) nodeLo = nodeMid;
            else nodeHi = nodeMid;
        }
        return hi - lo;
    }

    // How many codes below `code` lie among positions lo..hi-1: where its bit is 1, the values
    // that go left are smaller. No walk for code 0 or code 2^height.
    int countLess(int lo, int hi, int code) const {
        if (code <= 0) return 0;
        if (code >= (1LL << height_)) return hi - lo;
        int count = 0, nodeLo = 0, nodeHi = n_;
        for (int level = 0; level < height_; ++level) {
            const std::vector<int>& z = zeros_[level];
            const int bit = (code >> (height_ - 1 - level)) & 1;
            const int zNode = z[nodeLo], zLo = z[lo], zHi = z[hi], zEnd = z[nodeHi];
            const int nodeMid = nodeLo + (zEnd - zNode);
            if (bit) count += zHi - zLo;
            lo = wavelet_detail::toChild(nodeLo, nodeMid, zNode, lo, zLo, bit);
            hi = wavelet_detail::toChild(nodeLo, nodeMid, zNode, hi, zHi, bit);
            if (bit) nodeLo = nodeMid;
            else nodeHi = nodeMid;
        }
        return count;
    }

    void checkIndex(int index) const {
        if (index < 0 || index >= n_) {
            throw std::out_of_range("index " + std::to_string(index) + " out of range for size " + std::to_string(n_));
        }
    }

    void checkRange(int left, int right) const {
        checkIndex(left);
        checkIndex(right);
        if (left > right) {
            throw std::out_of_range("left " + std::to_string(left) + " is greater than right " + std::to_string(right));
        }
    }
};

#ifndef IS_TEST_BUILD
int main() {
    const std::vector<long long> arr = {3, 1, 4, 1, 5, 9, 2, 6};
    const WaveletTree tree(arr);
    std::cout << "alphabet:";
    for (long long v : tree.alphabet()) std::cout << ' ' << v;
    std::cout << "  sigma = " << tree.sigma() << "  levels = " << tree.height() << '\n';
    for (int level = 0; level < tree.height(); ++level) {
        std::cout << "level " << level << " bits: ";
        for (unsigned char b : tree.bits()[level]) std::cout << static_cast<int>(b);
        std::cout << '\n';
    }
    std::cout << "kthSmallest(2, 6, 3) = " << tree.kthSmallest(2, 6, 3) << " (a[2..6] sorted: 1 2 4 5 9)\n";
    std::cout << "rank(1, 4) = " << tree.rank(1, 4) << ", countEqual(0, 7, 1) = " << tree.countEqual(0, 7, 1) << '\n';
    std::cout << "countRange(1, 6, 2, 5) = " << tree.countRange(1, 6, 2, 5) << ", countRange(0, 7, 5, 2) = " << tree.countRange(0, 7, 5, 2)
              << '\n';
    try {
        tree.kthSmallest(2, 6, 6);
    } catch (const std::invalid_argument& e) {
        std::cout << "kthSmallest(2, 6, 6): " << e.what() << '\n';
    }
    return 0;
}
#endif
