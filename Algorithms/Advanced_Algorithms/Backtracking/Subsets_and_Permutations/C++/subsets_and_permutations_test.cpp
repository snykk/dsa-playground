// Tests for subsets, combinations, permutations and the next permutation.
#undef NDEBUG
#include <cassert>
#include <climits>
#include <cmath>
#include <functional>
#include <iostream>
#include <map>
#include <numeric>
#include <set>

#include "subsets_and_permutations.cpp"

using P = Path;
using R = Results;

struct SetCase {
    P items;
    R want;
};
struct SizeCase {
    P items;
    int k;
    R want;
};
struct NextCase {
    P items;
    P want;
    bool found;
};

// The same inputs and results are in the Python and Go tests.
// --- pinned cases, computed by the Python code ---
const std::vector<SetCase> PINNED_SUBSETS = {
    {P{}, R{P{}}},
    {P{7}, R{P{}, P{7}}},
    {P{1, 2, 3}, R{P{}, P{1}, P{1, 2}, P{1, 2, 3}, P{1, 3}, P{2}, P{2, 3}, P{3}}},
    {P{3, 1, 2}, R{P{}, P{3}, P{3, 1}, P{3, 1, 2}, P{3, 2}, P{1}, P{1, 2}, P{2}}},
    {P{2, 2, 1}, R{P{}, P{2}, P{2, 2}, P{2, 2, 1}, P{2, 1}, P{2}, P{2, 1}, P{1}}},
    {P{4, -1, 0, 9}, R{P{}, P{4}, P{4, -1}, P{4, -1, 0}, P{4, -1, 0, 9}, P{4, -1, 9}, P{4, 0}, P{4, 0, 9},
        P{4, 9}, P{-1}, P{-1, 0}, P{-1, 0, 9}, P{-1, 9}, P{0}, P{0, 9}, P{9}}},
};

const std::vector<SetCase> PINNED_UNIQUE_SUBSETS = {
    {P{}, R{P{}}},
    {P{5}, R{P{}, P{5}}},
    {P{1, 2, 2}, R{P{}, P{1}, P{1, 2}, P{1, 2, 2}, P{2}, P{2, 2}}},
    {P{2, 1, 2}, R{P{}, P{1}, P{1, 2}, P{1, 2, 2}, P{2}, P{2, 2}}},
    {P{0, 0, 0}, R{P{}, P{0}, P{0, 0}, P{0, 0, 0}}},
    {P{3, -1, 3, -1}, R{P{}, P{-1}, P{-1, -1}, P{-1, -1, 3}, P{-1, -1, 3, 3}, P{-1, 3}, P{-1, 3, 3}, P{3},
        P{3, 3}}},
    {P{2147483647, -2147483648, 2147483647}, R{P{}, P{-2147483648}, P{-2147483648, 2147483647},
        P{-2147483648, 2147483647, 2147483647}, P{2147483647}, P{2147483647, 2147483647}}},
};

const std::vector<SetCase> PINNED_PERMUTATIONS = {
    {P{}, R{P{}}},
    {P{7}, R{P{7}}},
    {P{1, 2}, R{P{1, 2}, P{2, 1}}},
    {P{1, 2, 3}, R{P{1, 2, 3}, P{1, 3, 2}, P{2, 1, 3}, P{2, 3, 1}, P{3, 1, 2}, P{3, 2, 1}}},
    {P{3, 1, 2}, R{P{3, 1, 2}, P{3, 2, 1}, P{1, 3, 2}, P{1, 2, 3}, P{2, 3, 1}, P{2, 1, 3}}},
    {P{1, 1, 2}, R{P{1, 1, 2}, P{1, 2, 1}, P{1, 1, 2}, P{1, 2, 1}, P{2, 1, 1}, P{2, 1, 1}}},
};

const std::vector<SetCase> PINNED_UNIQUE_PERMUTATIONS = {
    {P{}, R{P{}}},
    {P{5}, R{P{5}}},
    {P{1, 1, 2}, R{P{1, 1, 2}, P{1, 2, 1}, P{2, 1, 1}}},
    {P{2, 1, 1}, R{P{1, 1, 2}, P{1, 2, 1}, P{2, 1, 1}}},
    {P{0, 0, 0}, R{P{0, 0, 0}}},
    {P{1, 2, 1, 2}, R{P{1, 1, 2, 2}, P{1, 2, 1, 2}, P{1, 2, 2, 1}, P{2, 1, 1, 2}, P{2, 1, 2, 1},
        P{2, 2, 1, 1}}},
    {P{2147483647, -2147483648, 2147483647}, R{P{-2147483648, 2147483647, 2147483647},
        P{2147483647, -2147483648, 2147483647}, P{2147483647, 2147483647, -2147483648}}},
    {P{3, 1, 2, 1}, R{P{1, 1, 2, 3}, P{1, 1, 3, 2}, P{1, 2, 1, 3}, P{1, 2, 3, 1}, P{1, 3, 1, 2},
        P{1, 3, 2, 1}, P{2, 1, 1, 3}, P{2, 1, 3, 1}, P{2, 3, 1, 1}, P{3, 1, 1, 2}, P{3, 1, 2, 1},
        P{3, 2, 1, 1}}},
};

