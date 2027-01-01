/**
 * Bentley-Ottmann
 *
 * Every intersection point of n closed segments in O((n + k) log n) time for k points, with
 * exact rational coordinates. It extends Shamos-Hoey in the Sweep Line topic: a vertical line
 * moves from left to right and stops at events, and the status lists the segments it crosses
 * from bottom to top. Only neighbours in the status are tested; where two of them meet, to the
 * right of the line, becomes an event of its own.
 *
 * The events are points, by x, then by y, each handled once with all the segments that start
 * there, end there or pass through (de Berg et al., Computational Geometry, chapter 2): take
 * the segments through the point out of the status, report the point if at least two segments
 * contain it, put back those that continue in their order just right of the point (by
 * direction, a vertical one last, segments on one line by index), and test the new neighbours.
 *
 * Touching counts. A collinear overlap is reported by the two ends of the shared part; a
 * segment of length 0 is a point; equal segments overlap in the whole segment.
 *
 * The queue is a std::map from the event point to the segments that start there, so a point
 * that is already waiting is not added again. The status is a treap with the priorities of the
 * Python version, so both make the same comparisons. A std::set would need a comparator that
 * reads the sweep position from outside, since the order of two segments changes where they
 * cross; the treap is searched with the event point instead.
 *
 * The bound: |x|, |y| <= B = 10^6 (std::out_of_range otherwise). A crossing is the point
 * (x / w, y / w) with 0 < w <= 8 B^2 = 8 * 10^12, the largest cross product of two differences
 * of at most 2 B, and it lies on a segment, so |x|, |y| <= B w <= 8 * 10^18 < 2^63: a long long
 * holds each. Comparing two points multiplies a numerator by a denominator, at most
 * 64 B^5 = 6.4 * 10^31, and comparing a point with a segment adds three products of at most
 * 32 B^4 = 3.2 * 10^25: __int128 holds both (up to 1.7 * 10^38).
 */
#include <algorithm>
#include <cstddef>
#include <cstdint>
#include <iostream>
#include <map>
#include <numeric>
#include <optional>
#include <stdexcept>
#include <string>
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

// A reduced fraction: den > 0 and no common factor.
struct Fraction {
    long long num, den;
};

inline bool operator==(const Fraction& a, const Fraction& b) {
    return a.num == b.num && a.den == b.den;
}

// An intersection point and the indices of all segments that contain it, increasing, at least
// two.
struct Intersection {
    Fraction x, y;
    std::vector<int> segments;
};

inline bool operator==(const Intersection& a, const Intersection& b) {
    return a.x == b.x && a.y == b.y && a.segments == b.segments;
}

// The intersection points by x, then by y, and the work: event points handled, pairs of
// neighbours tested, and comparisons of an event point with a segment in the status.
struct SweepResult {
    std::vector<Intersection> intersections;
    long long events = 0;
    long long checks = 0;
    long long comparisons = 0;
};

// The largest coordinate bentleyOttmann accepts, in absolute value.
constexpr long long kMaxCoordinate = 1000000LL;

// The point (x / w, y / w), w > 0, with no factor common to all three, so equal points are
// equal triples. Ordered by x / w, then y / w.
struct EventPoint {
    long long x, y, w;
};

inline bool operator==(const EventPoint& p, const EventPoint& q) {
    return p.x == q.x && p.y == q.y && p.w == q.w;
}

inline bool operator<(const EventPoint& p, const EventPoint& q) {
    const __int128 left = static_cast<__int128>(p.x) * q.w, right = static_cast<__int128>(q.x) * p.w;
    if (left != right) return left < right;
    return static_cast<__int128>(p.y) * q.w < static_cast<__int128>(q.y) * p.w;
}

static EventPoint endPoint(const Point& p) {
    return {p.x, p.y, 1};
}

// The segment from its smaller end to its larger end in (x, y) order.
static Segment oriented(const Segment& s) {
    return s.b < s.a ? Segment{s.b, s.a} : s;
}

// Where p is, seen from s: 1 above it, -1 below it, 0 on its line. The sign of the cross
// product of s.b - s.a and p - s.a, times p.w. Always 0 for a vertical segment in the status.
static int sideOf(const Segment& s, const EventPoint& p) {
    const long long dx = s.b.x - s.a.x, dy = s.b.y - s.a.y;
    const __int128 v = static_cast<__int128>(dx) * p.y - static_cast<__int128>(dy) * p.x +
                       static_cast<__int128>(dy * s.a.x - dx * s.a.y) * p.w;
    return (v > 0) - (v < 0);
}

