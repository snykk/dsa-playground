"""
Sweep Line

A vertical line moves across the plane from left to right. It stops only at events, the x
coordinates where something starts or ends, taken in sorted order, and it carries a status:
what the line crosses at the moment, kept in a structure ordered along the line. Each event
changes the status a little and asks it one cheap question. Two applications here, both exact
with integer coordinates.

Shamos-Hoey: do any two of n segments intersect? The status holds the segments the line
crosses, ordered by their height at the line. If two segments intersect, they are next to each
other in that order at some event before the sweep passes the leftmost intersection point, so
it is enough to test a segment against its neighbours: the two around it when it is inserted at
its left end, and the two that become neighbours when it is removed at its right end. That is
at most 3n pair tests instead of n(n - 1) / 2, and O(n log n) time with an ordered status.
Reporting every intersection (Bentley-Ottmann) is a known extension and is not here.

The rules, all exact:
- Segments are closed. Touching at an endpoint, a T-junction, collinear overlap and a segment
  of length 0 lying on another all count as intersecting: the convention of the Line
  Intersection topic.
- Each segment is oriented from its smaller end in (x, y) order (left, or lower if vertical) to
  its larger end. Events are sorted by x, then inserts before removals, then y, then segment
  index. Inserts come first so that two segments that only touch at one x (one ends where the
  other starts) are in the status together and get compared.
- The status order compares two segments at the larger of their left x coordinates, where both
  exist: the one with its left end there gives its height directly, the other's height is
  compared by the sign of a cross product, without division. A vertical segment's height is its
  lower end. Equal heights mean the two segments share a point; the lower index then goes first.
- At an insert, the new segment is tested against the neighbour below first, then above. At a
  removal, the two neighbours are tested against each other. The first test that succeeds ends
  the sweep, and the pair is returned with the smaller index first. It is not necessarily the
  pair with the leftmost intersection point.

The status is a treap (a randomized binary search tree) keyed by that order. Its priorities come
from a fixed 64-bit linear congruential generator, so the tree has the same shape on every run,
and the Go version, which draws the same numbers, makes exactly the same comparisons. Expected
O(log n) comparisons per insert or removal.

Union of rectangles: the area covered by n axis-parallel rectangles. The events are the left
and right edges, x1 opening a rectangle and x2 closing it. The status is a segment tree over
the elementary intervals between consecutive distinct y coordinates (coordinate compression),
holding for each node how many open rectangles cover all of it and the length of its range
covered at least once. Between two events the covered length at the line does not change, so
the area of that slab is the covered length times the slab's width. O(n log n). A rectangle
of width or height 0 adds no area; nested, touching and repeated rectangles are counted once.

Coordinates must be integers: operator.index raises TypeError for a float. Python integers
never overflow, so coordinates of any size work here. The C++ and Go versions accept
|x|, |y| <= 10^9, where every cross product and every area fits in 64 bits.
"""

import operator
from bisect import bisect_left
from typing import Iterable, List, NamedTuple, Optional, Tuple


class Point(NamedTuple):
    """A point with integer coordinates. A plain (x, y) tuple works wherever a Point does."""

    x: int
    y: int


class Segment(NamedTuple):
    """A closed segment from a to b. A pair of (x, y) tuples works wherever a Segment does."""

    a: Point
    b: Point


class Rectangle(NamedTuple):
    """The axis-parallel rectangle x1 <= x <= x2, y1 <= y <= y2."""

    x1: int
    y1: int
    x2: int
    y2: int


class SweepResult(NamedTuple):
    """What shamos_hoey found and how much work it did.

    pair: the indices (i, j) of an intersecting pair with i < j, or None.
    events: how many events were processed; each is one insert or one removal in the status.
    checks: how many pairs of segments were tested for intersection.
    comparisons: how many times two segments were compared by the status order.
    """

    pair: Optional[Tuple[int, int]]
    events: int
    checks: int
    comparisons: int


class UnionResult(NamedTuple):
    """What rectangle_union_sweep computed: the area, the number of events (two per
    rectangle) and how many segment tree nodes the updates visited."""

    area: int
    events: int
    visits: int


INSERT, REMOVE = 0, 1  # event kinds; at the same x an insert sorts first
OPEN, CLOSE = 0, 1  # rectangle edges; at the same x an open sorts first


def _as_point(p) -> Point:
    """p as a Point of two ints; TypeError if a coordinate is not an integer (a float, say)."""
    x, y = p
    return Point(operator.index(x), operator.index(y))


def _sign(v: int) -> int:
    return (v > 0) - (v < 0)


def cross_product(o: Point, a: Point, b: Point) -> int:
    """
    Cross product of vectors OA and OB: twice the signed area of the triangle OAB. Positive if
    B is left of the line from O to A (counterclockwise), negative if right, 0 if collinear.
    """
    return (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x)


