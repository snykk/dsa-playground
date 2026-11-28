"""
Unit tests for polygon area and point in polygon.

The area is checked against two independent computations: triangle fans from every vertex,
and Pick's theorem with the lattice points counted one by one. Both point tests are checked
against an independent winding number, the sum of the angles the edges subtend at the point,
on seeded random polygons, simple and self-intersecting, at every lattice and half-lattice
point around them. Points on the boundary are tested on every vertex and on every lattice
point of every edge. Named cases pin the half-open rule on rays through vertices and along
horizontal edges, the pentagram where the even-odd and nonzero rules disagree, and every
degenerate polygon. Two tests count the work, and the values the C++ and Go tests pin come
from this module.
"""

import math
import random
import unittest
from fractions import Fraction

import polygon_area_and_point_in_polygon as module
from polygon_area_and_point_in_polygon import (
    Location,
    Point,
    cross_product,
    point_in_polygon,
    point_in_polygon_nonzero,
    point_on_segment,
    polygon_area2,
    polygon_orientation,
    winding_number,
)

IN, OUT, ON = Location.INSIDE, Location.OUTSIDE, Location.BOUNDARY
B = 10**9  # the coordinate bound of the C++ and Go versions

SQUARE = [(0, 0), (4, 0), (4, 4), (0, 4)]
DIAMOND = [(2, 0), (4, 2), (2, 4), (0, 2)]
L_SHAPE = [(0, 0), (4, 0), (4, 2), (2, 2), (2, 4), (0, 4)]
STAR = [(0, 5), (-3, -4), (5, 1), (-5, 1), (3, -4)]  # a pentagram, counterclockwise
BOWTIE = [(0, 0), (4, 4), (4, 0), (0, 4)]  # a figure eight: the right loop is clockwise


# ---------- independent references (they share no code with the module) ----------


def cross(o, a, b):
    return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])


def dot(o, a, b):
    return (a[0] - o[0]) * (b[0] - o[0]) + (a[1] - o[1]) * (b[1] - o[1])


def on_segment_by_dot(p, a, b):
    """p is on segment ab: collinear, and a and b are not on the same side of p."""
    return cross(a, b, p) == 0 and dot(p, a, b) <= 0


def on_boundary(p, pts):
    n = len(pts)
    return any(on_segment_by_dot(p, pts[i], pts[(i + 1) % n]) for i in range(n))


def winding_by_angles(p, pts):
    """The winding number as the sum of the signed angles a -> p -> b over the edges, divided
    by 2 pi. Valid when p is not on the boundary (no edge passes through p)."""
    total = 0.0
    n = len(pts)
    for i in range(n):
        a, b = pts[i], pts[(i + 1) % n]
        total += math.atan2(cross(p, a, b), dot(p, a, b))
    turns = total / (2 * math.pi)
    rounded = round(turns)
    assert abs(turns - rounded) < 1e-6, (p, pts, turns)
    return rounded


def fan_area2(pts, k):
    """Twice the signed area as a fan of triangles from vertex k."""
    n = len(pts)
    return sum(cross(pts[k], pts[(k + i) % n], pts[(k + i + 1) % n]) for i in range(1, n - 1))


def segments_touch(p1, p2, p3, p4):
    """Do the closed segments p1p2 and p3p4 share a point? Orientation signs, then the
    collinear cases (Line Intersection's test, written again on tuples)."""
    d1, d2 = cross(p3, p4, p1), cross(p3, p4, p2)
    d3, d4 = cross(p1, p2, p3), cross(p1, p2, p4)
    if ((d1 > 0) != (d2 > 0)) and d1 != 0 and d2 != 0 and ((d3 > 0) != (d4 > 0)) and d3 != 0 and d4 != 0:
        return True
    return (
        (d1 == 0 and on_segment_by_dot(p1, p3, p4))
        or (d2 == 0 and on_segment_by_dot(p2, p3, p4))
        or (d3 == 0 and on_segment_by_dot(p3, p1, p2))
        or (d4 == 0 and on_segment_by_dot(p4, p1, p2))
    )


def is_simple(pts):
    """Distinct vertices, edges that meet only where consecutive edges share a vertex."""
    n = len(pts)
    if n < 3 or len(set(pts)) != n:
        return False
    edges = [(pts[i], pts[(i + 1) % n]) for i in range(n)]
    for i in range(n):
        for j in range(i + 1, n):
            if j == i + 1 or (i == 0 and j == n - 1):
                shared = edges[i][1] if j == i + 1 else edges[i][0]
                u = edges[i][0] if j == i + 1 else edges[i][1]
                w = edges[j][1] if j == i + 1 else edges[j][0]
                if cross(u, shared, w) == 0 and dot(shared, u, w) > 0:
                    return False  # the two edges fold back over each other
            elif segments_touch(*edges[i], *edges[j]):
                return False
    return True


