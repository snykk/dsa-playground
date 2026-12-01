// Persistent Segment Tree
//
// A segment tree that keeps every version. An update never changes a node: it copies the nodes
// on the path from the root to the changed leaf, one per level, and links each copy to the child
// of the old node that is off the path. The new root describes the new array, the old root still
// describes the old one, and the two versions share every node the update did not copy.
//
// Node layout (the same in Python, C++ and Go, so the node numbers can be compared):
//
// - three parallel vectors: left[i] and right[i] are the children of node i, and total[i] is the
//   sum of the positions under it;
// - node 0 is the shared empty node: left[0] = right[0] = 0 and total[0] = 0. Its children are
//   itself, so it stands for a block of zeros of any length, and a block that holds only zeros
//   never gets a node of its own;
// - roots[v] is the root node of version v. Version 0 is the array the tree was built from, and
//   each update appends one version.
//
// The tree covers the positions 0..size-1, where size is the smallest power of two >= n (1 for
// an empty array), so every update creates exactly height + 1 nodes, height = log2(size). Nodes
// are numbered in the order they are made: children before their parent.
//
// RangeKthSmallest is the classic use: one version per prefix over the compressed values, and
// the k-th smallest of a[l..r] by walking versions r + 1 and l at once.
//
// Errors: a version outside 0..versions-1, an index outside 0..n-1 and left > right throw
// std::out_of_range; k outside 1..r-l+1 throws std::invalid_argument. Values and sums are long
// long: a node total or a query sum above LLONG_MAX or below LLONG_MIN throws
// std::overflow_error (Python returns the exact number), and an update that throws leaves the
// tree as it was.
#include <algorithm>
#include <climits>
#include <cstddef>
#include <initializer_list>
#include <iostream>
#include <stdexcept>
#include <string>
#include <vector>

class PersistentSegmentTree {
public:
    // Version 0 holds values. O(n): one node per block that holds a nonzero value.
    explicit PersistentSegmentTree(const std::vector<long long>& values)
        : n_(static_cast<int>(values.size())), size_(1), height_(0), left_{0}, right_{0}, total_{0} {
        while (size_ < n_) {
            size_ *= 2;
            ++height_;
        }
        roots_.push_back(build(values, 0, size_ - 1));
    }

    // A new version: version with values[index] = value. Returns its number. O(log n).
    // It creates exactly height + 1 nodes, even when value is the old value or 0.
    int update(int version, int index, long long value) {
        checkVersion(version);
        checkIndex(index);
        const std::size_t mark = total_.size();
        try {
            roots_.push_back(copyPath(roots_[version], 0, size_ - 1, index, value));
        } catch (const std::overflow_error&) {
            // Drop the nodes this update made, so the tree is as it was.
            left_.resize(mark);
            right_.resize(mark);
            total_.resize(mark);
            throw;
        }
        return static_cast<int>(roots_.size()) - 1;
    }

    // A new version: version with values[index] += delta. Returns its number. O(log n).
    int add(int version, int index, long long delta) {
        return update(version, index, checkedAdd(get(version, index), delta));
    }

    // The sum of positions left..right (inclusive) of version. O(log n).
    long long query(int version, int left, int right) const {
        checkVersion(version);
        checkIndex(left);
        checkIndex(right);
        if (left > right) {
            throw std::out_of_range("left " + std::to_string(left) + " is greater than right " + std::to_string(right));
        }
        return rangeSum(roots_[version], 0, size_ - 1, left, right);
    }

    // values[index] of version: one walk from the root to the leaf. O(log n).
    long long get(int version, int index) const {
        checkVersion(version);
        checkIndex(index);
        int node = roots_[version];
        int lo = 0, hi = size_ - 1;
        while (lo < hi) {
            const int mid = lo + (hi - lo) / 2;
            if (index <= mid) {
                node = left_[node];
                hi = mid;
            } else {
                node = right_[node];
                lo = mid + 1;
            }
        }
        return total_[node];
    }

    // The whole array of version. O(n).
    std::vector<long long> toVector(int version) const {
        checkVersion(version);
        std::vector<long long> out;
        out.reserve(n_);
        collect(roots_[version], 0, size_ - 1, out);
        return out;
    }