const std::vector<SizeCase> PINNED_COMBINATIONS = {
    {P{}, 0, R{P{}}},
    {P{}, 1, R{}},
    {P{4, 5, 6}, 0, R{P{}}},
    {P{4, 5, 6}, 3, R{P{4, 5, 6}}},
    {P{4, 5, 6}, 4, R{}},
    {P{1, 2, 3, 4}, 2, R{P{1, 2}, P{1, 3}, P{1, 4}, P{2, 3}, P{2, 4}, P{3, 4}}},
    {P{9, 9, 1}, 2, R{P{9, 9}, P{9, 1}, P{9, 1}}},
    {P{1, 2, 3, 4, 5}, 3, R{P{1, 2, 3}, P{1, 2, 4}, P{1, 2, 5}, P{1, 3, 4}, P{1, 3, 5}, P{1, 4, 5},
        P{2, 3, 4}, P{2, 3, 5}, P{2, 4, 5}, P{3, 4, 5}}},
    {P{5, 4, 3, 2, 1, 0}, 5, R{P{5, 4, 3, 2, 1}, P{5, 4, 3, 2, 0}, P{5, 4, 3, 1, 0}, P{5, 4, 2, 1, 0},
        P{5, 3, 2, 1, 0}, P{4, 3, 2, 1, 0}}},
};

const std::vector<NextCase> PINNED_NEXT_PERMUTATION = {
    {P{}, P{}, false},
    {P{1}, P{1}, false},
    {P{1, 2}, P{2, 1}, true},
    {P{2, 1}, P{1, 2}, false},
    {P{1, 2, 3}, P{1, 3, 2}, true},
    {P{1, 3, 2}, P{2, 1, 3}, true},
    {P{3, 2, 1}, P{1, 2, 3}, false},
    {P{1, 1, 5}, P{1, 5, 1}, true},
    {P{1, 5, 1}, P{5, 1, 1}, true},
    {P{1, 3, 5, 4, 2}, P{1, 4, 2, 3, 5}, true},
    {P{2, 2, 2}, P{2, 2, 2}, false},
    {P{-2147483648, 2147483647, 0}, P{0, -2147483648, 2147483647}, true},
    {P{2147483647, 0, -2147483648}, P{-2147483648, 0, 2147483647}, false},
    {P{4, -3, 0, 2, 6, -2}, P{4, -3, 0, 6, -2, 2}, true},
    {P{4, 4, 0, 4, 6, 4, 0}, P{4, 4, 0, 6, 0, 4, 4}, true},
    {P{-1, -2, 1, 5, -3, 4}, P{-1, -2, 1, 5, 4, -3}, true},
    {P{3, 5, -1, -3, -3, 6}, P{3, 5, -1, -3, 6, -3}, true},
    {P{0, -2, 4, 4, -1, -1, 3}, P{0, -2, 4, 4, -1, 3, -1}, true},
};
// --- end of the pinned cases ---

// Every vector of up to 5 elements over {0, 1, 2}, and of 6 elements over {0, 1}.
static void forSmallInputs(const std::function<void(const P&)>& check) {
    const auto all = [&check](int base, size_t n) {
        P items(n, 0);
        while (true) {
            check(items);
            size_t i = n;
            while (i > 0 && items[i - 1] == base - 1) items[--i] = 0;
            if (i == 0) return;
            ++items[i - 1];
        }
    };
    for (size_t n = 0; n <= 5; ++n) all(3, n);
    all(2, 6);
}

// The subsets in the order the README states, from bitmasks: sorted index lists, a prefix first.
static R byStartIndex(const P& items, int size = -1) {
    R picks;
    for (unsigned mask = 0; mask < (1u << items.size()); ++mask) {
        P pick;
        for (size_t i = 0; i < items.size(); ++i) {
            if (mask >> i & 1u) pick.push_back(static_cast<int>(i));
        }
        if (size < 0 || pick.size() == static_cast<size_t>(size)) picks.push_back(pick);
    }
    std::sort(picks.begin(), picks.end());
    for (P& pick : picks) {
        for (int& i : pick) i = items[static_cast<size_t>(i)];
    }
    return picks;
}

// Every order of the positions, from std::next_permutation.
static R byPosition(const P& items) {
    P index(items.size());
    std::iota(index.begin(), index.end(), 0);
    R orders;
    do {
        P order;
        for (int i : index) order.push_back(items[static_cast<size_t>(i)]);
        orders.push_back(order);
    } while (std::next_permutation(index.begin(), index.end()));
    return orders;
}

