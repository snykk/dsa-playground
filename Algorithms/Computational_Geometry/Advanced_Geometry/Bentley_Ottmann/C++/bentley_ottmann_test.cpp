/**
 * Unit tests for the Bentley-Ottmann sweep. The pinned cases (between the PINNED markers) were
 * computed by the Python implementation (bentley_ottmann.py): every intersection point with
 * its index list, and the events, pair tests and comparisons, which agree because the status
 * is the same treap. The rest checks the sweep against an exact brute force over all pairs on
 * seeded random sets full of degenerate segments, against itself for any order of the input
 * and of the ends, the order and the cut of the status, the 64-bit and 128-bit bound, and the
 * error beyond it.
 */
#include <algorithm>
#include <cassert>
#include <cmath>
#include <cstdint>
#include <iostream>
#include <set>
#include <stdexcept>
#include <string>
#include <utility>
#include <vector>

#include "bentley_ottmann.cpp"

namespace {

using Segments = std::vector<Segment>;
using Found = std::vector<Intersection>;

constexpr long long kB = kMaxCoordinate;

/* ---------- inputs, the same in the Python and Go tests ---------- */

struct Lcg {
    uint64_t state;
    explicit Lcg(uint64_t seed) : state(seed) {}
    long long range(long long lo, long long hi) {
        state = state * 6364136223846793005ULL + 1442695040888963407ULL;
        return lo + static_cast<long long>((state >> 33) % static_cast<uint64_t>(hi - lo + 1));
    }
    std::vector<int> shuffled(int n) {
        std::vector<int> out(static_cast<std::size_t>(n));
        for (int k = 0; k < n; ++k) out[static_cast<std::size_t>(k)] = k;
        for (int k = n - 1; k > 0; --k) std::swap(out[static_cast<std::size_t>(k)], out[static_cast<std::size_t>(range(0, k))]);
        return out;
    }
};

// k = 0: every segment in its own horizontal band, with overlapping x ranges.
Segments apart(uint64_t seed, int n) {
    Lcg rng(seed);
    Segments segs;
    for (int band : rng.shuffled(n)) {
        const long long x = rng.range(0, kB / 2);
        const long long x2 = x + rng.range(1, kB / 2);
        segs.push_back({{x, 3LL * band}, {x2, 3LL * band + 1}});
    }
    return segs;
}

long long floorSqrt(long long v) {
    long long r = static_cast<long long>(std::sqrt(static_cast<double>(v)));
    while (r * r > v) --r;
    while ((r + 1) * (r + 1) <= v) ++r;
    return r;
}

// k about n: random segments whose reach shrinks like 1 / sqrt(n).
Segments scattered(uint64_t seed, int n) {
    Lcg rng(seed);
    const long long reach = std::min(kB / 2, floorSqrt(27 * kB * kB / (4LL * n)));
    Segments segs;
    for (int k = 0; k < n; ++k) {
        const long long x = rng.range(-kB / 2, kB / 2);
        const long long y = rng.range(-kB / 2, kB / 2);
        const long long dx = rng.range(-reach, reach);
        const long long dy = rng.range(-reach, reach);
        segs.push_back({{x, y}, {x + dx, y + dy}});
    }
    return segs;
}

// k = n^2 / 4: n / 2 flat segments from side to side, each crossing n / 2 steep ones.
Segments crossed(uint64_t seed, int n) {
    Lcg rng(seed);
    const long long gap = 2 * kB / (n / 2);
    Segments segs;
    for (bool steep : {false, true}) {
        for (int band : rng.shuffled(n / 2)) {
            const long long u = -kB + band * gap + rng.range(0, gap / 2);
            const long long v = -kB + band * gap + rng.range(0, gap / 2);
            segs.push_back(steep ? Segment{{u, -kB}, {v, kB}} : Segment{{-kB, u}, {kB, v}});
        }
    }
    return segs;
}

struct PinnedCase {
    const char* name;
    Segments segments;
    Found intersections;
    long long events, checks, comparisons;
};

struct PinnedWork {
    Segments (*family)(uint64_t, int);
    int n;
    long long k, events, checks, comparisons;
};

// PINNED (generated from Python)
const std::vector<PinnedCase> kPinnedCases = {
    {"worked example",
     {{{0, 0}, {8, 4}}, {{0, 3}, {3, 2}}, {{1, 6}, {8, 1}}, {{2, 0}, {7, 6}}},
     {{{24, 7}, {12, 7}, {0, 3}}, {{319, 67}, {222, 67}, {2, 3}}, {{94, 17}, {47, 17}, {0, 2}}},
     11, 7, 30},
    {"worked example, ends swapped",
     {{{8, 4}, {0, 0}}, {{3, 2}, {0, 3}}, {{8, 1}, {1, 6}}, {{7, 6}, {2, 0}}},
     {{{24, 7}, {12, 7}, {0, 3}}, {{319, 67}, {222, 67}, {2, 3}}, {{94, 17}, {47, 17}, {0, 2}}},
     11, 7, 30},
    {"three through one point",
     {{{0, 0}, {4, 4}}, {{0, 4}, {4, 0}}, {{0, 2}, {4, 2}}},
     {{{2, 1}, {2, 1}, {0, 1, 2}}},
     7, 2, 16},
    {"vertical and shared ends",
     {{{3, 0}, {3, 6}}, {{0, 1}, {3, 3}}, {{3, 3}, {6, 1}}, {{1, 6}, {6, 4}}},
     {{{3, 1}, {3, 1}, {0, 1, 2}}, {{3, 1}, {26, 5}, {0, 3}}},
     8, 4, 20},
    {"a plain crossing",
     {{{0, 0}, {4, 4}}, {{0, 4}, {4, 0}}},
     {{{2, 1}, {2, 1}, {0, 1}}},
     5, 1, 9},
    {"no crossing",
     {{{0, 0}, {4, 0}}, {{0, 1}, {4, 2}}, {{1, 3}, {3, 3}}},
     {},
     6, 2, 12},
    {"end to start",
     {{{0, 0}, {2, 0}}, {{2, 0}, {3, 1}}},
     {{{2, 1}, {0, 1}, {0, 1}}},
     3, 0, 4},
    {"a T-junction",
     {{{0, 0}, {4, 0}}, {{2, 0}, {2, 3}}},
     {{{2, 1}, {0, 1}, {0, 1}}},
     4, 0, 7},
    {"a fan from one point",
     {{{0, 0}, {4, 1}}, {{0, 0}, {1, 4}}, {{0, 0}, {3, 3}}, {{0, 0}, {0, 5}}, {{0, 0}, {2, -3}}},
     {{{0, 1}, {0, 1}, {0, 1, 2, 3, 4}}},
     6, 0, 19},
    {"a star through one point",
     {{{-3, 0}, {3, 0}}, {{0, -3}, {0, 3}}, {{-3, -3}, {3, 3}}, {{-3, 3}, {3, -3}}, {{0, 0}, {5, 2}}},
     {{{0, 1}, {0, 1}, {0, 1, 2, 3, 4}}},
     10, 3, 28},
    {"overlap",
     {{{0, 0}, {4, 2}}, {{2, 1}, {6, 3}}},
     {{{2, 1}, {1, 1}, {0, 1}}, {{4, 1}, {2, 1}, {0, 1}}},
     4, 0, 7},
    {"overlap, one inside the other",
     {{{0, 0}, {6, 3}}, {{2, 1}, {4, 2}}},
     {{{2, 1}, {1, 1}, {0, 1}}, {{4, 1}, {2, 1}, {0, 1}}},
     4, 0, 7},
    {"overlap crossed by a third",
     {{{0, 0}, {6, 0}}, {{2, 0}, {8, 0}}, {{3, 2}, {5, -2}}},
     {{{2, 1}, {0, 1}, {0, 1}}, {{4, 1}, {0, 1}, {0, 1, 2}}, {{6, 1}, {0, 1}, {0, 1}}},
     7, 1, 16},
    {"collinear, touching",
     {{{0, 0}, {1, 0}}, {{1, 0}, {2, 0}}},
     {{{1, 1}, {0, 1}, {0, 1}}},
     3, 0, 4},
    {"collinear, apart",
     {{{0, 0}, {1, 0}}, {{2, 0}, {3, 0}}},
     {},
     4, 0, 4},
    {"equal segments",
     {{{0, 0}, {2, 1}}, {{5, 5}, {6, 6}}, {{2, 1}, {0, 0}}},
     {{{0, 1}, {0, 1}, {0, 2}}, {{2, 1}, {1, 1}, {0, 2}}},
     4, 0, 5},
    {"vertical overlap",
     {{{1, 0}, {1, 3}}, {{1, 2}, {1, 5}}, {{0, 4}, {2, 4}}},
     {{{1, 1}, {2, 1}, {0, 1}}, {{1, 1}, {3, 1}, {0, 1}}, {{1, 1}, {4, 1}, {1, 2}}},
     7, 3, 19},
    {"crossings on a vertical",
     {{{2, 0}, {2, 6}}, {{0, 5}, {4, 4}}, {{0, 1}, {4, 2}}, {{0, 3}, {4, 3}}},
     {{{2, 1}, {3, 2}, {0, 2}}, {{2, 1}, {3, 1}, {0, 3}}, {{2, 1}, {9, 2}, {0, 1}}},
     11, 7, 33},
    {"a point on a segment",
     {{{0, 0}, {4, 4}}, {{2, 2}, {2, 2}}, {{3, 1}, {3, 1}}},
     {{{2, 1}, {2, 1}, {0, 1}}},
     4, 0, 6},
    {"a point twice",
     {{{3, 3}, {3, 3}}, {{3, 3}, {3, 3}}},
     {{{3, 1}, {3, 1}, {0, 1}}},
     1, 0, 0},
    {"empty",
     {},
     {},
     0, 0, 0},
    {"one segment",
     {{{0, 0}, {1, 1}}},
     {},
     2, 0, 2},
    {"where doubles fail",
     {{{3, 0}, {1, 2}}, {{2, 3}, {3, 1}}, {{0, 0}, {3, 2}}},
     {{{9, 5}, {6, 5}, {0, 2}}, {{21, 8}, {7, 4}, {1, 2}}},
     8, 3, 19},
    {"the bound",
     {{{-1000000, -1000000}, {1000000, 1000000}}, {{-1000000, 1000000}, {1000000, -1000000}}},
     {{{0, 1}, {0, 1}, {0, 1}}},
     5, 1, 9},
    {"the bound, large fractions",
     {{{-1000000, -1000000}, {1000000, 999999}}, {{-1000000, 1000000}, {999999, -1000000}}, {{-1000000, -999999}, {1000000, 1000000}}, {{-999999, 1000000}, {1000000, -999999}}},
     {{{-3999999000000, 7999996000001}, {1000000, 7999996000001}, {1, 2}}, {{-1000000, 7999996000001}, {-3999999000000, 7999996000001}, {0, 1}}, {{1000000, 3999999}, {2999999, 3999999}, {2, 3}}, {{1000000, 1333333}, {333333, 1333333}, {0, 3}}},
     12, 9, 41},
    {"random 0",
     {{{3, 0}, {2, 0}}, {{2, 3}, {1, 3}}, {{3, 1}, {0, 2}}, {{0, 3}, {3, 1}}, {{0, 0}, {2, 1}}, {{0, 3}, {3, 1}}, {{1, 3}, {2, 1}}},
     {{{0, 1}, {3, 1}, {3, 5}}, {{1, 1}, {3, 1}, {1, 6}}, {{3, 2}, {2, 1}, {3, 5, 6}}, {{9, 5}, {7, 5}, {2, 6}}, {{2, 1}, {1, 1}, {4, 6}}, {{3, 1}, {1, 1}, {2, 3, 5}}},
     11, 9, 46},
    {"random 1",
     {{{3, 0}, {3, 2}}, {{1, 0}, {1, 2}}, {{1, 2}, {2, 0}}, {{1, 3}, {0, 1}}, {{1, 1}, {3, 3}}},
     {{{1, 1}, {1, 1}, {1, 4}}, {{1, 1}, {2, 1}, {1, 2}}, {{4, 3}, {4, 3}, {2, 4}}},
     10, 5, 27},
    {"random 2",
     {{{0, 2}, {0, 1}}, {{1, 1}, {1, 1}}, {{0, 2}, {0, 0}}, {{1, 0}, {0, 2}}, {{2, 1}, {1, 1}}, {{1, 0}, {1, 1}}, {{0, 0}, {0, 2}}},
     {{{0, 1}, {0, 1}, {2, 6}}, {{0, 1}, {1, 1}, {0, 2, 6}}, {{0, 1}, {2, 1}, {0, 2, 3, 6}}, {{1, 1}, {0, 1}, {3, 5}}, {{1, 1}, {1, 1}, {1, 4, 5}}},
     6, 0, 12},
    {"random 3",
     {{{1, 2}, {2, 0}}, {{1, 2}, {1, 3}}, {{3, 3}, {2, 0}}, {{3, 1}, {0, 3}}, {{1, 3}, {2, 0}}, {{2, 0}, {3, 3}}},
     {{{1, 1}, {2, 1}, {0, 1}}, {{1, 1}, {7, 3}, {1, 3}}, {{1, 1}, {3, 1}, {1, 4}}, {{9, 7}, {15, 7}, {3, 4}}, {{2, 1}, {0, 1}, {0, 2, 4, 5}}, {{27, 11}, {15, 11}, {2, 3, 5}}, {{3, 1}, {3, 1}, {2, 5}}},
     9, 5, 31},
    {"random 4",
     {{{3, 1}, {0, 1}}, {{2, 2}, {0, 3}}, {{3, 3}, {3, 1}}, {{3, 1}, {0, 1}}, {{0, 3}, {2, 3}}},
     {{{0, 1}, {1, 1}, {0, 3}}, {{0, 1}, {3, 1}, {1, 4}}, {{3, 1}, {1, 1}, {0, 2, 3}}},
     6, 2, 16},
    {"random 5",
     {{{3, 3}, {0, 0}}, {{4, 3}, {4, 3}}, {{3, 2}, {2, 5}}, {{3, 0}, {4, 3}}, {{2, 2}, {6, 4}}, {{5, 4}, {5, 4}}, {{2, 2}, {4, 5}}},
     {{{2, 1}, {2, 1}, {0, 4, 6}}, {{8, 3}, {3, 1}, {2, 6}}, {{11, 4}, {11, 4}, {0, 2}}, {{20, 7}, {17, 7}, {2, 4}}, {{4, 1}, {3, 1}, {1, 3, 4}}},
     13, 9, 39},
    {"random 6",
     {{{4, 4}, {4, 3}}, {{4, 4}, {4, 3}}, {{2, 2}, {2, 0}}, {{3, 4}, {4, 4}}, {{0, 0}, {4, 4}}},
     {{{2, 1}, {2, 1}, {2, 4}}, {{4, 1}, {3, 1}, {0, 1}}, {{4, 1}, {4, 1}, {0, 1, 3, 4}}},
     6, 3, 13},
    {"random 7",
     {{{2, 1}, {3, 1}}, {{0, 2}, {0, 2}}, {{6, 4}, {1, 6}}, {{4, 5}, {1, 4}}, {{0, 1}, {4, 4}}},
     {{{41, 11}, {54, 11}, {2, 3}}},
     10, 4, 23},
    {"random 8",
     {{{0, 2}, {0, 2}}, {{0, 2}, {0, 0}}, {{1, 2}, {2, 1}}, {{1, 0}, {0, 0}}, {{2, 0}, {1, 1}}},
     {{{0, 1}, {0, 1}, {1, 3}}, {{0, 1}, {2, 1}, {0, 1}}},
     7, 1, 11},
    {"random 9",
     {{{1, 0}, {1, 2}}, {{0, 0}, {0, 0}}, {{1, 1}, {2, 2}}, {{1, 2}, {0, 1}}, {{0, 1}, {1, 0}}},
     {{{0, 1}, {1, 1}, {3, 4}}, {{1, 1}, {0, 1}, {0, 4}}, {{1, 1}, {1, 1}, {0, 2}}, {{1, 1}, {2, 1}, {0, 3}}},
     6, 2, 13},
    {"random 10",
     {{{3, 3}, {3, 3}}, {{1, 2}, {1, 1}}, {{2, 0}, {1, 3}}},
     {},
     5, 0, 4},
    {"random 11",
     {{{2, 6}, {3, 2}}, {{2, 5}, {5, 0}}, {{5, 5}, {1, 1}}, {{5, 0}, {2, 5}}},
     {{{2, 1}, {5, 1}, {1, 3}}, {{17, 7}, {30, 7}, {0, 1, 3}}, {{14, 5}, {14, 5}, {0, 2}}, {{25, 8}, {25, 8}, {1, 2, 3}}, {{5, 1}, {0, 1}, {1, 3}}},
     9, 4, 26},
    {"random 12",
     {{{1, 2}, {2, 1}}, {{2, 0}, {1, 0}}, {{1, 0}, {0, 1}}, {{1, 2}, {2, 1}}, {{1, 0}, {1, 2}}, {{2, 2}, {1, 1}}, {{1, 2}, {1, 0}}},
     {{{1, 1}, {0, 1}, {1, 2, 4, 6}}, {{1, 1}, {1, 1}, {4, 5, 6}}, {{1, 1}, {2, 1}, {0, 3, 4, 6}}, {{3, 2}, {3, 2}, {0, 3, 5}}, {{2, 1}, {1, 1}, {0, 3}}},
     8, 3, 25},
    {"random 13",
     {{{6, 6}, {6, 6}}, {{5, 4}, {3, 3}}, {{5, 2}, {2, 6}}, {{4, 6}, {0, 5}}, {{4, 3}, {4, 2}}, {{1, 2}, {2, 4}}, {{5, 0}, {1, 4}}},
     {{{5, 3}, {10, 3}, {5, 6}}, {{44, 19}, {106, 19}, {2, 3}}, {{43, 11}, {38, 11}, {1, 2}}},
     16, 14, 55},
    {"large 0",
     {{{-999963, -563285}, {999948, 512136}}, {{-999933, -103257}, {999970, -74178}}, {{-999954, 519581}, {999950, -205882}}, {{-999967, 707554}, {999935, 583336}}, {{-999974, 700263}, {999998, 744186}}},
     {{{-51183595432781122, 56045702907}, {13117826906833535, 18681900969}, {3, 4}}, {{-126282858878433084, 1046291136097}, {-94660793993839248, 1046291136097}, {0, 1}}, {{729609472415066190, 3601600193377}, {300241534312628606, 3601600193377}, {0, 2}}, {{982171387584815422, 1509010838505}, {-4429448202319122, 55889290315}, {1, 2}}},
     14, 13, 48},
    {"large 1",
     {{{-999935, 218087}, {999970, -239048}}, {{-999904, 427926}, {999940, -684368}}, {{-999985, 889555}, {999926, 451462}}, {{-999929, -482872}, {999964, -23834}}, {{-999981, 862438}, {999911, -187210}}},
     {{{-47087885380895840, 131028364513}, {253798725736798, 3541307149}, {0, 1}}, {{1881647699906960, 11813809679}, {-17928502006512754, 82696667753}, {1, 3}}, {{64761596427644200, 122150231863}, {-16082806227995454, 122150231863}, {0, 3}}, {{295444560631570574, 377151263945}, {-27740150966280126, 377151263945}, {3, 4}}},
     14, 13, 60},
    {"large 2",
     {{{-999931, -294470}, {999950, -953464}}, {{-999941, 78877}, {999947, 22837}}, {{-999927, -565169}, {999944, -405333}}, {{-999987, 239403}, {999965, 477281}}, {{-999930, -29087}, {999942, -833554}}},
     {{{-554779961864700577, 1637555969290}, {-419483274514759131, 818777984645}, {0, 2}}, {{215706650632941390, 1928481764749}, {-918559058851716473, 1928481764749}, {2, 4}}},
     12, 11, 50},
};
const std::vector<PinnedWork> kPinnedWork = {
    {apart, 64, 0, 128, 171, 982},
    {apart, 1024, 0, 2048, 3044, 32110},
    {scattered, 64, 41, 169, 228, 1037},
    {scattered, 1024, 1110, 3158, 5159, 34570},
    {crossed, 16, 64, 96, 127, 568},
    {crossed, 128, 4096, 4352, 8191, 56548},
};
// END PINNED

// n random segments on a (span + 1) x (span + 1) grid: shared ends, vertical and horizontal
// ones, overlaps and several through a point are frequent; some have length 0 or are repeated.
Segments randomSegments(Lcg& rng, int n, long long span) {
    Segments segs;
    for (int k = 0; k < n; ++k) {
        Point from;
        from.x = rng.range(0, span);
        from.y = rng.range(0, span);
        Point to = from;
        if (rng.range(0, 99) >= 7) {
            to.x = rng.range(0, span);
            to.y = rng.range(0, span);
        }
        segs.push_back({from, to});
    }
    if (!segs.empty() && rng.range(0, 99) < 15) {
        const Segment s = segs[static_cast<std::size_t>(rng.range(0, static_cast<long long>(segs.size()) - 1))];
        segs.push_back({s.b, s.a});
    }
    return segs;
}

/* ---------- independent reference, for small coordinates ---------- */

struct Less {
    bool operator()(const std::pair<Fraction, Fraction>& p, const std::pair<Fraction, Fraction>& q) const {
        const long long x = p.first.num * q.first.den - q.first.num * p.first.den;
        if (x != 0) return x < 0;
        return p.second.num * q.second.den < q.second.num * p.second.den;
    }
};
using PointSet = std::set<std::pair<Fraction, Fraction>, Less>;

Fraction fraction(long long num, long long den) {
    long long a = num < 0 ? -num : num, b = den < 0 ? -den : den;
    while (b != 0) {
        const long long r = a % b;
        a = b;
        b = r;
    }
    return den < 0 ? Fraction{-num / a, -den / a} : Fraction{num / a, den / a};
}

// (x, y) on the closed segment s: zero cross product, and inside the bounding box.
bool contains(const Segment& s, const Fraction& x, const Fraction& y) {
    const long long cross = (s.b.x - s.a.x) * (y.num - s.a.y * y.den) * x.den - (s.b.y - s.a.y) * (x.num - s.a.x * x.den) * y.den;
    return cross == 0 && std::min(s.a.x, s.b.x) * x.den <= x.num && x.num <= std::max(s.a.x, s.b.x) * x.den &&
           std::min(s.a.y, s.b.y) * y.den <= y.num && y.num <= std::max(s.a.y, s.b.y) * y.den;
}

// Every intersection by testing all pairs: Cramer's rule on the line equations a x + b y = c,
// and for parallel segments the ends of the shared part, which are ends of one of the two.
Found bruteForce(const Segments& segs) {
    PointSet points;
    for (std::size_t i = 0; i < segs.size(); ++i) {
        for (std::size_t j = i + 1; j < segs.size(); ++j) {
            const Segment &s = segs[i], &t = segs[j];
            const long long a1 = s.b.y - s.a.y, b1 = s.a.x - s.b.x, c1 = a1 * s.a.x + b1 * s.a.y;
            const long long a2 = t.b.y - t.a.y, b2 = t.a.x - t.b.x, c2 = a2 * t.a.x + b2 * t.a.y;
            const long long det = a1 * b2 - a2 * b1;
            std::vector<std::pair<Fraction, Fraction>> candidates;
            if (det != 0) {
                candidates.push_back({fraction(c1 * b2 - c2 * b1, det), fraction(a1 * c2 - a2 * c1, det)});
            } else {
                for (const Point& e : {s.a, s.b, t.a, t.b}) candidates.push_back({Fraction{e.x, 1}, Fraction{e.y, 1}});
            }
            for (const auto& p : candidates) {
                if (contains(s, p.first, p.second) && contains(t, p.first, p.second)) points.insert(p);
            }
        }
    }
    Found out;
    for (const auto& p : points) {
        out.push_back({p.first, p.second, {}});
        for (std::size_t i = 0; i < segs.size(); ++i) {
            if (contains(segs[i], p.first, p.second)) out.back().segments.push_back(static_cast<int>(i));
        }
    }
    return out;
}

/* ---------- tests ---------- */

void testPinnedCases() {
    assert(kPinnedCases.size() == 42);
    for (const PinnedCase& c : kPinnedCases) {
        const SweepResult r = bentleyOttmann(c.segments);
        if (!(r.intersections == c.intersections && r.events == c.events && r.checks == c.checks && r.comparisons == c.comparisons)) {
            std::cerr << "pinned case differs: " << c.name << "\n";
            assert(false);
        }
        assert(findIntersections(c.segments) == c.intersections);
    }
}

void testPinnedWork() {
    assert(!kPinnedWork.empty());
    for (const PinnedWork& c : kPinnedWork) {
        const SweepResult r = bentleyOttmann(c.family(1, c.n));
        assert(static_cast<long long>(r.intersections.size()) == c.k);
        assert(r.events == c.events && r.checks == c.checks && r.comparisons == c.comparisons);
        assert(static_cast<double>(r.comparisons) < 2.5 * static_cast<double>(r.events) * std::log2(c.n));
    }
}

void testDegenerateCases() {
    // An overlap: the two ends of the shared part; a third segment adds its own point.
    assert((findIntersections({{{0, 0}, {4, 2}}, {{2, 1}, {6, 3}}}) == Found{{{2, 1}, {1, 1}, {0, 1}}, {{4, 1}, {2, 1}, {0, 1}}}));
    assert((findIntersections({{{0, 0}, {6, 0}}, {{2, 0}, {8, 0}}, {{3, 0}, {3, 2}}}) ==
            Found{{{2, 1}, {0, 1}, {0, 1}}, {{3, 1}, {0, 1}, {0, 1, 2}}, {{6, 1}, {0, 1}, {0, 1}}}));
    // Equal segments: both ends.
    assert((findIntersections({{{0, 0}, {2, 1}}, {{2, 1}, {0, 0}}}) == Found{{{0, 1}, {0, 1}, {0, 1}}, {{2, 1}, {1, 1}, {0, 1}}}));
    // A point on a segment, at its ends, twice, and alone.
    assert((findIntersections({{{0, 0}, {4, 4}}, {{4, 4}, {4, 4}}, {{0, 0}, {0, 0}}}) ==
            Found{{{0, 1}, {0, 1}, {0, 2}}, {{4, 1}, {4, 1}, {0, 1}}}));
    assert((findIntersections({{{3, 3}, {3, 3}}, {{3, 3}, {3, 3}}}) == Found{{{3, 1}, {3, 1}, {0, 1}}}));
    assert(findIntersections({{{1, 1}, {1, 1}}}).empty());
    // On a vertical segment: from bottom to top.
    assert((findIntersections({{{2, 0}, {2, 6}}, {{0, 5}, {4, 4}}, {{0, 1}, {4, 2}}}) ==
            Found{{{2, 1}, {3, 2}, {0, 2}}, {{2, 1}, {9, 2}, {0, 1}}}));
    const SweepResult empty = bentleyOttmann({});
    assert(empty.intersections.empty() && empty.events == 0 && empty.checks == 0 && empty.comparisons == 0);
}

void testAgainstBruteForce() {
    Lcg rng(1);
    const long long spans[] = {1, 2, 3, 4, 6};
    int several = 0, none = 0;
    for (int t = 0; t < 6000; ++t) {
        const int n = static_cast<int>(rng.range(0, 9));
        const Segments segs = randomSegments(rng, n, spans[rng.range(0, 4)]);
        const Found expected = bruteForce(segs);
        const SweepResult r = bentleyOttmann(segs);
        assert(r.intersections == expected);
        assert(r.checks <= 2 * r.events);
        none += expected.empty();
        several += std::any_of(expected.begin(), expected.end(), [](const Intersection& p) { return p.segments.size() > 2; });
    }
    assert(several > 2000 && none > 500);
}

void testAnyOrderOfTheInputAndOfTheEnds() {
    Lcg rng(2);
    for (int t = 0; t < 2000; ++t) {
        const int n = static_cast<int>(rng.range(2, 8));
        const Segments segs = randomSegments(rng, n, 2 + rng.range(0, 2));
        const std::vector<int> order = rng.shuffled(static_cast<int>(segs.size()));
        Segments moved;
        for (int i : order) {
            const Segment& s = segs[static_cast<std::size_t>(i)];
            moved.push_back(rng.range(0, 1) ? s : Segment{s.b, s.a});
        }
        Found back = findIntersections(moved);
        for (Intersection& p : back) {
            for (int& k : p.segments) k = order[static_cast<std::size_t>(k)];
            std::sort(p.segments.begin(), p.segments.end());
        }
        assert(back == findIntersections(segs));
    }
}

void testStatus() {
    // Horizontal segments added at random heights: the treap lists them by height, a cut finds
    // the one through a point and its two neighbours, and the depth stays logarithmic.
    const int n = 2000;
    Segments segs;
    Lcg rng(3);
    for (int h : rng.shuffled(n)) segs.push_back({{0, 2LL * h}, {10, 2LL * h}});
    StatusTreap status(segs);
    for (int i = 0; i < n; ++i) {
        const StatusTreap::Cut cut = status.cut(endPoint(segs[static_cast<std::size_t>(i)].a));
        assert(cut.through.empty());
        status.join({i});
    }
    const std::vector<int> order = status.inOrder();
    assert(static_cast<int>(order.size()) == n);
    for (std::size_t k = 0; k < order.size(); ++k) assert(segs[static_cast<std::size_t>(order[k])].a.y == 2 * static_cast<long long>(k));
    const long long before = status.comparisons();
    assert(before < 2.5 * n * std::log2(n));
    for (std::size_t k = 0; k + 1 < order.size(); ++k) {
        // Just above segment order[k]: nothing is taken out.
        const StatusTreap::Cut between = status.cut({10, 2 * (2 * static_cast<long long>(k)) + 1, 2});
        assert(between.through.empty() && between.below == order[k] && between.above == order[k + 1]);
        status.join({});
        const StatusTreap::Cut on = status.cut({5, 2 * static_cast<long long>(k), 1});
        assert(on.through == std::vector<int>{order[k]} && on.above == order[k + 1]);
        assert(on.below == (k == 0 ? StatusTreap::kNone : order[k - 1]));
        status.join(on.through);
    }
    assert(status.inOrder() == order);
}

void testTheBound() {
    // The derivation in the header: B d, a numerator times a denominator, and the three
    // products of sideOf.
    const __int128 b = kB, top = ((static_cast<__int128>(1) << 126) - 1) * 2 + 1;
    assert(8 * b * b * b <= INT64_MAX);
    assert(64 * b * b * b * b * b < top && 3 * 32 * b * b * b * b < top);
    // The largest d: the diagonals of the square.
    assert((findIntersections({{{-kB, -kB}, {kB, kB}}, {{-kB, kB}, {kB, -kB}}}) == Found{{{0, 1}, {0, 1}, {0, 1}}}));
    // Coordinates at the bound: every crossing found has numerators and denominators within
    // the bound, and lies exactly on its two segments (in 128 bits).
    Lcg rng(4);
    int crossings = 0;
    long long largest = 0;
    for (int t = 0; t < 300; ++t) {
        Segments segs;
        for (int k = 0; k < 6; ++k) {
            const long long y1 = rng.range(-kB, kB), y2 = rng.range(-kB, kB);
            segs.push_back(k % 2 ? Segment{{-kB + rng.range(0, 9), y1}, {kB - rng.range(0, 9), y2}} : Segment{{y1, kB}, {y2, -kB}});
        }
        for (const Intersection& p : findIntersections(segs)) {
            ++crossings;
            largest = std::max({largest, std::abs(p.x.num), std::abs(p.y.num)});
            assert(p.x.den <= 8 * kB * kB && p.y.den <= 8 * kB * kB);
            for (int i : p.segments) {
                const Segment& s = segs[static_cast<std::size_t>(i)];
                // (b.x - a.x)(y - a.y) = (b.y - a.y)(x - a.x), both denominators multiplied out:
                // compare the two sides as quotient and remainder, so nothing leaves 128 bits.
                const __int128 left = static_cast<__int128>(s.b.x - s.a.x) * (static_cast<__int128>(p.y.num) - static_cast<__int128>(s.a.y) * p.y.den);
                const __int128 right = static_cast<__int128>(s.b.y - s.a.y) * (static_cast<__int128>(p.x.num) - static_cast<__int128>(s.a.x) * p.x.den);
                // left / y.den == right / x.den
                assert(left / p.y.den == right / p.x.den);
                assert((left % p.y.den) * p.x.den == (right % p.x.den) * p.y.den);
            }
        }
    }
    assert(crossings > 2000 && largest > 1000000000000000000LL);
}

void testErrors() {
    auto message = [](const Segments& segs) -> std::string {
        try {
            bentleyOttmann(segs);
        } catch (const std::out_of_range& e) {
            return e.what();
        }
        return "";
    };
    assert(message({{{0, 0}, {1, 1}}, {{0, kB + 1}, {1, 1}}}) == "segment 1 ((0, 1000001), (1, 1)) has a coordinate outside -10^6..10^6");
    assert(!message({{{-kB - 1, 0}, {1, 1}}}).empty());
    assert(!message({{{0, 0}, {INT64_MIN, 1}}}).empty());
    assert(!message({{{0, 0}, {1, INT64_MAX}}}).empty());
    assert(message({{{-kB, kB}, {kB, -kB}}}).empty());
}

}  // namespace

int main() {
    testPinnedCases();
    testPinnedWork();
    testDegenerateCases();
    testAgainstBruteForce();
    testAnyOrderOfTheInputAndOfTheEnds();
    testStatus();
    testTheBound();
    testErrors();
    std::cout << "All Bentley-Ottmann tests passed!\n";
    return 0;
}