// The one point that two closed segments on lines of different directions share, or nothing.
// Parallel segments give nothing: the ends of an overlap are ends of segments, so events
// already.
static std::optional<EventPoint> crossing(const Segment& s, const Segment& t) {
    const long long rx = s.b.x - s.a.x, ry = s.b.y - s.a.y;
    const long long qx = t.b.x - t.a.x, qy = t.b.y - t.a.y;
    long long d = rx * qy - ry * qx;
    if (d == 0) return std::nullopt;
    const long long wx = t.a.x - s.a.x, wy = t.a.y - s.a.y;
    long long u = wx * qy - wy * qx;
    long long v = wx * ry - wy * rx;
    if (d < 0) {
        d = -d;
        u = -u;
        v = -v;
    }
    if (u < 0 || u > d || v < 0 || v > d) return std::nullopt;
    // A weighted mean of the ends of s: every term and both sums stay within B d <= 8 * 10^18.
    const long long x = s.a.x * (d - u) + s.b.x * u;
    const long long y = s.a.y * (d - u) + s.b.y * u;
    const long long g = std::gcd(std::gcd(x, y), d);
    return EventPoint{x / g, y / g, d / g};
}

// The status: the segments the line crosses, bottom to top, in a treap. Node i is segment i.
// Priorities come from state = state * 6364136223846793005 + 1442695040888963407 (mod 2^64),
// shifted right by 33: the generator, the seed and the steps of the Python version.
class StatusTreap {
   public:
    explicit StatusTreap(const std::vector<Segment>& segs)
        : segs_(segs), left_(segs.size(), kNone), right_(segs.size(), kNone), priority_(segs.size(), 0) {}

    static constexpr int kNone = -1;

    struct Cut {
        int below;                 // the segment just below p, or kNone
        std::vector<int> through;  // the segments through p, bottom to top
        int above;                 // the segment just above p, or kNone
    };

    // Takes out every segment through p.
    Cut cut(const EventPoint& p) {
        const auto [low, rest] = split(low_, p, 1);
        const auto [through, high] = split(rest, p, 0);
        low_ = low;
        high_ = high;
        Cut out{low, {}, high};
        while (out.below != kNone && right_[out.below] != kNone) out.below = right_[out.below];
        while (out.above != kNone && left_[out.above] != kNone) out.above = left_[out.above];
        list(through, out.through);
        return out;
    }

    // Puts segments back where the last cut was made, in this order from bottom to top.
    void join(const std::vector<int>& order) {
        for (int seg : order) {
            left_[seg] = right_[seg] = kNone;
            state_ = state_ * 6364136223846793005ULL + 1442695040888963407ULL;
            priority_[seg] = state_ >> 33;
            low_ = merge(low_, seg);
        }
        low_ = merge(low_, high_);
        high_ = kNone;
    }

    std::vector<int> inOrder() const {
        std::vector<int> out;
        list(low_, out);
        return out;
    }

    long long comparisons() const { return comparisons_; }

   private:
    // (the nodes from which p has a side of at least `least`, the rest): bottom to top the
    // sides are 1, then 0, then -1. One comparison per level.
    std::pair<int, int> split(int node, const EventPoint& p, int least) {
        if (node == kNone) return {kNone, kNone};
        ++comparisons_;
        if (sideOf(segs_[node], p) >= least) {
            const auto [low, high] = split(right_[node], p, least);
            right_[node] = low;
            return {node, high};
        }
        const auto [low, high] = split(left_[node], p, least);
        left_[node] = high;
        return {low, node};
    }

    // Joins two treaps, every node of low before every node of high. No comparisons.
    int merge(int low, int high) {
        if (low == kNone) return high;
        if (high == kNone) return low;
        if (priority_[low] > priority_[high]) {
            right_[low] = merge(right_[low], high);
            return low;
        }
        left_[high] = merge(low, left_[high]);
        return high;
    }

    void list(int node, std::vector<int>& out) const {
        if (node == kNone) return;
        list(left_[node], out);
        out.push_back(node);
        list(right_[node], out);
    }

    const std::vector<Segment>& segs_;
    std::vector<int> left_, right_;
    std::vector<uint64_t> priority_;
    int low_ = kNone;   // the whole status, except between cut and join
    int high_ = kNone;  // what is above p, between cut and join
    uint64_t state_ = 20270101ULL;
    long long comparisons_ = 0;
};

static void checkSegments(const std::vector<Segment>& segments) {
    auto inRange = [](const Point& p) {
        return -kMaxCoordinate <= p.x && p.x <= kMaxCoordinate && -kMaxCoordinate <= p.y && p.y <= kMaxCoordinate;
    };
    auto text = [](const Point& p) { return "(" + std::to_string(p.x) + ", " + std::to_string(p.y) + ")"; };
    for (std::size_t i = 0; i < segments.size(); ++i) {
        const Segment& s = segments[i];
        if (!inRange(s.a) || !inRange(s.b)) {
            throw std::out_of_range("segment " + std::to_string(i) + " (" + text(s.a) + ", " + text(s.b) +
                                    ") has a coordinate outside -10^6..10^6");
        }
    }
}

