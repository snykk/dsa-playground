"""
Unit tests for the sweep line: Shamos-Hoey and the union of rectangles.

Shamos-Hoey is checked against a brute force over all pairs, with an independent exact
predicate (the parametric test, with no division), on seeded random segment sets full of
degenerate cases: vertical segments, segments of length 0, shared endpoints, collinear
overlaps and duplicates. After every event of a run without an intersection, the status must
list the segments in the order of their exact heights at the sweep line (fractions). Named
cases pin each degenerate rule, the event order (and what goes wrong in the other order) and
the tie rule of the returned pair. The union area is checked against a sum over the cells of
the compressed grid, against inclusion-exclusion, and against a count of unit squares. Tests
count the events, the pair tests, the status comparisons and the segment tree visits, and fail
when the work stops growing like n log n. The values the C++ and Go tests pin come from this
module.
"""

import itertools
import math
import random
import unittest
from fractions import Fraction

import sweep_line as module
from sweep_line import (
    Point,
    Rectangle,
    Segment,
    SweepResult,
    UnionResult,
    any_segments_intersect,
    cross_product,
    find_intersecting_pair,
    rectangle_union_area,
    rectangle_union_sweep,
    segments_intersect,
    shamos_hoey,
)

B = 10**9  # the coordinate bound of the C++ and Go versions


# ---------- independent references (they share no code with the module) ----------


def cross(o, a, b):
    return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])


def on_segment(p, e, f):
    """p on the closed segment ef: collinear, and between the ends by a dot product."""
    if e == f:
        return p == e
    dot = (p[0] - e[0]) * (f[0] - e[0]) + (p[1] - e[1]) * (f[1] - e[1])
    return cross(e, f, p) == 0 and 0 <= dot <= (f[0] - e[0]) ** 2 + (f[1] - e[1]) ** 2


def meet(s, t):
    """Do the closed segments share a point? The parametric solution p + t r = q + u s with
    0 <= t, u <= 1, multiplied through by r x s so it needs no division; parallel segments
    meet only if an end of one lies on the other."""
    (a, b), (c, d) = s, t
    r = (b[0] - a[0], b[1] - a[1])
    q = (d[0] - c[0], d[1] - c[1])
    rxq = r[0] * q[1] - r[1] * q[0]
    if rxq != 0:
        w = (c[0] - a[0], c[1] - a[1])
        tt = w[0] * q[1] - w[1] * q[0]
        u = w[0] * r[1] - w[1] * r[0]
        if rxq < 0:
            rxq, tt, u = -rxq, -tt, -u
        return 0 <= tt <= rxq and 0 <= u <= rxq
    return on_segment(a, c, d) or on_segment(b, c, d) or on_segment(c, a, b) or on_segment(d, a, b)


def brute_force_pairs(segments):
    """Every intersecting pair (i, j), i < j, by testing all n(n - 1) / 2 pairs."""
    n = len(segments)
    return [(i, j) for i in range(n) for j in range(i + 1, n) if meet(segments[i], segments[j])]


def height_at(seg, x):
    """The exact height of a segment at x (its lower end if vertical)."""
    (x1, y1), (x2, y2) = sorted(seg)
    if x1 == x2:
        return Fraction(min(y1, y2))
    return Fraction(y1) + Fraction((y2 - y1) * (x - x1), x2 - x1)


def grid_area(rects):
    """The union area as a sum over the cells of the compressed grid, each tested against
    every rectangle: O(n^3), and no sweep."""
    xs = sorted({v for r in rects for v in (r[0], r[2])})
    ys = sorted({v for r in rects for v in (r[1], r[3])})
    total = 0
    for i in range(len(xs) - 1):
        for j in range(len(ys) - 1):
            if any(r[0] <= xs[i] and xs[i + 1] <= r[2] and r[1] <= ys[j] and ys[j + 1] <= r[3] for r in rects):
                total += (xs[i + 1] - xs[i]) * (ys[j + 1] - ys[j])
    return total


def inclusion_exclusion_area(rects):
    """The union area as the alternating sum of the areas of every intersection of k of the
    rectangles: 2^n terms, for small n."""
    total = 0
    for k in range(1, len(rects) + 1):
        for group in itertools.combinations(rects, k):
            x1, y1 = max(r[0] for r in group), max(r[1] for r in group)
            x2, y2 = min(r[2] for r in group), min(r[3] for r in group)
            if x1 < x2 and y1 < y2:
                total += (-1) ** (k + 1) * (x2 - x1) * (y2 - y1)
    return total


def unit_square_count(rects):
    """The number of unit squares [x, x + 1] x [y, y + 1] inside at least one rectangle."""
    if not rects:
        return 0
    x0, x1 = min(r[0] for r in rects), max(r[2] for r in rects)
    y0, y1 = min(r[1] for r in rects), max(r[3] for r in rects)
    return sum(1 for x in range(x0, x1) for y in range(y0, y1) if any(r[0] <= x and x + 1 <= r[2] and r[1] <= y and y + 1 <= r[3] for r in rects))