def _within_box(a: Point, b: Point, p: Point) -> bool:
    """True if p lies in the bounding box of a and b."""
    return min(a.x, b.x) <= p.x <= max(a.x, b.x) and min(a.y, b.y) <= p.y <= max(a.y, b.y)


def segments_intersect(s, t) -> bool:
    """
    True if the closed segments s and t share at least one point: a proper crossing, an
    endpoint on the other segment (touching, a T-junction), a collinear overlap, or a segment of
    length 0 lying on the other. The test of the Line Intersection topic: four orientation
    signs, then the collinear cases by a bounding-box test. Exact for integer coordinates.
    """
    p1, p2 = _as_point(s[0]), _as_point(s[1])
    p3, p4 = _as_point(t[0]), _as_point(t[1])
    o1 = cross_product(p1, p2, p3)
    o2 = cross_product(p1, p2, p4)
    o3 = cross_product(p3, p4, p1)
    o4 = cross_product(p3, p4, p2)
    if _sign(o1) * _sign(o2) < 0 and _sign(o3) * _sign(o4) < 0:
        return True  # each segment has the other's ends strictly on opposite sides
    return (
        (o1 == 0 and _within_box(p1, p2, p3))
        or (o2 == 0 and _within_box(p1, p2, p4))
        or (o3 == 0 and _within_box(p3, p4, p1))
        or (o4 == 0 and _within_box(p3, p4, p2))
    )


def _oriented(segment) -> Segment:
    """The segment from its smaller end to its larger end in (x, y) order: left to right, or
    bottom to top if it is vertical."""
    a, b = _as_point(segment[0]), _as_point(segment[1])
    return Segment(a, b) if a <= b else Segment(b, a)


def _events(segs: List[Segment]) -> List[Tuple[int, int, int, int]]:
    """Every event as (x, kind, y, index), sorted: by x, inserts before removals, then by the
    y of the end, then by the segment's index. An insert is at the left end, a removal at the
    right end."""
    events = []
    for i, (left, right) in enumerate(segs):
        events.append((left.x, INSERT, left.y, i))
        events.append((right.x, REMOVE, right.y, i))
    events.sort()
    return events


def _height_sign(s: Segment, p: Point) -> int:
    """The sign of p.y minus the height of s at x = p.x, for p.x in the x range of s: 1 if p is
    above s there, -1 below, 0 on it. The height of a vertical segment is its lower end."""
    left, right = s
    if left.x == right.x:
        return _sign(p.y - left.y)
    # left.x < right.x: the cross product is positive exactly when p is above the line.
    return _sign(cross_product(left, right, p))


def _compare(segs: List[Segment], i: int, j: int) -> int:
    """
    The status order: -1 if segment i comes before (below) segment j, 1 if after, 0 only for
    i == j. The heights are compared at x = the larger of the two left x coordinates, where
    both segments exist; the segment that starts there gives its left end, and the other is
    compared with it by a cross product, never by dividing. Equal heights (the two share that
    point) put the lower index first.

    While no two segments in the status intersect at or left of the sweep line, comparing them
    at their common left x gives the same answer as comparing them at the line, because two
    segments that do not cross keep their order. The sweep stops at the first intersection it
    finds, before that could change.
    """
    s, t = segs[i], segs[j]
    if s.a.x >= t.a.x:
        c = _height_sign(t, s.a)  # the sign of height(s) - height(t) at s's left x
    else:
        c = -_height_sign(s, t.a)
    if c != 0:
        return c
    return _sign(i - j)


class _Node:
    __slots__ = ("seg", "priority", "left", "right")

    def __init__(self, seg: int, priority: int):
        self.seg = seg
        self.priority = priority
        self.left: Optional["_Node"] = None
        self.right: Optional["_Node"] = None


_LCG_MUL = 6364136223846793005
_LCG_ADD = 1442695040888963407
_MASK64 = (1 << 64) - 1
TREAP_SEED = 20261128


