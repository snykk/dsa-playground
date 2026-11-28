/**
 * Polygon Area and Point in Polygon
 *
 * A polygon is a list of vertices v0, ..., v(n-1) with integer coordinates; its edges are
 * v0 -> v1, ..., v(n-1) -> v0. polygonArea2 returns twice its signed area by the shoelace
 * formula (positive counterclockwise, negative clockwise, 0 without area); the area itself is
 * |area2| / 2, a whole number or a half. pointInPolygon (ray casting, the even-odd rule) and
 * pointInPolygonNonzero (the winding number, the nonzero rule) send a ray from the point to
 * the right and look at the edges that cross it, with the half-open rule: an edge counts
 * only when exactly one endpoint is strictly above the point. A point on an edge or a vertex
 * is found exactly first and reported as Location::Boundary.
 *
 * The bound: every coordinate, of the vertices and of the query point, must satisfy
 * |x|, |y| <= 10^9 (std::out_of_range otherwise). Then every cross product the point tests
 * form, (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x), multiplies differences of at
 * most 2 * 10^9: each product is at most 4 * 10^18 and their difference at most
 * 8 * 10^18 < 2^63 - 1, so a long long holds it exactly. Every shoelace term
 * x_i * y_(i+1) - x_(i+1) * y_i stays within 2 * 10^18. The terms are added in a 128-bit
 * __int128, because the running sum can leave 64 bits even when the total fits. The total of
 * a simple polygon fits (at most 8 * 10^18); one that winds around a region twice or more can
 * exceed 2^63 - 1, and polygonArea2 then throws std::overflow_error instead of wrapping.
 */
#include <algorithm>
#include <cstddef>
#include <iostream>
#include <limits>
#include <optional>
#include <stdexcept>
#include <string>
#include <vector>

struct Point {
    long long x, y;
};

inline bool operator==(const Point& a, const Point& b) {
    return a.x == b.x && a.y == b.y;
}

enum class Location { Outside, Boundary, Inside };

inline const char* locationName(Location location) {
    switch (location) {
        case Location::Outside:
            return "outside";
        case Location::Boundary:
            return "boundary";
        case Location::Inside:
            return "inside";
    }
    return "?";
}

// The largest coordinate the polygon functions accept, in absolute value.
constexpr long long kMaxCoordinate = 1000000000LL;