def random_segments(rng, n, span):
    """Random closed segments with many degenerate ones: vertical, horizontal, of length 0,
    sharing an endpoint with an earlier one, and now and then a duplicate."""
    segs = []
    for _ in range(n):
        a = (rng.randint(-span, span), rng.randint(-span, span))
        r = rng.random()
        if r < 0.15:
            b = (a[0], rng.randint(-span, span))
        elif r < 0.25:
            b = a
        elif r < 0.35:
            b = (rng.randint(-span, span), a[1])
        elif r < 0.45 and segs:
            b = rng.choice(segs)[rng.randint(0, 1)]
        else:
            b = (rng.randint(-span, span), rng.randint(-span, span))
        segs.append((a, b) if rng.random() < 0.5 else (b, a))
    if segs and rng.random() < 0.1:
        segs.append(rng.choice(segs))
    return segs


def short_segments(rng, n, span):
    """Short segments spread out: often no two of them meet, so the sweep runs to the end."""
    out = []
    for _ in range(n):
        x, y = rng.randint(-span, span), rng.randint(-span, span)
        if rng.random() < 0.3:
            out.append(((x, y), (x, y + rng.randint(0, 3))))
        else:
            out.append(((x, y), (x + rng.randint(0, 5), y + rng.randint(-2, 2))))
    return out


def stacked_segments(rng, n):
    """n segments in their own horizontal bands, with random overlapping x ranges: no two
    meet, and the status holds many of them at once."""
    bands = list(range(n))
    rng.shuffle(bands)
    segs = []
    for b in bands:
        x1 = rng.randint(0, 10**6)
        segs.append(((x1, 3 * b), (x1 + rng.randint(1, 10**6), 3 * b + 1)))
    return segs


def random_rectangles(rng, n, span):
    rects = []
    for _ in range(n):
        x1, x2 = sorted((rng.randint(-span, span), rng.randint(-span, span)))
        y1, y2 = sorted((rng.randint(-span, span), rng.randint(-span, span)))
        rects.append((x1, y1, x2, y2))
    return rects


# The values the C++ and Go tests pin, all computed by this module: the segments, then the pair
# (None if no two intersect), the events, the pair tests and the status comparisons; the
# rectangles, then the area, the events and the segment tree visits.
PINNED_SEGMENTS = [
    ([((0, 0), (8, 4)), ((0, 3), (3, 2)), ((1, 6), (8, 1))], (0, 2), 4, 3, 5),
    ([((8, 4), (0, 0)), ((3, 2), (0, 3)), ((8, 1), (1, 6))], (0, 2), 4, 3, 5),
    ([((0, 0), (4, 0)), ((0, 1), (4, 2)), ((1, 3), (3, 3))], None, 6, 2, 7),
    ([((0, 0), (8, 4)), ((0, 6), (8, 1))], (0, 1), 2, 1, 1),
    ([((0, 0), (2, 0)), ((2, 0), (3, 1))], (0, 1), 2, 1, 1),
    ([((0, 0), (4, 0)), ((2, 0), (2, 3))], (0, 1), 2, 1, 1),
    ([((0, 0), (2, 0)), ((1, 0), (3, 0))], (0, 1), 2, 1, 1),
    ([((0, 0), (1, 0)), ((1, 0), (2, 0))], (0, 1), 2, 1, 1),
    ([((0, 0), (1, 0)), ((2, 0), (3, 0))], None, 4, 0, 2),
    ([((2, -1), (2, 3)), ((0, 1), (4, 1))], (0, 1), 2, 1, 1),
    ([((1, 0), (1, 2)), ((1, 1), (1, 4))], (0, 1), 2, 1, 1),
    ([((1, 0), (1, 1)), ((1, 2), (1, 4))], None, 4, 1, 4),
    ([((0, 0), (4, 4)), ((2, 2), (2, 2))], (0, 1), 2, 1, 1),
    ([((3, 3), (3, 3)), ((3, 3), (3, 3))], (0, 1), 2, 1, 1),
    ([((0, 0), (4, 4)), ((3, 1), (3, 1))], None, 4, 1, 3),
    ([((0, 0), (2, 1)), ((5, 5), (6, 6)), ((0, 0), (2, 1))], (0, 2), 2, 1, 1),
    ([], None, 0, 0, 0),
    ([((0, 0), (1, 1))], None, 2, 0, 1),
    ([((0, 0), (2, 0)), ((0, 1), (2, 1)), ((0, 2), (2, 2)), ((3, 0), (4, 3))], None, 8, 2, 9),
    ([((0, 0), (4, 4)), ((0, 4), (4, 0)), ((0, 2), (4, 2))], (0, 2), 2, 1, 1),
    ([((-B, -B), (B, B)), ((-B, B), (B, -B))], (0, 1), 2, 1, 1),
    ([((-B, -B), (B, -B)), ((-B, B), (B, B)), ((-B + 1, -B + 1), (B - 1, B - 1))], None, 6, 4, 8),
]

