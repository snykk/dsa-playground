"""
Subsets and Permutations

One search, choose, explore, undo, in five uses, and the next permutation in place:

- subsets(items): all 2^n subsets, equal elements at different positions treated as different.
- unique_subsets(items): every different multiset once.
- combinations(items, k): the subsets of size k.
- permutations(items): all n! orders, equal elements at different positions treated as different.
- unique_permutations(items): every different order once.
- next_permutation(items): rearrange a list into the next order in sorted order, in place.

The search walks a tree of choices. A node is the path, the list of elements chosen so far; a
child is the path with one element more. Subsets branch on where to start next, so a path only
ever takes elements to the right of its last one; permutations branch on which elements are
still unused. Nothing is ever rejected for breaking a rule: every node (subsets) or every leaf
of full length (combinations, permutations) is an answer.

The order of the results is part of the contract, and the C++ and Go versions give the same:

- subsets: depth first by start index, [], [a], [a, b], [a, b, c], [a, c], [b], ...
- combinations and permutations: lexicographic by position, the order of itertools.
- unique_subsets and unique_permutations sort a copy first, so they are lexicographic by value.

The input is never changed, except by next_permutation, and every result is a copy of the path.
"""

from typing import List, Sequence


def _extend_subsets(items: Sequence[int], start: int, path: List[int], results: List[List[int]]) -> None:
    """Record the path, then extend it with every element from index start on. Called once per node."""
    results.append(path[:])  # a copy: the path goes on changing
    for i in range(start, len(items)):
        path.append(items[i])  # choose
        _extend_subsets(items, i + 1, path, results)  # explore
        path.pop()  # undo


def subsets(items: Sequence[int]) -> List[List[int]]:
    """All 2^n subsets of items, depth first by start index: [], [a], [a, b], ..."""
    results: List[List[int]] = []
    _extend_subsets(items, 0, [], results)
    return results


def _extend_unique_subsets(items: Sequence[int], start: int, path: List[int], results: List[List[int]]) -> None:
    """_extend_subsets on sorted items, taking each value once per node."""
    results.append(path[:])
    for i in range(start, len(items)):
        # An equal element was already tried at this node, and its branch holds every subset this
        # one would give. The test is i > start, not i > 0: the first element a node tries may
        # equal the last one on the path, which is how [1, 1] comes out of [1, 1, 2].
        if i > start and items[i] == items[i - 1]:
            continue
        path.append(items[i])
        _extend_unique_subsets(items, i + 1, path, results)
        path.pop()


def unique_subsets(items: Sequence[int]) -> List[List[int]]:
    """Every different multiset that can be taken from items, once, in lexicographic order."""
    results: List[List[int]] = []
    _extend_unique_subsets(sorted(items), 0, [], results)
    return results


def _extend_combinations(items: Sequence[int], k: int, start: int, path: List[int], results: List[List[int]]) -> None:
    """Record the path if it has k elements, else extend it while enough elements are left."""
    if len(path) == k:
        results.append(path[:])
        return
    missing = k - len(path)
    # The cut: a start past len(items) - missing leaves fewer than `missing` elements.
    for i in range(start, len(items) - missing + 1):
        path.append(items[i])
        _extend_combinations(items, k, i + 1, path, results)
        path.pop()


def combinations(items: Sequence[int], k: int) -> List[List[int]]:
    """
    The subsets of size k, lexicographic by position.

    Args:
        items: the elements; equal elements at different positions count as different
        k: the size; 0 gives [[]], len(items) gives one result, more gives []

    Raises:
        ValueError: if k is negative
    """
    if k < 0:
        raise ValueError(f"k = {k}: a combination cannot have a negative size")
    results: List[List[int]] = []
    _extend_combinations(items, k, 0, [], results)
    return results


def _extend_permutations(items: Sequence[int], used: List[bool], path: List[int], results: List[List[int]]) -> None:
    """Record a full path, else extend it with every unused element, by position."""
    if len(path) == len(items):
        results.append(path[:])
        return
    for i in range(len(items)):
        if used[i]:
            continue
        used[i] = True  # choose
        path.append(items[i])
        _extend_permutations(items, used, path, results)  # explore
        path.pop()  # undo, both marks
        used[i] = False


def permutations(items: Sequence[int]) -> List[List[int]]:
    """All n! orders of items, lexicographic by position."""
    results: List[List[int]] = []
    _extend_permutations(items, [False] * len(items), [], results)
    return results


def _extend_unique_permutations(items: Sequence[int], used: List[bool], path: List[int], results: List[List[int]]) -> None:
    """_extend_permutations on sorted items, where equal elements enter the path left to right."""
    if len(path) == len(items):
        results.append(path[:])
        return
    for i in range(len(items)):
        if used[i]:
            continue
        # The equal element just before this one is unused, so this node has already tried the
        # value there. Equal elements are therefore only ever taken from left to right.
        if i > 0 and items[i] == items[i - 1] and not used[i - 1]:
            continue
        used[i] = True
        path.append(items[i])
        _extend_unique_permutations(items, used, path, results)
        path.pop()
        used[i] = False


def unique_permutations(items: Sequence[int]) -> List[List[int]]:
    """Every different order of items, once, in lexicographic order."""
    results: List[List[int]] = []
    _extend_unique_permutations(sorted(items), [False] * len(items), [], results)
    return results


def _swap(items: List[int], i: int, j: int) -> None:
    items[i], items[j] = items[j], items[i]


def _reverse_from(items: List[int], lo: int) -> None:
    """Reverse items[lo:] in place."""
    hi = len(items) - 1
    while lo < hi:
        _swap(items, lo, hi)
        lo += 1
        hi -= 1


def next_permutation(items: List[int]) -> bool:
    """
    Rearrange items into the next order in lexicographic order, in place.

    Returns True if there was one. After the last order (non-increasing) the list is sorted
    again and the result is False, as std::next_permutation does in C++.
    """
    # The longest non-increasing tail has no later order of its own, so the element before it,
    # the pivot, has to grow.
    pivot = len(items) - 2
    while pivot >= 0 and items[pivot] >= items[pivot + 1]:
        pivot -= 1
    if pivot < 0:
        _reverse_from(items, 0)
        return False
    # The partner is the last tail element above the pivot, and the smallest one above it.
    partner = len(items) - 1
    while items[partner] <= items[pivot]:
        partner -= 1
    _swap(items, pivot, partner)
    # The tail is still non-increasing; reversed, it is the smallest order of its elements.
    _reverse_from(items, pivot + 1)
    return True


def main() -> None:
    """Example usage."""
    print("Subsets and Permutations Examples:")
    print()
    print("subsets([1, 2, 3]):")
    print(" ", subsets([1, 2, 3]))
    print("unique_subsets([2, 1, 2]):")
    print(" ", unique_subsets([2, 1, 2]))
    print("combinations([1, 2, 3, 4], 2):")
    print(" ", combinations([1, 2, 3, 4], 2))
    print("permutations([1, 2, 3]):")
    print(" ", permutations([1, 2, 3]))
    print("unique_permutations([1, 2, 1]):")
    print(" ", unique_permutations([1, 2, 1]))
    print()
    items = [1, 3, 5, 4, 2]
    print(f"next_permutation({items}):", end=" ")
    found = next_permutation(items)
    print(f"{found}, items = {items}")
    items = [3, 2, 1]
    print(f"next_permutation({items}):", end=" ")
    found = next_permutation(items)
    print(f"{found}, items = {items}")


if __name__ == "__main__":
    main()
