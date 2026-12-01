/**
 * Unit tests for HyperLogLog. The pinned values (between the PINNED markers) were computed by
 * the Python implementation (hyperloglog.py): hashes with their register and rank, splits of
 * hashes, alpha_m, linear counting, and the registers, raw estimate and estimate of whole
 * sketches and merges. The raw estimate is compared exactly; linear counting calls std::log,
 * which may differ from Python's math.log in the last bit, so it is compared within one unit in
 * the last place. The rest checks the published FNV-1a values, the bytes of intKey, the split
 * against the hash's bit string, duplicates, the edge cases, the switch to linear counting, the
 * error on seeded streams, merging and the errors.
 */
#include <bitset>
#include <cassert>
#include <cmath>
#include <cstdint>
#include <iostream>
#include <stdexcept>
#include <string>
#include <vector>

#include "hyperloglog.cpp"

namespace {

struct HashCase {
    std::string data;
    uint64_t seed;
    uint64_t hash;
    size_t index4;
    int rank4;
    size_t index14;
    int rank14;
};
struct SplitCase {
    uint64_t h;
    int p;
    size_t index;
    int rank;
};
struct AlphaCase {
    int p;
    double alpha;
    double standardError;
    double emptyRaw;
};
struct LinearCase {
    size_t m;
    size_t zeros;
    double value;
};
/** kind 's' adds the items, 'r' the strings prefix + i, 'n' the integers i (through intKey). */
struct Segment {
    char kind;
    std::vector<std::string> items;
    std::string prefix;
    int64_t start;
    int64_t count;
};
using Stream = std::vector<Segment>;
/** fingerprint = hash64 of the registers as bytes; registers is empty when m > 64. */
struct SketchCase {
    int p;
    uint64_t seed;
    Stream stream;
    uint64_t fingerprint;
    size_t nonzero;
    size_t zeros;
    double raw;
    double estimate;
    bool linear;
    std::vector<int> registers;
};
struct MergeCase {
    int p;
    uint64_t seed;
    Stream a;
    Stream b;
    uint64_t fingerprint;
    size_t nonzero;
    size_t zeros;
    double raw;
    double estimate;
    bool linear;
    std::vector<int> registers;
};

// PINNED (generated from Python)
const std::vector<HashCase> PINNED_HASHES = {
    {"", 0, 0xf52a15e9a9b5e89bULL, 15, 2, 15690, 1},
    {"a", 0, 0x02c0bdbf481420f8ULL, 0, 3, 176, 3},
    {"cat", 0, 0xabc55d317f9d6792ULL, 10, 1, 10993, 2},
    {"cat", 1, 0x2ff571dfed0209eeULL, 2, 1, 3069, 2},
    {"bat", 0, 0x2ff571dfed0209eeULL, 2, 1, 3069, 2},
    {"ant", 0, 0xf07f835520feae8dULL, 15, 6, 15391, 1},
    {"cat", 0xffffffffffffffffULL, 0xcaf3b6f532a23c5aULL, 12, 1, 12988, 1},
    {intKey(42), 0, 0xe15f07fef55b9454ULL, 14, 4, 14423, 1},
    {intKey(-1), 0, 0x9795737c4a2dacd5ULL, 9, 2, 9701, 2},
    {intKey(INT64_MIN), 7, 0x227ee1bda7ad4019ULL, 2, 3, 2207, 1},
    {intKey(9223372036854775807LL), 0, 0xa9686622d76c426bULL, 10, 1, 10842, 4},
    {"\303\274ber", 0, 0x3cff78364355f1a2ULL, 3, 1, 3903, 1},
    {std::string("\000\001\002\003\004\005\006\007\010\011\012\013\014\015\016\017\020\021\022\023\024\025\026\027\030\031\032\033\034\035\036\037 !\042#$%&'()*+,-./0123456789:;<=>\077@ABCDEFGHIJKLMNOPQRSTUVWXYZ[\134]^_`abcdefghijklmnopqrstuvwxyz{|}~\177\200\201\202\203\204\205\206\207\210\211\212\213\214\215\216\217\220\221\222\223\224\225\226\227\230\231\232\233\234\235\236\237\240\241\242\243\244\245\246\247\250\251\252\253\254\255\256\257\260\261\262\263\264\265\266\267\270\271\272\273\274\275\276\277\300\301\302\303\304\305\306\307\310\311\312\313\314\315\316\317\320\321\322\323\324\325\326\327\330\331\332\333\334\335\336\337\340\341\342\343\344\345\346\347\350\351\352\353\354\355\356\357\360\361\362\363\364\365\366\367\370\371\372\373\374\375\376\377", 256), 0, 0xef2687f0d4371fe2ULL, 14, 1, 15305, 1},
    {std::string("\000", 1), 0, 0x25fc6dd36ce04b20ULL, 2, 2, 2431, 4},
    {"user-123", 12345, 0xa5a6b0fa9cd7ac34ULL, 10, 2, 10601, 1},
};
const std::vector<SplitCase> PINNED_SPLITS = {
    {0, 4, 0, 61},
    {0xffffffffffffffffULL, 4, 15, 1},
    {1, 4, 0, 60},
    {0x0800000000000000ULL, 4, 0, 1},
    {0x0fffffffffffffffULL, 4, 0, 1},
    {0, 16, 0, 49},
    {0xffffffffffffffffULL, 16, 65535, 1},
    {1, 16, 0, 48},
    {0x0000800000000000ULL, 16, 0, 1},
    {0x0000ffffffffffffULL, 16, 0, 1},
    {0x0000003cbb59bff7ULL, 6, 0, 21},
    {0x0000009dd8904f07ULL, 10, 0, 15},
    {0x0008cdbc90ca4589ULL, 12, 0, 1},
    {411288093, 6, 0, 30},
    {0x000000024b9005b8ULL, 5, 0, 26},
    {544502711, 6, 0, 29},
};
const std::vector<AlphaCase> PINNED_ALPHAS = {
    {4, 0.673, 0.26, 10.768},
    {5, 0.697, 0.18384776310850234, 22.304},
    {6, 0.709, 0.13, 45.376},
    {7, 0.7152704932638152, 0.09192388155425117, 91.55462313776835},
    {8, 0.7182725932495458, 0.065, 183.87778387188374},
    {9, 0.7197831133217303, 0.045961940777125586, 368.5289540207259},
    {10, 0.7205407583220416, 0.0325, 737.8337365217706},
    {11, 0.7209201792610241, 0.022980970388562793, 1476.4445271265774},
    {12, 0.7211100396160289, 0.01625, 2953.6667222672545},
    {13, 0.7212050072994537, 0.011490485194281396, 5908.111419797125},
    {14, 0.7212525005219688, 0.008125, 11817.000968551936},
    {15, 0.7212762494789677, 0.005745242597140698, 23634.780142926815},
    {16, 0.7212881245439701, 0.0040625, 47270.33853011362},
};
const std::vector<LinearCase> PINNED_LINEAR = {
    {16, 16, 0.0},
    {16, 15, 1.0326163382011386},
    {16, 10, 7.52005806793177},
    {16, 1, 44.3614195558365},
    {1024, 700, 389.5208658493936},
    {4096, 1, 34069.57021888243},
    {65536, 12345, 109402.42245581833},
    {65536, 65535, 1.0000076294721387},
};
const std::vector<SketchCase> PINNED_SKETCHES = {
    {4, 0, {{'s', {"cat", "dog", "owl", "ant", "emu", "pig", "rat", "cat", "eel", "dog"}, "", 0, 0}},
     0xa02c80bc7fcd7bb6ULL, 6, 10, 14.800579865771812, 7.52005806793177, true, {0, 0, 2, 0, 2, 0, 0, 0, 3, 0, 1, 0, 0, 0, 1, 6}},
    {4, 0, {},
     0x68752350ae1d483fULL, 0, 16, 10.768, 0.0, true, {0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0}},
    {4, 3, {{'s', {"cat"}, "", 0, 0}},
     0x1af7b85a5eef58e4ULL, 1, 15, 11.115354838709678, 1.0326163382011386, true, {0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1}},
    {4, 326, {{'r', {}, "w", 0, 42}},
     0xfae41624c53aed7fULL, 16, 0, 33.61717073170732, 33.61717073170732, false, {2, 1, 1, 1, 1, 1, 5, 3, 3, 5, 1, 1, 1, 4, 2, 2}},
    {5, 1, {{'n', {}, "", 0, 100}},
     0x17657eeb1c0fa276ULL, 32, 0, 104.64365851737838, 104.64365851737838, false, {4, 12, 3, 1, 5, 3, 3, 7, 1, 4, 1, 2, 4, 1, 1, 4, 3, 3, 1, 6, 3, 6, 3, 1, 3, 2, 2, 2, 3, 1, 2, 3}},
    {6, 7, {{'r', {}, "item-", 0, 200}},
     0xac3605844422023cULL, 62, 2, 203.7363708518528, 203.7363708518528, false, {1, 5, 3, 1, 4, 2, 1, 1, 4, 3, 3, 3, 1, 2, 6, 3, 2, 4, 3, 4, 2, 3, 3, 2, 3, 1, 1, 0, 8, 1, 1, 2, 4, 1, 2, 4, 2, 2, 0, 3, 2, 2, 4, 4, 3, 2, 13, 6, 3, 4, 4, 1, 5, 2, 3, 5, 4, 4, 3, 3, 4, 1, 3, 4}},
    {6, 0, {{'s', {intKey(0), intKey(-1), intKey(9223372036854775807LL), intKey(INT64_MIN), "", "\303\274ber", "a b", intKey(42), "42"}, "", 0, 0}},
     0x65b29b47c05bc4ecULL, 9, 55, 50.92057424657534, 9.699193480140856, true, {0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 3, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 2, 0, 0, 0, 0, 1, 0, 0, 0, 5, 2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 3, 0, 0, 2, 0, 2, 0, 0, 2, 0, 0}},
    {7, 0xffffffffffffffffULL, {{'r', {}, "k", 0, 500}},
     0x068ad86a2542e9cfULL, 128, 0, 509.6728631944605, 509.6728631944605, false, {}},
    {8, 0, {{'r', {}, "d", 0, 50}, {'r', {}, "d", 0, 50}, {'r', {}, "d", 0, 50}, {'r', {}, "d", 0, 50}, {'r', {}, "d", 0, 50}, {'r', {}, "d", 0, 50}, {'r', {}, "d", 0, 50}, {'r', {}, "d", 0, 50}, {'r', {}, "d", 0, 50}, {'r', {}, "d", 0, 50}, {'r', {}, "d", 0, 50}, {'r', {}, "d", 0, 50}, {'r', {}, "d", 0, 50}, {'r', {}, "d", 0, 50}, {'r', {}, "d", 0, 50}, {'r', {}, "d", 0, 50}, {'r', {}, "d", 0, 50}, {'r', {}, "d", 0, 50}, {'r', {}, "d", 0, 50}, {'r', {}, "d", 0, 50}},
     0x7389182ab6bd6d4aULL, 44, 212, 209.22658594047803, 48.27933947073279, true, {}},
    {8, 2, {{'r', {}, "x", 0, 5000}},
     0xf3aac881bf4df980ULL, 256, 0, 4949.425790667531, 4949.425790667531, false, {}},
    {9, 0, {{'r', {}, "y", 0, 1300}},
     0xdd9e27e400166e8fULL, 479, 33, 1401.476861474541, 1401.476861474541, false, {}},
    {10, 0, {{'r', {}, "item-", 0, 1000}},
     0xed5cd344341cd275ULL, 635, 389, 1342.193245369507, 991.1218810685509, true, {}},
    {10, 12345, {{'n', {}, "", -15000, 30000}},
     0x2408ee6c01995073ULL, 1024, 0, 28520.55060548782, 28520.55060548782, false, {}},
    {11, 99, {{'r', {}, "user-", 0, 20000}, {'n', {}, "", 0, 500}},
     0x0b31296c89708d21ULL, 2048, 0, 20475.14754099509, 20475.14754099509, false, {}},
    {12, 0, {{'r', {}, "item-", 0, 100000}},
     0x5e5e797a021f3d4fULL, 4096, 0, 99706.65593695533, 99706.65593695533, false, {}},
    {13, 5, {{'n', {}, "", 0, 50000}},
     0xaa677827f4b6dcc0ULL, 8169, 23, 49535.29363240747, 49535.29363240747, false, {}},
    {14, 0, {{'r', {}, "item-", 0, 10000}},
     0xd0c500e6cac71f02ULL, 7437, 8947, 17289.33694114186, 9912.106488490203, true, {}},
    {14, 0, {{'r', {}, "item-", 0, 100000}},
     0xa555d621fbfb4e3bULL, 16345, 39, 99865.14820813415, 99865.14820813415, false, {}},
    {15, 77, {{'r', {}, "z", 0, 150000}},
     0x480e071aeaa90490ULL, 32443, 325, 151376.34025383097, 151376.34025383097, false, {}},
    {16, 0, {{'r', {}, "item-", 0, 50000}},
     0x2da7d3cba4c06e11ULL, 34963, 30573, 75622.00656146741, 49970.04286114671, true, {}},
    {16, 1, {{'r', {}, "q", 0, 300000}},
     0x948c7f620f4b1f3fULL, 64869, 667, 300428.3905572662, 300428.3905572662, false, {}},
    {11, 0xbbe9c6751d524905ULL, {{'r', {}, "a", 14, 10482}},
     0x3d8698e618aea8bbULL, 2038, 10, 9985.853562654278, 9985.853562654278, false, {}},
    {10, 0x5c22c46963e968fdULL, {{'r', {}, "c.", 884, 5709}},
     0x374a0757e4c7ff71ULL, 1019, 5, 5711.313893620739, 5711.313893620739, false, {}},
    {4, 0xbe84762b3b9be05dULL, {{'r', {}, "b-", 98, 83}},
     0xfe4ca4e8cab2e2ffULL, 15, 1, 63.64462914862915, 63.64462914862915, false, {6, 7, 2, 2, 6, 3, 0, 8, 3, 5, 2, 4, 2, 4, 2, 7}},
    {11, 0x7b81e5e0309e6043ULL, {{'r', {}, "b-", 368, 11748}},
     0x61555213c0954e05ULL, 2038, 10, 11513.29054976447, 11513.29054976447, false, {}},
    {4, 0x1f95e90587134be1ULL, {{'r', {}, "a", 898, 84}},
     0xd2723d2e6fbe0128ULL, 15, 1, 67.49155011476664, 67.49155011476664, false, {3, 3, 0, 5, 2, 5, 2, 6, 5, 8, 2, 3, 9, 2, 5, 5}},
};
const std::vector<MergeCase> PINNED_MERGES = {
    {8, 0, {{'r', {}, "a", 0, 1000}},
     {{'r', {}, "a", 500, 1500}},
     0xad8f0531625f45f0ULL, 256, 0, 2054.7971002114837, 2054.7971002114837, false, {}},
    {4, 0, {{'s', {"cat", "dog", "owl", "ant", "emu", "pig", "rat", "cat", "eel", "dog"}, "", 0, 0}},
     {},
     0xa02c80bc7fcd7bb6ULL, 6, 10, 14.800579865771812, 7.52005806793177, true, {0, 0, 2, 0, 2, 0, 0, 0, 3, 0, 1, 0, 0, 0, 1, 6}},
    {12, 9, {{'n', {}, "", 0, 20000}},
     {{'n', {}, "", 10000, 30000}},
     0x79dcfe78a59f08f7ULL, 4095, 1, 38881.65485053273, 38881.65485053273, false, {}},
    {6, 99, {{'s', {"cat", "dog"}, "", 0, 0}},
     {{'s', {"owl", "cat"}, "", 0, 0}, {'r', {}, "m", 0, 300}},
     0xf1eca2d7b5fd2994ULL, 63, 1, 299.29161996779385, 299.29161996779385, false, {5, 3, 4, 5, 2, 4, 1, 1, 1, 2, 5, 3, 2, 3, 3, 8, 6, 2, 5, 5, 1, 5, 5, 2, 7, 4, 5, 8, 7, 4, 6, 1, 2, 4, 4, 3, 6, 8, 4, 2, 5, 4, 3, 2, 0, 4, 2, 4, 4, 2, 3, 1, 4, 4, 5, 3, 2, 5, 2, 4, 3, 2, 5, 8}},
    {14, 3, {{'r', {}, "u", 0, 5000}},
     {{'r', {}, "v", 0, 60000}},
     0x42a12b49a6d7b55bULL, 16056, 328, 64857.31835772487, 64857.31835772487, false, {}},
};
// END PINNED

int checks = 0;

void check(bool ok, const char* what) {
    checks++;
    if (!ok) {
        std::cerr << "FAILED: " << what << "\n";
        assert(ok);
    }
}

template <typename E, typename F>
void expectThrows(F f, const char* what) {
    bool thrown = false;
    try {
        f();
    } catch (const E&) {
        thrown = true;
    }
    check(thrown, what);
}

/** Equal, or one unit in the last place apart: the most two logarithms differed (see the README). */
bool withinOneUlp(double got, double want) {
    return got == want || got == std::nextafter(want, INFINITY) || got == std::nextafter(want, -INFINITY);
}

void feed(HyperLogLog& sketch, const Stream& stream) {
    for (const Segment& seg : stream) {
        if (seg.kind == 's') {
            for (const std::string& item : seg.items) sketch.add(item);
        } else {
            for (int64_t i = seg.start; i < seg.start + seg.count; i++) {
                sketch.add(seg.kind == 'r' ? seg.prefix + std::to_string(i) : intKey(i));
            }
        }
    }
}

uint64_t fingerprint(const HyperLogLog& sketch) {
    const std::vector<uint8_t>& r = sketch.registers();
    return hash64(std::string(r.begin(), r.end()));
}

template <typename Case>
void checkSummary(const HyperLogLog& sketch, const Case& c, const char* what) {
    check(fingerprint(sketch) == c.fingerprint, what);
    check(sketch.zeroRegisters() == c.zeros && sketch.m() - sketch.zeroRegisters() == c.nonzero, what);
    check(sketch.rawEstimate() == c.raw, "the raw estimate is the same double");
    const bool linear = sketch.rawEstimate() <= 2.5 * static_cast<double>(sketch.m()) && sketch.zeroRegisters() > 0;
    check(linear == c.linear, "the same branch");
    if (c.linear) {
        check(withinOneUlp(sketch.estimate(), c.estimate), "linear counting within one ulp");
    } else {
        check(sketch.estimate() == c.estimate, "the raw estimate is the estimate");
    }
    if (!c.registers.empty()) {
        std::vector<int> regs(sketch.registers().begin(), sketch.registers().end());
        check(regs == c.registers, what);
    }
}

/** (index, rank) read off the bit string of h: the reference for splitHash. */
Split directSplit(uint64_t h, int p) {
    std::string bits = std::bitset<64>(h).to_string();
    size_t first = bits.find('1', static_cast<size_t>(p));
    int rank = first == std::string::npos ? 65 - p : static_cast<int>(first) - p + 1;
    return {static_cast<size_t>(std::bitset<64>(bits.substr(0, static_cast<size_t>(p))).to_ullong()), rank};
}

/** SplitMix64 as a random source: deterministic streams for the property tests. */
struct Rng {
    uint64_t state;
    uint64_t next() {
        state += 0x9e3779b97f4a7c15ULL;
        return mix64(state);
    }
};

void testPinnedHashes() {
    for (const HashCase& c : PINNED_HASHES) {
        check(hash64(c.data, c.seed) == c.hash, "pinned hash64");
        Split s4 = splitHash(c.hash, 4), s14 = splitHash(c.hash, 14);
        check(s4.index == c.index4 && s4.rank == c.rank4, "pinned split at p = 4");
        check(s14.index == c.index14 && s14.rank == c.rank14, "pinned split at p = 14");
        HyperLogLog sketch(14, c.seed);
        Split s = sketch.indexAndRank(c.data);
        check(s.index == c.index14 && s.rank == c.rank14, "indexAndRank");
    }
    for (const SplitCase& c : PINNED_SPLITS) {
        Split s = splitHash(c.h, c.p);
        check(s.index == c.index && s.rank == c.rank, "pinned splitHash");
    }
}

void testPinnedEstimates() {
    for (const AlphaCase& c : PINNED_ALPHAS) {
        HyperLogLog empty(c.p);
        check(alpha(empty.m()) == c.alpha, "pinned alpha");
        check(empty.standardError() == c.standardError, "pinned standard error");
        check(empty.rawEstimate() == c.emptyRaw, "pinned raw estimate of an empty sketch");
        check(empty.estimate() == 0.0, "an empty sketch estimates 0");
    }
    for (const LinearCase& c : PINNED_LINEAR) check(withinOneUlp(linearCounting(c.m, c.zeros), c.value), "pinned linear counting");
    for (const SketchCase& c : PINNED_SKETCHES) {
        HyperLogLog sketch(c.p, c.seed);
        feed(sketch, c.stream);
        checkSummary(sketch, c, "pinned sketch");
    }
    for (const MergeCase& c : PINNED_MERGES) {
        HyperLogLog a(c.p, c.seed), b(c.p, c.seed);
        feed(a, c.a);
        feed(b, c.b);
        a.merge(b);
        checkSummary(a, c, "pinned merge");
    }
}

void testPublishedValues() {
    check(fnv1a64("") == 0xcbf29ce484222325ULL, "fnv1a64 of the empty string");
    check(fnv1a64("a") == 0xaf63dc4c8601ec8cULL, "fnv1a64 of a");
    check(fnv1a64("foobar") == 0x85944171f73967e8ULL, "fnv1a64 of foobar");
    check(fnv1a64("", UINT64_MAX) == (FNV_OFFSET ^ UINT64_MAX), "the seed is xored into the offset basis");
    check(mix64(0) == 0, "mix64(0) = 0");
    check(hash64("cat", 1) == hash64("bat", 0), "a low seed bit is a first byte bit");
}

void testIntKey() {
    check(intKey(42) == std::string("\x2a\0\0\0\0\0\0\0", 8), "intKey(42)");
    check(intKey(-1) == std::string(8, '\xff'), "intKey(-1)");
    check(intKey(INT64_MIN) == std::string("\0\0\0\0\0\0\0\x80", 8), "intKey(INT64_MIN)");
    check(hash64(intKey(1)) != hash64("1"), "the integer 1 and the text 1 are different items");
}

void testSplitAgainstBits() {
    Rng rng{64};
    for (int p = MIN_P; p <= MAX_P; p++) {
        std::vector<uint64_t> hs = {0, 1, UINT64_MAX, uint64_t{1} << 63, (uint64_t{1} << (64 - p)) - 1, uint64_t{1} << (64 - p), uint64_t{1} << (63 - p)};
        for (int i = 0; i < 300; i++) hs.push_back(rng.next() >> (rng.next() % 64));
        for (uint64_t h : hs) {
            Split got = splitHash(h, p), want = directSplit(h, p);
            check(got.index == want.index && got.rank == want.rank, "splitHash against the bit string");
        }
        check(splitHash(0, p).rank == 65 - p, "the rest all zero: rank 65 - p");
        check(splitHash(1, p).rank == 64 - p, "only the last bit: rank 64 - p");
    }
}

void testEmptyOneAndDuplicates() {
    for (int p = MIN_P; p <= MAX_P; p++) {
        HyperLogLog empty(p);
        check(empty.p() == p && empty.m() == (size_t{1} << p) && empty.seed() == 0, "the sizes");
        check(empty.zeroRegisters() == empty.m(), "every register is 0");
        check(empty.estimate() == 0.0, "an empty sketch estimates 0");
    }
    HyperLogLog one(10, 3);
    Split s = one.indexAndRank("cat");
    check(one.add("cat"), "the first add raises a register");
    check(one.registers()[s.index] == s.rank && one.zeroRegisters() == 1023, "one register holds the rank");
    check(one.estimate() == linearCounting(1024, 1023), "one item: linear counting");
    check(std::fabs(one.estimate() - 1.0) < 0.001, "one item is about 1");

    HyperLogLog sketch(8);
    for (int i = 0; i < 300; i++) sketch.add("d" + std::to_string(i % 97));
    std::vector<uint8_t> before = sketch.registers();
    double estimate = sketch.estimate();
    for (int i = 0; i < 97; i++) check(!sketch.add("d" + std::to_string(i)), "a duplicate raises nothing");
    check(sketch.registers() == before && sketch.estimate() == estimate, "duplicates change nothing");

    for (int p = MIN_P; p <= MAX_P; p++) {
        HyperLogLog full(p);
        check(full.addHash(0) && !full.addHash(0), "addHash(0) raises register 0 once");
        check(full.registers()[0] == 65 - p, "the largest rank is 65 - p");
        for (size_t j = 1; j < full.m(); j++) full.addHash(static_cast<uint64_t>(j) << (64 - p));
        check(full.zeroRegisters() == 0, "every register at its largest value");
        check(full.estimate() == alpha(full.m()) * std::ldexp(1.0, 65), "the largest estimate is alpha_m * 2^65");
        check(full.estimate() > std::ldexp(1.0, 64), "and it passes 2^64");
    }
}

void testRegistersMatchADirectComputation() {
    Rng rng{2026};
    for (int trial = 0; trial < 6; trial++) {
        const int p = 4 + static_cast<int>(rng.next() % 13);
        const uint64_t seed = trial % 2 ? rng.next() : 0;
        HyperLogLog sketch(p, seed);
        std::vector<int> want(size_t{1} << p, 0);
        for (int i = 0; i < 3000; i++) {
            std::string item = rng.next() % 2 ? "w" + std::to_string(rng.next() % 1000) : intKey(static_cast<int64_t>(rng.next() % 2000) - 1000);
            sketch.add(item);
            Split s = directSplit(hash64(item, seed), p);
            if (s.rank > want[s.index]) want[s.index] = s.rank;
        }
        check(std::vector<int>(sketch.registers().begin(), sketch.registers().end()) == want, "registers against the bit strings");
    }
}

void testEstimateBranches() {
    size_t linear = 0, raw = 0, rawNoZero = 0;
    Rng rng{31};
    for (int stream = 0; stream < 60; stream++) {
        const int p = stream < 50 ? 4 : 7;
        HyperLogLog sketch(p, rng.next());
        const double m = static_cast<double>(sketch.m());
        for (int i = 0; i < 8 * static_cast<int>(sketch.m()); i++) {
            sketch.add("b" + std::to_string(i));
            const double r = sketch.rawEstimate();
            const size_t zeros = sketch.zeroRegisters();
            if (r <= 2.5 * m && zeros > 0) {
                linear++;
                check(sketch.estimate() == linearCounting(sketch.m(), zeros), "linear counting below 2.5 m");
            } else {
                (r <= 2.5 * m ? rawNoZero : raw)++;
                check(sketch.estimate() == r, "the raw estimate otherwise");
            }
        }
    }
    check(linear > 0 && raw > 0 && rawNoZero > 0, "all three branches ran");
}

/** Relative errors estimate / n - 1 over seeded streams, at counts of 10 m and more. */
void testAccuracy() {
    for (int p : {4, 6, 8, 10}) {
        const size_t m = size_t{1} << p;
        const double target = 1.04 / std::sqrt(static_cast<double>(m));
        std::vector<double> errors;
        for (uint64_t t = 0; t < 200; t++) {
            HyperLogLog sketch(p, 1000 * static_cast<uint64_t>(p) + t);
            for (size_t i = 1; i <= 40 * m; i++) {
                sketch.add("t" + std::to_string(t) + "-" + std::to_string(i - 1));
                if (i == 10 * m || i == 20 * m || i == 40 * m) errors.push_back(sketch.estimate() / static_cast<double>(i) - 1);
            }
        }
        double mean = 0, var = 0;
        for (double e : errors) mean += e;
        mean /= static_cast<double>(errors.size());
        for (double e : errors) var += (e - mean) * (e - mean);
        const double sd = std::sqrt(var / static_cast<double>(errors.size() - 1));
        check(std::fabs(sd / target - 1) < 0.15, "the standard deviation is close to 1.04 / sqrt(m)");
        check(std::fabs(mean) < 0.35 * target, "the mean error is close to 0");
    }
    // Below m items the raw estimate is far too high, and linear counting is close.
    for (size_t n : std::vector<size_t>{16, 64, 256}) {
        double rawErr = 0, estErr = 0;
        for (uint64_t t = 0; t < 40; t++) {
            HyperLogLog sketch(8, 5000 + t);
            for (size_t i = 0; i < n; i++) sketch.add("s" + std::to_string(t) + "-" + std::to_string(i));
            rawErr += std::fabs(sketch.rawEstimate() / static_cast<double>(n) - 1);
            estErr += std::fabs(sketch.estimate() / static_cast<double>(n) - 1);
        }
        check(estErr / 40 < 0.05 && rawErr / 40 > 0.3, "linear counting lowers the error at small counts");
    }
}

void testMerge() {
    Rng rng{5};
    for (int trial = 0; trial < 5; trial++) {
        const int p = 4 + 2 * trial;
        const uint64_t seed = rng.next();
        HyperLogLog a(p, seed), b(p, seed), whole(p, seed), firstAgain(p, seed);
        for (int i = 0; i < 2000; i++) {
            std::string item = "u" + std::to_string(rng.next() % 3000);
            a.add(item);
            whole.add(item);
            firstAgain.add(item);
        }
        for (int i = 0; i < 2000; i++) {
            std::string item = intKey(static_cast<int64_t>(rng.next() % 5000));
            b.add(item);
            whole.add(item);
        }
        a.merge(b);
        check(a.registers() == whole.registers() && a.estimate() == whole.estimate(), "merge equals the sketch of the union");
        b.merge(firstAgain);
        check(b.registers() == whole.registers(), "merge in the other order");
    }
    HyperLogLog sketch(6);
    sketch.add("cat");
    sketch.add("dog");
    std::vector<uint8_t> before = sketch.registers();
    sketch.merge(HyperLogLog(6));
    sketch.merge(sketch);
    check(sketch.registers() == before, "merging an empty sketch or itself changes nothing");
    for (const HyperLogLog& other : std::vector<HyperLogLog>{HyperLogLog(7), HyperLogLog(6, 1), HyperLogLog(5, 1)}) {
        expectThrows<std::invalid_argument>([&] { sketch.merge(other); }, "merge with another p or seed");
    }
    check(sketch.registers() == before, "a refused merge changes nothing");
}

void testInvalidArguments() {
    for (int p : {0, 1, 3, 17, 64, -4}) {
        expectThrows<std::invalid_argument>([&] { HyperLogLog sketch(p); }, "p outside 4..16");
        expectThrows<std::invalid_argument>([&] { splitHash(5, p); }, "splitHash: p outside 4..16");
    }
    check(HyperLogLog(4, UINT64_MAX).seed() == UINT64_MAX, "the largest seed");
    check(std::fabs(HyperLogLog(14).standardError() - 0.008125) < 1e-12, "1.04 / sqrt(16384)");
}

}  // namespace

int main() {
    testPinnedHashes();
    testPinnedEstimates();
    testPublishedValues();
    testIntKey();
    testSplitAgainstBits();
    testEmptyOneAndDuplicates();
    testRegistersMatchADirectComputation();
    testEstimateBranches();
    testAccuracy();
    testMerge();
    testInvalidArguments();
    std::cout << "All HyperLogLog tests passed (" << checks << " checks; " << PINNED_HASHES.size() << " hashes, " << PINNED_SPLITS.size()
              << " splits, " << PINNED_ALPHAS.size() << " precisions, " << PINNED_LINEAR.size() << " linear counts, " << PINNED_SKETCHES.size()
              << " sketches and " << PINNED_MERGES.size() << " merges pinned from Python)\n";
    return 0;
}