PINNED_RECTANGLES = [
    ([(0, 0, 4, 3), (2, 1, 6, 4), (1, 2, 3, 5)], 23, 6, 34),
    ([(0, 0, 4, 4), (1, 1, 2, 2)], 16, 4, 12),
    ([(0, 0, 2, 2), (2, 0, 4, 2)], 8, 4, 4),
    ([(0, 0, 1, 1), (1, 1, 2, 2)], 2, 4, 12),
    ([(0, 0, 3, 3), (0, 0, 3, 3)], 9, 4, 4),
    ([(1, 0, 1, 5), (0, 0, 2, 2)], 4, 4, 8),
    ([(0, 3, 5, 3)], 0, 2, 0),
    ([], 0, 0, 0),
    ([(-3, -3, -1, -1), (-2, -2, 2, 2)], 19, 4, 16),
    ([(0, 1, 3, 2), (1, 0, 2, 3)], 5, 4, 12),
    ([(0, 0, 1, 1), (0, 1, 1, 2), (0, 2, 1, 3), (1, 0, 2, 3)], 6, 8, 28),
    ([(-B, -B, B, B)], 4 * B * B, 2, 2),
    ([(-B, -B, 0, 0), (0, 0, B, B), (-B, 0, 0, B), (-B, -B, B, -B)], 3 * B * B, 8, 18),
]


def random_pinned_cases():
    """The random part of the pinned cases; regenerating it must give the literals in the C++
    and Go tests (the generator script checks that)."""
    rng = random.Random(20261128)
    segment_sets = []
    for k in range(6):
        segs = random_segments(rng, rng.randint(3, 7), 6)
        if k % 3 == 0:
            segs = [((x, y), (x + rng.randint(0, 2), y + rng.randint(-1, 1))) for (x, y), _ in segs]
        segment_sets.append(segs)
    rectangle_sets = [random_rectangles(rng, rng.randint(2, 6), 6) for _ in range(3)]
    return segment_sets, rectangle_sets


class TestPredicate(unittest.TestCase):
    def test_the_cases_of_line_intersection(self):
        self.assertTrue(segments_intersect(((0, 0), (4, 4)), ((0, 4), (4, 0))))  # a crossing
        self.assertTrue(segments_intersect(((0, 0), (4, 0)), ((2, 0), (2, 3))))  # a T-junction
        self.assertTrue(segments_intersect(((0, 0), (1, 0)), ((1, 0), (1, 1))))  # a shared end
        self.assertTrue(segments_intersect(((0, 0), (2, 0)), ((1, 0), (3, 0))))  # collinear overlap
        self.assertFalse(segments_intersect(((0, 0), (1, 0)), ((2, 0), (3, 0))))  # collinear, apart
        self.assertFalse(segments_intersect(((0, 0), (2, 0)), ((0, 1), (2, 1))))  # parallel
        self.assertTrue(segments_intersect(((0, 0), (2, 0)), ((1, 0), (1, 0))))  # a point on it
        self.assertFalse(segments_intersect(((0, 0), (2, 0)), ((1, 1), (1, 3))))  # a miss
        self.assertTrue(segments_intersect(Segment(Point(3, 3), Point(3, 3)), ((3, 3), (3, 3))))

    def test_against_the_parametric_test(self):
        rng = random.Random(1)
        for _ in range(20000):
            span = rng.choice([2, 3, 5, 9])
            s, t = random_segments(rng, 2, span)[:2]
            self.assertEqual(segments_intersect(s, t), meet(s, t), (s, t))
            self.assertEqual(segments_intersect(t, s), meet(s, t), (s, t))

    def test_cross_product(self):
        self.assertEqual(cross_product(Point(0, 0), Point(4, 4), Point(1, 2)), 4)
        self.assertEqual(cross_product(Point(0, 0), Point(4, 4), Point(2, 1)), -4)
        self.assertEqual(cross_product(Point(0, 0), Point(4, 4), Point(2, 2)), 0)


