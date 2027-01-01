"""
Bentley-Ottmann

Every intersection point of n closed segments in O((n + k) log n) time for k points, with exact
rational coordinates. It extends the Shamos-Hoey test of the Sweep Line topic, which stops at
the first intersecting pair, and keeps its words: a vertical line moves from left to right, it
stops at events, and the status lists the segments it crosses from bottom to top.

Two segments that cross are neighbours in the status just before they do, so only neighbours
are ever tested. What is new here is what happens at the crossing. The point where two
neighbours meet, to the right of the line, becomes an event of its own; when the line gets
there, the segments through it are taken out of the status and put back in the order they have
just to the right of the point, which for a plain crossing swaps the two. Each then has a new
neighbour on its other side, and those pairs are tested next.

The events are points, not pairs of segments (de Berg et al., Computational Geometry, chapter
2). The event at p handles at once every segment that starts at p, ends at p or passes through
p, so shared ends, three or more segments through one point and vertical segments need no
special case.

The rules, all exact:
- Segments are closed: touching counts, as in Sweep Line and Line Intersection.
- Each segment is oriented from its smaller end in (x, y) order (left, or lower if vertical) to
  its larger end. Events are handled by x, then by y, so the events on a vertical segment come
  from bottom to top. The line behaves as if its top leaned a little to the left: at one x it
  has passed what is below the event and not yet what is above it.
- Just right of an event the segments through it are ordered by direction, from steepest down to
  steepest up, with a vertical segment last; segments on one line go by index.
- A point is reported if at least two segments contain it, once, with the indices of all of
  them in increasing order. The points come in sweep order: by x, then by y.
- Two collinear segments that overlap share infinitely many points. The two ends of the shared
  part are reported; a point strictly between them only if a third segment ends there or
  crosses there, and then the list of segments includes all three.
- A segment of length 0 is a point: reported if another segment contains it. Two equal
  segments overlap in the whole segment, so both its ends are reported.

An event point is a triple of integers (x, y, w) with w > 0 and no common factor: the point
(x / w, y / w). Two events are compared by cross multiplication, and whether an event lies
above, on or below a segment is the sign of an integer. Nothing is rounded anywhere.

The status is a treap, as in Sweep Line, with priorities from the same fixed generator, so the
C++ and Go versions build the same trees and make the same comparisons. It is never searched by
comparing two segments, only by comparing the event point with a segment.

Coordinates must be integers: operator.index raises TypeError for a float. Python integers
never overflow, so coordinates of any size work here. The C++ and Go versions accept
|x|, |y| <= 10^6, where every coordinate of an intersection fits in 64 bits and every
comparison in 128.
"""

import heapq
import operator
from fractions import Fraction
from functools import cmp_to_key
from math import gcd
from typing import Dict, Iterable, List, NamedTuple, Optional, Tuple


class Point(NamedTuple):
    """A point with integer coordinates. A plain (x, y) tuple works wherever a Point does."""

    x: int
    y: int


class Segment(NamedTuple):
    """A closed segment from a to b. A pair of (x, y) tuples works wherever a Segment does."""

    a: Point
    b: Point


class Intersection(NamedTuple):
    """An intersection point: its exact coordinates, as reduced fractions, and the indices of
    all segments that contain it, in increasing order (at least two)."""

    x: Fraction
    y: Fraction
    segments: Tuple[int, ...]


class SweepResult(NamedTuple):
    """What bentley_ottmann found and how much work it did.

    intersections: every intersection point, by x, then by y.
    events: how many event points were handled: the distinct ends and crossings.
    checks: how many pairs of neighbours were tested for a crossing.
    comparisons: how many times an event point was compared with a segment in the status.
    """

    intersections: List[Intersection]
    events: int
    checks: int
    comparisons: int


class EventPoint(NamedTuple):
    """The point (x / w, y / w), w > 0, gcd(x, y, w) = 1: one triple per point, so equal points
    are equal triples. Ordered by x / w, then y / w."""

    x: int
    y: int
    w: int

    def __lt__(self, other):
        left, right = self.x * other.w, other.x * self.w
        if left != right:
            return left < right
        return self.y * other.w < other.y * self.w


def _as_point(p) -> Point:
    """p as a Point of two ints; TypeError if a coordinate is not an integer (a float, say)."""
    x, y = p
    return Point(operator.index(x), operator.index(y))


def _oriented(segment) -> Segment:
    """The segment from its smaller end to its larger end in (x, y) order: left to right, or
    bottom to top if it is vertical."""
    a, b = _as_point(segment[0]), _as_point(segment[1])
    return Segment(a, b) if a <= b else Segment(b, a)