class _StatusTreap:
    """
    The status of the Shamos-Hoey sweep: segment indices in a treap ordered by _compare. A
    node's priority is larger than its children's, and priorities are drawn from a fixed 64-bit
    linear congruential generator (state = state * 6364136223846793005 + 1442695040888963407
    mod 2^64, priority = state >> 33), so the shape depends only on the input. Both operations
    split the tree at the segment, which compares it with one node per level, and return the
    neighbours below and above it. Expected depth O(log n).
    """

    def __init__(self, segs: List[Segment]):
        self.segs = segs
        self.root: Optional[_Node] = None
        self.state = TREAP_SEED
        self.size = 0
        self.comparisons = 0

    def _priority(self) -> int:
        self.state = (self.state * _LCG_MUL + _LCG_ADD) & _MASK64
        return self.state >> 33

    def _split(self, node: Optional[_Node], seg: int) -> Tuple[Optional[_Node], Optional[_Node]]:
        """(the nodes before seg, the nodes from seg on), one comparison per level."""
        if node is None:
            return None, None
        self.comparisons += 1
        if _compare(self.segs, node.seg, seg) < 0:
            low, high = self._split(node.right, seg)
            node.right = low
            return node, high
        low, high = self._split(node.left, seg)
        node.left = high
        return low, node

    def _merge(self, low: Optional[_Node], high: Optional[_Node]) -> Optional[_Node]:
        """Join two treaps, every node of low before every node of high. No comparisons."""
        if low is None:
            return high
        if high is None:
            return low
        if low.priority > high.priority:
            low.right = self._merge(low.right, high)
            return low
        high.left = self._merge(low, high.left)
        return high

    @staticmethod
    def _last(node: Optional[_Node]) -> Optional[int]:
        if node is None:
            return None
        while node.right is not None:
            node = node.right
        return node.seg

    @staticmethod
    def _first(node: Optional[_Node]) -> Optional[int]:
        if node is None:
            return None
        while node.left is not None:
            node = node.left
        return node.seg

    @staticmethod
    def _drop_first(node: _Node) -> Optional[_Node]:
        if node.left is None:
            return node.right
        node.left = _StatusTreap._drop_first(node.left)
        return node

    def insert(self, seg: int) -> Tuple[Optional[int], Optional[int]]:
        """Insert seg; return its neighbours (below, above), None where there is none."""
        low, high = self._split(self.root, seg)
        below, above = self._last(low), self._first(high)
        self.root = self._merge(self._merge(low, _Node(seg, self._priority())), high)
        self.size += 1
        return below, above

    def remove(self, seg: int) -> Tuple[Optional[int], Optional[int]]:
        """Remove seg, which must be present; return its former neighbours (below, above)."""
        low, high = self._split(self.root, seg)
        high = self._drop_first(high)  # the first node from seg on is seg itself
        below, above = self._last(low), self._first(high)
        self.root = self._merge(low, high)
        self.size -= 1
        return below, above

    def in_order(self) -> List[int]:
        """The segments from bottom to top."""
        out: List[int] = []
        stack: List[_Node] = []
        node = self.root
        while stack or node is not None:
            while node is not None:
                stack.append(node)
                node = node.left
            node = stack.pop()
            out.append(node.seg)
            node = node.right
        return out


def _ordered_pair(i: int, j: int) -> Tuple[int, int]:
    return (i, j) if i < j else (j, i)


def shamos_hoey(segments: Iterable) -> SweepResult:
    """
    Decide whether any two of the closed segments intersect, by the Shamos-Hoey sweep, and
    return a SweepResult: the first intersecting pair found (smaller index first) or None, and
    the counts of events, pair tests and status comparisons.

    Events in order: by x, inserts before removals, then y, then index. At an insert the new
    segment is tested against its neighbour below, then above; at a removal its two neighbours
    are tested against each other. The sweep stops at the first pair that intersects.

    No segments, or one, give None. Duplicate segments intersect. Time O(n log n) expected,
    at most 3n pair tests; raises TypeError for a coordinate that is not an integer.
    """
    segs = [_oriented(s) for s in segments]
    status = _StatusTreap(segs)
    events = 0
    checks = 0
    for _x, kind, _y, i in _events(segs):
        events += 1
        if kind == INSERT:
            below, above = status.insert(i)
            for other in (below, above):
                if other is not None:
                    checks += 1
                    if segments_intersect(segs[other], segs[i]):
                        return SweepResult(_ordered_pair(other, i), events, checks, status.comparisons)
        else:
            below, above = status.remove(i)
            if below is not None and above is not None:
                checks += 1
                if segments_intersect(segs[below], segs[above]):
                    return SweepResult(_ordered_pair(below, above), events, checks, status.comparisons)
    return SweepResult(None, events, checks, status.comparisons)


def find_intersecting_pair(segments: Iterable) -> Optional[Tuple[int, int]]:
    """The pair shamos_hoey finds, (i, j) with i < j, or None if no two segments intersect."""
    return shamos_hoey(segments).pair


def any_segments_intersect(segments: Iterable) -> bool:
    """True if at least two of the closed segments share a point. O(n log n)."""
    return shamos_hoey(segments).pair is not None


def _as_rectangle(r, index: int) -> Rectangle:
    x1, y1, x2, y2 = (operator.index(v) for v in r)
    if x1 > x2 or y1 > y2:
        raise ValueError(f"rectangle {index} ({x1}, {y1}, {x2}, {y2}) has x1 > x2 or y1 > y2")
    return Rectangle(x1, y1, x2, y2)


