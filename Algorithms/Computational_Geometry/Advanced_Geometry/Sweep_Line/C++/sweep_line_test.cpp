/**
 * Unit tests for the sweep line. The pinned cases (between the PINNED markers) were computed by
 * the Python implementation (sweep_line.py): the pair, the events and the pair tests of every
 * segment set (the comparisons differ, because the status here is a std::set and Python's is a
 * treap), and the area, events and tree visits of every rectangle set. The rest checks
 * shamosHoey against a brute force over all pairs with an independent parametric test on
 * seeded random sets full of degenerate segments, the status order against exact heights at
 * the sweep line, every degenerate rule and the tie rule, the union area against the
 * compressed grid, inclusion-exclusion and a count of unit squares, the work (events, pair
 * tests, comparisons, tree visits) and the 64-bit bound.
 */
#include <algorithm>
#include <cassert>
#include <cmath>
#include <cstdint>
#include <iostream>
#include <optional>
#include <set>
#include <stdexcept>
#include <string>
#include <utility>
#include <vector>

#include "sweep_line.cpp"

namespace {

constexpr long long kB = kMaxCoordinate;

struct PinnedSweep {
    std::vector<Segment> segments;
    int i, j;  // -1, -1: no two segments intersect
    long long events, checks;
};

struct PinnedUnion {
    std::vector<Rectangle> rectangles;
    long long area, events, visits;
};

// PINNED (generated from Python)
const std::vector<PinnedSweep> kPinnedSweeps = {
    {{{{0, 0}, {8, 4}}, {{0, 3}, {3, 2}}, {{1, 6}, {8, 1}}}, 0, 2, 4, 3},
    {{{{8, 4}, {0, 0}}, {{3, 2}, {0, 3}}, {{8, 1}, {1, 6}}}, 0, 2, 4, 3},
    {{{{0, 0}, {4, 0}}, {{0, 1}, {4, 2}}, {{1, 3}, {3, 3}}}, -1, -1, 6, 2},
    {{{{0, 0}, {8, 4}}, {{0, 6}, {8, 1}}}, 0, 1, 2, 1},
    {{{{0, 0}, {2, 0}}, {{2, 0}, {3, 1}}}, 0, 1, 2, 1},
    {{{{0, 0}, {4, 0}}, {{2, 0}, {2, 3}}}, 0, 1, 2, 1},
    {{{{0, 0}, {2, 0}}, {{1, 0}, {3, 0}}}, 0, 1, 2, 1},
    {{{{0, 0}, {1, 0}}, {{1, 0}, {2, 0}}}, 0, 1, 2, 1},
    {{{{0, 0}, {1, 0}}, {{2, 0}, {3, 0}}}, -1, -1, 4, 0},
    {{{{2, -1}, {2, 3}}, {{0, 1}, {4, 1}}}, 0, 1, 2, 1},
    {{{{1, 0}, {1, 2}}, {{1, 1}, {1, 4}}}, 0, 1, 2, 1},
    {{{{1, 0}, {1, 1}}, {{1, 2}, {1, 4}}}, -1, -1, 4, 1},
    {{{{0, 0}, {4, 4}}, {{2, 2}, {2, 2}}}, 0, 1, 2, 1},
    {{{{3, 3}, {3, 3}}, {{3, 3}, {3, 3}}}, 0, 1, 2, 1},
    {{{{0, 0}, {4, 4}}, {{3, 1}, {3, 1}}}, -1, -1, 4, 1},
    {{{{0, 0}, {2, 1}}, {{5, 5}, {6, 6}}, {{0, 0}, {2, 1}}}, 0, 2, 2, 1},
    {{}, -1, -1, 0, 0},
    {{{{0, 0}, {1, 1}}}, -1, -1, 2, 0},
    {{{{0, 0}, {2, 0}}, {{0, 1}, {2, 1}}, {{0, 2}, {2, 2}}, {{3, 0}, {4, 3}}}, -1, -1, 8, 2},
    {{{{0, 0}, {4, 4}}, {{0, 4}, {4, 0}}, {{0, 2}, {4, 2}}}, 0, 2, 2, 1},
    {{{{-kB, -kB}, {kB, kB}}, {{-kB, kB}, {kB, -kB}}}, 0, 1, 2, 1},
    {{{{-kB, -kB}, {kB, -kB}}, {{-kB, kB}, {kB, kB}}, {{-kB + 1, -kB + 1}, {kB - 1, kB - 1}}}, -1, -1, 6, 4},
    {{{{-5, -6}, {-4, -6}}, {{0, -1}, {1, -1}}, {{-1, -5}, {1, -6}}, {{-1, 5}, {1, 4}}, {{-1, -5}, {1, -4}}, {{4, -1}, {5, -1}}}, 2, 4, 4, 1},
    {{{{6, 6}, {6, 6}}, {{-3, -5}, {-5, 6}}, {{-6, 0}, {-1, -5}}, {{3, 2}, {-6, -2}}, {{-1, -4}, {-1, 4}}}, 2, 3, 2, 1},
    {{{{-3, 0}, {2, -3}}, {{0, 3}, {2, -3}}, {{-6, 6}, {0, 6}}}, 0, 1, 3, 2},
    {{{{5, -6}, {7, -7}}, {{-6, 0}, {-4, -1}}, {{3, 3}, {3, 2}}}, -1, -1, 6, 0},
    {{{{0, -5}, {0, -5}}, {{-4, 1}, {-1, 1}}, {{-5, 6}, {-4, 1}}, {{3, 4}, {3, -6}}, {{1, -4}, {-5, 4}}, {{5, 5}, {5, -5}}, {{1, 1}, {4, 6}}}, 2, 4, 2, 1},
    {{{{6, 1}, {-5, 0}}, {{-4, 6}, {-4, 6}}, {{6, 5}, {1, 4}}, {{5, -3}, {-1, -2}}, {{5, -6}, {3, -2}}, {{0, 1}, {0, 1}}, {{3, 3}, {-1, 3}}}, 3, 4, 9, 8},
};
const std::vector<PinnedUnion> kPinnedUnions = {
    {{{0, 0, 4, 3}, {2, 1, 6, 4}, {1, 2, 3, 5}}, 23, 6, 34},
    {{{0, 0, 4, 4}, {1, 1, 2, 2}}, 16, 4, 12},
    {{{0, 0, 2, 2}, {2, 0, 4, 2}}, 8, 4, 4},
    {{{0, 0, 1, 1}, {1, 1, 2, 2}}, 2, 4, 12},
    {{{0, 0, 3, 3}, {0, 0, 3, 3}}, 9, 4, 4},
    {{{1, 0, 1, 5}, {0, 0, 2, 2}}, 4, 4, 8},
    {{{0, 3, 5, 3}}, 0, 2, 0},
    {{}, 0, 0, 0},
    {{{-3, -3, -1, -1}, {-2, -2, 2, 2}}, 19, 4, 16},
    {{{0, 1, 3, 2}, {1, 0, 2, 3}}, 5, 4, 12},
    {{{0, 0, 1, 1}, {0, 1, 1, 2}, {0, 2, 1, 3}, {1, 0, 2, 3}}, 6, 8, 28},
    {{{-kB, -kB, kB, kB}}, 4000000000000000000LL, 2, 2},
    {{{-kB, -kB, 0, 0}, {0, 0, kB, kB}, {-kB, 0, 0, kB}, {-kB, -kB, kB, -kB}}, 3000000000000000000LL, 8, 18},
    {{{-1, -5, 6, 4}, {-3, -3, 0, 2}, {-4, -4, -2, 6}, {2, -2, 2, 5}}, 88, 8, 56},
    {{{-5, -3, 2, -2}, {1, 4, 2, 6}, {-5, -6, -4, -1}, {1, -3, 6, -2}, {-5, -4, -2, -1}, {-4, 3, -2, 5}}, 25, 12, 76},
    {{{-2, 3, 4, 4}, {-3, 2, 3, 5}, {1, 1, 2, 6}, {0, -4, 3, -2}}, 27, 8, 52},
};
// END PINNED

using Segments = std::vector<Segment>;
using Rectangles = std::vector<Rectangle>;
using Pair = std::optional<std::pair<int, int>>;

const Pair kNone = std::nullopt;

Pair pairOf(int i, int j) {
    return std::make_pair(i, j);
}

/* ---------- independent references ---------- */

long long cross(const Point& o, const Point& a, const Point& b) {
    return (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
}

// p on the closed segment ef: collinear, and between the ends by a dot product.
bool onSegment(const Point& p, const Point& e, const Point& f) {
    if (e == f) return p == e;
    const long long dot = (p.x - e.x) * (f.x - e.x) + (p.y - e.y) * (f.y - e.y);
    const long long len2 = (f.x - e.x) * (f.x - e.x) + (f.y - e.y) * (f.y - e.y);
    return cross(e, f, p) == 0 && 0 <= dot && dot <= len2;
}

// The parametric test with no division: p + t r = q + u s, 0 <= t, u <= 1, times r x s.
bool meet(const Segment& s, const Segment& t) {
    const Point &a = s.a, &b = s.b, &c = t.a, &d = t.b;
    const long long rx = b.x - a.x, ry = b.y - a.y, qx = d.x - c.x, qy = d.y - c.y;
    long long rxq = rx * qy - ry * qx;
    if (rxq != 0) {
        const long long wx = c.x - a.x, wy = c.y - a.y;
        long long tt = wx * qy - wy * qx;
        long long u = wx * ry - wy * rx;
        if (rxq < 0) {
            rxq = -rxq;
            tt = -tt;
            u = -u;
        }
        return 0 <= tt && tt <= rxq && 0 <= u && u <= rxq;
    }
    return onSegment(a, c, d) || onSegment(b, c, d) || onSegment(c, a, b) || onSegment(d, a, b);
}

std::vector<std::pair<int, int>> bruteForcePairs(const Segments& segs) {
    std::vector<std::pair<int, int>> out;
    for (std::size_t i = 0; i < segs.size(); ++i) {
        for (std::size_t j = i + 1; j < segs.size(); ++j) {
            if (meet(segs[i], segs[j])) out.emplace_back(static_cast<int>(i), static_cast<int>(j));
        }
    }
    return out;
}

// A small linear congruential generator, so the random sets are the same with every compiler.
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

// Random segments with many degenerate ones: vertical, horizontal, of length 0, sharing an
// endpoint with an earlier one, and now and then a duplicate.
Segments randomSegments(Rng& rng, int n, long long span) {
    Segments segs;
    for (int k = 0; k < n; ++k) {
        const Point a = {rng.range(-span, span), rng.range(-span, span)};
        const long long r = rng.range(0, 99);
        Point b;
        if (r < 15) {
            b = {a.x, rng.range(-span, span)};
        } else if (r < 25) {
            b = a;
        } else if (r < 35) {
            b = {rng.range(-span, span), a.y};
        } else if (r < 45 && !segs.empty()) {
            const Segment& s = segs[static_cast<std::size_t>(rng.range(0, static_cast<long long>(segs.size()) - 1))];
            b = rng.range(0, 1) ? s.a : s.b;
        } else {
            b = {rng.range(-span, span), rng.range(-span, span)};
        }
        segs.push_back(rng.range(0, 1) ? Segment{a, b} : Segment{b, a});
    }
    if (!segs.empty() && rng.range(0, 9) == 0) segs.push_back(segs[static_cast<std::size_t>(rng.range(0, static_cast<long long>(segs.size()) - 1))]);
    return segs;
}

// Short segments spread out: often no two of them meet, so the sweep runs to the end.
Segments shortSegments(Rng& rng, int n, long long span) {
    Segments segs;
    for (int k = 0; k < n; ++k) {
        const Point a = {rng.range(-span, span), rng.range(-span, span)};
        if (rng.range(0, 9) < 3) {
            segs.push_back({a, {a.x, a.y + rng.range(0, 3)}});
        } else {
            segs.push_back({a, {a.x + rng.range(0, 5), a.y + rng.range(-2, 2)}});
        }
    }
    return segs;
}

// n segments in their own horizontal bands with overlapping x ranges: no two meet.
Segments stackedSegments(Rng& rng, int n) {
    std::vector<long long> bands(static_cast<std::size_t>(n));
    for (int k = 0; k < n; ++k) bands[static_cast<std::size_t>(k)] = k;
    for (int k = n - 1; k > 0; --k) std::swap(bands[static_cast<std::size_t>(k)], bands[static_cast<std::size_t>(rng.range(0, k))]);
    Segments segs;
    for (long long b : bands) {
        const long long x1 = rng.range(0, 1000000);
        segs.push_back({{x1, 3 * b}, {x1 + rng.range(1, 1000000), 3 * b + 1}});
    }
    return segs;
}

Rectangles randomRectangles(Rng& rng, int n, long long span) {
    Rectangles rects;
    for (int k = 0; k < n; ++k) {
        long long x1 = rng.range(-span, span), x2 = rng.range(-span, span);
        long long y1 = rng.range(-span, span), y2 = rng.range(-span, span);
        if (x1 > x2) std::swap(x1, x2);
        if (y1 > y2) std::swap(y1, y2);
        rects.push_back({x1, y1, x2, y2});
    }
    return rects;
}

// The union area as a sum over the cells of the compressed grid: no sweep.
long long gridArea(const Rectangles& rects) {
    std::vector<long long> xs, ys;
    for (const Rectangle& r : rects) {
        xs.push_back(r.x1);
        xs.push_back(r.x2);
        ys.push_back(r.y1);
        ys.push_back(r.y2);
    }
    std::sort(xs.begin(), xs.end());
    xs.erase(std::unique(xs.begin(), xs.end()), xs.end());
    std::sort(ys.begin(), ys.end());
    ys.erase(std::unique(ys.begin(), ys.end()), ys.end());
    long long total = 0;
    for (std::size_t i = 0; i + 1 < xs.size(); ++i) {
        for (std::size_t j = 0; j + 1 < ys.size(); ++j) {
            for (const Rectangle& r : rects) {
                if (r.x1 <= xs[i] && xs[i + 1] <= r.x2 && r.y1 <= ys[j] && ys[j + 1] <= r.y2) {
                    total += (xs[i + 1] - xs[i]) * (ys[j + 1] - ys[j]);
                    break;
                }
            }
        }
    }
    return total;
}

// The alternating sum over every subset of the rectangles: 2^n terms, for small n.
long long inclusionExclusionArea(const Rectangles& rects) {
    long long total = 0;
    const std::size_t n = rects.size();
    for (std::size_t mask = 1; mask < (std::size_t{1} << n); ++mask) {
        long long x1 = -kB - 1, y1 = -kB - 1, x2 = kB + 1, y2 = kB + 1;
        int bitsSet = 0;
        for (std::size_t k = 0; k < n; ++k) {
            if (!(mask >> k & 1)) continue;
            ++bitsSet;
            x1 = std::max(x1, rects[k].x1);
            y1 = std::max(y1, rects[k].y1);
            x2 = std::min(x2, rects[k].x2);
            y2 = std::min(y2, rects[k].y2);
        }
        if (x1 < x2 && y1 < y2) total += (bitsSet % 2 ? 1 : -1) * (x2 - x1) * (y2 - y1);
    }
    return total;
}

long long unitSquareCount(const Rectangles& rects) {
    long long count = 0;
    for (long long x = -8; x < 8; ++x) {
        for (long long y = -8; y < 8; ++y) {
            for (const Rectangle& r : rects) {
                if (r.x1 <= x && x + 1 <= r.x2 && r.y1 <= y && y + 1 <= r.y2) {
                    ++count;
                    break;
                }
            }
        }
    }
    return count;
}

// The sign of height(s) - height(t) at x, exactly: heights as fractions, cross-multiplied in
// 128 bits. The height of a vertical segment is its lower end.
int exactHeightOrder(const Segment& s, const Segment& t, long long x) {
    auto height = [x](const Segment& g, __int128& num, __int128& den) {
        const Segment o = g.b < g.a ? Segment{g.b, g.a} : g;
        if (o.a.x == o.b.x) {
            num = o.a.y;
            den = 1;
        } else {
            den = o.b.x - o.a.x;
            num = static_cast<__int128>(o.a.y) * den + static_cast<__int128>(o.b.y - o.a.y) * (x - o.a.x);
        }
    };
    __int128 ns, ds, nt, dt;
    height(s, ns, ds);
    height(t, nt, dt);
    const __int128 diff = ns * dt - nt * ds;
    return (diff > 0) - (diff < 0);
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
    assert(kPinnedSweeps.size() + kPinnedUnions.size() == 44);
    for (const PinnedSweep& c : kPinnedSweeps) {
        const SweepResult r = shamosHoey(c.segments);
        assert(r.pair == (c.i < 0 ? kNone : pairOf(c.i, c.j)));
        assert(r.events == c.events && r.checks == c.checks);
        assert(r.pair.has_value() == !bruteForcePairs(c.segments).empty());
    }
    for (const PinnedUnion& c : kPinnedUnions) {
        const UnionResult u = rectangleUnionSweep(c.rectangles);
        assert(u.area == c.area && u.events == c.events && u.visits == c.visits);
    }
}

void testPredicate() {
    assert(segmentsIntersect({{0, 0}, {4, 4}}, {{0, 4}, {4, 0}}));   // a crossing
    assert(segmentsIntersect({{0, 0}, {4, 0}}, {{2, 0}, {2, 3}}));   // a T-junction
    assert(segmentsIntersect({{0, 0}, {1, 0}}, {{1, 0}, {1, 1}}));   // a shared end
    assert(segmentsIntersect({{0, 0}, {2, 0}}, {{1, 0}, {3, 0}}));   // collinear overlap
    assert(!segmentsIntersect({{0, 0}, {1, 0}}, {{2, 0}, {3, 0}}));  // collinear, apart
    assert(!segmentsIntersect({{0, 0}, {2, 0}}, {{0, 1}, {2, 1}}));  // parallel
    assert(segmentsIntersect({{0, 0}, {2, 0}}, {{1, 0}, {1, 0}}));   // a point on it
    assert(crossProduct({0, 0}, {4, 4}, {1, 2}) == 4 && crossProduct({0, 0}, {4, 4}, {2, 1}) == -4);
    Rng rng(1);
    for (int t = 0; t < 20000; ++t) {
        const Segments two = randomSegments(rng, 2, 2 + rng.range(0, 7));
        assert(segmentsIntersect(two[0], two[1]) == meet(two[0], two[1]));
        assert(segmentsIntersect(two[1], two[0]) == meet(two[0], two[1]));
    }
}

void testWorkedExample() {
    const Segments segs = {{{0, 0}, {8, 4}}, {{0, 3}, {3, 2}}, {{1, 6}, {8, 1}}};
    const SweepResult r = shamosHoey(segs);
    assert(r.pair == pairOf(0, 2) && r.events == 4 && r.checks == 3);
    assert(findIntersectingPair(segs) == pairOf(0, 2) && anySegmentsIntersect(segs));
    assert(!findIntersectingPair({segs[0], segs[1]}));
    std::vector<Segment> o;
    for (const Segment& s : segs) o.push_back(oriented(s));
    std::vector<std::vector<long long>> events;
    for (const Event& e : sweepEvents(o)) events.push_back({e.x, e.kind, e.y, e.index});
    assert((events == std::vector<std::vector<long long>>{{0, 0, 0, 0}, {0, 0, 3, 1}, {1, 0, 6, 2}, {3, 1, 2, 1}, {8, 1, 1, 2}, {8, 1, 4, 0}}));
}

void testDegenerateCases() {
    // Touching counts (Line Intersection's convention).
    assert(findIntersectingPair({{{0, 0}, {2, 0}}, {{2, 0}, {3, 1}}}) == pairOf(0, 1));
    assert(findIntersectingPair({{{0, 0}, {4, 2}}, {{4, 2}, {5, -3}}}) == pairOf(0, 1));
    assert(findIntersectingPair({{{0, 4}, {2, 0}}, {{2, 0}, {4, 4}}}) == pairOf(0, 1));
    // Collinear.
    assert(findIntersectingPair({{{0, 0}, {6, 3}}, {{2, 1}, {4, 2}}}) == pairOf(0, 1));
    assert(!findIntersectingPair({{{0, 0}, {2, 1}}, {{4, 2}, {6, 3}}}));
    // Vertical.
    assert(findIntersectingPair({{{2, 1}, {2, 3}}, {{0, 1}, {4, 1}}}) == pairOf(0, 1));
    assert(findIntersectingPair({{{2, -2}, {2, 1}}, {{0, 1}, {4, 1}}}) == pairOf(0, 1));
    assert(!findIntersectingPair({{{2, 2}, {2, 3}}, {{0, 1}, {4, 1}}}));
    assert(findIntersectingPair({{{1, 0}, {1, 2}}, {{1, 2}, {1, 4}}}) == pairOf(0, 1));
    assert(!findIntersectingPair({{{1, 0}, {1, 4}}, {{2, 0}, {2, 4}}}));
    assert(findIntersectingPair({{{3, 0}, {3, 6}}, {{3, 2}, {5, 2}}, {{0, 9}, {9, 9}}}) == pairOf(0, 1));
    assert(!findIntersectingPair({{{3, 0}, {3, 1}}, {{3, 5}, {3, 6}}, {{3, 3}, {6, 3}}}));
    // Length 0, duplicates, empty, one.
    assert(findIntersectingPair({{{0, 0}, {4, 4}}, {{4, 4}, {4, 4}}}) == pairOf(0, 1));
    assert(!findIntersectingPair({{{3, 3}, {3, 3}}, {{3, 4}, {3, 4}}}));
    assert(findIntersectingPair({{{0, 0}, {2, 1}}, {{2, 1}, {0, 0}}}) == pairOf(0, 1));
    const SweepResult empty = shamosHoey({});
    assert(!empty.pair && empty.events == 0 && empty.checks == 0 && empty.comparisons == 0);
    assert(!anySegmentsIntersect({{{5, 5}, {5, 5}}}));
}

void testEventsAtTheSameX() {
    const Segments segs = {{{0, 2}, {2, 2}}, {{0, 0}, {2, 0}}, {{2, 1}, {0, 1}}, {{3, 0}, {4, 3}}};
    std::vector<Segment> o;
    for (const Segment& s : segs) o.push_back(oriented(s));
    const std::vector<Event> events = sweepEvents(o);
    std::vector<std::vector<long long>> first;
    for (std::size_t k = 0; k < 6; ++k) first.push_back({events[k].x, events[k].kind, events[k].y, events[k].index});
    assert((first == std::vector<std::vector<long long>>{{0, 0, 0, 1}, {0, 0, 1, 2}, {0, 0, 2, 0}, {2, 1, 0, 1}, {2, 1, 1, 2}, {2, 1, 2, 0}}));
    assert(!findIntersectingPair(segs));
}

void testTieRule() {
    assert(findIntersectingPair({{{0, 0}, {4, 4}}, {{0, 4}, {4, 0}}, {{0, 2}, {4, 2}}}) == pairOf(0, 2));
    assert(findIntersectingPair({{{0, 0}, {6, 0}}, {{0, 4}, {6, 4}}, {{9, 9}, {9, 9}}, {{3, 0}, {3, 4}}}) == pairOf(0, 3));
    assert(findIntersectingPair({{{3, 0}, {3, 4}}, {{0, 4}, {6, 4}}, {{9, 9}, {9, 9}}, {{0, 0}, {6, 0}}}) == pairOf(0, 3));
    const std::vector<Segment> o = {oriented({{0, 0}, {4, 4}}), oriented({{0, 0}, {4, 0}})};
    assert(compareSegments(o, 0, 1) == -1 && compareSegments(o, 1, 0) == 1 && compareSegments(o, 1, 1) == 0);
    // Not the leftmost intersection: 0 and 1 cross at (10, 10), 2 and 3 at (5, 31).
    assert(findIntersectingPair({{{0, 0}, {20, 20}}, {{0, 1}, {20, 19}}, {{4, 30}, {6, 32}}, {{4, 32}, {6, 30}}}) == pairOf(0, 1));
}

void testAgainstBruteForce() {
    Rng rng(2);
    const long long spans[] = {2, 3, 4, 6, 10, 30};
    int found = 0;
    for (int t = 0; t < 6000; ++t) {
        const Segments segs = randomSegments(rng, static_cast<int>(rng.range(0, 10)), spans[rng.range(0, 5)]);
        const SweepResult r = shamosHoey(segs);
        const std::vector<std::pair<int, int>> pairs = bruteForcePairs(segs);
        assert(r.pair.has_value() == !pairs.empty());
        if (r.pair) {
            ++found;
            assert(std::find(pairs.begin(), pairs.end(), *r.pair) != pairs.end());
        }
        assert(r.checks <= 3 * static_cast<long long>(segs.size()));
    }
    assert(found > 2000 && found < 5800);
    int clear = 0;
    for (int t = 0; t < 3000; ++t) {
        const int n = static_cast<int>(rng.range(2, 14));
        const Segments segs = shortSegments(rng, n, spans[rng.range(3, 5)]);
        const SweepResult r = shamosHoey(segs);
        const bool any = !bruteForcePairs(segs).empty();
        assert(r.pair.has_value() == any);
        if (!any) {
            ++clear;
            assert(r.events == 2 * n);
        }
    }
    assert(clear > 800);
}

void testStatusOrderIsTheHeightAtTheLine() {
    // For sets with no intersection: at every event x, any two segments that both reach x are
    // ordered by compareSegments exactly as by their exact heights there.
    Rng rng(4);
    long long pairsChecked = 0;
    for (int t = 0; t < 1500; ++t) {
        const Segments segs = shortSegments(rng, static_cast<int>(rng.range(2, 12)), 5 + 5 * rng.range(0, 1));
        if (!bruteForcePairs(segs).empty()) continue;
        std::vector<Segment> o;
        for (const Segment& s : segs) o.push_back(oriented(s));
        for (const Event& e : sweepEvents(o)) {
            for (int i = 0; i < static_cast<int>(o.size()); ++i) {
                for (int j = 0; j < static_cast<int>(o.size()); ++j) {
                    if (i == j || o[i].a.x > e.x || o[i].b.x < e.x || o[j].a.x > e.x || o[j].b.x < e.x) continue;
                    assert(compareSegments(o, i, j) == exactHeightOrder(o[i], o[j], e.x));
                    ++pairsChecked;
                }
            }
        }
    }
    assert(pairsChecked > 3000);
}

void testInvariance() {
    Rng rng(5);
    for (int t = 0; t < 1500; ++t) {
        const Segments segs = randomSegments(rng, static_cast<int>(rng.range(2, 8)), 4);
        const bool expected = !bruteForcePairs(segs).empty();
        const long long dx = rng.range(-20, 20), dy = rng.range(-20, 20);
        Segments flipped, shifted, mirrored, swapped, shuffled = segs;
        for (const Segment& s : segs) {
            flipped.push_back({s.b, s.a});
            shifted.push_back({{s.a.x + dx, s.a.y + dy}, {s.b.x + dx, s.b.y + dy}});
            mirrored.push_back({{-s.a.x, s.a.y}, {-s.b.x, s.b.y}});
            swapped.push_back({{s.a.y, s.a.x}, {s.b.y, s.b.x}});
        }
        std::reverse(shuffled.begin(), shuffled.end());
        for (const Segments& v : {flipped, shifted, mirrored, swapped, shuffled}) {
            const Pair p = findIntersectingPair(v);
            assert(p.has_value() == expected);
            if (p) assert(meet(v[static_cast<std::size_t>(p->first)], v[static_cast<std::size_t>(p->second)]));
        }
    }
}

void testWork() {
    // Without an intersection: 2n events and at most 3n pair tests; std::set makes about
    // log2(n) comparisons per insert (lower_bound, then a hinted insert) and none per removal.
    Rng rng(11);
    for (int n : {10, 100, 1000}) {
        const SweepResult r = shamosHoey(stackedSegments(rng, n));
        assert(!r.pair && r.events == 2 * n && r.checks <= 3 * n && r.checks > n);
    }
    for (int n : {500, 1000, 2000, 4000, 8000}) {
        const SweepResult r = shamosHoey(stackedSegments(rng, n));
        const double ratio = static_cast<double>(r.comparisons) / (n * std::log2(n));
        assert(ratio > 0.8 && ratio < 1.6);
    }
    for (int n : {10, 100, 1000, 4000}) {
        const Rectangles rects = randomRectangles(rng, n, 1000000);
        const UnionResult u = rectangleUnionSweep(rects);
        std::set<long long> ys;
        for (const Rectangle& r : rects) ys.insert({r.y1, r.y2});
        const double levels = std::ceil(std::log2(static_cast<double>(ys.size() - 1))) + 1;
        assert(u.events == 2 * n);
        assert(u.visits <= 2 * n * 4 * levels && u.visits > 2 * n * levels / 2);
    }
}

void testRectangles() {
    assert(rectangleUnionArea({{0, 0, 4, 3}, {2, 1, 6, 4}, {1, 2, 3, 5}}) == 23);
    CoverTree tree({0, 1, 2, 3, 4, 5});
    std::vector<long long> lengths;
    const int deltas[][3] = {{0, 3, 1}, {2, 5, 1}, {1, 4, 1}, {2, 5, -1}, {0, 3, -1}, {1, 4, -1}};
    for (const auto& d : deltas) {
        tree.add(d[0], d[1], d[2]);
        lengths.push_back(tree.coveredLength());
    }
    assert((lengths == std::vector<long long>{3, 5, 5, 4, 3, 0}));
    assert(rectangleUnionArea({{0, 0, 4, 4}, {1, 1, 2, 2}}) == 16);
    assert(rectangleUnionArea({{0, 0, 2, 2}, {2, 0, 4, 2}}) == 8);
    assert(rectangleUnionArea({{0, 0, 1, 1}, {1, 1, 2, 2}}) == 2);
    assert(rectangleUnionArea({{1, 0, 1, 5}}) == 0 && rectangleUnionArea({{0, 3, 5, 3}}) == 0 && rectangleUnionArea({{2, 2, 2, 2}}) == 0);
    assert(rectangleUnionArea({{1, 0, 1, 5}, {0, 0, 2, 2}, {0, 1, 9, 1}}) == 4);
    const UnionResult flat = rectangleUnionSweep({{0, 3, 5, 3}});
    assert(flat.area == 0 && flat.events == 2 && flat.visits == 0);
    const UnionResult none = rectangleUnionSweep({});
    assert(none.area == 0 && none.events == 0 && none.visits == 0);
    assert(rectangleUnionArea({{-5, 2, 7, 3}}) == 12);
    Rng rng(8);
    const long long spans[] = {3, 5, 10, 100};
    for (int t = 0; t < 3000; ++t) {
        const Rectangles rects = randomRectangles(rng, static_cast<int>(rng.range(0, 9)), spans[rng.range(0, 3)]);
        const long long area = rectangleUnionArea(rects);
        assert(area == gridArea(rects));
        if (rects.size() <= 6) assert(area == inclusionExclusionArea(rects));
    }
    for (int t = 0; t < 400; ++t) {
        const Rectangles rects = randomRectangles(rng, static_cast<int>(rng.range(1, 7)), 6);
        assert(rectangleUnionArea(rects) == unitSquareCount(rects));
    }
}

void testTheBound() {
    // Coordinates up to 10^9 are accepted; every cross product and area then fits in 64 bits.
    assert(findIntersectingPair({{{-kB, -kB}, {kB, kB}}, {{-kB, kB}, {kB, -kB}}}) == pairOf(0, 1));
    assert(!findIntersectingPair({{{-kB, -kB}, {kB, -kB}}, {{-kB, kB}, {kB, kB}}, {{-kB + 1, -kB + 1}, {kB - 1, kB - 1}}}));
    assert(crossProduct({-kB, -kB}, {kB, -kB}, {kB, kB}) == 4000000000000000000LL);
    assert(rectangleUnionArea({{-kB, -kB, kB, kB}}) == 4000000000000000000LL);
    assert(rectangleUnionArea({{-kB, -kB, kB, kB}, {-kB, -kB, kB, kB}, {0, 0, kB, kB}}) == 4000000000000000000LL);
    // One past it, anywhere.
    assert(throwsWith<std::out_of_range>([] { shamosHoey({{{0, 0}, {1, 1}}, {{0, 0}, {kB + 1, 0}}}); }, "segment 1 ((0, 0), (1000000001, 0))"));
    assert(throwsWith<std::out_of_range>([] { anySegmentsIntersect({{{0, -kB - 1}, {0, 0}}}); }, "outside -10^9..10^9"));
    assert(throwsWith<std::out_of_range>([] { rectangleUnionArea({{0, 0, kB + 1, 1}}); }, "rectangle 0 (0, 0, 1000000001, 1)"));
    assert(throwsWith<std::invalid_argument>([] { rectangleUnionArea({{0, 0, 1, 1}, {3, 0, 1, 4}}); }, "rectangle 1 (3, 0, 1, 4) has x1 > x2 or y1 > y2"));
    assert(throwsWith<std::invalid_argument>([] { rectangleUnionArea({{0, 4, 1, 0}}); }, "x1 > x2 or y1 > y2"));
}

}  // namespace

int main() {
    testPinnedCases();
    testPredicate();
    testWorkedExample();
    testDegenerateCases();
    testEventsAtTheSameX();
    testTieRule();
    testAgainstBruteForce();
    testStatusOrderIsTheHeightAtTheLine();
    testInvariance();
    testWork();
    testRectangles();
    testTheBound();
    std::cout << "All sweep line tests passed." << std::endl;
    return 0;
}
