"""
Unit tests for the Bentley-Ottmann sweep.

The sweep is checked against an exact brute force that shares no code with it: every pair of
segments is intersected as a pair of line equations (fractions), the points are collected in a
set, and every segment is then tested against every point. The random sets sit on small grids,
where the degenerate cases are frequent, and the test counts how often each of them occurred:
shared ends, vertical and horizontal segments, three or more segments through a point, collinear
overlaps, segments of length 0 and repeated segments. After every event the status must list
the segments in the order of their exact heights just right of the line. Named cases pin each
rule of the topic README. One test rounds the crossings to doubles and shows the wrong answer
that follows. The work (events, pair tests, comparisons) is counted on three families of inputs
with no crossing, about n and exactly n^2 / 4, and compared with the n(n - 1) / 2 tests of all
pairs. The values the C++ and Go tests pin come from this module.
"""

import math
import random
import unittest
from collections import Counter
from fractions import Fraction

import bentley_ottmann as module
from bentley_ottmann import (
    EventPoint,
    Intersection,
    Point,
    Segment,
    SweepResult,
    bentley_ottmann,
    find_intersections,
)

B = 10**6  # the coordinate bound of the C++ and Go versions


# ---------- independent reference (it shares no code with the module) ----------


def contains(s, p):
    """p on the closed segment s: zero cross product, and inside the bounding box."""
    (ax, ay), (bx, by) = s
    return (bx - ax) * (p[1] - ay) == (by - ay) * (p[0] - ax) and min(ax, bx) <= p[0] <= max(ax, bx) and min(ay, by) <= p[1] <= max(ay, by)


def shared(s, t):
    """What the closed segments s and t have in common: [] for nothing, [p] for one point, and
    [p, q] for the two ends of a collinear overlap. By Cramer's rule on the two line equations
    a x + b y = c."""
    (p1, p2), (p3, p4) = s, t
    a1, b1 = p2[1] - p1[1], p1[0] - p2[0]
    a2, b2 = p4[1] - p3[1], p3[0] - p4[0]
    c1, c2 = a1 * p1[0] + b1 * p1[1], a2 * p3[0] + b2 * p3[1]
    det = a1 * b2 - a2 * b1
    if det != 0:
        p = (Fraction(c1 * b2 - c2 * b1, det), Fraction(a1 * c2 - a2 * c1, det))
        return [p] if contains(s, p) and contains(t, p) else []
    # Parallel, or one of them is a point: the shared part, if any, ends at ends of s or t.
    return sorted({(Fraction(e[0]), Fraction(e[1])) for e in (p1, p2, p3, p4) if contains(s, e) and contains(t, e)})


def brute_force(segments):
    """Every intersection by testing all n(n - 1) / 2 pairs, in the format of the sweep."""
    points = set()
    for i in range(len(segments)):
        for j in range(i + 1, len(segments)):
            points.update(shared(segments[i], segments[j]))
    return [(x, y, tuple(i for i, s in enumerate(segments) if contains(s, (x, y)))) for x, y in sorted(points)]


def plain(intersections):
    return [tuple(r) for r in intersections]


# ---------- inputs ----------


def random_segments(rng, n, span):
    """n random closed segments on a (span + 1) x (span + 1) grid, a few of length 0, now and
    then with a repeated one (given the other way round)."""
    segs = []
    for _ in range(n):
        a = (rng.randint(0, span), rng.randint(0, span))
        b = a if rng.random() < 0.07 else (rng.randint(0, span), rng.randint(0, span))
        segs.append((a, b))
    if segs and rng.random() < 0.15:
        a, b = rng.choice(segs)
        segs.append((b, a))
    return segs


class Lcg:
    """A small generator that the C++ and Go tests have too, so the three count the work on the
    same inputs."""

    def __init__(self, seed):
        self.state = seed

    def range(self, lo, hi):
        self.state = (self.state * 6364136223846793005 + 1442695040888963407) % 2**64
        return lo + (self.state >> 33) % (hi - lo + 1)

    def shuffled(self, n):
        out = list(range(n))
        for k in range(n - 1, 0, -1):
            j = self.range(0, k)
            out[k], out[j] = out[j], out[k]
        return out


