/**
 * Sweep Line
 *
 * A vertical line moves from left to right and stops only at events, kept sorted by x; the
 * status is what the line crosses, in a structure ordered along it. Two applications, exact
 * with integer coordinates.
 *
 * shamosHoey decides whether any two of n closed segments intersect (touching counts, as in
 * Line Intersection) and returns the first pair it finds. Events: the left end of a segment
 * inserts it, the right end removes it; sorted by x, inserts before removals, then y, then
 * index. The status is a std::set ordered by the height at the sweep line, compared at the
 * larger of the two left x coordinates by the sign of a cross product (a vertical segment's
 * height is its lower end; equal heights put the lower index first). An insert tests the new
 * segment against its neighbour below, then above; a removal tests the two neighbours it
 * leaves next to each other. At most 3n pair tests, O(n log n) time. Reporting every
 * intersection (Bentley-Ottmann) is not here.
 *
 * rectangleUnionSweep returns the area of the union of axis-parallel rectangles: events at
 * the left and right edges, and a segment tree over the compressed y coordinates that keeps
 * the length covered at the line. O(n log n).
 *
 * The bound: every coordinate must satisfy |x|, |y| <= 10^9 (std::out_of_range otherwise).
 * Then a cross product multiplies differences of at most 2 * 10^9: each product is at most
 * 4 * 10^18 and their difference at most 8 * 10^18 < 2^63 - 1, so a long long holds it. An
 * area is at most (2 * 10^9)^2 = 4 * 10^18, and the running sum of the slabs only grows to it,
 * so it fits too.
 */
#include <algorithm>
#include <cstddef>
#include <iostream>
#include <iterator>
#include <optional>
#include <set>
#include <stdexcept>
#include <string>
#include <tuple>
#include <utility>
#include <vector>

struct Point {
    long long x, y;
};

inline bool operator==(const Point& a, const Point& b) {
    return a.x == b.x && a.y == b.y;
}

// (x, y) order: left to right, then bottom to top.
inline bool operator<(const Point& a, const Point& b) {
    return a.x < b.x || (a.x == b.x && a.y < b.y);
}

// A closed segment from a to b.
struct Segment {
    Point a, b;
};

// The axis-parallel rectangle x1 <= x <= x2, y1 <= y <= y2.
struct Rectangle {
    long long x1, y1, x2, y2;
};

// What shamosHoey found: the first intersecting pair (smaller index first), or none, and how
// many events, pair tests and status comparisons it took.
struct SweepResult {
    std::optional<std::pair<int, int>> pair;
    long long events = 0;
    long long checks = 0;
    long long comparisons = 0;
};

// The union area, the number of events (two per rectangle) and the segment tree nodes visited.
struct UnionResult {
    long long area = 0;
    long long events = 0;
    long long visits = 0;
};

// The largest coordinate the sweep functions accept, in absolute value.
constexpr long long kMaxCoordinate = 1000000000LL;