// Cross product of vectors OA and OB: twice the signed area of the triangle OAB. Positive if
// O -> A -> B turns counterclockwise, negative if clockwise, 0 if collinear. Exact for
// coordinates within the bound.
long long crossProduct(const Point& o, const Point& a, const Point& b) {
    return (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
}

// True if p lies in the bounding box of a and b.
static bool withinBox(const Point& a, const Point& b, const Point& p) {
    return std::min(a.x, b.x) <= p.x && p.x <= std::max(a.x, b.x) &&
           std::min(a.y, b.y) <= p.y && p.y <= std::max(a.y, b.y);
}

// True if p lies on the segment from a to b, ends included (exact; a zero-length segment is
// a single point). The box comes first, so a point far from the segment costs no cross product.
bool pointOnSegment(const Point& p, const Point& a, const Point& b) {
    return withinBox(a, b, p) && crossProduct(a, b, p) == 0;
}

static bool inRange(const Point& p) {
    return -kMaxCoordinate <= p.x && p.x <= kMaxCoordinate && -kMaxCoordinate <= p.y && p.y <= kMaxCoordinate;
}

static std::string pointText(const Point& p) {
    return "(" + std::to_string(p.x) + ", " + std::to_string(p.y) + ")";
}

static void checkPolygon(const std::vector<Point>& polygon) {
    for (std::size_t i = 0; i < polygon.size(); ++i) {
        if (!inRange(polygon[i])) {
            throw std::out_of_range("vertex " + std::to_string(i) + " " + pointText(polygon[i]) +
                                    " has a coordinate outside -10^9..10^9");
        }
    }
}

static void checkQuery(const Point& p) {
    if (!inRange(p)) {
        throw std::out_of_range("point " + pointText(p) + " has a coordinate outside -10^9..10^9");
    }
}

// The shoelace sum in 128 bits: each term is at most 2 * 10^18 in absolute value, so even
// 2^60 terms could not overflow it.
static __int128 shoelaceSum(const std::vector<Point>& polygon) {
    checkPolygon(polygon);
    const std::size_t n = polygon.size();
    __int128 total = 0;
    for (std::size_t i = 0; i < n; ++i) {
        const Point& a = polygon[i];
        const Point& b = polygon[(i + 1) % n];
        total += a.x * b.y - b.x * a.y;  // each product <= 10^18: the term fits in 64 bits
    }
    return total;
}

// Twice the signed area: positive if the vertices run counterclockwise, negative if
// clockwise, 0 without area (fewer than three vertices, all collinear, loops that cancel).
// Throws std::out_of_range for a coordinate beyond the bound and std::overflow_error when
// the result does not fit in a long long. O(n).
long long polygonArea2(const std::vector<Point>& polygon) {
    const __int128 total = shoelaceSum(polygon);
    if (total > std::numeric_limits<long long>::max() || total < std::numeric_limits<long long>::min()) {
        throw std::overflow_error("twice the area does not fit in 64 bits: the boundary winds around a region more than once");
    }
    return static_cast<long long>(total);
}

// 0 without area, 1 clockwise, 2 counterclockwise (the codes of orientation() in Point, Line
// and Circle). The sign of the 128-bit sum, so it never overflows. O(n).
int polygonOrientation(const std::vector<Point>& polygon) {
    const __int128 total = shoelaceSum(polygon);
    if (total == 0) return 0;
    return total > 0 ? 2 : 1;
}

// How the edge a -> b meets the ray from p to the right: nullopt if p lies on the edge, +1 if
// the edge crosses the ray going up, -1 going down, 0 if it does not cross it. Half-open rule:
// the edge can cross only if exactly one endpoint is strictly above p. At most one cross product.
static std::optional<int> edgeCrossing(const Point& p, const Point& a, const Point& b) {
    const bool aAbove = a.y > p.y;
    const bool bAbove = b.y > p.y;
    if (aAbove == bAbove) {
        // The edge does not straddle the line y = p.y: it cannot cross the ray, but p may lie on it.
        if (pointOnSegment(p, a, b)) return std::nullopt;
        return 0;
    }
    const long long side = crossProduct(a, b, p);  // > 0: p is left of the edge, seen from a
    if (side == 0) return std::nullopt;            // on the edge's line, between its ends in y
    if (bAbove) return side > 0 ? 1 : 0;           // upward edge: crosses right of p if p is left of it
    return side < 0 ? -1 : 0;                      // downward edge: if p is right of it
}

// Ray casting with the even-odd rule: Boundary on an edge or a vertex, else Inside if the
// ray crosses the boundary an odd number of times. A polygon whose vertices all lie on one
// line has no inside; an empty one gives Outside. Throws std::out_of_range beyond the bound. O(n).
Location pointInPolygon(const Point& p, const std::vector<Point>& polygon) {
    checkQuery(p);
    checkPolygon(polygon);
    const std::size_t n = polygon.size();
    bool inside = false;
    for (std::size_t i = 0; i < n; ++i) {
        const std::optional<int> crossing = edgeCrossing(p, polygon[i], polygon[(i + 1) % n]);
        if (!crossing) return Location::Boundary;
        if (*crossing != 0) inside = !inside;
    }
    return inside ? Location::Inside : Location::Outside;
}

// The sum of the signed crossings, or nullopt if p is on the boundary.
static std::optional<long long> windingOrNone(const Point& p, const std::vector<Point>& polygon) {
    const std::size_t n = polygon.size();
    long long winding = 0;
    for (std::size_t i = 0; i < n; ++i) {
        const std::optional<int> crossing = edgeCrossing(p, polygon[i], polygon[(i + 1) % n]);
        if (!crossing) return std::nullopt;
        winding += *crossing;
    }
    return winding;
}

// How many times the boundary winds around p, counterclockwise turns positive. Throws
// std::invalid_argument if p is on the boundary (undefined there) and std::out_of_range
// beyond the bound. O(n).
long long windingNumber(const Point& p, const std::vector<Point>& polygon) {
    checkQuery(p);
    checkPolygon(polygon);
    const std::optional<long long> winding = windingOrNone(p, polygon);
    if (!winding) {
        throw std::invalid_argument("point " + pointText(p) + " is on the boundary, where the winding number is undefined");
    }
    return *winding;
}

// The nonzero rule: Boundary on an edge or a vertex, else Inside if the winding number is
// not 0. Throws std::out_of_range beyond the bound. O(n).
Location pointInPolygonNonzero(const Point& p, const std::vector<Point>& polygon) {
    checkQuery(p);
    checkPolygon(polygon);
    const std::optional<long long> winding = windingOrNone(p, polygon);
    if (!winding) return Location::Boundary;
    return *winding != 0 ? Location::Inside : Location::Outside;
}

#ifndef IS_TEST_BUILD
static std::string areaText(long long area2) {
    const long long a = area2 < 0 ? -area2 : area2;
    return std::to_string(a / 2) + (a % 2 ? ".5" : "");
}

int main() {
    const std::vector<Point> square = {{0, 0}, {4, 0}, {4, 4}, {0, 4}};
    const long long area2 = polygonArea2(square);
    std::cout << "Square: twice the signed area " << area2 << ", area " << areaText(area2)
              << ", orientation " << polygonOrientation(square) << " (2 = counterclockwise)\n";
    for (const Point& q : std::vector<Point>{{2, 2}, {4, 1}, {5, 2}, {-1, 0}}) {
        std::cout << "  " << pointText(q) << ": " << locationName(pointInPolygon(q, square)) << "\n";
    }

    const std::vector<Point> triangle = {{0, 0}, {3, 1}, {1, 2}};
    std::cout << "Triangle: twice the area " << polygonArea2(triangle) << ", area " << areaText(polygonArea2(triangle)) << "\n";

    // A pentagram drawn in one stroke: the even-odd and nonzero rules disagree on its centre.
    const std::vector<Point> star = {{0, 5}, {-3, -4}, {5, 1}, {-5, 1}, {3, -4}};
    const Point centre = {0, 0};
    std::cout << "Pentagram centre: even-odd " << locationName(pointInPolygon(centre, star))
              << ", winding number " << windingNumber(centre, star)
              << ", nonzero " << locationName(pointInPolygonNonzero(centre, star)) << "\n";

    const long long b = kMaxCoordinate;
    const std::vector<Point> wound = {{-b, -b}, {b, -b}, {b, b}, {-b, b}, {-b, -b}, {b, -b}, {b, b}, {-b, b}};
    try {
        polygonArea2(wound);
    } catch (const std::overflow_error& e) {
        std::cout << "The square at the bound, wound twice: " << e.what() << "\n";
    }
    return 0;
}
#endif