class TestShamosHoey(unittest.TestCase):
    def test_the_worked_example_is_found_at_a_removal(self):
        # s1 lies between s0 and s2 until it ends at x = 3; then s0 and s2 are neighbours, and
        # their crossing at (94/17, 47/17) is found before the line gets there.
        segs = [((0, 0), (8, 4)), ((0, 3), (3, 2)), ((1, 6), (8, 1))]
        self.assertEqual(shamos_hoey(segs), SweepResult((0, 2), 4, 3, 5))
        self.assertEqual(module._events([module._oriented(s) for s in segs]), [(0, 0, 0, 0), (0, 0, 3, 1), (1, 0, 6, 2), (3, 1, 2, 1), (8, 1, 1, 2), (8, 1, 4, 0)])
        self.assertEqual(find_intersecting_pair(segs), (0, 2))
        self.assertTrue(any_segments_intersect(segs))
        self.assertIsNone(find_intersecting_pair(segs[:2]))

    def test_touching_counts_as_intersecting(self):
        # Line Intersection's convention: closed segments, any shared point counts.
        self.assertEqual(find_intersecting_pair([((0, 0), (2, 0)), ((2, 0), (3, 1))]), (0, 1))  # end to start
        self.assertEqual(find_intersecting_pair([((0, 0), (4, 0)), ((2, 0), (2, 3))]), (0, 1))  # a T
        self.assertEqual(find_intersecting_pair([((0, 0), (4, 2)), ((4, 2), (5, -3))]), (0, 1))  # a corner
        self.assertEqual(find_intersecting_pair([((0, 4), (2, 0)), ((2, 0), (4, 4))]), (0, 1))  # a valley

    def test_collinear_segments(self):
        self.assertEqual(find_intersecting_pair([((0, 0), (2, 0)), ((1, 0), (3, 0))]), (0, 1))  # overlap
        self.assertEqual(find_intersecting_pair([((0, 0), (1, 0)), ((1, 0), (2, 0))]), (0, 1))  # touching
        self.assertIsNone(find_intersecting_pair([((0, 0), (1, 0)), ((2, 0), (3, 0))]))  # apart
        self.assertEqual(find_intersecting_pair([((0, 0), (6, 3)), ((2, 1), (4, 2))]), (0, 1))  # one inside the other
        self.assertIsNone(find_intersecting_pair([((0, 0), (2, 1)), ((4, 2), (6, 3))]))

    def test_vertical_segments(self):
        self.assertEqual(find_intersecting_pair([((2, -1), (2, 3)), ((0, 1), (4, 1))]), (0, 1))  # a plus sign
        self.assertEqual(find_intersecting_pair([((2, 1), (2, 3)), ((0, 1), (4, 1))]), (0, 1))  # its lower end on it
        self.assertEqual(find_intersecting_pair([((2, -2), (2, 1)), ((0, 1), (4, 1))]), (0, 1))  # its upper end on it
        self.assertIsNone(find_intersecting_pair([((2, 2), (2, 3)), ((0, 1), (4, 1))]))  # above it
        self.assertEqual(find_intersecting_pair([((1, 0), (1, 2)), ((1, 1), (1, 4))]), (0, 1))  # on one line, overlapping
        self.assertEqual(find_intersecting_pair([((1, 0), (1, 2)), ((1, 2), (1, 4))]), (0, 1))  # on one line, touching
        self.assertIsNone(find_intersecting_pair([((1, 0), (1, 1)), ((1, 2), (1, 4))]))  # on one line, apart
        self.assertIsNone(find_intersecting_pair([((1, 0), (1, 4)), ((2, 0), (2, 4))]))  # parallel
        # A vertical segment whose middle is crossed by a segment inserted after it, at its x.
        self.assertEqual(find_intersecting_pair([((3, 0), (3, 6)), ((3, 2), (5, 2)), ((0, 9), (9, 9))]), (0, 1))
        # Two vertical segments at the x where a third starts, between them and touching neither.
        self.assertIsNone(find_intersecting_pair([((3, 0), (3, 1)), ((3, 5), (3, 6)), ((3, 3), (6, 3))]))

    def test_segments_of_length_zero(self):
        self.assertEqual(find_intersecting_pair([((0, 0), (4, 4)), ((2, 2), (2, 2))]), (0, 1))
        self.assertEqual(find_intersecting_pair([((0, 0), (4, 4)), ((4, 4), (4, 4))]), (0, 1))  # at an end
        self.assertIsNone(find_intersecting_pair([((0, 0), (4, 4)), ((3, 1), (3, 1))]))
        self.assertEqual(find_intersecting_pair([((3, 3), (3, 3)), ((3, 3), (3, 3))]), (0, 1))
        self.assertIsNone(find_intersecting_pair([((3, 3), (3, 3)), ((3, 4), (3, 4))]))

    def test_duplicates_empty_and_one(self):
        self.assertEqual(find_intersecting_pair([((0, 0), (2, 1)), ((5, 5), (6, 6)), ((0, 0), (2, 1))]), (0, 2))
        self.assertEqual(find_intersecting_pair([((0, 0), (2, 1)), ((2, 1), (0, 0))]), (0, 1))  # reversed copy
        self.assertEqual(shamos_hoey([]), SweepResult(None, 0, 0, 0))
        self.assertEqual(shamos_hoey([((0, 0), (1, 1))]), SweepResult(None, 2, 0, 1))
        self.assertFalse(any_segments_intersect([]))
        self.assertFalse(any_segments_intersect([((5, 5), (5, 5))]))

    def test_events_at_the_same_x(self):
        # Three segments start at x = 0 and end at x = 2; a fourth starts at x = 3. Events at
        # one x: inserts first, then by y, then by index.
        segs = [((0, 2), (2, 2)), ((0, 0), (2, 0)), ((2, 1), (0, 1)), ((3, 0), (4, 3))]
        events = module._events([module._oriented(s) for s in segs])
        self.assertEqual(events[:6], [(0, 0, 0, 1), (0, 0, 1, 2), (0, 0, 2, 0), (2, 1, 0, 1), (2, 1, 1, 2), (2, 1, 2, 0)])
        self.assertIsNone(find_intersecting_pair(segs))
        # A segment that starts where another ends, and one that starts and ends there.
        self.assertEqual(module._events([module._oriented(s) for s in [((0, 0), (2, 0)), ((2, 5), (4, 5)), ((2, 1), (2, 3))]]), [(0, 0, 0, 0), (2, 0, 1, 2), (2, 0, 5, 1), (2, 1, 0, 0), (2, 1, 3, 2), (4, 1, 5, 1)])

    def test_inserts_must_come_before_removals(self):
        # With removals first, a segment that ends at x = 2 leaves the status before the one
        # that starts there arrives, and the two touching segments are never compared.
        touching = [((0, 0), (2, 0)), ((2, 0), (3, 1))]
        self.assertEqual(find_intersecting_pair(touching), (0, 1))
        real = module._events

        def removals_first(segs):
            return sorted(real(segs), key=lambda e: (e[0], -e[1], e[2], e[3]))

        module._events = removals_first
        try:
            self.assertIsNone(find_intersecting_pair(touching))
        finally:
            module._events = real

    def test_the_order_within_one_x_changes_only_which_pair(self):
        # Inserts at one x in any order, then removals in any order: the same answer to whether
        # two segments meet, and a pair that does meet.
        rng = random.Random(16)
        real = module._events

        def shuffled_within_x(segs):
            events = real(segs)
            keys = {e: rng.random() for e in events}
            return sorted(events, key=lambda e: (e[0], e[1], keys[e]))

        module._events = shuffled_within_x
        try:
            for _ in range(3000):
                segs = random_segments(rng, rng.randint(2, 9), rng.choice([2, 3, 4]))
                pairs = brute_force_pairs(segs)
                pair = find_intersecting_pair(segs)
                self.assertEqual(pair is not None, bool(pairs), segs)
                if pair is not None:
                    self.assertIn(pair, pairs, segs)
        finally:
            module._events = real

    def test_the_tie_rule(self):
        # Three segments through (2, 2): at the insert of segment 2 (left end (0, 2)), the
        # neighbour below, segment 0, is tested first and meets it.
        self.assertEqual(find_intersecting_pair([((0, 0), (4, 4)), ((0, 4), (4, 0)), ((0, 2), (4, 2))]), (0, 2))
        # Segment 3 is inserted between 0 (below) and 1 (above) and meets both: below first.
        segs = [((0, 0), (6, 0)), ((0, 4), (6, 4)), ((9, 9), (9, 9)), ((3, 0), (3, 4))]
        self.assertEqual(find_intersecting_pair(segs), (0, 3))
        # The same picture with the indices swapped: the pair still lists the smaller index first.
        self.assertEqual(find_intersecting_pair([((3, 0), (3, 4)), ((0, 4), (6, 4)), ((9, 9), (9, 9)), ((0, 0), (6, 0))]), (0, 3))
        # Equal heights at the comparison x: the lower index goes first in the status.
        segs = [module._oriented(s) for s in [((0, 0), (4, 4)), ((0, 0), (4, 0))]]
        self.assertEqual(module._compare(segs, 0, 1), -1)
        self.assertEqual(module._compare(segs, 1, 0), 1)
        self.assertEqual(module._compare(segs, 1, 1), 0)

    def test_the_pair_is_not_the_leftmost_intersection(self):
        # Segments 0 and 1 are neighbours from the start and cross at (10, 10); segments 2 and
        # 3 cross at (5, 31), further left, but the sweep stops before it reaches them.
        segs = [((0, 0), (20, 20)), ((0, 1), (20, 19)), ((4, 30), (6, 32)), ((4, 32), (6, 30))]
        self.assertEqual(find_intersecting_pair(segs), (0, 1))

    def test_against_brute_force_on_random_degenerate_sets(self):
        rng = random.Random(2)
        found = 0
        for _ in range(6000):
            segs = random_segments(rng, rng.randint(0, 10), rng.choice([2, 3, 4, 6, 10, 30]))
            result = shamos_hoey(segs)
            pairs = brute_force_pairs(segs)
            self.assertEqual(result.pair is not None, bool(pairs), segs)
            if result.pair is not None:
                found += 1
                self.assertIn(result.pair, pairs, segs)
                self.assertLess(result.checks, 3 * len(segs) + 1)
        self.assertGreater(found, 2000)
        self.assertLess(found, 5800)

    def test_against_brute_force_when_the_sweep_runs_to_the_end(self):
        rng = random.Random(3)
        clear = 0
        for _ in range(3000):
            n = rng.randint(2, 14)
            segs = short_segments(rng, n, rng.choice([5, 10, 40]))
            result = shamos_hoey(segs)
            pairs = brute_force_pairs(segs)
            self.assertEqual(result.pair is not None, bool(pairs), segs)
            if not pairs:
                clear += 1
                self.assertEqual(result.events, 2 * n)
        self.assertGreater(clear, 800)

    def test_the_status_is_ordered_by_height_at_the_line(self):
        # Without an intersection, after every event the treap lists the segments by their
        # exact height at the sweep line, strictly increasing.
        rng = random.Random(4)
        states = 0
        for _ in range(1500):
            segs = short_segments(rng, rng.randint(2, 12), rng.choice([5, 10]))
            if brute_force_pairs(segs):
                continue
            oriented = [module._oriented(s) for s in segs]
            status = module._StatusTreap(oriented)
            for x, kind, _y, i in module._events(oriented):
                if kind == module.INSERT:
                    status.insert(i)
                else:
                    status.remove(i)
                heights = [height_at(segs[k], x) for k in status.in_order()]
                self.assertEqual(heights, sorted(heights), segs)
                self.assertEqual(len(set(heights)), len(heights), segs)
                states += 1
        self.assertGreater(states, 3000)

    def test_the_answer_does_not_depend_on_the_input_order_or_position(self):
        rng = random.Random(5)
        for _ in range(1500):
            segs = random_segments(rng, rng.randint(2, 8), 4)
            expected = bool(brute_force_pairs(segs))
            dx, dy = rng.randint(-20, 20), rng.randint(-20, 20)
            variants = [
                [(b, a) for a, b in segs],
                rng.sample(segs, len(segs)),
                [((a[0] + dx, a[1] + dy), (b[0] + dx, b[1] + dy)) for a, b in segs],
                [((-a[0], a[1]), (-b[0], b[1])) for a, b in segs],
                [((a[1], a[0]), (b[1], b[0])) for a, b in segs],
            ]
            for v in variants:
                pair = find_intersecting_pair(v)
                self.assertEqual(pair is not None, expected, v)
                if pair is not None:
                    self.assertTrue(meet(v[pair[0]], v[pair[1]]), v)

    def test_coordinates_must_be_integers(self):
        with self.assertRaises(TypeError):
            find_intersecting_pair([((0, 0), (1.5, 0))])
        with self.assertRaises(TypeError):
            segments_intersect(((0, 0), (1, 1)), ((0, "1"), (1, 0)))

    def test_the_bound_of_the_other_languages_and_beyond(self):
        self.assertEqual(find_intersecting_pair([((-B, -B), (B, B)), ((-B, B), (B, -B))]), (0, 1))
        self.assertIsNone(find_intersecting_pair([((-B, -B), (B, -B)), ((-B, B), (B, B)), ((-B + 1, -B + 1), (B - 1, B - 1))]))
        # The largest cross product at the bound, and the loose bound the C++ and Go code relies on.
        self.assertEqual(cross_product(Point(-B, -B), Point(B, -B), Point(B, B)), 4 * 10**18)
        self.assertLess(8 * 10**18, 2**63 - 1)
        huge = 10**30
        self.assertEqual(find_intersecting_pair([((0, 0), (huge, huge)), ((0, huge), (huge, 1))]), (0, 1))
        self.assertIsNone(find_intersecting_pair([((0, 0), (huge, huge)), ((0, 1), (huge, huge + 1))]))