def random_simple_polygon(rng, n, span):
    """Distinct lattice points sorted by angle around their mean: star-shaped, kept if simple."""
    while True:
        pts = set()
        while len(pts) < n:
            pts.add((rng.randint(-span, span), rng.randint(-span, span)))
        pts = list(pts)
        cx = sum(p[0] for p in pts) / n
        cy = sum(p[1] for p in pts) / n
        pts.sort(key=lambda p: (math.atan2(p[1] - cy, p[0] - cx), (p[0] - cx) ** 2 + (p[1] - cy) ** 2))
        if rng.random() < 0.5:
            pts.reverse()
        if is_simple(pts):
            return pts


def random_polygon(rng, n, span):
    """Any lattice points in any order: usually self-intersecting, sometimes repeated."""
    return [(rng.randint(-span, span), rng.randint(-span, span)) for _ in range(n)]


def edge_lattice_points(a, b):
    """Every lattice point of the segment ab, ends included."""
    g = math.gcd(b[0] - a[0], b[1] - a[1])
    if g == 0:
        return [a]
    step = ((b[0] - a[0]) // g, (b[1] - a[1]) // g)
    return [(a[0] + k * step[0], a[1] + k * step[1]) for k in range(g + 1)]


def box_points(pts, margin=1):
    xs = [p[0] for p in pts]
    ys = [p[1] for p in pts]
    return [(x, y) for x in range(min(xs) - margin, max(xs) + margin + 1) for y in range(min(ys) - margin, max(ys) + margin + 1)]


def doubled(pts):
    return [(2 * x, 2 * y) for x, y in pts]


def winding_or_none(p, polygon):
    try:
        return winding_number(p, polygon)
    except ValueError:
        return None


# The values the C++ and Go tests pin, all computed by this module: polygon, twice the signed
# area, orientation, and per query point (point, even-odd rule, winding number or None on the
# boundary, nonzero rule).
PINNED = [
    ([(0, 0), (4, 0), (4, 4), (0, 4)], 32, 2, [((2, 2), IN, 1, IN), ((4, 1), ON, None, ON), ((5, 2), OUT, 0, OUT), ((-1, 0), OUT, 0, OUT), ((-1, 4), OUT, 0, OUT), ((0, 0), ON, None, ON)]),
    ([(0, 4), (4, 4), (4, 0), (0, 0)], -32, 1, [((2, 2), IN, -1, IN), ((3, 4), ON, None, ON), ((2, 5), OUT, 0, OUT)]),
    ([(0, 0), (3, 1), (1, 2)], 5, 2, [((1, 1), IN, 1, IN), ((3, 1), ON, None, ON), ((2, 1), IN, 1, IN), ((-1, 1), OUT, 0, OUT)]),
    ([(2, 0), (4, 2), (2, 4), (0, 2)], 16, 2, [((1, 2), IN, 1, IN), ((-1, 2), OUT, 0, OUT), ((-1, 0), OUT, 0, OUT), ((-1, 4), OUT, 0, OUT), ((3, 3), ON, None, ON), ((2, 2), IN, 1, IN)]),
    ([(0, 0), (4, 0), (4, 2), (2, 2), (2, 4), (0, 4)], 24, 2, [((1, 2), IN, 1, IN), ((-1, 2), OUT, 0, OUT), ((3, 2), ON, None, ON), ((5, 2), OUT, 0, OUT), ((3, 3), OUT, 0, OUT), ((1, 3), IN, 1, IN)]),
    ([(0, 5), (-3, -4), (5, 1), (-5, 1), (3, -4)], 74, 2, [((0, 0), OUT, 2, IN), ((0, 4), IN, 1, IN), ((0, 1), ON, None, ON), ((0, 6), OUT, 0, OUT), ((-3, 0), IN, 1, IN), ((-1, -1), OUT, 2, IN)]),
    ([(3, -4), (-5, 1), (5, 1), (-3, -4), (0, 5)], -74, 1, [((0, 0), OUT, -2, IN), ((0, 4), IN, -1, IN), ((0, -2), OUT, -2, IN)]),
    ([(0, 0), (4, 4), (4, 0), (0, 4)], 0, 0, [((1, 2), IN, 1, IN), ((3, 2), IN, -1, IN), ((2, 2), ON, None, ON), ((2, 1), OUT, 0, OUT), ((4, 2), ON, None, ON)]),
    ([], 0, 0, [((0, 0), OUT, 0, OUT)]),
    ([(3, 3)], 0, 0, [((3, 3), ON, None, ON), ((0, 0), OUT, 0, OUT), ((4, 3), OUT, 0, OUT)]),
    ([(0, 0), (4, 2)], 0, 0, [((2, 1), ON, None, ON), ((1, 1), OUT, 0, OUT), ((4, 2), ON, None, ON), ((6, 3), OUT, 0, OUT)]),
    ([(0, 0), (2, 0), (4, 0)], 0, 0, [((3, 0), ON, None, ON), ((5, 0), OUT, 0, OUT), ((1, 1), OUT, 0, OUT), ((-1, 0), OUT, 0, OUT)]),
    ([(0, 0), (4, 0), (4, 0), (4, 4), (0, 4), (0, 0)], 32, 2, [((2, 2), IN, 1, IN), ((4, 0), ON, None, ON), ((-1, 0), OUT, 0, OUT)]),
    ([(0, 0), (2, 0), (4, 0), (4, 4), (0, 4)], 32, 2, [((2, 0), ON, None, ON), ((2, 2), IN, 1, IN), ((-1, 0), OUT, 0, OUT)]),
    ([(0, 0), (4, 0), (4, 2), (6, 2), (4, 2), (4, 4), (0, 4)], 32, 2, [((5, 2), ON, None, ON), ((6, 2), ON, None, ON), ((7, 2), OUT, 0, OUT), ((2, 2), IN, 1, IN), ((3, 2), IN, 1, IN)]),
    ([(-B, -B), (B, -B), (B, B), (-B, B)], 8 * B * B, 2, [((0, 0), IN, 1, IN), ((B, 0), ON, None, ON), ((B - 1, B - 1), IN, 1, IN), ((-B, -B), ON, None, ON), ((0, B), ON, None, ON)]),
    ([(-B, -B), (B, -B), (B, B)], 4 * B * B, 2, [((0, 0), ON, None, ON), ((1, 0), IN, 1, IN), ((0, 1), OUT, 0, OUT), ((B - 1, B), OUT, 0, OUT), ((B, B - 1), ON, None, ON), ((B - 1, B - 2), IN, 1, IN)]),
]


def random_pinned_cases():
    """The random part of the pinned cases; regenerating it must give the literals in the C++
    and Go tests (the generator script checks that)."""
    rng = random.Random(20261128)
    cases = []
    for k in range(23):
        n = rng.randint(3, 8)
        poly = random_simple_polygon(rng, n, 6) if k % 2 == 0 else random_polygon(rng, n, 6)
        queries = [poly[rng.randrange(n)], rng.choice(edge_lattice_points(poly[0], poly[1]))]
        xs, ys = [v[0] for v in poly], [v[1] for v in poly]
        while len(queries) < 4:
            queries.append((rng.randint(min(xs), max(xs)), rng.randint(min(ys), max(ys))))
        cases.append((poly, queries))
    return cases


class TestArea(unittest.TestCase):
    def test_square_and_triangle(self):
        self.assertEqual(polygon_area2(SQUARE), 32)
        self.assertEqual(polygon_orientation(SQUARE), 2)
        triangle = [(0, 0), (3, 1), (1, 2)]
        self.assertEqual(polygon_area2(triangle), 5)  # the area is 2.5
        self.assertEqual(polygon_area2([Point(0, 0), Point(3, 1), Point(1, 2)]), 5)

    def test_shoelace_terms_of_the_square(self):
        terms = [module._shoelace_term(Point(*SQUARE[i]), Point(*SQUARE[(i + 1) % 4])) for i in range(4)]
        self.assertEqual(terms, [0, 16, 16, 0])

    def test_clockwise_negates_and_the_start_does_not_matter(self):
        rng = random.Random(1)
        for _ in range(200):
            poly = random_polygon(rng, rng.randint(0, 9), 8)
            area2 = polygon_area2(poly)
            self.assertEqual(polygon_area2(poly[::-1]), -area2)
            for s in range(len(poly)):
                self.assertEqual(polygon_area2(poly[s:] + poly[:s]), area2)
            self.assertEqual(polygon_orientation(poly), 0 if area2 == 0 else (2 if area2 > 0 else 1))
            self.assertEqual(polygon_orientation(poly[::-1]), {0: 0, 1: 2, 2: 1}[polygon_orientation(poly)])

    def test_translation_does_not_change_the_area(self):
        rng = random.Random(2)
        for _ in range(200):
            poly = random_polygon(rng, rng.randint(1, 9), 8)
            dx, dy = rng.randint(-50, 50), rng.randint(-50, 50)
            self.assertEqual(polygon_area2([(x + dx, y + dy) for x, y in poly]), polygon_area2(poly))

    def test_fan_from_every_vertex(self):
        rng = random.Random(3)
        for k in range(300):
            n = rng.randint(3, 10)
            poly = random_simple_polygon(rng, n, 8) if k % 2 else random_polygon(rng, n, 8)
            area2 = polygon_area2(poly)
            for v in range(n):
                self.assertEqual(fan_area2(poly, v), area2, (poly, v))

    def test_picks_theorem_with_a_lattice_count(self):
        # A simple lattice polygon with I lattice points inside and B on the boundary has
        # area I + B/2 - 1, so twice the area is 2I + B - 2. I is counted point by point with
        # the angle sum, B from the gcd of each edge.
        rng = random.Random(4)
        for _ in range(150):
            poly = random_simple_polygon(rng, rng.randint(3, 9), 7)
            interior = sum(1 for p in box_points(poly, 0) if not on_boundary(p, poly) and winding_by_angles(p, poly) != 0)
            n = len(poly)
            boundary = sum(math.gcd(poly[(i + 1) % n][0] - poly[i][0], poly[(i + 1) % n][1] - poly[i][1]) for i in range(n))
            self.assertEqual(abs(polygon_area2(poly)), 2 * interior + boundary - 2, poly)

    def test_degenerate_polygons_have_no_area(self):
        self.assertEqual(polygon_area2([]), 0)
        self.assertEqual(polygon_area2([(3, 3)]), 0)
        self.assertEqual(polygon_area2([(0, 0), (4, 2)]), 0)
        self.assertEqual(polygon_area2([(0, 0), (2, 0), (4, 0)]), 0)
        self.assertEqual(polygon_area2([(1, 1), (1, 1), (1, 1)]), 0)
        self.assertEqual(polygon_area2([(0, 0), (2, 2), (5, 5), (1, 1)]), 0)  # collinear, out of order
        for poly in ([], [(3, 3)], [(0, 0), (4, 2)], [(0, 0), (2, 0), (4, 0)]):
            self.assertEqual(polygon_orientation(poly), 0)

    def test_repeated_and_collinear_vertices_change_nothing(self):
        self.assertEqual(polygon_area2([(0, 0), (4, 0), (4, 0), (4, 4), (0, 4)]), 32)
        self.assertEqual(polygon_area2([(0, 0), (4, 0), (4, 4), (0, 4), (0, 0)]), 32)  # the first repeated at the end
        self.assertEqual(polygon_area2([(0, 0), (2, 0), (4, 0), (4, 4), (0, 4)]), 32)  # a vertex in the middle of an edge
        self.assertEqual(polygon_area2([(0, 0), (4, 0), (4, 2), (6, 2), (4, 2), (4, 4), (0, 4)]), 32)  # a spike of no width

    def test_figure_eight_cancels(self):
        self.assertEqual(polygon_area2(BOWTIE), 0)
        self.assertEqual(polygon_orientation(BOWTIE), 0)
        # The two loops have the same area and run opposite ways; each alone has area 4.
        self.assertEqual(polygon_area2([(2, 2), (0, 4), (0, 0)]), 8)  # the left loop, counterclockwise
        self.assertEqual(polygon_area2([(2, 2), (4, 4), (4, 0)]), -8)  # the right loop, clockwise

    def test_pentagram_counts_its_centre_twice(self):
        # Twice the signed area = 2 * (the five tips once + the inner pentagon twice)
        #                       = 2 * area(outline) + 2 * area(inner pentagon), with exact fractions.
        n = len(STAR)
        edges = [(STAR[i], STAR[(i + 1) % n]) for i in range(n)]

        def meet(e, f):
            (x1, y1), (x2, y2) = e
            (x3, y3), (x4, y4) = f
            den = (x1 - x2) * (y3 - y4) - (y1 - y2) * (x3 - x4)
            t = Fraction((x1 - x3) * (y3 - y4) - (y1 - y3) * (x3 - x4), den)
            return (x1 + t * (x2 - x1), y1 + t * (y2 - y1))

        def area2_of(pts):
            m = len(pts)
            return sum(pts[i][0] * pts[(i + 1) % m][1] - pts[(i + 1) % m][0] * pts[i][1] for i in range(m))

        # Edge i crosses edges i + 2 and i + 3; the inner vertex between tips i and i + 1 of the
        # outline is where edge i - 1 meets edge i + 1 ... found here by sorting all crossings by angle.
        inner = {meet(edges[i], edges[j]) for i in range(n) for j in range(n) if (j - i) % n in (2, 3)}
        self.assertEqual(len(inner), 5)
        by_angle = lambda p: math.atan2(p[1], p[0])  # noqa: E731
        pentagon = sorted(inner, key=by_angle)
        outline = sorted(list(inner) + [tuple(map(Fraction, v)) for v in STAR], key=by_angle)
        self.assertEqual(polygon_area2(STAR), 2 * area2_of(outline) / 2 + 2 * area2_of(pentagon) / 2)
        self.assertEqual(polygon_area2(STAR), 74)

    def test_coordinates_must_be_integers(self):
        with self.assertRaises(TypeError):
            polygon_area2([(0, 0), (1.5, 0), (0, 1)])
        with self.assertRaises(TypeError):
            point_in_polygon((0.5, 0.5), SQUARE)
        with self.assertRaises(TypeError):
            winding_number((1, 1), [(0, 0), (4, 0), (4, "4")])

    def test_the_bound_of_the_other_languages_and_beyond(self):
        square = [(-B, -B), (B, -B), (B, B), (-B, B)]
        self.assertEqual(polygon_area2(square), 8 * 10**18)  # the largest simple polygon: fits in 64 bits
        self.assertLess(8 * 10**18, 2**63 - 1)
        self.assertEqual(polygon_area2(square + square), 16 * 10**18)  # wound twice: C++ and Go report an overflow
        self.assertGreater(16 * 10**18, 2**63 - 1)
        backwards = [square[0]] + square[:0:-1]  # the same square, clockwise from the same corner
        there_and_back = square + square + backwards + backwards
        partial, peak = 0, 0
        for i in range(len(there_and_back)):
            partial += module._shoelace_term(Point(*there_and_back[i]), Point(*there_and_back[(i + 1) % len(there_and_back)]))
            peak = max(peak, partial)
        self.assertEqual(peak, 16 * 10**18)  # the running sum leaves 64 bits...
        self.assertEqual(polygon_area2(there_and_back), 0)  # ...and comes back: 128 bits in C++ and Go
        huge = 10**30
        self.assertEqual(polygon_area2([(0, 0), (huge, 0), (0, huge)]), huge * huge)


class TestPointInPolygon(unittest.TestCase):
    def test_square(self):
        self.assertEqual(point_in_polygon((2, 2), SQUARE), IN)
        self.assertEqual(point_in_polygon((5, 2), SQUARE), OUT)
        self.assertEqual(point_in_polygon((4, 1), SQUARE), ON)
        self.assertEqual(point_in_polygon((0, 0), SQUARE), ON)
        self.assertEqual(point_in_polygon(Point(1, 3), [Point(*v) for v in SQUARE]), IN)
        self.assertEqual(winding_number((2, 2), SQUARE), 1)
        self.assertEqual(winding_number((2, 2), SQUARE[::-1]), -1)

    def test_half_open_rule_on_rays_through_vertices(self):
        # The diamond's edges, in order: (2,0)->(4,2), (4,2)->(2,4), (2,4)->(0,2), (0,2)->(2,0).
        def crossings(p):
            n = len(DIAMOND)
            return [module._edge_crossing(Point(*p), Point(*DIAMOND[i]), Point(*DIAMOND[(i + 1) % n])) for i in range(n)]

        # Through the vertex (4,2), where the boundary passes from below to above: counted once.
        self.assertEqual(crossings((1, 2)), [0, 1, 0, 0])
        self.assertEqual(point_in_polygon((1, 2), DIAMOND), IN)
        # Through (0,2) and (4,2): each vertex counts once, the two cancel.
        self.assertEqual(crossings((-1, 2)), [0, 1, -1, 0])
        self.assertEqual(point_in_polygon((-1, 2), DIAMOND), OUT)
        # Through the valley (2,0): both edges have their other end above, both count.
        self.assertEqual(crossings((-1, 0)), [1, 0, 0, -1])
        self.assertEqual(point_in_polygon((-1, 0), DIAMOND), OUT)
        # Through the peak (2,4): neither edge has an end strictly above, neither counts.
        self.assertEqual(crossings((-1, 4)), [0, 0, 0, 0])
        self.assertEqual(point_in_polygon((-1, 4), DIAMOND), OUT)

    def test_half_open_rule_on_rays_along_edges(self):
        # Along the square's bottom and top edges: a horizontal edge never counts, and the
        # vertical edges count only where one end is strictly above.
        self.assertEqual(point_in_polygon((-1, 0), SQUARE), OUT)
        self.assertEqual(point_in_polygon((-1, 4), SQUARE), OUT)
        # The L-shape's step: the ray from (1,2) runs along the edge (4,2)-(2,2), which does not
        # count; the edge (2,2)->(2,4) does, once.
        self.assertEqual(point_in_polygon((1, 2), L_SHAPE), IN)
        self.assertEqual(point_in_polygon((-1, 2), L_SHAPE), OUT)
        self.assertEqual(point_in_polygon((3, 2), L_SHAPE), ON)
        self.assertEqual(point_in_polygon((5, 2), L_SHAPE), OUT)
        self.assertEqual(point_in_polygon((3, 3), L_SHAPE), OUT)

    def test_boundary_on_every_vertex_and_every_edge_point(self):
        rng = random.Random(5)
        polygons = [SQUARE, DIAMOND, L_SHAPE, STAR, BOWTIE] + [random_simple_polygon(rng, rng.randint(3, 9), 7) for _ in range(60)]
        polygons += [random_polygon(rng, rng.randint(1, 9), 7) for _ in range(60)]
        for poly in polygons:
            n = len(poly)
            for i in range(n):
                for p in edge_lattice_points(poly[i], poly[(i + 1) % n]) + edge_lattice_points(*doubled([poly[i], poly[(i + 1) % n]])):
                    target = poly if p in edge_lattice_points(poly[i], poly[(i + 1) % n]) else doubled(poly)
                    self.assertEqual(point_in_polygon(p, target), ON, (p, target))
                    self.assertEqual(point_in_polygon_nonzero(p, target), ON, (p, target))
                    with self.assertRaises(ValueError):
                        winding_number(p, target)

    def test_against_the_angle_sum_on_simple_polygons(self):
        rng = random.Random(6)
        for _ in range(120):
            poly = doubled(random_simple_polygon(rng, rng.randint(3, 9), 6))
            orient = polygon_orientation(poly)
            for p in box_points(poly):
                even_odd, nonzero = point_in_polygon(p, poly), point_in_polygon_nonzero(p, poly)
                if on_boundary(p, poly):
                    self.assertEqual((even_odd, nonzero), (ON, ON), (p, poly))
                    continue
                w = winding_by_angles(p, poly)
                self.assertIn(w, (0, 1 if orient == 2 else -1))
                self.assertEqual(winding_number(p, poly), w, (p, poly))
                self.assertEqual(even_odd, IN if w else OUT, (p, poly))
                self.assertEqual(nonzero, even_odd)

    def test_against_the_angle_sum_on_self_intersecting_polygons(self):
        rng = random.Random(7)
        disagreements = 0
        for _ in range(150):
            poly = doubled(random_polygon(rng, rng.randint(3, 9), 5))
            for p in box_points(poly):
                even_odd, nonzero = point_in_polygon(p, poly), point_in_polygon_nonzero(p, poly)
                if on_boundary(p, poly):
                    self.assertEqual((even_odd, nonzero), (ON, ON), (p, poly))
                    continue
                w = winding_by_angles(p, poly)
                self.assertEqual(winding_number(p, poly), w, (p, poly))
                self.assertEqual(even_odd, IN if w % 2 else OUT, (p, poly))
                self.assertEqual(nonzero, IN if w else OUT, (p, poly))
                disagreements += even_odd != nonzero
        self.assertGreater(disagreements, 0)  # the two rules do disagree on some of these

    def test_pentagram_the_rules_disagree_on_the_centre(self):
        self.assertEqual(point_in_polygon((0, 0), STAR), OUT)  # crossed twice
        self.assertEqual(winding_number((0, 0), STAR), 2)  # wound around twice
        self.assertEqual(point_in_polygon_nonzero((0, 0), STAR), IN)
        self.assertEqual(winding_number((0, 0), STAR[::-1]), -2)
        self.assertEqual(point_in_polygon_nonzero((0, 0), STAR[::-1]), IN)
        for tip in [(0, 4), (-3, 0), (2, -3)]:
            self.assertEqual(point_in_polygon(tip, STAR), IN)
            self.assertEqual(winding_number(tip, STAR), 1)
        self.assertEqual(point_in_polygon((0, 1), STAR), ON)  # on the edge (5,1)-(-5,1)

    def test_degenerate_polygons_have_no_inside(self):
        self.assertEqual(point_in_polygon((0, 0), []), OUT)
        self.assertEqual(winding_number((0, 0), []), 0)
        self.assertEqual(point_in_polygon((3, 3), [(3, 3)]), ON)
        self.assertEqual(point_in_polygon((3, 4), [(3, 3)]), OUT)
        segment = [(0, 0), (4, 2)]
        self.assertEqual(point_in_polygon((2, 1), segment), ON)
        self.assertEqual(point_in_polygon((6, 3), segment), OUT)  # on the line, past the end
        self.assertEqual(point_in_polygon((1, 1), segment), OUT)
        flat = [(0, 0), (2, 0), (4, 0)]
        for poly in ([(5, 5)], segment, flat, [(0, 0), (2, 2), (5, 5), (1, 1)], [(1, 1)] * 4):
            for p in box_points(doubled(poly)):
                expected = ON if on_boundary(p, doubled(poly)) else OUT
                self.assertEqual(point_in_polygon(p, doubled(poly)), expected, (p, poly))
                self.assertEqual(point_in_polygon_nonzero(p, doubled(poly)), expected, (p, poly))

    def test_repeated_and_collinear_vertices_change_no_answer(self):
        variants = [
            [(0, 0), (4, 0), (4, 0), (4, 4), (0, 4)],
            [(0, 0), (4, 0), (4, 4), (0, 4), (0, 0)],
            [(0, 0), (2, 0), (4, 0), (4, 4), (0, 4)],
            [(0, 0), (4, 0), (4, 2), (4, 4), (2, 4), (0, 4), (0, 2)],
        ]
        for poly in variants:
            for p in box_points(SQUARE, 2):
                self.assertEqual(point_in_polygon(p, poly), point_in_polygon(p, SQUARE), (p, poly))
                self.assertEqual(winding_or_none(p, poly), winding_or_none(p, SQUARE), (p, poly))

    def test_figure_eight(self):
        self.assertEqual(point_in_polygon((1, 2), BOWTIE), IN)
        self.assertEqual(winding_number((1, 2), BOWTIE), 1)
        self.assertEqual(point_in_polygon((3, 2), BOWTIE), IN)
        self.assertEqual(winding_number((3, 2), BOWTIE), -1)
        self.assertEqual(point_in_polygon((2, 2), BOWTIE), ON)  # where the edges cross
        self.assertEqual(point_in_polygon((2, 1), BOWTIE), OUT)

    def test_translation_rotation_and_reversal(self):
        rng = random.Random(8)
        for _ in range(80):
            poly = random_polygon(rng, rng.randint(3, 8), 5)
            dx, dy = rng.randint(-30, 30), rng.randint(-30, 30)
            shifted = [(x + dx, y + dy) for x, y in poly]
            s = rng.randrange(len(poly))
            rotated = poly[s:] + poly[:s]
            for p in box_points(poly):
                loc = point_in_polygon(p, poly)
                w = winding_or_none(p, poly)
                q = (p[0] + dx, p[1] + dy)
                self.assertEqual(point_in_polygon(q, shifted), loc)
                self.assertEqual(winding_or_none(q, shifted), w)
                self.assertEqual(point_in_polygon(p, rotated), loc)
                self.assertEqual(winding_or_none(p, poly[::-1]), None if w is None else -w)

    def test_winding_number_is_undefined_on_the_boundary(self):
        with self.assertRaisesRegex(ValueError, r"point \(4, 1\) is on the boundary"):
            winding_number((4, 1), SQUARE)
        with self.assertRaises(ValueError):
            winding_number((3, 3), [(3, 3)])

    def test_point_on_segment(self):
        self.assertTrue(point_on_segment(Point(1, 0), Point(0, 0), Point(2, 0)))
        self.assertFalse(point_on_segment(Point(3, 0), Point(0, 0), Point(2, 0)))
        self.assertFalse(point_on_segment(Point(1, 1), Point(0, 0), Point(2, 0)))
        self.assertTrue(point_on_segment(Point(2, 2), Point(2, 2), Point(2, 2)))
        rng = random.Random(9)
        for _ in range(2000):
            p, a, b = (Point(rng.randint(-4, 4), rng.randint(-4, 4)) for _ in range(3))
            self.assertEqual(point_on_segment(p, a, b), on_segment_by_dot(p, a, b))

    def test_cross_product(self):
        self.assertEqual(cross_product(Point(0, 0), Point(4, 4), Point(1, 2)), 4)
        self.assertEqual(cross_product(Point(0, 0), Point(4, 4), Point(2, 1)), -4)
        self.assertEqual(cross_product(Point(0, 0), Point(4, 4), Point(2, 2)), 0)

    def test_at_the_bound_of_the_other_languages(self):
        square = [(-B, -B), (B, -B), (B, B), (-B, B)]
        self.assertEqual(point_in_polygon((B - 1, -B + 1), square), IN)
        self.assertEqual(point_in_polygon((B, B), square), ON)
        triangle = [(-B, -B), (B, -B), (B, B)]
        self.assertEqual(point_in_polygon((B - 1, B - 2), triangle), IN)
        self.assertEqual(point_in_polygon((B - 2, B - 1), triangle), OUT)
        self.assertEqual(point_in_polygon((B - 1, B - 1), triangle), ON)
        # The largest cross product a test forms at the bound: two points 2 * 10^9 apart each way.
        self.assertEqual(abs(cross_product(Point(-B, -B), Point(B, -B), Point(B, B))), 4 * 10**18)


class TestWork(unittest.TestCase):
    """Count the calls of the module-level helpers, replaced by counting wrappers."""

    def count(self, name, run):
        calls = []
        real = getattr(module, name)

        def counted(*args):
            calls.append(args)
            return real(*args)

        setattr(module, name, counted)
        try:
            result = run()
        finally:
            setattr(module, name, real)
        return result, len(calls)

    def test_area_is_one_term_per_edge(self):
        rng = random.Random(10)
        for n in [0, 1, 2, 3, 10, 100, 1000]:
            poly = random_polygon(rng, n, 50)
            area2, terms = self.count("_shoelace_term", lambda: polygon_area2(poly))
            self.assertEqual(terms, n)
            self.assertEqual(area2, fan_area2(poly, 0) if n >= 3 else 0)

    def test_point_tests_compute_few_cross_products(self):
        # A 1000-gon around the origin: every edge gets one _edge_crossing call, but only the two
        # that straddle the ray's line need a cross product. Computing one for every edge would
        # fail here.
        r = 10**6
        circle = [(round(r * math.cos(2 * math.pi * k / 1000)), round(r * math.sin(2 * math.pi * k / 1000))) for k in range(1000)]
        for run in (point_in_polygon, point_in_polygon_nonzero, winding_number):
            _, edges = self.count("_edge_crossing", lambda: run((0, 0), circle))
            self.assertEqual(edges, 1000)
            result, crosses = self.count("cross_product", lambda: run((0, 0), circle))
            self.assertIn(result, (IN, 1))
            self.assertEqual(crosses, 2)

    def test_one_cross_product_per_candidate_edge(self):
        # A cross product only for an edge that straddles the line y = p.y or holds p in its
        # bounding box, and never two for one edge.
        rng = random.Random(11)
        for _ in range(300):
            poly = random_polygon(rng, rng.randint(1, 9), 6)
            p = (rng.randint(-7, 7), rng.randint(-7, 7))
            n = len(poly)
            result, crosses = self.count("cross_product", lambda: point_in_polygon(p, poly))
            expected = 0
            for i in range(n):
                a, b = poly[i], poly[(i + 1) % n]
                in_box = min(a[0], b[0]) <= p[0] <= max(a[0], b[0]) and min(a[1], b[1]) <= p[1] <= max(a[1], b[1])
                expected += 1 if (a[1] > p[1]) != (b[1] > p[1]) or in_box else 0
                if on_segment_by_dot(p, a, b):
                    break  # the boundary ends the loop
            self.assertEqual(crosses, expected, (p, poly))

    def test_boundary_stops_at_the_first_edge_through_the_point(self):
        _, edges = self.count("_edge_crossing", lambda: point_in_polygon((2, 0), SQUARE))
        self.assertEqual(edges, 1)


class TestPinned(unittest.TestCase):
    def test_named_cases(self):
        for poly, area2, orient, queries in PINNED:
            self.assertEqual(polygon_area2(poly), area2, poly)
            self.assertEqual(polygon_orientation(poly), orient, poly)
            for p, even_odd, w, nonzero in queries:
                self.assertEqual(point_in_polygon(p, poly), even_odd, (p, poly))
                self.assertEqual(winding_or_none(p, poly), w, (p, poly))
                self.assertEqual(point_in_polygon_nonzero(p, poly), nonzero, (p, poly))

    def test_random_cases_are_reproducible(self):
        cases = random_pinned_cases()
        self.assertEqual(len(PINNED) + len(cases), 40)
        self.assertEqual(cases, random_pinned_cases())
        for poly, queries in cases:
            for p in queries:
                if not on_boundary(p, poly):
                    w = winding_by_angles(p, poly)
                    self.assertEqual(winding_number(p, poly), w)
                    self.assertEqual(point_in_polygon(p, poly), IN if w % 2 else OUT)


if __name__ == "__main__":
    unittest.main()