def _end_point(p: Point) -> EventPoint:
    """An end of a segment as an event point."""
    return EventPoint(p.x, p.y, 1)


def _side(s: Segment, p: EventPoint) -> int:
    """
    Where the event point p is, seen from segment s: 1 above it, -1 below it, 0 on its line.
    The sign of the cross product of s.b - s.a and p - s.a, multiplied by p.w > 0. For a
    vertical segment in the status it is always 0: the line stops between its ends, at its x.
    """
    dx, dy = s.b.x - s.a.x, s.b.y - s.a.y
    v = dx * p.y - dy * p.x + (dy * s.a.x - dx * s.a.y) * p.w
    return (v > 0) - (v < 0)


def _crossing(s: Segment, t: Segment) -> Optional[EventPoint]:
    """
    The one point that two closed segments on lines of different directions share, or None.
    With d the cross product of the two directions, the point is s.a + (u / d) * (s.b - s.a),
    and it is on s if 0 <= u / d <= 1 and on t if 0 <= v / d <= 1. Parallel segments give None;
    if they overlap, the sweep finds the ends of the shared part without this test, because
    they are ends of segments and so events already.
    """
    rx, ry = s.b.x - s.a.x, s.b.y - s.a.y
    qx, qy = t.b.x - t.a.x, t.b.y - t.a.y
    d = rx * qy - ry * qx
    if d == 0:
        return None
    wx, wy = t.a.x - s.a.x, t.a.y - s.a.y
    u = wx * qy - wy * qx
    v = wx * ry - wy * rx
    if d < 0:
        d, u, v = -d, -u, -v
    if not (0 <= u <= d and 0 <= v <= d):
        return None
    # A weighted mean of the two ends of s: no term is larger than the largest coordinate times d.
    x = s.a.x * (d - u) + s.b.x * u
    y = s.a.y * (d - u) + s.b.y * u
    g = gcd(gcd(x, y), d)
    return EventPoint(x // g, y // g, d // g)


def _order_after(segs: List[Segment], i: int, j: int) -> int:
    """
    The order, just right of a point, of two segments that both continue from it: -1 if i is
    below j, 1 if above. By the sign of the cross product of their directions; a vertical
    segment, which goes straight up, comes last. Segments on one line go by index.
    """
    s, t = segs[i], segs[j]
    turn = (s.b.x - s.a.x) * (t.b.y - t.a.y) - (s.b.y - s.a.y) * (t.b.x - t.a.x)
    if turn != 0:
        return -1 if turn > 0 else 1
    return -1 if i < j else 1


class _EventQueue:
    """
    The events still to come, smallest (x, y) first: a binary heap of points, and for each
    point in it the segments that start there. A point that is already waiting is not added
    again, however many ends and crossings fall on it.
    """

    def __init__(self):
        self.heap: List[EventPoint] = []
        self.starting: Dict[EventPoint, List[int]] = {}

    def add(self, p: EventPoint) -> List[int]:
        """Add p unless it is waiting already; return the list of segments that start at p."""
        if p not in self.starting:
            self.starting[p] = []
            heapq.heappush(self.heap, p)
        return self.starting[p]

    def pop(self) -> Tuple[EventPoint, List[int]]:
        """Remove the next event; return it with the segments that start there."""
        p = heapq.heappop(self.heap)
        return p, self.starting.pop(p)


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
TREAP_SEED = 20270101


class _StatusTreap:
    """
    The segments the sweep line crosses, from bottom to top, in a treap: a binary search tree
    in which a node's priority is at least its children's. Priorities are drawn from a fixed
    64-bit linear congruential generator (state = state * 6364136223846793005 +
    1442695040888963407 mod 2^64, priority = state >> 33), so the shape depends only on the
    input. Expected depth O(log n).

    cut(p) takes the segments through the event point p out, and join(segs) puts segments back
    at the same place. Searching costs one comparison of p with a segment (_side) per level.
    """

    def __init__(self, segs: List[Segment]):
        self.segs = segs
        self.low: Optional[_Node] = None  # the whole status, except between cut and join
        self.high: Optional[_Node] = None  # what is above p, between cut and join
        self.state = TREAP_SEED
        self.comparisons = 0

    def _priority(self) -> int:
        self.state = (self.state * _LCG_MUL + _LCG_ADD) & _MASK64
        return self.state >> 33

    def _split(self, node: Optional[_Node], p: EventPoint, least: int) -> Tuple[Optional[_Node], Optional[_Node]]:
        """(the nodes whose _side of p is at least `least`, the rest): bottom to top, the sides
        are 1 (p is above the segment), then 0, then -1, so the first part is the lower one."""
        if node is None:
            return None, None
        self.comparisons += 1
        if _side(self.segs[node.seg], p) >= least:
            low, high = self._split(node.right, p, least)
            node.right = low
            return node, high
        low, high = self._split(node.left, p, least)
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
    def _in_order(node: Optional[_Node]) -> List[int]:
        out: List[int] = []
        stack: List[_Node] = []
        while stack or node is not None:
            while node is not None:
                stack.append(node)
                node = node.left
            node = stack.pop()
            out.append(node.seg)
            node = node.right
        return out

    def cut(self, p: EventPoint) -> Tuple[Optional[int], List[int], Optional[int]]:
        """Take out every segment through p. Returns (the segment just below p, the segments
        through p from bottom to top, the segment just above p), None where there is none."""
        self.low, rest = self._split(self.low, p, 1)
        through, self.high = self._split(rest, p, 0)
        below, above = self.low, self.high
        while below is not None and below.right is not None:
            below = below.right
        while above is not None and above.left is not None:
            above = above.left
        return below.seg if below else None, self._in_order(through), above.seg if above else None

    def join(self, order: List[int]) -> None:
        """Put segments back where the last cut was made, in this order from bottom to top."""
        for seg in order:
            self.low = self._merge(self.low, _Node(seg, self._priority()))
        self.low = self._merge(self.low, self.high)
        self.high = None

    def in_order(self) -> List[int]:
        """The segments from bottom to top."""
        return self._in_order(self.low)


def bentley_ottmann(segments: Iterable) -> SweepResult:
    """
    Every point that at least two of the closed segments share, by the Bentley-Ottmann sweep, as
    a SweepResult: the points by x, then y, each with the indices of all segments through it,
    and the counts of events, pair tests and status comparisons.

    At each event point p: take the segments through p out of the status and report p if they
    and the segments that start at p are at least two; put back those that continue, in their
    order right of p; then test the new neighbours, the lowest and the highest of them against
    the segments below and above (or those two against each other if none continues). A crossing
    to the right of p becomes an event.

    Time O((n + k) log n) expected for k points, if no two segments overlap; in general
    O((n + m) log n), m the total length of the index lists. At most two pair tests per event.
    Raises TypeError for a coordinate that is not an integer.
    """
    segs = [_oriented(s) for s in segments]
    queue = _EventQueue()
    for i, s in enumerate(segs):
        queue.add(_end_point(s.a)).append(i)
        queue.add(_end_point(s.b))
    status = _StatusTreap(segs)
    found: List[Intersection] = []
    events = 0
    checks = 0
    while queue.heap:
        p, starting = queue.pop()
        events += 1
        below, through, above = status.cut(p)
        here = through + starting
        if len(here) > 1:
            found.append(Intersection(Fraction(p.x, p.w), Fraction(p.y, p.w), tuple(sorted(here))))
        going_on = [i for i in here if _end_point(segs[i].b) != p]
        going_on.sort(key=cmp_to_key(lambda i, j: _order_after(segs, i, j)))
        status.join(going_on)
        pairs = [(below, going_on[0]), (going_on[-1], above)] if going_on else [(below, above)]
        for i, j in pairs:
            if i is None or j is None:
                continue
            checks += 1
            q = _crossing(segs[i], segs[j])
            if q is not None and p < q:
                queue.add(q)
    return SweepResult(found, events, checks, status.comparisons)


def find_intersections(segments: Iterable) -> List[Intersection]:
    """Every point shared by at least two of the closed segments, by x, then by y, with exact
    coordinates and the indices of all segments through it."""
    return bentley_ottmann(segments).intersections


def _text(r: Intersection) -> str:
    return f"({r.x}, {r.y}) on segments {', '.join(map(str, r.segments))}"


def main():
    """Example usage."""
    examples = [
        ("Four segments", [((0, 0), (8, 4)), ((0, 3), (3, 2)), ((1, 6), (8, 1)), ((2, 0), (7, 6))]),
        ("Three through one point", [((0, 0), (4, 4)), ((0, 4), (4, 0)), ((0, 2), (4, 2))]),
        ("A vertical segment and shared ends", [((3, 0), (3, 6)), ((0, 1), (3, 3)), ((3, 3), (6, 1)), ((1, 6), (6, 4))]),
        ("A collinear overlap", [((0, 0), (4, 2)), ((2, 1), (6, 3))]),
    ]
    for name, segments in examples:
        result = bentley_ottmann(segments)
        print(f"{name}: {segments}")
        for r in result.intersections:
            print("  " + _text(r))
        print(f"  {result.events} events, {result.checks} pair tests, {result.comparisons} comparisons")


if __name__ == "__main__":
    main()