    int length() const { return n_; }
    int size() const { return size_; }
    int height() const { return height_; }
    int versionCount() const { return static_cast<int>(roots_.size()); }
    // Node 0 included: 1 + (build nodes) + (height + 1) per update.
    int nodeCount() const { return static_cast<int>(total_.size()); }
    const std::vector<int>& left() const { return left_; }
    const std::vector<int>& right() const { return right_; }
    const std::vector<long long>& total() const { return total_; }
    const std::vector<int>& roots() const { return roots_; }

    // a + b, or std::overflow_error when it does not fit in a long long.
    static long long checkedAdd(long long a, long long b) {
        long long sum = 0;
        if (__builtin_add_overflow(a, b, &sum)) {
            throw std::overflow_error(std::to_string(a) + " + " + std::to_string(b) + " does not fit in long long");
        }
        return sum;
    }

private:
    int n_, size_, height_;
    std::vector<int> left_, right_;
    std::vector<long long> total_;
    std::vector<int> roots_;

    // Append one node and return its number. Every node is made here.
    int newNode(int left, int right, long long total) {
        left_.push_back(left);
        right_.push_back(right);
        total_.push_back(total);
        return static_cast<int>(total_.size()) - 1;
    }

    // The node for positions lo..hi of values, children first; 0 when they are all zero.
    int build(const std::vector<long long>& values, int lo, int hi) {
        if (lo >= n_) return 0;  // padding: zeros, which node 0 already stands for
        if (lo == hi) return values[lo] != 0 ? newNode(0, 0, values[lo]) : 0;
        const int mid = lo + (hi - lo) / 2;
        const int left = build(values, lo, mid);
        const int right = build(values, mid + 1, hi);
        if (left == 0 && right == 0) return 0;
        return newNode(left, right, checkedAdd(total_[left], total_[right]));
    }

    // Path copying: a copy of node in which position index holds value; one new node per level.
    int copyPath(int node, int lo, int hi, int index, long long value) {
        if (lo == hi) return newNode(0, 0, value);
        const int mid = lo + (hi - lo) / 2;
        if (index <= mid) {
            const int child = copyPath(left_[node], lo, mid, index, value);
            const int kept = right_[node];
            return newNode(child, kept, checkedAdd(total_[child], total_[kept]));
        }
        const int child = copyPath(right_[node], mid + 1, hi, index, value);
        const int kept = left_[node];
        return newNode(kept, child, checkedAdd(total_[kept], total_[child]));
    }

    // The sum of positions left..right under node, which covers lo..hi.
    long long rangeSum(int node, int lo, int hi, int left, int right) const {
        if (node == 0 || right < lo || hi < left) return 0;  // all zeros, or outside the range
        if (left <= lo && hi <= right) return total_[node];
        const int mid = lo + (hi - lo) / 2;
        return checkedAdd(rangeSum(left_[node], lo, mid, left, right), rangeSum(right_[node], mid + 1, hi, left, right));
    }

    // Append the values of positions lo..hi (only those below n) under node to out.
    void collect(int node, int lo, int hi, std::vector<long long>& out) const {
        if (lo >= n_) return;
        if (lo == hi) {
            out.push_back(total_[node]);
            return;
        }
        const int mid = lo + (hi - lo) / 2;
        collect(left_[node], lo, mid, out);
        collect(right_[node], mid + 1, hi, out);
    }

    void checkVersion(int version) const {
        if (version < 0 || version >= versionCount()) {
            throw std::out_of_range("version " + std::to_string(version) + " does not exist (versions 0.." +
                                    std::to_string(versionCount() - 1) + ")");
        }
    }

    void checkIndex(int index) const {
        if (index < 0 || index >= n_) {
            throw std::out_of_range("index " + std::to_string(index) + " out of range for size " + std::to_string(n_));
        }
    }
};