static Fraction reduced(long long num, long long den) {
    const long long g = std::gcd(num, den);
    return {num / g, den / g};
}

// Every point that at least two of the closed segments share, by x, then by y, with the work
// counts. Throws std::out_of_range for a coordinate beyond the bound. O((n + k) log n)
// expected for k points if no two segments overlap.
SweepResult bentleyOttmann(const std::vector<Segment>& segments) {
    checkSegments(segments);
    std::vector<Segment> segs;
    segs.reserve(segments.size());
    for (const Segment& s : segments) segs.push_back(oriented(s));
    std::map<EventPoint, std::vector<int>> queue;  // event point -> the segments that start there
    for (std::size_t i = 0; i < segs.size(); ++i) {
        queue[endPoint(segs[i].a)].push_back(static_cast<int>(i));
        queue[endPoint(segs[i].b)];
    }
    StatusTreap status(segs);
    SweepResult result;
    while (!queue.empty()) {
        const EventPoint p = queue.begin()->first;
        const std::vector<int> starting = std::move(queue.begin()->second);
        queue.erase(queue.begin());
        ++result.events;
        StatusTreap::Cut cut = status.cut(p);
        std::vector<int>& here = cut.through;
        here.insert(here.end(), starting.begin(), starting.end());
        std::sort(here.begin(), here.end());
        if (here.size() > 1) result.intersections.push_back({reduced(p.x, p.w), reduced(p.y, p.w), here});

        std::vector<int> goingOn;
        for (int i : here) {
            if (!(endPoint(segs[i].b) == p)) goingOn.push_back(i);
        }
        // Just right of p: by direction, a vertical segment last, segments on one line by index.
        std::sort(goingOn.begin(), goingOn.end(), [&segs](int i, int j) {
            const Segment &s = segs[i], &t = segs[j];
            const long long turn = (s.b.x - s.a.x) * (t.b.y - t.a.y) - (s.b.y - s.a.y) * (t.b.x - t.a.x);
            return turn != 0 ? turn > 0 : i < j;
        });
        status.join(goingOn);

        auto test = [&](int i, int j) {
            if (i == StatusTreap::kNone || j == StatusTreap::kNone) return;
            ++result.checks;
            const std::optional<EventPoint> q = crossing(segs[i], segs[j]);
            if (q && p < *q) queue[*q];  // adds the point unless it is waiting already
        };
        if (goingOn.empty()) {
            test(cut.below, cut.above);
        } else {
            test(cut.below, goingOn.front());
            test(goingOn.back(), cut.above);
        }
    }
    result.comparisons = status.comparisons();
    return result;
}

// The intersection points alone.
std::vector<Intersection> findIntersections(const std::vector<Segment>& segments) {
    return bentleyOttmann(segments).intersections;
}

#ifndef IS_TEST_BUILD
static std::string fractionText(const Fraction& f) {
    return f.den == 1 ? std::to_string(f.num) : std::to_string(f.num) + "/" + std::to_string(f.den);
}

int main() {
    const std::vector<std::pair<std::string, std::vector<Segment>>> examples = {
        {"Four segments", {{{0, 0}, {8, 4}}, {{0, 3}, {3, 2}}, {{1, 6}, {8, 1}}, {{2, 0}, {7, 6}}}},
        {"Three through one point", {{{0, 0}, {4, 4}}, {{0, 4}, {4, 0}}, {{0, 2}, {4, 2}}}},
        {"A vertical segment and shared ends", {{{3, 0}, {3, 6}}, {{0, 1}, {3, 3}}, {{3, 3}, {6, 1}}, {{1, 6}, {6, 4}}}},
        {"A collinear overlap", {{{0, 0}, {4, 2}}, {{2, 1}, {6, 3}}}},
    };
    for (const auto& [name, segments] : examples) {
        const SweepResult result = bentleyOttmann(segments);
        std::cout << name << ":\n";
        for (const Intersection& r : result.intersections) {
            std::cout << "  (" << fractionText(r.x) << ", " << fractionText(r.y) << ") on segments";
            for (int i : r.segments) std::cout << " " << i;
            std::cout << "\n";
        }
        std::cout << "  " << result.events << " events, " << result.checks << " pair tests, " << result.comparisons << " comparisons\n";
    }
    try {
        findIntersections({{{0, 0}, {kMaxCoordinate + 1, 1}}});
    } catch (const std::out_of_range& e) {
        std::cout << "Past the bound: " << e.what() << "\n";
    }
    return 0;
}
#endif