class TestRectangleUnion(unittest.TestCase):
    def test_the_worked_example(self):
        self.assertEqual(rectangle_union_sweep([(0, 0, 4, 3), (2, 1, 6, 4), (1, 2, 3, 5)]), UnionResult(23, 6, 34))
        self.assertEqual(rectangle_union_area([Rectangle(0, 0, 4, 3), Rectangle(2, 1, 6, 4), Rectangle(1, 2, 3, 5)]), 23)

    def test_covered_length_after_each_event(self):
        # The slab widths 1, 1, 1, 1, 2 times the covered lengths 3, 5, 5, 4, 3: 23.
        rects = [(0, 0, 4, 3), (2, 1, 6, 4), (1, 2, 3, 5)]
        tree = module._CoverTree([0, 1, 2, 3, 4, 5])
        lengths = []
        for y1, y2, delta in [(0, 3, 1), (2, 5, 1), (1, 4, 1), (2, 5, -1), (0, 3, -1), (1, 4, -1)]:
            tree.add(y1, y2, delta)
            lengths.append(tree.covered_length())
        self.assertEqual(lengths, [3, 5, 5, 4, 3, 0])
        self.assertEqual(rectangle_union_area(rects), 3 * 1 + 5 * 1 + 5 * 1 + 4 * 1 + 3 * 2)

    def test_nested_touching_and_repeated_rectangles(self):
        self.assertEqual(rectangle_union_area([(0, 0, 4, 4), (1, 1, 2, 2)]), 16)  # nested
        self.assertEqual(rectangle_union_area([(0, 0, 2, 2), (2, 0, 4, 2)]), 8)  # sharing an edge
        self.assertEqual(rectangle_union_area([(0, 0, 1, 1), (1, 1, 2, 2)]), 2)  # sharing a corner
        self.assertEqual(rectangle_union_area([(0, 0, 3, 3), (0, 0, 3, 3)]), 9)  # repeated
        self.assertEqual(rectangle_union_area([(0, 1, 3, 2), (1, 0, 2, 3)]), 5)  # a plus sign
        self.assertEqual(rectangle_union_area([(-3, -3, -1, -1), (-2, -2, 2, 2)]), 19)

    def test_rectangles_of_no_width_or_height(self):
        self.assertEqual(rectangle_union_area([(1, 0, 1, 5)]), 0)  # width 0
        self.assertEqual(rectangle_union_area([(0, 3, 5, 3)]), 0)  # height 0
        self.assertEqual(rectangle_union_area([(2, 2, 2, 2)]), 0)  # a point
        self.assertEqual(rectangle_union_area([(1, 0, 1, 5), (0, 0, 2, 2), (0, 1, 9, 1)]), 4)  # add nothing
        self.assertEqual(rectangle_union_sweep([(0, 3, 5, 3)]), UnionResult(0, 2, 0))  # events, but no tree update

    def test_empty_and_one(self):
        self.assertEqual(rectangle_union_sweep([]), UnionResult(0, 0, 0))
        self.assertEqual(rectangle_union_area([(-5, 2, 7, 3)]), 12)

    def test_events_at_the_same_x(self):
        # Opens before closes at one x, so no cover count goes below 0; the area does not depend
        # on it, because a slab of width 0 adds nothing.
        rects = [(0, 0, 1, 1), (0, 1, 1, 2), (0, 2, 1, 3), (1, 0, 2, 3), (1, 1, 1, 9)]
        self.assertEqual(rectangle_union_area(rects), 6)
        real_add = module._CoverTree.add
        lowest = []

        def watched(tree, y1, y2, delta):
            real_add(tree, y1, y2, delta)
            lowest.append(min(tree.count))

        module._CoverTree.add = watched
        try:
            rng = random.Random(6)
            for _ in range(300):
                rectangle_union_area(random_rectangles(rng, rng.randint(1, 6), 3))
        finally:
            module._CoverTree.add = real_add
        self.assertEqual(min(lowest), 0)
        module.OPEN, module.CLOSE = 1, 0  # closes first
        try:
            rng = random.Random(7)
            for _ in range(300):
                rects = random_rectangles(rng, rng.randint(1, 6), 3)
                self.assertEqual(rectangle_union_area(rects), grid_area(rects), rects)
        finally:
            module.OPEN, module.CLOSE = 0, 1

    def test_against_the_grid_and_inclusion_exclusion(self):
        rng = random.Random(8)
        for _ in range(3000):
            rects = random_rectangles(rng, rng.randint(0, 9), rng.choice([3, 5, 10, 100]))
            area = rectangle_union_area(rects)
            self.assertEqual(area, grid_area(rects), rects)
            if len(rects) <= 6:
                self.assertEqual(area, inclusion_exclusion_area(rects), rects)

    def test_against_unit_squares(self):
        rng = random.Random(9)
        for _ in range(400):
            rects = random_rectangles(rng, rng.randint(1, 7), 6)
            self.assertEqual(rectangle_union_area(rects), unit_square_count(rects), rects)

    def test_errors(self):
        with self.assertRaisesRegex(ValueError, r"rectangle 1 \(3, 0, 1, 4\) has x1 > x2 or y1 > y2"):
            rectangle_union_area([(0, 0, 1, 1), (3, 0, 1, 4)])
        with self.assertRaises(ValueError):
            rectangle_union_area([(0, 4, 1, 0)])
        with self.assertRaises(TypeError):
            rectangle_union_area([(0, 0, 1.5, 1)])

    def test_the_bound_of_the_other_languages_and_beyond(self):
        self.assertEqual(rectangle_union_area([(-B, -B, B, B)]), 4 * 10**18)  # the largest: fits in 64 bits
        self.assertLess(4 * 10**18, 2**63 - 1)
        self.assertEqual(rectangle_union_area([(-B, -B, 0, 0), (0, 0, B, B), (-B, 0, 0, B), (-B, -B, B, -B)]), 3 * 10**18)
        huge = 10**20
        self.assertEqual(rectangle_union_area([(0, 0, huge, huge), (huge, 0, 2 * huge, 1)]), huge * huge + huge)


