"""
Polygon Area and Point in Polygon

A polygon is a list of vertices v0, v1, ..., v(n-1) with integer coordinates. Its edges are
v0 -> v1, ..., v(n-2) -> v(n-1) and the closing edge v(n-1) -> v0. This module answers two
questions about it exactly, with integer arithmetic only.

How large is it, and which way do its vertices run? The shoelace formula adds up
x_i * y_(i+1) - x_(i+1) * y_i over the edges. Each term is twice the signed area of the
triangle from the origin to the edge, and the sum is twice the signed area of the polygon:
positive when the vertices run counterclockwise, negative when they run clockwise, 0 when the
polygon has no area. polygon_area2 returns that integer. The area itself is abs(area2) / 2,
a whole number or a whole number and a half; abs(area2) // 2, plus ".5" when area2 is odd,
writes it exactly.

Is a point inside, outside or on the boundary? Both tests send a ray from the point to the
right (+x) and look at the edges that cross it. Ray casting counts the crossings, and an odd
count means inside: the even-odd rule. The winding number adds +1 for an edge that crosses the
ray going up and -1 for one going down, and a sum other than 0 means inside: the nonzero rule.
For a simple polygon the two rules agree. For a self-intersecting one, such as a pentagram,
they can differ: the centre of a pentagram is crossed twice (even, outside) but wound around
twice (nonzero, inside).

The half-open rule: an edge counts only when exactly one of its endpoints is strictly above
the point (y > p.y). A ray through a vertex then counts the boundary once where it passes
through, and 0 or 2 times where it only touches a peak or a valley; a horizontal edge never
counts. A point on an edge or a vertex is found exactly first, with a bounding-box test and a
cross product of 0 (the convention of the Line Intersection topic), and reported as
Location.BOUNDARY.

Degenerate input is defined, not an error. Fewer than three vertices, repeated vertices (the
first vertex repeated at the end included), vertices in the middle of an edge and polygons whose
vertices all lie on one line are all closed paths: the same sum gives their area, a point on
the path is on the boundary, and a polygon on one line has no inside. A signed area of 0 alone
does not mean that: the two loops of a figure eight cancel, and each loop still has an inside.

Coordinates must be integers: operator.index raises TypeError for a float. Python integers
never overflow, so coordinates of any size work here. The C++ and Go versions accept
|x|, |y| <= 10^9 and add the shoelace terms in 128 bits.
"""

import operator
from enum import Enum
from typing import Iterable, List, NamedTuple, Optional


class Point(NamedTuple):
    """A point with integer coordinates. A plain (x, y) tuple works wherever a Point does."""

    x: int
    y: int


class Location(Enum):
    """Where a point lies relative to a polygon."""

    OUTSIDE = "outside"
    BOUNDARY = "boundary"
    INSIDE = "inside"


def _as_point(p) -> Point:
    """p as a Point of two ints; TypeError if a coordinate is not an integer (a float, say)."""
    x, y = p
    return Point(operator.index(x), operator.index(y))


def _vertices(polygon: Iterable) -> List[Point]:
    return [_as_point(v) for v in polygon]


def cross_product(o: Point, a: Point, b: Point) -> int:
    """
    Cross product of vectors OA and OB: twice the signed area of the triangle OAB.
    Positive if O -> A -> B turns counterclockwise (B is left of the line from O to A),
    negative if it turns clockwise, 0 if the three points are collinear.
    """
    return (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x)


def _within_box(a: Point, b: Point, p: Point) -> bool:
    """True if p lies in the bounding box of a and b."""
    return min(a.x, b.x) <= p.x <= max(a.x, b.x) and min(a.y, b.y) <= p.y <= max(a.y, b.y)


def point_on_segment(p: Point, a: Point, b: Point) -> bool:
    """
    True if p lies on the segment from a to b, ends included. Exact: p must be in the
    segment's bounding box and collinear with it. A zero-length segment is a single point.
    The box comes first, so a point far from the segment costs no cross product.
    """
    return _within_box(a, b, p) and cross_product(a, b, p) == 0


def _shoelace_term(a: Point, b: Point) -> int:
    """x_a * y_b - x_b * y_a: cross_product((0, 0), a, b), twice the signed area of the
    triangle from the origin to the edge a -> b. Called once per edge."""
    return a.x * b.y - b.x * a.y


def polygon_area2(polygon: Iterable) -> int:
    """
    Twice the signed area of the polygon, by the shoelace formula: positive if the vertices
    run counterclockwise, negative if clockwise, 0 if it has no area or its loops cancel. The area is
    abs(polygon_area2(polygon)) / 2.

    Fewer than three vertices give 0, and so do collinear vertices. Repeated vertices and
    vertices in the middle of an edge do not change the result. For a self-intersecting
    polygon the sum counts each region as many times as the boundary winds around it, with
    the sign of the direction: a figure eight whose loops run opposite ways gives 0.

    Time O(n), one term per edge. Raises TypeError for a coordinate that is not an integer.
    """
    pts = _vertices(polygon)
    n = len(pts)
    total = 0
    for i in range(n):
        total += _shoelace_term(pts[i], pts[(i + 1) % n])
    return total


def polygon_orientation(polygon: Iterable) -> int:
    """
    The direction the vertices run, from the sign of polygon_area2, with the codes of
    orientation() in Point, Line and Circle:
        0: no area (fewer than three vertices, all collinear, or loops that cancel)
        1: clockwise
        2: counterclockwise
    """
    area2 = polygon_area2(polygon)
    if area2 == 0:
        return 0
    return 2 if area2 > 0 else 1