namespace persistent_detail {

// Walk two versions at once: the position where the k-th unit of newer minus older lies. At
// each level the left child of newer minus the left child of older counts the units in the left
// half; if k fits there go left, otherwise skip them and go right.
inline int kthRank(const PersistentSegmentTree& tree, int newer, int older, long long k) {
    const std::vector<int>& left = tree.left();
    const std::vector<int>& right = tree.right();
    const std::vector<long long>& total = tree.total();
    int lo = 0, hi = tree.size() - 1;
    while (lo < hi) {
        const int mid = lo + (hi - lo) / 2;
        const long long count = total[left[newer]] - total[left[older]];
        if (k <= count) {
            newer = left[newer];
            older = left[older];
            hi = mid;
        } else {
            k -= count;
            newer = right[newer];
            older = right[older];
            lo = mid + 1;
        }
    }
    return lo;
}

}  // namespace persistent_detail

// The k-th smallest value of any a[left..right], online, in O(log n) per query: version i of a
// persistent tree over the ranks of the sorted distinct values counts a[0..i-1].
class RangeKthSmallest {
public:
    explicit RangeKthSmallest(const std::vector<long long>& arr)
        : n_(static_cast<int>(arr.size())), values_(distinctSorted(arr)), tree_(std::vector<long long>(values_.size(), 0)) {
        for (int i = 0; i < n_; ++i) {
            const auto rank = std::lower_bound(values_.begin(), values_.end(), arr[i]) - values_.begin();
            tree_.add(i, static_cast<int>(rank), 1);  // version i + 1
        }
    }

    // The k-th smallest (k = 1 is the minimum) of a[left..right], duplicates counted.
    long long kthSmallest(int left, int right, long long k) const {
        for (int index : {left, right}) {
            if (index < 0 || index >= n_) {
                throw std::out_of_range("index " + std::to_string(index) + " out of range for size " + std::to_string(n_));
            }
        }
        if (left > right) {
            throw std::out_of_range("left " + std::to_string(left) + " is greater than right " + std::to_string(right));
        }
        if (k < 1 || k > right - left + 1) {
            throw std::invalid_argument("k = " + std::to_string(k) + ": a[" + std::to_string(left) + ".." + std::to_string(right) +
                                        "] has " + std::to_string(right - left + 1) + " values");
        }
        const int rank = persistent_detail::kthRank(tree_, tree_.roots()[right + 1], tree_.roots()[left], k);
        return values_[rank];
    }

    int length() const { return n_; }
    // The sorted distinct values: rank r stands for values()[r].
    const std::vector<long long>& values() const { return values_; }
    const PersistentSegmentTree& tree() const { return tree_; }

private:
    int n_;
    std::vector<long long> values_;
    PersistentSegmentTree tree_;

    static std::vector<long long> distinctSorted(std::vector<long long> arr) {
        std::sort(arr.begin(), arr.end());
        arr.erase(std::unique(arr.begin(), arr.end()), arr.end());
        return arr;
    }
};

#ifndef IS_TEST_BUILD
namespace {

void print(const char* name, const std::vector<long long>& values) {
    std::cout << name;
    for (long long v : values) std::cout << ' ' << v;
    std::cout << '\n';
}

}  // namespace

int main() {
    PersistentSegmentTree tree({1, 3, 5, 7});
    const int v1 = tree.update(0, 2, 10);
    const int v2 = tree.update(0, 0, 4);
    print("version 0:", tree.toVector(0));
    print("version 1 = update(0, 2, 10):", tree.toVector(v1));
    print("version 2 = update(0, 0, 4):", tree.toVector(v2));
    std::cout << "sum of 0..3 in versions 0, 1, 2: " << tree.query(0, 0, 3) << ' ' << tree.query(1, 0, 3) << ' '
              << tree.query(2, 0, 3) << '\n';
    std::cout << "nodes: " << tree.nodeCount() << " = 1 + 7 + 2 * (height + 1) with height " << tree.height() << '\n';

    const std::vector<long long> arr = {3, 1, 4, 1, 5, 9, 2, 6};
    const RangeKthSmallest kth(arr);
    print("compressed values:", kth.values());
    std::cout << "kthSmallest(2, 6, 3) = " << kth.kthSmallest(2, 6, 3) << " (a[2..6] sorted: 1 2 4 5 9)\n";
    std::cout << "nodes: " << kth.tree().nodeCount() << " = 1 + 8 * (height + 1) with height " << kth.tree().height() << '\n';
    return 0;
}
#endif