class TestWork(unittest.TestCase):
    """Count the events, the pair tests, the comparisons and the tree visits."""

    def count(self, owner, name, run):
        calls = []
        real = getattr(owner, name)

        def counted(*args):
            calls.append(args)
            return real(*args)

        setattr(owner, name, counted)
        try:
            result = run()
        finally:
            setattr(owner, name, real)
        return result, len(calls)

    def test_the_counts_in_the_result_are_the_calls(self):
        rng = random.Random(10)
        for _ in range(200):
            segs = random_segments(rng, rng.randint(0, 12), 8)
            result, compares = self.count(module, "_compare", lambda: shamos_hoey(segs))
            self.assertEqual(result.comparisons, compares)
            _, checks = self.count(module, "segments_intersect", lambda: shamos_hoey(segs))
            self.assertEqual(result.checks, checks)

    def test_at_most_three_pair_tests_per_segment(self):
        # Without an intersection every event runs: 2n events, at most 2 tests per insert and
        # 1 per removal; all pairs would be n(n - 1) / 2.
        rng = random.Random(11)
        for n in [10, 100, 1000]:
            result = shamos_hoey(stacked_segments(rng, n))
            self.assertIsNone(result.pair)
            self.assertEqual(result.events, 2 * n)
            self.assertLessEqual(result.checks, 3 * n)
            self.assertGreater(result.checks, 1.5 * n)  # these overlap a lot: most inserts have two neighbours

    def test_comparisons_grow_like_n_log_n(self):
        # A status that is scanned in a line, or a tree that is not balanced, would make about
        # n^2 / 8 comparisons on these inputs.
        rng = random.Random(12)
        ratios = []
        for n in [500, 1000, 2000, 4000]:
            result = shamos_hoey(stacked_segments(rng, n))
            ratios.append(result.comparisons / (n * math.log2(n)))
        for r in ratios:
            self.assertGreater(r, 1.5)
            self.assertLess(r, 3.0)

    def test_the_treap_has_the_same_shape_every_time(self):
        segs = stacked_segments(random.Random(13), 300)
        counts = {shamos_hoey(segs).comparisons for _ in range(3)}
        self.assertEqual(len(counts), 1)

    def test_the_treap_keeps_its_order_and_heap(self):
        rng = random.Random(14)
        segs = [module._oriented(s) for s in stacked_segments(rng, 200)]
        status = module._StatusTreap(segs)
        present = []

        def check(node, lo, hi):
            if node is None:
                return 0
            if node.left is not None:
                self.assertGreaterEqual(node.priority, node.left.priority)
            if node.right is not None:
                self.assertGreaterEqual(node.priority, node.right.priority)
            return 1 + check(node.left, lo, hi) + check(node.right, lo, hi)

        for x, kind, _y, i in module._events(segs):
            below, above = status.insert(i) if kind == module.INSERT else status.remove(i)
            if kind == module.INSERT:
                present.append(i)
            else:
                present.remove(i)
            order = status.in_order()
            self.assertEqual(sorted(order, key=lambda k: segs[k].a.y), order)  # bands: y order is height order
            self.assertEqual(check(status.root, None, None), len(present))
            self.assertEqual(status.size, len(present))
            if kind == module.INSERT:
                k = order.index(i)
                self.assertEqual((below, above), (order[k - 1] if k else None, order[k + 1] if k + 1 < len(order) else None))

    def test_union_visits_grow_like_n_log_n(self):
        # Each update enters at most 4 nodes per level of a tree over m - 1 elementary intervals.
        rng = random.Random(15)
        for n in [10, 100, 1000, 4000]:
            rects = random_rectangles(rng, n, 10**6)
            result = rectangle_union_sweep(rects)
            m = len({v for r in rects for v in (r[1], r[3])})
            levels = math.ceil(math.log2(m - 1)) + 1
            self.assertEqual(result.events, 2 * n)
            self.assertLessEqual(result.visits, 2 * n * 4 * levels)
            self.assertGreater(result.visits, 2 * n * levels / 2)


class TestPinned(unittest.TestCase):
    def test_named_cases(self):
        for segs, pair, events, checks, comparisons in PINNED_SEGMENTS:
            self.assertEqual(shamos_hoey(segs), SweepResult(pair, events, checks, comparisons), segs)
            self.assertEqual(pair is not None, bool(brute_force_pairs(segs)), segs)
        for rects, area, events, visits in PINNED_RECTANGLES:
            self.assertEqual(rectangle_union_sweep(rects), UnionResult(area, events, visits), rects)

    def test_random_cases_are_reproducible(self):
        segment_sets, rectangle_sets = random_pinned_cases()
        self.assertEqual(len(PINNED_SEGMENTS) + len(segment_sets) + len(PINNED_RECTANGLES) + len(rectangle_sets), 44)
        self.assertEqual((segment_sets, rectangle_sets), random_pinned_cases())
        for segs in segment_sets:
            self.assertEqual(find_intersecting_pair(segs) is not None, bool(brute_force_pairs(segs)))
        for rects in rectangle_sets:
            self.assertEqual(rectangle_union_area(rects), grid_area(rects))


if __name__ == "__main__":
    unittest.main()