class _CoverTree:
    """
    The status of the rectangle sweep: a segment tree over the elementary intervals
    [ys[k], ys[k + 1]) of the sorted distinct y coordinates. Node v covers a range of them and
    keeps count[v], how many open rectangles cover all of that range and were added at v, and
    covered[v], the length of the range covered by at least one open rectangle: the whole
    range if count[v] > 0, else the sum of its children's. No count is ever pushed down: an
    interval is added and later removed at exactly the same nodes. visits counts the nodes the
    updates enter.
    """

    def __init__(self, ys: List[int]):
        self.ys = ys
        self.m = max(len(ys) - 1, 0)  # the number of elementary intervals
        size = 4 * max(self.m, 1)
        self.count = [0] * size
        self.covered = [0] * size
        self.visits = 0

    def covered_length(self) -> int:
        """The total length of y covered by at least one open rectangle."""
        return self.covered[1] if self.m > 0 else 0

    def add(self, y1: int, y2: int, delta: int) -> None:
        """Add delta (+1 open, -1 close) to the cover count of [y1, y2); y1 and y2 are in ys."""
        lo = bisect_left(self.ys, y1)
        hi = bisect_left(self.ys, y2)
        if lo < hi:
            self._update(1, 0, self.m, lo, hi, delta)

    def _update(self, node: int, lo: int, hi: int, left: int, right: int, delta: int) -> None:
        self.visits += 1
        if right <= lo or hi <= left:
            return
        if left <= lo and hi <= right:
            self.count[node] += delta
        else:
            mid = (lo + hi) // 2
            self._update(2 * node, lo, mid, left, right, delta)
            self._update(2 * node + 1, mid, hi, left, right, delta)
        if self.count[node] > 0:
            self.covered[node] = self.ys[hi] - self.ys[lo]
        elif hi - lo == 1:
            self.covered[node] = 0
        else:
            self.covered[node] = self.covered[2 * node] + self.covered[2 * node + 1]


def rectangle_union_sweep(rectangles: Iterable) -> UnionResult:
    """
    The area of the union of the rectangles (x1, y1, x2, y2), each with x1 <= x2 and
    y1 <= y2, by a sweep over x: events at x1 (open) and x2 (close), sorted by x, opens first,
    then by index; before each event, the slab since the previous one adds the covered length
    times its width. Returns UnionResult(area, events, visits).

    A rectangle of width or height 0 adds no area. Overlapping, nested, touching and repeated
    rectangles are counted once. No rectangles give 0. Time O(n log n). Raises ValueError for
    x1 > x2 or y1 > y2 and TypeError for a coordinate that is not an integer.
    """
    rects = [_as_rectangle(r, k) for k, r in enumerate(rectangles)]
    ys = sorted({r.y1 for r in rects} | {r.y2 for r in rects})
    events = sorted([(r.x1, OPEN, i) for i, r in enumerate(rects)] + [(r.x2, CLOSE, i) for i, r in enumerate(rects)])
    tree = _CoverTree(ys)
    area = 0
    prev_x = events[0][0] if events else 0
    for x, kind, i in events:
        area += tree.covered_length() * (x - prev_x)  # the slab from the previous event to x
        r = rects[i]
        tree.add(r.y1, r.y2, 1 if kind == OPEN else -1)
        prev_x = x
    return UnionResult(area, len(events), tree.visits)


def rectangle_union_area(rectangles: Iterable) -> int:
    """The area covered by at least one of the rectangles (x1, y1, x2, y2). O(n log n)."""
    return rectangle_union_sweep(rectangles).area


def main():
    """Example usage."""
    segments = [((0, 0), (8, 4)), ((0, 3), (3, 2)), ((1, 6), (8, 1))]
    result = shamos_hoey(segments)
    print("Segments:", segments)
    print(f"  shamos_hoey: pair {result.pair}, {result.events} events, {result.checks} pair tests, {result.comparisons} comparisons")
    apart = [((0, 0), (4, 0)), ((0, 1), (4, 2)), ((1, 3), (3, 3))]
    print("Segments:", apart)
    print(f"  any_segments_intersect: {any_segments_intersect(apart)}")
    touching = [((0, 0), (2, 0)), ((2, 0), (3, 1))]
    print("Segments:", touching)
    print(f"  touching at (2, 0): pair {find_intersecting_pair(touching)}")
    print()

    rectangles = [(0, 0, 4, 3), (2, 1, 6, 4), (1, 2, 3, 5)]
    union = rectangle_union_sweep(rectangles)
    print("Rectangles:", rectangles)
    print(f"  union area {union.area}, {union.events} events, {union.visits} tree visits")
    print(f"  nested and touching: {rectangle_union_area([(0, 0, 4, 4), (1, 1, 2, 2), (4, 0, 6, 4)])}")


if __name__ == "__main__":
    main()