def apart(seed, n):
    """k = 0: every segment in its own horizontal band, with overlapping x ranges."""
    rng = Lcg(seed)
    segs = []
    for band in rng.shuffled(n):
        x = rng.range(0, B // 2)
        segs.append(((x, 3 * band), (x + rng.range(1, B // 2), 3 * band + 1)))
    return segs


def scattered(seed, n):
    """k about n: random segments whose reach shrinks like 1 / sqrt(n)."""
    rng = Lcg(seed)
    reach = min(B // 2, math.isqrt(27 * B * B // (4 * n)))
    segs = []
    for _ in range(n):
        x, y = rng.range(-B // 2, B // 2), rng.range(-B // 2, B // 2)
        dx = rng.range(-reach, reach)
        segs.append(((x, y), (x + dx, y + rng.range(-reach, reach))))
    return segs


def crossed(seed, n):
    """k = n^2 / 4: n / 2 flat segments from side to side, each crossing n / 2 steep ones."""
    rng = Lcg(seed)
    gap = 2 * B // (n // 2)
    segs = []
    for steep in (False, True):
        for band in rng.shuffled(n // 2):
            u = -B + band * gap + rng.range(0, gap // 2)
            v = -B + band * gap + rng.range(0, gap // 2)
            segs.append(((u, -B), (v, B)) if steep else ((-B, u), (B, v)))
    return segs


# ---------- the cases the C++ and Go tests pin ----------

NAMED = {
    "worked example": [((0, 0), (8, 4)), ((0, 3), (3, 2)), ((1, 6), (8, 1)), ((2, 0), (7, 6))],
    "worked example, ends swapped": [((8, 4), (0, 0)), ((3, 2), (0, 3)), ((8, 1), (1, 6)), ((7, 6), (2, 0))],
    "three through one point": [((0, 0), (4, 4)), ((0, 4), (4, 0)), ((0, 2), (4, 2))],
    "vertical and shared ends": [((3, 0), (3, 6)), ((0, 1), (3, 3)), ((3, 3), (6, 1)), ((1, 6), (6, 4))],
    "a plain crossing": [((0, 0), (4, 4)), ((0, 4), (4, 0))],
    "no crossing": [((0, 0), (4, 0)), ((0, 1), (4, 2)), ((1, 3), (3, 3))],
    "end to start": [((0, 0), (2, 0)), ((2, 0), (3, 1))],
    "a T-junction": [((0, 0), (4, 0)), ((2, 0), (2, 3))],
    "a fan from one point": [((0, 0), (4, 1)), ((0, 0), (1, 4)), ((0, 0), (3, 3)), ((0, 0), (0, 5)), ((0, 0), (2, -3))],
    "a star through one point": [((-3, 0), (3, 0)), ((0, -3), (0, 3)), ((-3, -3), (3, 3)), ((-3, 3), (3, -3)), ((0, 0), (5, 2))],
    "overlap": [((0, 0), (4, 2)), ((2, 1), (6, 3))],
    "overlap, one inside the other": [((0, 0), (6, 3)), ((2, 1), (4, 2))],
    "overlap crossed by a third": [((0, 0), (6, 0)), ((2, 0), (8, 0)), ((3, 2), (5, -2))],
    "collinear, touching": [((0, 0), (1, 0)), ((1, 0), (2, 0))],
    "collinear, apart": [((0, 0), (1, 0)), ((2, 0), (3, 0))],
    "equal segments": [((0, 0), (2, 1)), ((5, 5), (6, 6)), ((2, 1), (0, 0))],
    "vertical overlap": [((1, 0), (1, 3)), ((1, 2), (1, 5)), ((0, 4), (2, 4))],
    "crossings on a vertical": [((2, 0), (2, 6)), ((0, 5), (4, 4)), ((0, 1), (4, 2)), ((0, 3), (4, 3))],
    "a point on a segment": [((0, 0), (4, 4)), ((2, 2), (2, 2)), ((3, 1), (3, 1))],
    "a point twice": [((3, 3), (3, 3)), ((3, 3), (3, 3))],
    "empty": [],
    "one segment": [((0, 0), (1, 1))],
    "where doubles fail": [((3, 0), (1, 2)), ((2, 3), (3, 1)), ((0, 0), (3, 2))],
    "the bound": [((-B, -B), (B, B)), ((-B, B), (B, -B))],
    "the bound, large fractions": [((-B, -B), (B, B - 1)), ((-B, B), (B - 1, -B)), ((-B, 1 - B), (B, B)), ((1 - B, B), (B, 1 - B))],
}


def pinned_cases():
    """(name, segments) of every pinned case: the named ones, then random sets on small grids
    and two with coordinates up to the bound."""
    rng = random.Random(20270101)
    cases = list(NAMED.items())
    for k in range(14):
        cases.append((f"random {k}", random_segments(rng, rng.randint(3, 7), rng.choice([2, 3, 4, 6]))))
    for k in range(3):
        segs = [((-B + rng.randint(0, 99), rng.randint(-B, B)), (B - rng.randint(0, 99), rng.randint(-B, B))) for _ in range(5)]
        cases.append((f"large {k}", segs))
    return cases


# (family, n): (k, events, pair tests, comparisons) with seed 1.
PINNED_WORK = {
    ("apart", 64): (0, 128, 171, 982),
    ("apart", 1024): (0, 2048, 3044, 32110),
    ("scattered", 64): (41, 169, 228, 1037),
    ("scattered", 1024): (1110, 3158, 5159, 34570),
    ("crossed", 16): (64, 96, 127, 568),
    ("crossed", 128): (4096, 4352, 8191, 56548),
}


class TestSweep(unittest.TestCase):
    def check(self, segments, expected):
        """The sweep finds exactly `expected`, a list of (x, y, indices)."""
        self.assertEqual(plain(find_intersections(segments)), [(Fraction(x), Fraction(y), s) for x, y, s in expected])

    def test_the_worked_example(self):
        segs = NAMED["worked example"]
        result = bentley_ottmann(segs)
        self.assertIsInstance(result, SweepResult)
        self.assertEqual(
            result.intersections,
            [
                Intersection(Fraction(24, 7), Fraction(12, 7), (0, 3)),
                Intersection(Fraction(319, 67), Fraction(222, 67), (2, 3)),
                Intersection(Fraction(94, 17), Fraction(47, 17), (0, 2)),
            ],
        )
        self.assertEqual((result.events, result.checks, result.comparisons), (11, 7, 30))
        self.assertEqual(find_intersections([Segment(Point(*a), Point(*b)) for a, b in segs]), result.intersections)

    def test_every_named_case_against_the_brute_force(self):
        for name, segs in pinned_cases():
            self.assertEqual(plain(find_intersections(segs)), brute_force(segs), name)

    def test_touching_counts(self):
        self.check(NAMED["end to start"], [(2, 0, (0, 1))])
        self.check(NAMED["a T-junction"], [(2, 0, (0, 1))])
        self.check(NAMED["no crossing"], [])

    def test_a_point_with_several_segments_is_reported_once(self):
        self.check(NAMED["three through one point"], [(2, 2, (0, 1, 2))])
        self.check(NAMED["a fan from one point"], [(0, 0, (0, 1, 2, 3, 4))])
        self.check(NAMED["a star through one point"], [(0, 0, (0, 1, 2, 3, 4))])

    def test_a_vertical_segment_is_reported_from_bottom_to_top(self):
        self.check(NAMED["crossings on a vertical"], [(2, Fraction(3, 2), (0, 2)), (2, 3, (0, 3)), (2, Fraction(9, 2), (0, 1))])
        self.check(NAMED["vertical and shared ends"], [(3, 3, (0, 1, 2)), (3, Fraction(26, 5), (0, 3))])

    def test_an_overlap_is_reported_by_its_two_ends(self):
        self.check(NAMED["overlap"], [(2, 1, (0, 1)), (4, 2, (0, 1))])
        self.check(NAMED["overlap, one inside the other"], [(2, 1, (0, 1)), (4, 2, (0, 1))])
        self.check(NAMED["equal segments"], [(0, 0, (0, 2)), (2, 1, (0, 2))])
        self.check(NAMED["vertical overlap"], [(1, 2, (0, 1)), (1, 3, (0, 1)), (1, 4, (1, 2))])
        self.check(NAMED["collinear, touching"], [(1, 0, (0, 1))])
        self.check(NAMED["collinear, apart"], [])
        # A third segment crosses the shared part at (4, 0): that point lists all three.
        self.check(NAMED["overlap crossed by a third"], [(2, 0, (0, 1)), (4, 0, (0, 1, 2)), (6, 0, (0, 1))])
        # A third segment ends inside the shared part: reported too.
        self.check([((0, 0), (6, 0)), ((2, 0), (8, 0)), ((3, 0), (3, 2))], [(2, 0, (0, 1)), (3, 0, (0, 1, 2)), (6, 0, (0, 1))])

    def test_segments_of_length_zero(self):
        self.check(NAMED["a point on a segment"], [(2, 2, (0, 1))])
        self.check(NAMED["a point twice"], [(3, 3, (0, 1))])
        self.check([((0, 0), (4, 4)), ((4, 4), (4, 4)), ((0, 0), (0, 0))], [(0, 0, (0, 2)), (4, 4, (0, 1))])
        self.check([((1, 1), (1, 1))], [])

    def test_empty_and_one(self):
        self.assertEqual(bentley_ottmann([]), SweepResult([], 0, 0, 0))
        result = bentley_ottmann([((0, 0), (1, 1))])
        self.assertEqual((result.intersections, result.events, result.checks), ([], 2, 0))

    def test_against_brute_force_on_random_degenerate_sets(self):
        rng = random.Random(1)
        seen = Counter()
        for _ in range(4000):
            segs = random_segments(rng, rng.randint(0, 9), rng.choice([1, 2, 2, 3, 4, 6]))
            expected = brute_force(segs)
            result = bentley_ottmann(segs)
            self.assertEqual(plain(result.intersections), expected, segs)
            # One event per distinct point: the queue drops repeated ends and crossings.
            points = {e for s in segs for e in s} | {(x, y) for x, y, _ in expected}
            self.assertEqual(result.events, len(points), segs)
            self.assertLessEqual(result.checks, 2 * result.events)
            for kind, present in degenerate_kinds(segs, expected).items():
                seen[kind] += present
        for kind in ("shared end", "vertical", "horizontal", "three through a point", "overlap", "length 0", "repeated"):
            self.assertGreater(seen[kind], 400, seen)

    def test_any_order_of_the_input_and_of_the_ends(self):
        rng = random.Random(2)
        for _ in range(1500):
            segs = random_segments(rng, rng.randint(2, 8), rng.choice([2, 3, 4]))
            expected = plain(find_intersections(segs))
            order = rng.sample(range(len(segs)), len(segs))  # the new k-th segment is the old order[k]
            moved = [segs[i][::-1] if rng.random() < 0.5 else segs[i] for i in order]
            back = [(x, y, tuple(sorted(order[k] for k in s))) for x, y, s in find_intersections(moved)]
            self.assertEqual(back, expected, segs)
            self.assertEqual(plain(find_intersections([(b, a) for a, b in segs])), expected, segs)

    def test_the_status_has_the_order_just_right_of_the_event(self):
        # After every event p, the status must hold exactly the segments with left end <= p <
        # right end, by their exact height at p.x (a vertical one: the height of p). Segments
        # that meet at p.x are in the order they have right of it, by slope, if the event there
        # is over, and in the order they have left of it if it is still to come (above p).
        rng = random.Random(3)
        states = 0
        real = module._StatusTreap

        class Watched(real):
            def cut(self, p):
                self.p = (Fraction(p.x, p.w), Fraction(p.y, p.w))
                return super().cut(p)

            def join(self, order):
                nonlocal states
                super().join(order)
                states += 1
                x, y = self.p
                keys = {}
                for i, (a, b) in enumerate(self.segs):
                    if a <= self.p < b:
                        slope = math.inf if a.x == b.x else Fraction(b.y - a.y, b.x - a.x)
                        height = y if a.x == b.x else a.y + slope * (x - a.x)
                        keys[i] = (height, slope if height <= y else -slope, i)
                assert self.in_order() == sorted(keys, key=keys.get), (self.segs, self.p)
                assert heap_ordered(self.low)

        module._StatusTreap = Watched
        try:
            for _ in range(1500):
                bentley_ottmann(random_segments(rng, rng.randint(2, 9), rng.choice([2, 3, 4, 6])))
        finally:
            module._StatusTreap = real
        self.assertGreater(states, 10000)

    def test_coordinates_must_be_integers(self):
        with self.assertRaises(TypeError):
            find_intersections([((0, 0), (1.5, 0))])
        with self.assertRaises(TypeError):
            find_intersections([((0, 0), (1, "1"))])

    def test_any_size_of_integer(self):
        huge = 10**30
        self.check([((0, 0), (huge, huge)), ((0, huge), (huge, 0))], [(huge // 2, huge // 2, (0, 1))])


class TestExactness(unittest.TestCase):
    def run_with_rounded_crossings(self, segments):
        """The same sweep, except that the coordinates of every crossing are rounded to doubles."""
        exact_crossing, exact_fraction = module._crossing, module.Fraction

        def rounded(s, t):
            q = exact_crossing(s, t)
            return None if q is None else EventPoint(q.x / q.w, q.y / q.w, 1)

        module._crossing, module.Fraction = rounded, lambda num, den: num / den
        try:
            return plain(find_intersections(segments))
        finally:
            module._crossing, module.Fraction = exact_crossing, exact_fraction

    def test_rounded_crossings_give_a_wrong_answer(self):
        # Three segments on the grid 0..3. The exact sweep finds two points. 9/5 and 6/5 are not
        # doubles, so the rounded event is next to the two segments and not on them: the sweep
        # finds nothing to swap there, and in the wrong order that is left it reports, as its
        # only answer, (3, 2), where segment 2 ends and no other segment passes.
        segs = NAMED["where doubles fail"]
        self.assertEqual(
            plain(find_intersections(segs)),
            [(Fraction(9, 5), Fraction(6, 5), (0, 2)), (Fraction(21, 8), Fraction(7, 4), (1, 2))],
        )
        self.assertEqual(self.run_with_rounded_crossings(segs), [(3.0, 2.0, (0, 1, 2))])
        self.assertEqual([contains(s, (3, 2)) for s in segs], [False, False, True])

    def test_rounding_is_harmless_when_the_crossings_are_doubles(self):
        segs = NAMED["three through one point"]
        self.assertEqual(self.run_with_rounded_crossings(segs), [(2.0, 2.0, (0, 1, 2))])

    def test_two_points_that_a_tolerance_would_merge(self):
        # Two steep segments cross y = 0 at 1/2 and 1000000/1999999, 2.5 * 10^-7 apart.
        found = find_intersections([((0, 0), (1, 0)), ((0, -1), (1, 1)), ((0, -B), (1, B - 1))])
        self.assertEqual([p.x for p in found if p.y == 0], [Fraction(1, 2), Fraction(B, 2 * B - 1)])
        self.assertLess(found[1].x - found[0].x, Fraction(3, 10**7))

    def test_an_event_point_is_reduced_and_ordered(self):
        s, t = Segment(Point(0, 0), Point(8, 4)), Segment(Point(1, 6), Point(8, 1))
        self.assertEqual(module._crossing(s, t), EventPoint(94, 47, 17))
        self.assertEqual(module._crossing(t, s), EventPoint(94, 47, 17))
        self.assertEqual(module._crossing(Segment(Point(0, 0), Point(4, 4)), Segment(Point(0, 4), Point(4, 0))), EventPoint(2, 2, 1))
        rng = random.Random(4)
        points = [EventPoint(rng.randint(-9, 9), rng.randint(-9, 9), rng.randint(1, 9)) for _ in range(150)]
        for p in points:
            for q in points:
                exact = (Fraction(p.x, p.w), Fraction(p.y, p.w)) < (Fraction(q.x, q.w), Fraction(q.y, q.w))
                self.assertEqual(p < q, exact)

    def test_the_bound_of_the_other_languages(self):
        # |x|, |y| <= B: d <= 8 B^2, a numerator <= 8 B^3 < 2^63, and a product of a numerator
        # and a denominator <= 64 B^5 < 2^127.
        self.assertLess(8 * B**3, 2**63)
        self.assertLess(64 * B**5, 2**127)
        # The comparison of a point with a segment: three products, each below 2^127 / 3.
        self.assertLess(3 * 32 * B**4, 2**127)
        # The largest d: the two diagonals of the square. The point itself reduces to (0, 0).
        r, q = (2 * B, 2 * B), (2 * B, -2 * B)
        self.assertEqual(abs(r[0] * q[1] - r[1] * q[0]), 8 * B**2)
        largest_w = largest_x = 0
        rng = random.Random(5)
        for _ in range(3000):
            # Near-diagonals that cross near a corner.
            a = Segment(Point(-B, rng.randint(-B, 99 - B)), Point(B, rng.randint(B - 99, B)))
            b = Segment(Point(rng.randint(B - 99999, B - 1), B), Point(B, rng.randint(-B, B)))
            p = module._crossing(*map(module._oriented, (a, b)))
            if p is not None:
                largest_w, largest_x = max(largest_w, p.w), max(largest_x, abs(p.x), abs(p.y))
        self.assertLessEqual(largest_w, 8 * B**2)
        self.assertLessEqual(largest_x, 8 * B**3)
        self.assertGreater(largest_x, 10**18)


class TestWork(unittest.TestCase):
    """Count the events, the pair tests and the comparisons."""

    def test_the_counts_grow_like_the_bound(self):
        # Comparisons per event stay below a multiple of log2(n): losing the balance of the
        # treap, or testing more than neighbours, fails here.
        for family, sizes in ((apart, (64, 256, 1024)), (scattered, (64, 256, 1024)), (crossed, (16, 64))):
            for n in sizes:
                result = bentley_ottmann(family(1, n))
                k = len(result.intersections)
                self.assertLessEqual(result.events, 2 * n + k)
                self.assertLessEqual(result.checks, 2 * result.events)
                self.assertLess(result.comparisons, 2.5 * result.events * math.log2(n), (family.__name__, n))

    def test_the_pinned_counts(self):
        for (name, n), expected in PINNED_WORK.items():
            r = bentley_ottmann(globals()[name](1, n))
            self.assertEqual((len(r.intersections), r.events, r.checks, r.comparisons), expected, (name, n))

    def test_the_families_have_the_crossings_they_claim(self):
        self.assertEqual(find_intersections(apart(1, 100)), [])
        self.assertEqual(len(find_intersections(crossed(1, 40))), 400)
        self.assertTrue(0.5 < len(find_intersections(scattered(1, 400))) / 400 < 1.5)

    def test_where_all_pairs_does_less(self):
        # Work of the sweep (pair tests + comparisons), averaged over 20 seeds, against the
        # n(n - 1) / 2 tests of all pairs.
        def ratio(family, n):
            total = 0
            for seed in range(1, 21):
                r = bentley_ottmann(family(seed, n))
                total += r.checks + r.comparisons
            return total / 20 / (n * (n - 1) / 2)

        self.assertGreater(ratio(apart, 24), 1)
        self.assertLess(ratio(apart, 40), 1)
        self.assertGreater(ratio(scattered, 32), 1)
        self.assertLess(ratio(scattered, 56), 1)
        self.assertGreater(ratio(crossed, 16), 5)
        self.assertGreater(ratio(crossed, 32), 5)

    def test_the_lists_are_short_without_overlaps(self):
        # m, the total length of the index lists over every event, is at most 12 n + 6 k if no
        # two segments overlap (the events and the pieces between them form a planar graph).
        rng = random.Random(6)
        checked = 0
        for _ in range(2000):
            segs = random_segments(rng, rng.randint(2, 9), rng.choice([2, 3, 4, 6]))
            if any(len(shared(s, t)) == 2 for i, s in enumerate(segs) for t in segs[:i]):
                continue
            checked += 1
            found = find_intersections(segs)
            self.assertLessEqual(sum(len(r.segments) for r in found), 12 * len(segs) + 6 * len(found))
        self.assertGreater(checked, 300)
        # With overlaps it is not: 20 copies of one segment crossed by 20 others.
        segs = [((0, 0), (100, 0))] * 20 + [((x, -1), (x, 1)) for x in range(1, 21)]
        found = find_intersections(segs)
        self.assertEqual((len(found), sum(len(r.segments) for r in found)), (22, 2 * 20 + 20 * 21))


def heap_ordered(node):
    """No node of the treap has a child of a larger priority."""
    if node is None:
        return True
    return all(c is None or (c.priority <= node.priority and heap_ordered(c)) for c in (node.left, node.right))


def degenerate_kinds(segs, expected):
    """Which of the degenerate cases a set has."""
    ends = Counter(e for s in segs for e in set(s))
    return {
        "shared end": any(c > 1 for c in ends.values()),
        "vertical": any(a != b and a[0] == b[0] for a, b in segs),
        "horizontal": any(a != b and a[1] == b[1] for a, b in segs),
        "three through a point": any(len(s) > 2 for _, _, s in expected),
        "overlap": any(len(shared(s, t)) == 2 for i, s in enumerate(segs) for t in segs[:i]),
        "length 0": any(a == b for a, b in segs),
        "repeated": len({tuple(sorted(s)) for s in segs}) < len(segs),
    }


if __name__ == "__main__":
    unittest.main()
