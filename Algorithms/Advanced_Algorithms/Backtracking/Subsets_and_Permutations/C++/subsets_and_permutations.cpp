/**
 * Subsets and Permutations
 *
 * One search, choose, explore, undo, in five uses, and the next permutation in place:
 *
 * - subsets(items): all 2^n subsets, equal elements at different positions treated as different.
 * - uniqueSubsets(items): every different multiset once.
 * - combinations(items, k): the subsets of size k.
 * - permutations(items): all n! orders, equal elements at different positions treated as different.
 * - uniquePermutations(items): every different order once.
 * - nextPermutation(items): the next order in lexicographic order, in place.
 *
 * The results come in the same order as in the Python and Go versions: subsets depth first by
 * start index ([], [a], [a, b], ...), combinations and permutations lexicographic by position,
 * and the unique versions, which sort a copy first, lexicographic by value. The input is never
 * changed, except by nextPermutation.
 */
#include <algorithm>
#include <iostream>
#include <stdexcept>
#include <string>
#include <utility>
#include <vector>

using Path = std::vector<int>;
using Results = std::vector<Path>;

// Record the path, then extend it with every element from index start on.
void extendSubsets(const std::vector<int>& items, size_t start, Path& path, Results& results) {
    results.push_back(path);  // push_back copies, and path goes on changing
    for (size_t i = start; i < items.size(); ++i) {
        path.push_back(items[i]);                    // choose
        extendSubsets(items, i + 1, path, results);  // explore
        path.pop_back();                             // undo
    }
}

Results subsets(const std::vector<int>& items) {
    Results results;
    Path path;
    extendSubsets(items, 0, path, results);
    return results;
}

// extendSubsets on sorted items, taking each value once per node.
void extendUniqueSubsets(const std::vector<int>& items, size_t start, Path& path, Results& results) {
    results.push_back(path);
    for (size_t i = start; i < items.size(); ++i) {
        // An equal element was already tried at this node. The test is i > start, not i > 0: the
        // first element a node tries may equal the last one on the path.
        if (i > start && items[i] == items[i - 1]) continue;
        path.push_back(items[i]);
        extendUniqueSubsets(items, i + 1, path, results);
        path.pop_back();
    }
}

Results uniqueSubsets(std::vector<int> items) {
    std::sort(items.begin(), items.end());
    Results results;
    Path path;
    extendUniqueSubsets(items, 0, path, results);
    return results;
}

// Record the path if it has k elements, else extend it while enough elements are left.
void extendCombinations(const std::vector<int>& items, size_t k, size_t start, Path& path, Results& results) {
    if (path.size() == k) {
        results.push_back(path);
        return;
    }
    const size_t missing = k - path.size();
    // The cut: items.size() - i elements are left from i on. Written as a sum, because
    // items.size() - missing would wrap around when k > n.
    for (size_t i = start; i + missing <= items.size(); ++i) {
        path.push_back(items[i]);
        extendCombinations(items, k, i + 1, path, results);
        path.pop_back();
    }
}

// The subsets of size k; one empty result for k = 0, none for k > n.
// Throws std::invalid_argument for a negative k.
Results combinations(const std::vector<int>& items, int k) {
    if (k < 0) {
        throw std::invalid_argument("k = " + std::to_string(k) + ": a combination cannot have a negative size");
    }
    Results results;
    Path path;
    extendCombinations(items, static_cast<size_t>(k), 0, path, results);
    return results;
}

// Record a full path, else extend it with every unused element, by position.
void extendPermutations(const std::vector<int>& items, std::vector<bool>& used, Path& path, Results& results) {
    if (path.size() == items.size()) {
        results.push_back(path);
        return;
    }
    for (size_t i = 0; i < items.size(); ++i) {
        if (used[i]) continue;
        used[i] = true;  // choose
        path.push_back(items[i]);
        extendPermutations(items, used, path, results);  // explore
        path.pop_back();                                 // undo, both marks
        used[i] = false;
    }
}

Results permutations(const std::vector<int>& items) {
    Results results;
    Path path;
    std::vector<bool> used(items.size(), false);
    extendPermutations(items, used, path, results);
    return results;
}

// extendPermutations on sorted items, where equal elements enter the path left to right.
void extendUniquePermutations(const std::vector<int>& items, std::vector<bool>& used, Path& path, Results& results) {
    if (path.size() == items.size()) {
        results.push_back(path);
        return;
    }
    for (size_t i = 0; i < items.size(); ++i) {
        if (used[i]) continue;
        // The equal element just before this one is unused, so this node has already tried the value.
        if (i > 0 && items[i] == items[i - 1] && !used[i - 1]) continue;
        used[i] = true;
        path.push_back(items[i]);
        extendUniquePermutations(items, used, path, results);
        path.pop_back();
        used[i] = false;
    }
}

Results uniquePermutations(std::vector<int> items) {
    std::sort(items.begin(), items.end());
    Results results;
    Path path;
    std::vector<bool> used(items.size(), false);
    extendUniquePermutations(items, used, path, results);
    return results;
}

// Rearrange items into the next order in lexicographic order. Returns true if there was one;
// after the last order the vector is sorted again and the result is false, as with
// std::next_permutation.
bool nextPermutation(std::vector<int>& items) {
    if (items.size() < 2) return false;
    // tail is the first index of the longest non-increasing tail; the pivot is the element before it.
    size_t tail = items.size() - 1;
    while (tail > 0 && items[tail - 1] >= items[tail]) --tail;
    const auto tailBegin = items.begin() + static_cast<std::ptrdiff_t>(tail);
    if (tail == 0) {
        std::reverse(tailBegin, items.end());
        return false;
    }
    const size_t pivot = tail - 1;
    // The last tail element above the pivot, which is the smallest one above it.
    size_t partner = items.size() - 1;
    while (items[partner] <= items[pivot]) --partner;
    std::swap(items[pivot], items[partner]);
    std::reverse(tailBegin, items.end());
    return true;
}

#ifndef IS_TEST_BUILD
static std::string show(const Path& path) {
    std::string out = "[";
    for (size_t i = 0; i < path.size(); ++i) out += (i ? ", " : "") + std::to_string(path[i]);
    return out + "]";
}

static void print(const std::string& call, const Results& results) {
    std::cout << call << ":\n ";
    for (const Path& r : results) std::cout << ' ' << show(r);
    std::cout << '\n';
}

int main() {
    std::cout << "Subsets and Permutations Examples:\n\n";
    print("subsets([1, 2, 3])", subsets({1, 2, 3}));
    print("uniqueSubsets([2, 1, 2])", uniqueSubsets({2, 1, 2}));
    print("combinations([1, 2, 3, 4], 2)", combinations({1, 2, 3, 4}, 2));
    print("permutations([1, 2, 3])", permutations({1, 2, 3}));
    print("uniquePermutations([1, 2, 1])", uniquePermutations({1, 2, 1}));
    std::cout << '\n';
    for (std::vector<int> items : {std::vector<int>{1, 3, 5, 4, 2}, std::vector<int>{3, 2, 1}}) {
        std::cout << "nextPermutation(" << show(items) << "): ";
        const bool found = nextPermutation(items);
        std::cout << (found ? "true" : "false") << ", items = " << show(items) << '\n';
    }
    return 0;
}
#endif