// Cross product of vectors OA and OB: positive if B is left of the line from O to A, negative
// if right, 0 if collinear. Exact for coordinates within the bound.
long long crossProduct(const Point& o, const Point& a, const Point& b) {
    return (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
}

static int sign(long long v) {
    return (v > 0) - (v < 0);
}

// True if p lies in the bounding box of a and b.
static bool withinBox(const Point& a, const Point& b, const Point& p) {
    return std::min(a.x, b.x) <= p.x && p.x <= std::max(a.x, b.x) &&
           std::min(a.y, b.y) <= p.y && p.y <= std::max(a.y, b.y);
}

// True if the closed segments share at least one point: a crossing, an end on the other
// segment, a collinear overlap, a segment of length 0 on the other. Line Intersection's test.
bool segmentsIntersect(const Segment& s, const Segment& t) {
    const Point &p1 = s.a, &p2 = s.b, &p3 = t.a, &p4 = t.b;
    const long long o1 = crossProduct(p1, p2, p3);
    const long long o2 = crossProduct(p1, p2, p4);
    const long long o3 = crossProduct(p3, p4, p1);
    const long long o4 = crossProduct(p3, p4, p2);
    if (sign(o1) * sign(o2) < 0 && sign(o3) * sign(o4) < 0) return true;
    return (o1 == 0 && withinBox(p1, p2, p3)) || (o2 == 0 && withinBox(p1, p2, p4)) ||
           (o3 == 0 && withinBox(p3, p4, p1)) || (o4 == 0 && withinBox(p3, p4, p2));
}

static bool inRange(long long v) {
    return -kMaxCoordinate <= v && v <= kMaxCoordinate;
}

static std::string pointText(const Point& p) {
    return "(" + std::to_string(p.x) + ", " + std::to_string(p.y) + ")";
}

static void checkSegments(const std::vector<Segment>& segments) {
    for (std::size_t i = 0; i < segments.size(); ++i) {
        const Segment& s = segments[i];
        if (!inRange(s.a.x) || !inRange(s.a.y) || !inRange(s.b.x) || !inRange(s.b.y)) {
            throw std::out_of_range("segment " + std::to_string(i) + " (" + pointText(s.a) + ", " + pointText(s.b) +
                                    ") has a coordinate outside -10^9..10^9");
        }
    }
}

// The segment from its smaller end to its larger end in (x, y) order.
static Segment oriented(const Segment& s) {
    return s.b < s.a ? Segment{s.b, s.a} : s;
}

enum EventKind { kInsert = 0, kRemove = 1 };  // at the same x an insert sorts first

struct Event {
    long long x;
    int kind;
    long long y;
    int index;
};

// Every event, sorted by x, inserts before removals, then y, then index.
static std::vector<Event> sweepEvents(const std::vector<Segment>& segs) {
    std::vector<Event> events;
    for (std::size_t i = 0; i < segs.size(); ++i) {
        events.push_back({segs[i].a.x, kInsert, segs[i].a.y, static_cast<int>(i)});
        events.push_back({segs[i].b.x, kRemove, segs[i].b.y, static_cast<int>(i)});
    }
    std::sort(events.begin(), events.end(), [](const Event& p, const Event& q) {
        return std::tie(p.x, p.kind, p.y, p.index) < std::tie(q.x, q.kind, q.y, q.index);
    });
    return events;
}

// The sign of p.y minus the height of s at x = p.x (p.x within the x range of s). The height
// of a vertical segment is its lower end; otherwise the cross product is positive exactly
// when p is above the line, because s runs left to right.
static int heightSign(const Segment& s, const Point& p) {
    if (s.a.x == s.b.x) return sign(p.y - s.a.y);
    return sign(crossProduct(s.a, s.b, p));
}

// The status order of two oriented segments: -1 if i is below j, 1 if above, 0 only for
// i == j. Compared at the larger of the two left x coordinates, where both exist; equal
// heights (a shared point) put the lower index first.
int compareSegments(const std::vector<Segment>& segs, int i, int j) {
    const Segment& s = segs[i];
    const Segment& t = segs[j];
    const int c = s.a.x >= t.a.x ? heightSign(t, s.a) : -heightSign(s, t.a);
    if (c != 0) return c;
    return (i > j) - (i < j);
}

// The std::set comparator: counts every comparison.
struct StatusOrder {
    const std::vector<Segment>* segs;
    long long* comparisons;
    bool operator()(int i, int j) const {
        ++*comparisons;
        return compareSegments(*segs, i, j) < 0;
    }
};

// Shamos-Hoey: the first intersecting pair the sweep finds, or none, with the work counts.
// Throws std::out_of_range for a coordinate beyond the bound. O(n log n).
SweepResult shamosHoey(const std::vector<Segment>& segments) {
    checkSegments(segments);
    std::vector<Segment> segs;
    segs.reserve(segments.size());
    for (const Segment& s : segments) segs.push_back(oriented(s));
    SweepResult result;
    using Status = std::set<int, StatusOrder>;
    Status status(StatusOrder{&segs, &result.comparisons});
    std::vector<Status::iterator> where(segs.size(), status.end());
    auto found = [&](int i, int j) {
        result.pair = std::make_pair(std::min(i, j), std::max(i, j));
        return result;
    };
    for (const Event& e : sweepEvents(segs)) {
        ++result.events;
        const int i = e.index;
        if (e.kind == kInsert) {
            const Status::iterator next = status.lower_bound(i);
            const std::optional<int> below = next == status.begin() ? std::nullopt : std::optional<int>(*std::prev(next));
            const std::optional<int> above = next == status.end() ? std::nullopt : std::optional<int>(*next);
            where[i] = status.insert(next, i);  // the hint: i goes just before next
            for (const std::optional<int>& other : {below, above}) {
                if (!other) continue;
                ++result.checks;
                if (segmentsIntersect(segs[*other], segs[i])) return found(*other, i);
            }
        } else {
            const Status::iterator it = where[i];
            const std::optional<int> below = it == status.begin() ? std::nullopt : std::optional<int>(*std::prev(it));
            const Status::iterator after = std::next(it);
            const std::optional<int> above = after == status.end() ? std::nullopt : std::optional<int>(*after);
            status.erase(it);
            if (below && above) {
                ++result.checks;
                if (segmentsIntersect(segs[*below], segs[*above])) return found(*below, *above);
            }
        }
    }
    return result;
}

// The pair shamosHoey finds, smaller index first, or std::nullopt.
std::optional<std::pair<int, int>> findIntersectingPair(const std::vector<Segment>& segments) {
    return shamosHoey(segments).pair;
}

// True if at least two of the closed segments share a point. O(n log n).
bool anySegmentsIntersect(const std::vector<Segment>& segments) {
    return shamosHoey(segments).pair.has_value();
}

// A segment tree over the elementary intervals [ys[k], ys[k + 1]): count[v] open rectangles
// cover all of node v's range (added there), covered[v] is the length of the range covered at
// least once. An interval is removed at exactly the nodes it was added to, so nothing is
// pushed down.
class CoverTree {
   public:
    explicit CoverTree(std::vector<long long> ys)
        : ys_(std::move(ys)), m_(ys_.size() > 1 ? ys_.size() - 1 : 0), count_(4 * std::max<std::size_t>(m_, 1), 0), covered_(count_.size(), 0) {}

    long long coveredLength() const { return m_ > 0 ? covered_[1] : 0; }

    // Add delta (+1 open, -1 close) to the cover count of [y1, y2); both are in ys.
    void add(long long y1, long long y2, int delta) {
        const std::size_t lo = static_cast<std::size_t>(std::lower_bound(ys_.begin(), ys_.end(), y1) - ys_.begin());
        const std::size_t hi = static_cast<std::size_t>(std::lower_bound(ys_.begin(), ys_.end(), y2) - ys_.begin());
        if (lo < hi) update(1, 0, m_, lo, hi, delta);
    }

    long long visits() const { return visits_; }
    const std::vector<int>& counts() const { return count_; }

   private:
    void update(std::size_t node, std::size_t lo, std::size_t hi, std::size_t left, std::size_t right, int delta) {
        ++visits_;
        if (right <= lo || hi <= left) return;
        if (left <= lo && hi <= right) {
            count_[node] += delta;
        } else {
            const std::size_t mid = (lo + hi) / 2;
            update(2 * node, lo, mid, left, right, delta);
            update(2 * node + 1, mid, hi, left, right, delta);
        }
        if (count_[node] > 0) {
            covered_[node] = ys_[hi] - ys_[lo];
        } else if (hi - lo == 1) {
            covered_[node] = 0;
        } else {
            covered_[node] = covered_[2 * node] + covered_[2 * node + 1];
        }
    }

    std::vector<long long> ys_;
    std::size_t m_;
    std::vector<int> count_;
    std::vector<long long> covered_;
    long long visits_ = 0;
};

static std::string rectangleText(const Rectangle& r) {
    return "(" + std::to_string(r.x1) + ", " + std::to_string(r.y1) + ", " + std::to_string(r.x2) + ", " + std::to_string(r.y2) + ")";
}

enum EdgeKind { kOpen = 0, kClose = 1 };  // at the same x an open sorts first

// The area of the union of the rectangles, with the number of events and tree visits.
// Throws std::out_of_range for a coordinate beyond the bound and std::invalid_argument for
// x1 > x2 or y1 > y2. A rectangle of width or height 0 adds nothing. O(n log n).
UnionResult rectangleUnionSweep(const std::vector<Rectangle>& rectangles) {
    std::vector<long long> ys;
    for (std::size_t i = 0; i < rectangles.size(); ++i) {
        const Rectangle& r = rectangles[i];
        if (!inRange(r.x1) || !inRange(r.y1) || !inRange(r.x2) || !inRange(r.y2)) {
            throw std::out_of_range("rectangle " + std::to_string(i) + " " + rectangleText(r) + " has a coordinate outside -10^9..10^9");
        }
        if (r.x1 > r.x2 || r.y1 > r.y2) {
            throw std::invalid_argument("rectangle " + std::to_string(i) + " " + rectangleText(r) + " has x1 > x2 or y1 > y2");
        }
        ys.push_back(r.y1);
        ys.push_back(r.y2);
    }
    std::sort(ys.begin(), ys.end());
    ys.erase(std::unique(ys.begin(), ys.end()), ys.end());
    std::vector<std::tuple<long long, int, int>> events;  // (x, kind, index)
    for (std::size_t i = 0; i < rectangles.size(); ++i) {
        events.emplace_back(rectangles[i].x1, kOpen, static_cast<int>(i));
        events.emplace_back(rectangles[i].x2, kClose, static_cast<int>(i));
    }
    std::sort(events.begin(), events.end());
    CoverTree tree(ys);
    UnionResult result;
    long long prevX = events.empty() ? 0 : std::get<0>(events.front());
    for (const auto& [x, kind, i] : events) {
        result.area += tree.coveredLength() * (x - prevX);  // at most 2 * 10^9 * 2 * 10^9
        const Rectangle& r = rectangles[i];
        tree.add(r.y1, r.y2, kind == kOpen ? 1 : -1);
        prevX = x;
    }
    result.events = static_cast<long long>(events.size());
    result.visits = tree.visits();
    return result;
}

// The area covered by at least one rectangle. O(n log n).
long long rectangleUnionArea(const std::vector<Rectangle>& rectangles) {
    return rectangleUnionSweep(rectangles).area;
}

#ifndef IS_TEST_BUILD
int main() {
    const std::vector<Segment> segments = {{{0, 0}, {8, 4}}, {{0, 3}, {3, 2}}, {{1, 6}, {8, 1}}};
    const SweepResult result = shamosHoey(segments);
    std::cout << "Three segments: pair (" << result.pair->first << ", " << result.pair->second << "), " << result.events
              << " events, " << result.checks << " pair tests, " << result.comparisons << " comparisons\n";
    const std::vector<Segment> apart = {{{0, 0}, {4, 0}}, {{0, 1}, {4, 2}}, {{1, 3}, {3, 3}}};
    std::cout << "Three segments apart: " << (anySegmentsIntersect(apart) ? "an intersection" : "no intersection") << "\n";
    const std::vector<Segment> touching = {{{0, 0}, {2, 0}}, {{2, 0}, {3, 1}}};
    std::cout << "Touching at (2, 0): " << (anySegmentsIntersect(touching) ? "an intersection" : "no intersection") << "\n";

    const std::vector<Rectangle> rectangles = {{0, 0, 4, 3}, {2, 1, 6, 4}, {1, 2, 3, 5}};
    const UnionResult u = rectangleUnionSweep(rectangles);
    std::cout << "Three rectangles: union area " << u.area << ", " << u.events << " events, " << u.visits << " tree visits\n";
    std::cout << "Nested and touching: " << rectangleUnionArea({{0, 0, 4, 4}, {1, 1, 2, 2}, {4, 0, 6, 4}}) << "\n";
    try {
        rectangleUnionArea({{0, 0, kMaxCoordinate + 1, 1}});
    } catch (const std::out_of_range& e) {
        std::cout << "Past the bound: " << e.what() << "\n";
    }
    return 0;
}
#endif
