/**
 * Unit tests for polygon area and point in polygon. The pinned cases (between the PINNED
 * markers) were computed by the Python implementation (polygon_area_and_point_in_polygon.py).
 * The rest checks the area against triangle fans from every vertex and Pick's theorem, both
 * point tests against a winding number summed from angles on seeded random polygons, the
 * boundary on every vertex and edge point, the half-open rule, the pentagram, the degenerate
 * polygons, and the 64-bit bound: coordinates up to 10^9, the 128-bit sum and its overflow.
 */
#include <algorithm>
#include <cassert>
#include <cmath>
#include <cstdint>
#include <iostream>
#include <limits>
#include <numeric>
#include <optional>
#include <set>
#include <stdexcept>
#include <string>
#include <utility>
#include <vector>

#include "polygon_area_and_point_in_polygon.cpp"

namespace {

constexpr Location IN = Location::Inside;
constexpr Location OUT = Location::Outside;
constexpr Location ON = Location::Boundary;
constexpr long long kOnBoundary = std::numeric_limits<long long>::min();  // no winding number
constexpr long long kB = kMaxCoordinate;

struct PinnedQuery {
    Point p;
    Location evenOdd;
    long long winding;
    Location nonzero;
};

struct PinnedCase {
    std::vector<Point> polygon;
    long long area2;
    int orientation;
    std::vector<PinnedQuery> queries;
};

// PINNED (generated from Python)
const std::vector<PinnedCase> kPinned = {
    {{{0, 0}, {4, 0}, {4, 4}, {0, 4}}, 32, 2, {{{2, 2}, IN, 1, IN}, {{4, 1}, ON, kOnBoundary, ON}, {{5, 2}, OUT, 0, OUT}, {{-1, 0}, OUT, 0, OUT}, {{-1, 4}, OUT, 0, OUT}, {{0, 0}, ON, kOnBoundary, ON}}},
    {{{0, 4}, {4, 4}, {4, 0}, {0, 0}}, -32, 1, {{{2, 2}, IN, -1, IN}, {{3, 4}, ON, kOnBoundary, ON}, {{2, 5}, OUT, 0, OUT}}},
    {{{0, 0}, {3, 1}, {1, 2}}, 5, 2, {{{1, 1}, IN, 1, IN}, {{3, 1}, ON, kOnBoundary, ON}, {{2, 1}, IN, 1, IN}, {{-1, 1}, OUT, 0, OUT}}},
    {{{2, 0}, {4, 2}, {2, 4}, {0, 2}}, 16, 2, {{{1, 2}, IN, 1, IN}, {{-1, 2}, OUT, 0, OUT}, {{-1, 0}, OUT, 0, OUT}, {{-1, 4}, OUT, 0, OUT}, {{3, 3}, ON, kOnBoundary, ON}, {{2, 2}, IN, 1, IN}}},
    {{{0, 0}, {4, 0}, {4, 2}, {2, 2}, {2, 4}, {0, 4}}, 24, 2, {{{1, 2}, IN, 1, IN}, {{-1, 2}, OUT, 0, OUT}, {{3, 2}, ON, kOnBoundary, ON}, {{5, 2}, OUT, 0, OUT}, {{3, 3}, OUT, 0, OUT}, {{1, 3}, IN, 1, IN}}},
    {{{0, 5}, {-3, -4}, {5, 1}, {-5, 1}, {3, -4}}, 74, 2, {{{0, 0}, OUT, 2, IN}, {{0, 4}, IN, 1, IN}, {{0, 1}, ON, kOnBoundary, ON}, {{0, 6}, OUT, 0, OUT}, {{-3, 0}, IN, 1, IN}, {{-1, -1}, OUT, 2, IN}}},
    {{{3, -4}, {-5, 1}, {5, 1}, {-3, -4}, {0, 5}}, -74, 1, {{{0, 0}, OUT, -2, IN}, {{0, 4}, IN, -1, IN}, {{0, -2}, OUT, -2, IN}}},
    {{{0, 0}, {4, 4}, {4, 0}, {0, 4}}, 0, 0, {{{1, 2}, IN, 1, IN}, {{3, 2}, IN, -1, IN}, {{2, 2}, ON, kOnBoundary, ON}, {{2, 1}, OUT, 0, OUT}, {{4, 2}, ON, kOnBoundary, ON}}},
    {{}, 0, 0, {{{0, 0}, OUT, 0, OUT}}},
    {{{3, 3}}, 0, 0, {{{3, 3}, ON, kOnBoundary, ON}, {{0, 0}, OUT, 0, OUT}, {{4, 3}, OUT, 0, OUT}}},
    {{{0, 0}, {4, 2}}, 0, 0, {{{2, 1}, ON, kOnBoundary, ON}, {{1, 1}, OUT, 0, OUT}, {{4, 2}, ON, kOnBoundary, ON}, {{6, 3}, OUT, 0, OUT}}},
    {{{0, 0}, {2, 0}, {4, 0}}, 0, 0, {{{3, 0}, ON, kOnBoundary, ON}, {{5, 0}, OUT, 0, OUT}, {{1, 1}, OUT, 0, OUT}, {{-1, 0}, OUT, 0, OUT}}},
    {{{0, 0}, {4, 0}, {4, 0}, {4, 4}, {0, 4}, {0, 0}}, 32, 2, {{{2, 2}, IN, 1, IN}, {{4, 0}, ON, kOnBoundary, ON}, {{-1, 0}, OUT, 0, OUT}}},
    {{{0, 0}, {2, 0}, {4, 0}, {4, 4}, {0, 4}}, 32, 2, {{{2, 0}, ON, kOnBoundary, ON}, {{2, 2}, IN, 1, IN}, {{-1, 0}, OUT, 0, OUT}}},
    {{{0, 0}, {4, 0}, {4, 2}, {6, 2}, {4, 2}, {4, 4}, {0, 4}}, 32, 2, {{{5, 2}, ON, kOnBoundary, ON}, {{6, 2}, ON, kOnBoundary, ON}, {{7, 2}, OUT, 0, OUT}, {{2, 2}, IN, 1, IN}, {{3, 2}, IN, 1, IN}}},
    {{{-kB, -kB}, {kB, -kB}, {kB, kB}, {-kB, kB}}, 8000000000000000000LL, 2, {{{0, 0}, IN, 1, IN}, {{kB, 0}, ON, kOnBoundary, ON}, {{kB - 1, kB - 1}, IN, 1, IN}, {{-kB, -kB}, ON, kOnBoundary, ON}, {{0, kB}, ON, kOnBoundary, ON}}},
    {{{-kB, -kB}, {kB, -kB}, {kB, kB}}, 4000000000000000000LL, 2, {{{0, 0}, ON, kOnBoundary, ON}, {{1, 0}, IN, 1, IN}, {{0, 1}, OUT, 0, OUT}, {{kB - 1, kB}, OUT, 0, OUT}, {{kB, kB - 1}, ON, kOnBoundary, ON}, {{kB - 1, kB - 2}, IN, 1, IN}}},
    {{{-6, 4}, {-5, 5}, {-1, 2}, {0, 0}, {6, -5}, {5, -6}}, -42, 1, {{{-1, 2}, ON, kOnBoundary, ON}, {{-6, 4}, ON, kOnBoundary, ON}, {{4, 1}, OUT, 0, OUT}, {{-3, 1}, OUT, 0, OUT}}},
    {{{-1, 5}, {3, -6}, {2, -5}, {-3, 4}, {0, 0}}, -19, 1, {{{-3, 4}, ON, kOnBoundary, ON}, {{3, -6}, ON, kOnBoundary, ON}, {{-2, -5}, OUT, 0, OUT}, {{2, -1}, OUT, 0, OUT}}},
    {{{-4, -4}, {0, -6}, {4, -3}, {5, -3}, {0, 0}, {-2, -2}, {-3, -3}}, 51, 2, {{{4, -3}, ON, kOnBoundary, ON}, {{-2, -5}, ON, kOnBoundary, ON}, {{1, 0}, OUT, 0, OUT}, {{-1, -6}, OUT, 0, OUT}}},
    {{{-3, -5}, {-5, -5}, {6, -5}, {3, -1}}, 36, 2, {{{-3, -5}, ON, kOnBoundary, ON}, {{-5, -5}, ON, kOnBoundary, ON}, {{-5, -2}, OUT, 0, OUT}, {{-5, -3}, OUT, 0, OUT}}},
    {{{-1, -4}, {2, -3}, {6, -5}, {2, -1}, {0, 3}, {-3, 6}, {-6, 4}}, 90, 2, {{{2, -3}, ON, kOnBoundary, ON}, {{2, -3}, ON, kOnBoundary, ON}, {{2, 4}, OUT, 0, OUT}, {{0, 4}, OUT, 0, OUT}}},
    {{{1, -6}, {-1, -1}, {5, -6}, {6, 2}, {0, 6}, {0, 1}}, 85, 2, {{{1, -6}, ON, kOnBoundary, ON}, {{1, -6}, ON, kOnBoundary, ON}, {{5, 1}, IN, 1, IN}, {{1, -6}, ON, kOnBoundary, ON}}},
    {{{-2, 6}, {1, 3}, {0, 6}, {3, 3}, {4, -2}, {6, -6}}, -30, 1, {{{3, 3}, ON, kOnBoundary, ON}, {{-2, 6}, ON, kOnBoundary, ON}, {{-2, -5}, OUT, 0, OUT}, {{0, 2}, OUT, 0, OUT}}},
    {{{-5, -6}, {-5, -3}, {-2, -1}, {1, -1}, {5, -4}, {5, -5}}, -72, 1, {{{-2, -1}, ON, kOnBoundary, ON}, {{-5, -3}, ON, kOnBoundary, ON}, {{3, -5}, IN, -1, IN}, {{2, -1}, OUT, 0, OUT}}},
    {{{1, -4}, {1, -5}, {3, -6}, {4, -1}, {4, 0}, {2, 5}, {-5, 2}}, 100, 2, {{{1, -5}, ON, kOnBoundary, ON}, {{1, -4}, ON, kOnBoundary, ON}, {{-5, 2}, ON, kOnBoundary, ON}, {{3, -5}, IN, 1, IN}}},
    {{{1, 2}, {0, 3}, {2, 3}, {6, 1}, {1, -5}, {0, -4}}, -50, 1, {{{0, 3}, ON, kOnBoundary, ON}, {{1, 2}, ON, kOnBoundary, ON}, {{6, -2}, OUT, 0, OUT}, {{4, 1}, IN, -1, IN}}},
    {{{-1, -2}, {5, -4}, {6, 6}, {1, 4}}, 88, 2, {{{5, -4}, ON, kOnBoundary, ON}, {{-1, -2}, ON, kOnBoundary, ON}, {{3, 6}, OUT, 0, OUT}, {{0, -4}, OUT, 0, OUT}}},
    {{{0, 1}, {-3, 2}, {-2, 3}, {3, -2}, {0, -1}, {-4, 3}, {2, 3}}, -30, 1, {{{-2, 3}, ON, kOnBoundary, ON}, {{-3, 2}, ON, kOnBoundary, ON}, {{-3, -1}, OUT, 0, OUT}, {{2, -1}, ON, kOnBoundary, ON}}},
    {{{-3, 2}, {-4, 6}, {2, 2}, {5, -2}, {2, -2}, {2, -5}, {-4, -2}}, -94, 1, {{{-4, -2}, ON, kOnBoundary, ON}, {{-3, 2}, ON, kOnBoundary, ON}, {{-2, 0}, IN, -1, IN}, {{-4, 2}, OUT, 0, OUT}}},
    {{{-2, -2}, {-5, -4}, {-1, -4}, {-2, 3}}, 13, 2, {{{-1, -4}, ON, kOnBoundary, ON}, {{-5, -4}, ON, kOnBoundary, ON}, {{-1, -1}, OUT, 0, OUT}, {{-1, 3}, OUT, 0, OUT}}},
    {{{-4, 5}, {-1, 1}, {0, 3}, {6, 1}, {-2, -4}, {-6, -6}, {-5, -3}}, -103, 1, {{{6, 1}, ON, kOnBoundary, ON}, {{-4, 5}, ON, kOnBoundary, ON}, {{-2, -1}, IN, -1, IN}, {{-6, 0}, OUT, 0, OUT}}},
    {{{-2, -2}, {4, -4}, {6, 1}, {3, 1}}, 43, 2, {{{-2, -2}, ON, kOnBoundary, ON}, {{4, -4}, ON, kOnBoundary, ON}, {{3, -4}, OUT, 0, OUT}, {{5, -2}, OUT, 0, OUT}}},
    {{{-6, -2}, {6, -3}, {2, -4}}, -16, 1, {{{-6, -2}, ON, kOnBoundary, ON}, {{-6, -2}, ON, kOnBoundary, ON}, {{1, -3}, IN, -1, IN}, {{-1, -3}, IN, -1, IN}}},
    {{{0, -2}, {-6, 0}, {0, 6}, {-4, 2}, {-2, -1}, {6, 2}, {-1, -3}}, -28, 1, {{{-6, 0}, ON, kOnBoundary, ON}, {{-6, 0}, ON, kOnBoundary, ON}, {{6, 6}, OUT, 0, OUT}, {{-6, -3}, OUT, 0, OUT}}},
    {{{-4, 3}, {3, 3}, {5, 0}, {-5, -3}}, -78, 1, {{{-4, 3}, ON, kOnBoundary, ON}, {{0, 3}, ON, kOnBoundary, ON}, {{-2, -3}, OUT, 0, OUT}, {{2, -1}, OUT, 0, OUT}}},
    {{{3, 2}, {3, -6}, {6, 1}, {1, 0}, {5, -4}, {0, -5}, {-6, -2}, {-3, -5}}, -12, 1, {{{-3, -5}, ON, kOnBoundary, ON}, {{3, -4}, ON, kOnBoundary, ON}, {{-3, 0}, OUT, 0, OUT}, {{-1, -1}, OUT, 0, OUT}}},
    {{{-3, -3}, {-1, -2}, {0, -4}, {4, -4}, {1, 6}, {-1, 4}}, 76, 2, {{{-3, -3}, ON, kOnBoundary, ON}, {{-3, -3}, ON, kOnBoundary, ON}, {{-1, 4}, ON, kOnBoundary, ON}, {{0, 6}, OUT, 0, OUT}}},
    {{{2, -6}, {-2, 6}, {3, 2}, {4, 4}, {0, -5}, {-3, 1}, {5, 5}, {-1, -6}}, -80, 1, {{{-3, 1}, ON, kOnBoundary, ON}, {{-1, 3}, ON, kOnBoundary, ON}, {{-2, 4}, OUT, 0, OUT}, {{-2, 5}, OUT, 0, OUT}}},
    {{{-5, 1}, {5, 3}, {-3, -6}}, -74, 1, {{{-5, 1}, ON, kOnBoundary, ON}, {{0, 2}, ON, kOnBoundary, ON}, {{-4, 3}, OUT, 0, OUT}, {{1, -6}, OUT, 0, OUT}}},
};
// END PINNED

using Polygon = std::vector<Point>;

const Polygon kSquare = {{0, 0}, {4, 0}, {4, 4}, {0, 4}};
const Polygon kDiamond = {{2, 0}, {4, 2}, {2, 4}, {0, 2}};
const Polygon kLShape = {{0, 0}, {4, 0}, {4, 2}, {2, 2}, {2, 4}, {0, 4}};
const Polygon kStar = {{0, 5}, {-3, -4}, {5, 1}, {-5, 1}, {3, -4}};
const Polygon kBowtie = {{0, 0}, {4, 4}, {4, 0}, {0, 4}};

/* ---------- independent references ---------- */

long long cross(const Point& o, const Point& a, const Point& b) {
    return (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
}

long long dot(const Point& o, const Point& a, const Point& b) {
    return (a.x - o.x) * (b.x - o.x) + (a.y - o.y) * (b.y - o.y);
}

// p is on segment ab: collinear, and a and b are not on the same side of p.
bool onSegmentByDot(const Point& p, const Point& a, const Point& b) {
    return cross(a, b, p) == 0 && dot(p, a, b) <= 0;
}

bool onBoundary(const Point& p, const Polygon& pts) {
    for (std::size_t i = 0; i < pts.size(); ++i) {
        if (onSegmentByDot(p, pts[i], pts[(i + 1) % pts.size()])) return true;
    }
    return false;
}

// The winding number as the sum of the signed angles a -> p -> b over the edges, over 2 pi.
long long windingByAngles(const Point& p, const Polygon& pts) {
    double total = 0;
    for (std::size_t i = 0; i < pts.size(); ++i) {
        const Point& a = pts[i];
        const Point& b = pts[(i + 1) % pts.size()];
        total += std::atan2(static_cast<double>(cross(p, a, b)), static_cast<double>(dot(p, a, b)));
    }
    const double turns = total / (2 * std::acos(-1.0));
    const double rounded = std::round(turns);
    assert(std::fabs(turns - rounded) < 1e-6);
    return static_cast<long long>(rounded);
}

long long fanArea2(const Polygon& pts, std::size_t k) {
    const std::size_t n = pts.size();
    long long total = 0;
    for (std::size_t i = 1; i + 1 < n; ++i) total += cross(pts[k], pts[(k + i) % n], pts[(k + i + 1) % n]);
    return total;
}

int sgn(long long v) {
    return (v > 0) - (v < 0);
}

bool segmentsTouch(const Point& p1, const Point& p2, const Point& p3, const Point& p4) {
    const long long d1 = cross(p3, p4, p1), d2 = cross(p3, p4, p2);
    const long long d3 = cross(p1, p2, p3), d4 = cross(p1, p2, p4);
    if (sgn(d1) * sgn(d2) < 0 && sgn(d3) * sgn(d4) < 0) return true;
    return (d1 == 0 && onSegmentByDot(p1, p3, p4)) || (d2 == 0 && onSegmentByDot(p2, p3, p4)) ||
           (d3 == 0 && onSegmentByDot(p3, p1, p2)) || (d4 == 0 && onSegmentByDot(p4, p1, p2));
}

bool isSimple(const Polygon& pts) {
    const std::size_t n = pts.size();
    if (n < 3) return false;
    std::set<std::pair<long long, long long>> seen;
    for (const Point& p : pts) seen.insert({p.x, p.y});
    if (seen.size() != n) return false;
    for (std::size_t i = 0; i < n; ++i) {
        for (std::size_t j = i + 1; j < n; ++j) {
            const Point &a = pts[i], &b = pts[(i + 1) % n], &c = pts[j], &d = pts[(j + 1) % n];
            if (j == i + 1) {
                if (cross(a, b, d) == 0 && dot(b, a, d) > 0) return false;  // folds back at b
            } else if (i == 0 && j == n - 1) {
                if (cross(b, a, c) == 0 && dot(a, b, c) > 0) return false;  // folds back at a
            } else if (segmentsTouch(a, b, c, d)) {
                return false;
            }
        }
    }
    return true;
}

// A small linear congruential generator, so the random polygons are the same with every compiler.
struct Rng {
    uint64_t state;
    explicit Rng(uint64_t seed) : state(seed) {}
    uint64_t next() {
        state = state * 6364136223846793005ULL + 1442695040888963407ULL;
        return state >> 33;
    }
    long long range(long long lo, long long hi) {
        return lo + static_cast<long long>(next() % static_cast<uint64_t>(hi - lo + 1));
    }
};

Polygon randomPolygon(Rng& rng, int n, int span) {
    Polygon pts;
    for (int i = 0; i < n; ++i) pts.push_back({rng.range(-span, span), rng.range(-span, span)});
    return pts;
}

// Distinct points sorted by angle around their mean: star-shaped, kept if simple.
Polygon randomSimplePolygon(Rng& rng, int n, int span) {
    while (true) {
        std::set<std::pair<long long, long long>> chosen;
        while (static_cast<int>(chosen.size()) < n) chosen.insert({rng.range(-span, span), rng.range(-span, span)});
        Polygon pts;
        double cx = 0, cy = 0;
        for (const auto& c : chosen) {
            pts.push_back({c.first, c.second});
            cx += c.first;
            cy += c.second;
        }
        cx /= n;
        cy /= n;
        std::sort(pts.begin(), pts.end(), [&](const Point& a, const Point& b) {
            const double ta = std::atan2(a.y - cy, a.x - cx), tb = std::atan2(b.y - cy, b.x - cx);
            if (ta != tb) return ta < tb;
            return std::hypot(a.x - cx, a.y - cy) < std::hypot(b.x - cx, b.y - cy);
        });
        if (rng.range(0, 1)) std::reverse(pts.begin(), pts.end());
        if (isSimple(pts)) return pts;
    }
}

std::vector<Point> edgeLatticePoints(const Point& a, const Point& b) {
    const long long g = std::gcd(std::llabs(b.x - a.x), std::llabs(b.y - a.y));
    if (g == 0) return {a};
    std::vector<Point> out;
    for (long long k = 0; k <= g; ++k) out.push_back({a.x + k * (b.x - a.x) / g, a.y + k * (b.y - a.y) / g});
    return out;
}

std::vector<Point> boxPoints(const Polygon& pts, long long margin) {
    long long x0 = pts[0].x, x1 = pts[0].x, y0 = pts[0].y, y1 = pts[0].y;
    for (const Point& p : pts) {
        x0 = std::min(x0, p.x);
        x1 = std::max(x1, p.x);
        y0 = std::min(y0, p.y);
        y1 = std::max(y1, p.y);
    }
    std::vector<Point> out;
    for (long long x = x0 - margin; x <= x1 + margin; ++x) {
        for (long long y = y0 - margin; y <= y1 + margin; ++y) out.push_back({x, y});
    }
    return out;
}

Polygon doubled(const Polygon& pts) {
    Polygon out;
    for (const Point& p : pts) out.push_back({2 * p.x, 2 * p.y});
    return out;
}

Polygon reversed(Polygon pts) {
    std::reverse(pts.begin(), pts.end());
    return pts;
}

std::optional<long long> windingOrNull(const Point& p, const Polygon& pts) {
    try {
        return windingNumber(p, pts);
    } catch (const std::invalid_argument&) {
        return std::nullopt;
    }
}

std::vector<int> crossingsOf(const Point& p, const Polygon& pts) {
    std::vector<int> out;
    for (std::size_t i = 0; i < pts.size(); ++i) {
        const std::optional<int> c = edgeCrossing(p, pts[i], pts[(i + 1) % pts.size()]);
        out.push_back(c ? *c : 99);
    }
    return out;
}

template <typename E, typename F>
bool throwsWith(F f, const std::string& part) {
    try {
        f();
    } catch (const E& e) {
        return std::string(e.what()).find(part) != std::string::npos;
    }
    return false;
}

/* ---------- tests ---------- */

void testPinnedCases() {
    assert(kPinned.size() == 40);
    for (const PinnedCase& c : kPinned) {
        assert(polygonArea2(c.polygon) == c.area2);
        assert(polygonOrientation(c.polygon) == c.orientation);
        for (const PinnedQuery& q : c.queries) {
            assert(pointInPolygon(q.p, c.polygon) == q.evenOdd);
            assert(pointInPolygonNonzero(q.p, c.polygon) == q.nonzero);
            const std::optional<long long> w = windingOrNull(q.p, c.polygon);
            assert(w ? *w == q.winding : q.winding == kOnBoundary);
        }
    }
}

void testSquareAndTriangle() {
    assert(polygonArea2(kSquare) == 32);
    assert(polygonOrientation(kSquare) == 2);
    assert(polygonArea2({{0, 0}, {3, 1}, {1, 2}}) == 5);  // the area is 2.5
    assert(pointInPolygon({2, 2}, kSquare) == IN);
    assert(pointInPolygon({5, 2}, kSquare) == OUT);
    assert(pointInPolygon({4, 1}, kSquare) == ON);
    assert(windingNumber({2, 2}, kSquare) == 1);
    assert(windingNumber({2, 2}, reversed(kSquare)) == -1);
    assert(std::string(locationName(IN)) == "inside" && std::string(locationName(ON)) == "boundary");
}

void testClockwiseRotationAndTranslation() {
    Rng rng(1);
    for (int t = 0; t < 200; ++t) {
        const Polygon poly = randomPolygon(rng, static_cast<int>(rng.range(0, 9)), 8);
        const long long area2 = polygonArea2(poly);
        assert(polygonArea2(reversed(poly)) == -area2);
        for (std::size_t s = 0; s < poly.size(); ++s) {
            Polygon rotated(poly.begin() + s, poly.end());
            rotated.insert(rotated.end(), poly.begin(), poly.begin() + s);
            assert(polygonArea2(rotated) == area2);
        }
        Polygon shifted = poly;
        for (Point& p : shifted) p = {p.x + 37, p.y - 21};
        assert(polygonArea2(shifted) == area2);
        assert(polygonOrientation(poly) == (area2 == 0 ? 0 : area2 > 0 ? 2 : 1));
    }
}

void testFanFromEveryVertex() {
    Rng rng(3);
    for (int t = 0; t < 300; ++t) {
        const int n = static_cast<int>(rng.range(3, 10));
        const Polygon poly = t % 2 ? randomSimplePolygon(rng, n, 8) : randomPolygon(rng, n, 8);
        for (std::size_t k = 0; k < poly.size(); ++k) assert(fanArea2(poly, k) == polygonArea2(poly));
    }
}

void testPicksTheorem() {
    // 2 * area = 2I + B - 2 for a simple lattice polygon, I and B counted point by point.
    Rng rng(4);
    for (int t = 0; t < 150; ++t) {
        const Polygon poly = randomSimplePolygon(rng, static_cast<int>(rng.range(3, 9)), 7);
        long long interior = 0, boundary = 0;
        for (const Point& p : boxPoints(poly, 0)) {
            if (!onBoundary(p, poly) && windingByAngles(p, poly) != 0) ++interior;
        }
        for (std::size_t i = 0; i < poly.size(); ++i) {
            const Point& a = poly[i];
            const Point& b = poly[(i + 1) % poly.size()];
            boundary += std::gcd(std::llabs(b.x - a.x), std::llabs(b.y - a.y));
        }
        assert(std::llabs(polygonArea2(poly)) == 2 * interior + boundary - 2);
    }
}

void testDegeneratePolygons() {
    assert(polygonArea2({}) == 0 && polygonOrientation({}) == 0);
    assert(polygonArea2({{3, 3}}) == 0);
    assert(polygonArea2({{0, 0}, {4, 2}}) == 0);
    assert(polygonArea2({{0, 0}, {2, 0}, {4, 0}}) == 0 && polygonOrientation({{0, 0}, {2, 0}, {4, 0}}) == 0);
    assert(polygonArea2({{0, 0}, {2, 2}, {5, 5}, {1, 1}}) == 0);
    assert(pointInPolygon({0, 0}, {}) == OUT && windingNumber({0, 0}, {}) == 0);
    assert(pointInPolygon({3, 3}, {{3, 3}}) == ON);
    assert(pointInPolygon({3, 4}, {{3, 3}}) == OUT);
    const Polygon segment = {{0, 0}, {4, 2}};
    assert(pointInPolygon({2, 1}, segment) == ON);
    assert(pointInPolygon({6, 3}, segment) == OUT);  // on the line, past the end
    for (const Polygon& poly : std::vector<Polygon>{{{5, 5}}, segment, {{0, 0}, {2, 0}, {4, 0}}, {{0, 0}, {2, 2}, {5, 5}, {1, 1}}, {{1, 1}, {1, 1}, {1, 1}}}) {
        const Polygon big = doubled(poly);
        for (const Point& p : boxPoints(big, 1)) {
            const Location expected = onBoundary(p, big) ? ON : OUT;
            assert(pointInPolygon(p, big) == expected);
            assert(pointInPolygonNonzero(p, big) == expected);
        }
    }
}

void testRepeatedAndCollinearVerticesChangeNothing() {
    const std::vector<Polygon> variants = {
        {{0, 0}, {4, 0}, {4, 0}, {4, 4}, {0, 4}},
        {{0, 0}, {4, 0}, {4, 4}, {0, 4}, {0, 0}},
        {{0, 0}, {2, 0}, {4, 0}, {4, 4}, {0, 4}},
        {{0, 0}, {4, 0}, {4, 2}, {4, 4}, {2, 4}, {0, 4}, {0, 2}},
    };
    for (const Polygon& poly : variants) {
        assert(polygonArea2(poly) == 32);
        for (const Point& p : boxPoints(kSquare, 2)) {
            assert(pointInPolygon(p, poly) == pointInPolygon(p, kSquare));
            assert(windingOrNull(p, poly) == windingOrNull(p, kSquare));
        }
    }
    assert(polygonArea2({{0, 0}, {4, 0}, {4, 2}, {6, 2}, {4, 2}, {4, 4}, {0, 4}}) == 32);  // a spike of no width
}

void testHalfOpenRule() {
    // The diamond's edges: (2,0)->(4,2), (4,2)->(2,4), (2,4)->(0,2), (0,2)->(2,0).
    assert((crossingsOf({1, 2}, kDiamond) == std::vector<int>{0, 1, 0, 0}));   // through a vertex: once
    assert((crossingsOf({-1, 2}, kDiamond) == std::vector<int>{0, 1, -1, 0}));  // two vertices
    assert((crossingsOf({-1, 0}, kDiamond) == std::vector<int>{1, 0, 0, -1}));  // a valley: twice
    assert((crossingsOf({-1, 4}, kDiamond) == std::vector<int>{0, 0, 0, 0}));   // a peak: never
    assert(pointInPolygon({1, 2}, kDiamond) == IN);
    assert(pointInPolygon({-1, 2}, kDiamond) == OUT);
    assert(pointInPolygon({-1, 0}, kDiamond) == OUT);
    assert(pointInPolygon({-1, 4}, kDiamond) == OUT);
    // Along horizontal edges.
    assert(pointInPolygon({-1, 0}, kSquare) == OUT);
    assert(pointInPolygon({-1, 4}, kSquare) == OUT);
    assert(pointInPolygon({1, 2}, kLShape) == IN);
    assert(pointInPolygon({-1, 2}, kLShape) == OUT);
    assert(pointInPolygon({3, 2}, kLShape) == ON);
    assert(pointInPolygon({5, 2}, kLShape) == OUT);
    assert(pointInPolygon({3, 3}, kLShape) == OUT);
}

void testBoundaryOnEveryVertexAndEdgePoint() {
    Rng rng(5);
    std::vector<Polygon> polygons = {kSquare, kDiamond, kLShape, kStar, kBowtie};
    for (int t = 0; t < 60; ++t) polygons.push_back(randomSimplePolygon(rng, static_cast<int>(rng.range(3, 9)), 7));
    for (int t = 0; t < 60; ++t) polygons.push_back(randomPolygon(rng, static_cast<int>(rng.range(1, 9)), 7));
    for (const Polygon& poly : polygons) {
        for (const Polygon& target : {poly, doubled(poly)}) {
            for (std::size_t i = 0; i < target.size(); ++i) {
                for (const Point& p : edgeLatticePoints(target[i], target[(i + 1) % target.size()])) {
                    assert(pointInPolygon(p, target) == ON);
                    assert(pointInPolygonNonzero(p, target) == ON);
                    assert(!windingOrNull(p, target));
                }
            }
        }
    }
}

void testAgainstAngleSum() {
    Rng rng(6);
    for (int t = 0; t < 120; ++t) {
        const Polygon poly = doubled(randomSimplePolygon(rng, static_cast<int>(rng.range(3, 9)), 6));
        const int orientation = polygonOrientation(poly);
        for (const Point& p : boxPoints(poly, 1)) {
            if (onBoundary(p, poly)) {
                assert(pointInPolygon(p, poly) == ON && pointInPolygonNonzero(p, poly) == ON);
                continue;
            }
            const long long w = windingByAngles(p, poly);
            assert(w == 0 || w == (orientation == 2 ? 1 : -1));
            assert(windingNumber(p, poly) == w);
            assert(pointInPolygon(p, poly) == (w ? IN : OUT));
            assert(pointInPolygonNonzero(p, poly) == pointInPolygon(p, poly));
        }
    }
    int disagreements = 0;
    for (int t = 0; t < 150; ++t) {
        const Polygon poly = doubled(randomPolygon(rng, static_cast<int>(rng.range(3, 9)), 5));
        for (const Point& p : boxPoints(poly, 1)) {
            if (onBoundary(p, poly)) {
                assert(pointInPolygon(p, poly) == ON && pointInPolygonNonzero(p, poly) == ON);
                continue;
            }
            const long long w = windingByAngles(p, poly);
            assert(windingNumber(p, poly) == w);
            assert(pointInPolygon(p, poly) == (w % 2 ? IN : OUT));
            assert(pointInPolygonNonzero(p, poly) == (w ? IN : OUT));
            disagreements += pointInPolygon(p, poly) != pointInPolygonNonzero(p, poly);
        }
    }
    assert(disagreements > 0);
}

void testPentagramAndFigureEight() {
    assert(polygonArea2(kStar) == 74);
    assert(pointInPolygon({0, 0}, kStar) == OUT);  // crossed twice
    assert(windingNumber({0, 0}, kStar) == 2);     // wound around twice
    assert(pointInPolygonNonzero({0, 0}, kStar) == IN);
    assert(windingNumber({0, 0}, reversed(kStar)) == -2);
    for (const Point& tip : std::vector<Point>{{0, 4}, {-3, 0}, {2, -3}}) {
        assert(pointInPolygon(tip, kStar) == IN && windingNumber(tip, kStar) == 1);
    }
    assert(polygonArea2(kBowtie) == 0 && polygonOrientation(kBowtie) == 0);
    assert(windingNumber({1, 2}, kBowtie) == 1 && pointInPolygon({1, 2}, kBowtie) == IN);
    assert(windingNumber({3, 2}, kBowtie) == -1 && pointInPolygon({3, 2}, kBowtie) == IN);
    assert(pointInPolygon({2, 2}, kBowtie) == ON);
}

void testTheBound() {
    const Polygon square = {{-kB, -kB}, {kB, -kB}, {kB, kB}, {-kB, kB}};
    assert(polygonArea2(square) == 8000000000000000000LL);  // the largest simple polygon fits
    Polygon twice = square;
    twice.insert(twice.end(), square.begin(), square.end());
    assert(throwsWith<std::overflow_error>([&] { polygonArea2(twice); }, "does not fit in 64 bits"));
    assert(polygonOrientation(twice) == 2);  // the sign is still known
    assert(throwsWith<std::overflow_error>([&] { polygonArea2(reversed(twice)); }, "does not fit in 64 bits"));
    // Around twice and back twice: the running sum reaches 16 * 10^18, past 2^63 - 1, and
    // returns to 0. A long long accumulator would overflow here (the sanitizers would say so).
    const Polygon backwards = {square[0], square[3], square[2], square[1]};
    Polygon thereAndBack = twice;
    for (int k = 0; k < 2; ++k) thereAndBack.insert(thereAndBack.end(), backwards.begin(), backwards.end());
    assert(polygonArea2(thereAndBack) == 0 && polygonOrientation(thereAndBack) == 0);
    // Point tests at the bound: cross products of 4 * 10^18.
    assert(std::llabs(crossProduct({-kB, -kB}, {kB, -kB}, {kB, kB})) == 4000000000000000000LL);
    assert(pointInPolygon({kB - 1, -kB + 1}, square) == IN);
    assert(pointInPolygon({kB, kB}, square) == ON);
    const Polygon triangle = {{-kB, -kB}, {kB, -kB}, {kB, kB}};
    assert(pointInPolygon({kB - 1, kB - 2}, triangle) == IN);
    assert(pointInPolygon({kB - 2, kB - 1}, triangle) == OUT);
    assert(pointInPolygon({kB - 1, kB - 1}, triangle) == ON);
    // One past the bound, in a vertex or in the query point.
    assert(throwsWith<std::out_of_range>([&] { polygonArea2({{0, 0}, {kB + 1, 0}, {0, 1}}); }, "vertex 1 (1000000001, 0)"));
    assert(throwsWith<std::out_of_range>([&] { polygonOrientation({{0, -kB - 1}}); }, "vertex 0"));
    assert(throwsWith<std::out_of_range>([&] { pointInPolygon({0, kB + 1}, square); }, "point (0, 1000000001)"));
    assert(throwsWith<std::out_of_range>([&] { windingNumber({-kB - 1, 0}, square); }, "outside -10^9..10^9"));
    assert(throwsWith<std::out_of_range>([&] { pointInPolygonNonzero({0, 0}, {{0, 0}, {kB + 1, kB + 1}}); }, "vertex 1"));
}

void testWindingNumberErrors() {
    assert(throwsWith<std::invalid_argument>([] { windingNumber({4, 1}, kSquare); }, "point (4, 1) is on the boundary"));
    assert(throwsWith<std::invalid_argument>([] { windingNumber({3, 3}, {{3, 3}}); }, "on the boundary"));
}

void testPointOnSegment() {
    assert(pointOnSegment({1, 0}, {0, 0}, {2, 0}));
    assert(!pointOnSegment({3, 0}, {0, 0}, {2, 0}));
    assert(!pointOnSegment({1, 1}, {0, 0}, {2, 0}));
    assert(pointOnSegment({2, 2}, {2, 2}, {2, 2}));
    Rng rng(9);
    for (int t = 0; t < 2000; ++t) {
        const Point p = {rng.range(-4, 4), rng.range(-4, 4)}, a = {rng.range(-4, 4), rng.range(-4, 4)}, b = {rng.range(-4, 4), rng.range(-4, 4)};
        assert(pointOnSegment(p, a, b) == onSegmentByDot(p, a, b));
    }
}

}  // namespace

int main() {
    testPinnedCases();
    testSquareAndTriangle();
    testClockwiseRotationAndTranslation();
    testFanFromEveryVertex();
    testPicksTheorem();
    testDegeneratePolygons();
    testRepeatedAndCollinearVerticesChangeNothing();
    testHalfOpenRule();
    testBoundaryOnEveryVertexAndEdgePoint();
    testAgainstAngleSum();
    testPentagramAndFigureEight();
    testTheBound();
    testWindingNumberErrors();
    testPointOnSegment();
    std::cout << "All polygon area and point in polygon tests passed." << std::endl;
    return 0;
}