def _edge_crossing(p: Point, a: Point, b: Point) -> Optional[int]:
    """
    How the edge a -> b meets the ray from p to the right (+x):
        None if p lies on the edge,
        +1 if the edge crosses the ray going up,
        -1 if it crosses the ray going down,
        0 if it does not cross the ray.

    Half-open rule: the edge can cross only if exactly one endpoint is strictly above p. An
    edge that does not straddle the line y = p.y is decided with comparisons, plus one cross
    product when p is in its bounding box; an edge that straddles it costs one cross product.
    Called once per edge by both point tests.
    """
    a_above = a.y > p.y
    b_above = b.y > p.y
    if a_above == b_above:
        # Both ends above the ray's line, or both on or below it (a horizontal edge on the
        # line included): the edge cannot cross the ray, but p may lie on it.
        return None if point_on_segment(p, a, b) else 0
    side = cross_product(a, b, p)  # > 0: p is left of the edge, seen from a towards b
    if side == 0:
        # p is on the edge's line, and its y is between the ends' y: p is on the edge.
        return None
    if b_above:
        # An upward edge crosses the line y = p.y right of p exactly when p is left of it.
        return 1 if side > 0 else 0
    # A downward edge crosses right of p exactly when p is right of it.
    return -1 if side < 0 else 0


def point_in_polygon(p, polygon: Iterable) -> Location:
    """
    Ray casting with the even-odd rule: BOUNDARY if p lies on an edge or a vertex, else
    INSIDE if the ray from p to the right crosses the boundary an odd number of times, else
    OUTSIDE. Crossings follow the half-open rule (see _edge_crossing), so rays through
    vertices and along horizontal edges are counted correctly.

    A polygon with fewer than three vertices or with all its vertices on one line has no
    inside: a point on its path is BOUNDARY, any other point OUTSIDE. An empty polygon gives OUTSIDE.

    Time O(n). Raises TypeError for a coordinate that is not an integer.
    """
    p = _as_point(p)
    pts = _vertices(polygon)
    n = len(pts)
    inside = False
    for i in range(n):
        crossing = _edge_crossing(p, pts[i], pts[(i + 1) % n])
        if crossing is None:
            return Location.BOUNDARY
        if crossing != 0:
            inside = not inside
    return Location.INSIDE if inside else Location.OUTSIDE


def _winding_or_none(p: Point, pts: List[Point]) -> Optional[int]:
    """The sum of the signed crossings of the ray from p, or None if p is on the boundary."""
    n = len(pts)
    winding = 0
    for i in range(n):
        crossing = _edge_crossing(p, pts[i], pts[(i + 1) % n])
        if crossing is None:
            return None
        winding += crossing
    return winding


def winding_number(p, polygon: Iterable) -> int:
    """
    How many times the boundary winds around p: counterclockwise turns count +1, clockwise
    turns -1. Computed from the same ray as point_in_polygon: +1 for each edge that crosses it
    going up, -1 for each edge going down. 1 inside a counterclockwise simple polygon, -1
    inside a clockwise one, 0 outside; 2 or -2 at the centre of a pentagram.

    Raises ValueError if p lies on the boundary, where the winding number is undefined, and
    TypeError for a coordinate that is not an integer. Time O(n).
    """
    p = _as_point(p)
    winding = _winding_or_none(p, _vertices(polygon))
    if winding is None:
        raise ValueError(f"point ({p.x}, {p.y}) is on the boundary, where the winding number is undefined")
    return winding


def point_in_polygon_nonzero(p, polygon: Iterable) -> Location:
    """
    The winding number with the nonzero rule: BOUNDARY if p lies on an edge or a vertex,
    else INSIDE if the winding number is not 0, else OUTSIDE. Agrees with point_in_polygon
    on every simple polygon; on a self-intersecting one it also counts as inside the regions
    the boundary winds around twice or more in the same direction.

    Time O(n). Raises TypeError for a coordinate that is not an integer.
    """
    p = _as_point(p)
    winding = _winding_or_none(p, _vertices(polygon))
    if winding is None:
        return Location.BOUNDARY
    return Location.INSIDE if winding != 0 else Location.OUTSIDE


def main():
    """Example usage."""
    square = [Point(0, 0), Point(4, 0), Point(4, 4), Point(0, 4)]
    area2 = polygon_area2(square)
    print(f"Square {square}")
    print(f"  twice the signed area: {area2}, area {abs(area2) // 2}{'.5' if area2 % 2 else ''}")
    print(f"  orientation: {polygon_orientation(square)} (2 = counterclockwise)")
    for q in [Point(2, 2), Point(4, 1), Point(5, 2), Point(-1, 0)]:
        print(f"  {q}: {point_in_polygon(q, square).value}")
    print()

    triangle = [Point(0, 0), Point(3, 1), Point(1, 2)]
    area2 = polygon_area2(triangle)
    print(f"Triangle {triangle}: twice the area {area2}, area {abs(area2) // 2}{'.5' if area2 % 2 else ''}")
    print()

    # A pentagram drawn in one stroke: the even-odd and nonzero rules disagree on its centre.
    star = [Point(0, 5), Point(-3, -4), Point(5, 1), Point(-5, 1), Point(3, -4)]
    centre = Point(0, 0)
    print(f"Pentagram {star}")
    print(f"  centre, even-odd rule: {point_in_polygon(centre, star).value}")
    print(f"  centre, winding number: {winding_number(centre, star)}")
    print(f"  centre, nonzero rule: {point_in_polygon_nonzero(centre, star).value}")


if __name__ == "__main__":
    main()