static R withoutRepeats(const R& results) {
    const std::set<P> different(results.begin(), results.end());
    return R(different.begin(), different.end());
}

static void testPinnedCases() {
    for (const SetCase& c : PINNED_SUBSETS) assert(subsets(c.items) == c.want);
    for (const SetCase& c : PINNED_UNIQUE_SUBSETS) assert(uniqueSubsets(c.items) == c.want);
    for (const SetCase& c : PINNED_PERMUTATIONS) assert(permutations(c.items) == c.want);
    for (const SetCase& c : PINNED_UNIQUE_PERMUTATIONS) assert(uniquePermutations(c.items) == c.want);
    for (const SizeCase& c : PINNED_COMBINATIONS) assert(combinations(c.items, c.k) == c.want);
    for (const NextCase& c : PINNED_NEXT_PERMUTATION) {
        P items = c.items;
        assert(nextPermutation(items) == c.found);
        assert(items == c.want);
    }
}

static void testEverySmallInput() {
    forSmallInputs([](const P& items) {
        P sorted = items;
        std::sort(sorted.begin(), sorted.end());
        const int n = static_cast<int>(items.size());

        assert(subsets(items) == byStartIndex(items));
        assert(subsets(items).size() == size_t{1} << n);
        // std::set sorts: the unique versions are in lexicographic order, with no result twice.
        assert(uniqueSubsets(items) == withoutRepeats(byStartIndex(sorted)));
        for (int k = 0; k <= n + 2; ++k) assert(combinations(items, k) == byStartIndex(items, k));
        assert(permutations(items) == byPosition(items));
        assert(uniquePermutations(items) == withoutRepeats(byPosition(sorted)));
    });
}

static void testEmptyAndOneElement() {
    const R onlyEmpty{P{}};
    assert(subsets({}) == onlyEmpty);
    assert(uniqueSubsets({}) == onlyEmpty);
    assert(combinations({}, 0) == onlyEmpty);
    assert(permutations({}) == onlyEmpty);
    assert(uniquePermutations({}) == onlyEmpty);
    assert(subsets({7}) == (R{P{}, P{7}}));
    assert(combinations({7}, 1) == R{P{7}});
    assert(permutations({7}) == R{P{7}});
}

static void testCombinationSizes() {
    const P items{4, 5, 6};
    assert(combinations(items, 0) == R{P{}});
    assert(combinations(items, 3) == R{items});
    assert(combinations(items, 4).empty());
    assert(combinations(items, INT_MAX).empty());
    for (int k : {-1, INT_MIN}) {
        bool thrown = false;
        try {
            combinations(items, k);
        } catch (const std::invalid_argument& e) {
            thrown = std::string(e.what()).find("k = " + std::to_string(k)) != std::string::npos;
        }
        assert(thrown);
    }
}

static void testInputIsNotChanged() {
    const P items{3, 1, 2, 1};
    P copy = items;
    subsets(copy);
    uniqueSubsets(copy);
    combinations(copy, 2);
    permutations(copy);
    uniquePermutations(copy);
    assert(copy == items);
}

// Inputs that finish at once only with the cut and the skip rules: without them the searches
// below would visit about 2^40, 2^40 and 40! nodes.
static void testPrunedTreesStaySmall() {
    P different(40);
    std::iota(different.begin(), different.end(), 0);
    assert(combinations(different, 39).size() == 40);
    assert(combinations(different, 40) == R{different});
    const P equal(40, 1);
    assert(uniqueSubsets(equal).size() == 41);
    assert(uniquePermutations(equal) == R{equal});
}

static void testNextPermutationAgainstTheStandardLibrary() {
    forSmallInputs([](const P& items) {
        P got = items, want = items;
        const bool found = nextPermutation(got);
        assert(found == std::next_permutation(want.begin(), want.end()));
        assert(got == want);
    });
    P got{INT_MIN, 0, INT_MAX, INT_MIN, INT_MAX};  // compared, never subtracted
    P want = got;
    for (int i = 0; i < 100; ++i) {
        assert(nextPermutation(got) == std::next_permutation(want.begin(), want.end()));
        assert(got == want);
    }
}

static void testNextPermutationWalksThroughTheUniquePermutations() {
    forSmallInputs([](const P& items) {
        const R order = uniquePermutations(items);
        P current = order.front();  // the sorted input
        for (size_t i = 1; i < order.size(); ++i) {
            assert(nextPermutation(current));
            assert(current == order[i]);
        }
        assert(!nextPermutation(current));
        assert(current == order.front());
    });
}

int main() {
    testPinnedCases();
    testEverySmallInput();
    testEmptyAndOneElement();
    testCombinationSizes();
    testInputIsNotChanged();
    testPrunedTreesStaySmall();
    testNextPermutationAgainstTheStandardLibrary();
    testNextPermutationWalksThroughTheUniquePermutations();
    std::cout << "All Subsets and Permutations tests passed!" << std::endl;
    return 0;
}
