/**
 * Unit tests for the Count-Min Sketch. The pinned values (between the PINNED markers) were
 * computed by the Python implementation (count_min_sketch.py): hashes, row seeds, sizes, and
 * the table, total and estimates of whole sketches and merges. The rest checks the published
 * FNV-1a and SplitMix64 values, the byte encoding of integers, the edge cases, the one-sided
 * error on seeded uniform and Zipf-like streams, conservative update against the plain one,
 * merging, the errors and the 64-bit overflow of the total.
 */
#include <cassert>
#include <cmath>
#include <cstdint>
#include <iostream>
#include <limits>
#include <map>
#include <stdexcept>
#include <string>
#include <utility>
#include <vector>

#include "count_min_sketch.cpp"

namespace {

struct HashCase {
    std::string data;
    uint64_t seed;
    uint64_t fnv;
    uint64_t hash;
};
struct RowSeedCase {
    uint64_t seed;
    std::vector<uint64_t> seeds;
};
/** width = depth = 0 means sketchSize must throw std::invalid_argument. */
struct SizeCase {
    double epsilon;
    double delta;
    size_t width;
    size_t depth;
};
/** mode 'p' is add, 'c' is addConservative. */
struct Op {
    char mode;
    std::string item;
    uint64_t count;
};
using Table = std::vector<std::vector<uint64_t>>;
struct SketchCase {
    size_t width;
    size_t depth;
    uint64_t seed;
    std::vector<Op> ops;
    uint64_t total;
    Table table;
    std::vector<std::pair<std::string, uint64_t>> queries;
};
struct MergeCase {
    size_t width;
    size_t depth;
    uint64_t seed;
    std::vector<Op> a;
    std::vector<Op> b;
    uint64_t total;
    Table table;
};

// PINNED (generated from Python)
const std::vector<HashCase> PINNED_HASHES = {
    {"", 0, 0xcbf29ce484222325ULL, 0xf52a15e9a9b5e89bULL},
    {"a", 0, 0xaf63dc4c8601ec8cULL, 0x02c0bdbf481420f8ULL},
    {"foobar", 0, 0x85944171f73967e8ULL, 0x404da9e3b74078c2ULL},
    {"cat", 0, 0xf5e307190ce4a327ULL, 0xabc55d317f9d6792ULL},
    {"cat", 1, 0x00392e1913393be8ULL, 0x2ff571dfed0209eeULL},
    {"cat", 0xffffffffffffffffULL, 0xffc0dde6ecc26cceULL, 0xcaf3b6f532a23c5aULL},
    {intKey(42), 0, 0xff3add6b3789daefULL, 0xe15f07fef55b9454ULL},
    {intKey(-1), 0, 0x8cf51a8bfca3883dULL, 0x9795737c4a2dacd5ULL},
    {intKey(INT64_MIN), 7, 0x4bd82317074d34e2ULL, 0x227ee1bda7ad4019ULL},
    {intKey(9223372036854775807LL), 0, 0x8cf59a8bfca461bdULL, 0xa9686622d76c426bULL},
    {"\303\251", 0, 0x0ac21707b7181e01ULL, 0x233403617480019eULL},
    {std::string("\000\001\002\003\004\005\006\007\010\011\012\013\014\015\016\017\020\021\022\023\024\025\026\027\030\031\032\033\034\035\036\037 !\042#$%&'()*+,-./0123456789:;<=>\077@ABCDEFGHIJKLMNOPQRSTUVWXYZ[\134]^_`abcdefghijklmnopqrstuvwxyz{|}~\177\200\201\202\203\204\205\206\207\210\211\212\213\214\215\216\217\220\221\222\223\224\225\226\227\230\231\232\233\234\235\236\237\240\241\242\243\244\245\246\247\250\251\252\253\254\255\256\257\260\261\262\263\264\265\266\267\270\271\272\273\274\275\276\277\300\301\302\303\304\305\306\307\310\311\312\313\314\315\316\317\320\321\322\323\324\325\326\327\330\331\332\333\334\335\336\337\340\341\342\343\344\345\346\347\350\351\352\353\354\355\356\357\360\361\362\363\364\365\366\367\370\371\372\373\374\375\376\377", 256), 0, 0x4242dc5249c33625ULL, 0xef2687f0d4371fe2ULL},
    {"hello world", 0xe220a8397b1dcdafULL, 0x28f0cba44b70e68aULL, 0x5fffe9393bbdd0beULL},
    {std::string("\000", 1), 0, 0xaf63bd4c8601b7dfULL, 0x25fc6dd36ce04b20ULL},
    {"user-123", 12345, 0xc853284fda030772ULL, 0xa5a6b0fa9cd7ac34ULL},
};
const std::vector<RowSeedCase> PINNED_ROW_SEEDS = {
    {0, {0xe220a8397b1dcdafULL, 0x6e789e6aa1b965f4ULL, 0x06c45d188009454fULL}},
    {1, {0x910a2dec89025cc1ULL, 0xbeeb8da1658eec67ULL}},
    {0xffffffffffffffffULL, {0xe4d971771b652c20ULL, 0xe99ff867dbf682c9ULL}},
    {12345, {0x22118258a9d111a0ULL, 0x346edce5f713f8edULL, 0x1e9a57bc80e6721dULL}},
};
const std::vector<SizeCase> PINNED_SIZES = {
    {0.01, 0.01, 272, 5},
    {0.1, 0.1, 28, 3},
    {0.001, 0.001, 2719, 7},
    {0.5, 0.5, 6, 1},
    {0.05, 0.05, 55, 3},
    {0.999, 0.999, 3, 1},
    {0.2, 0.36787944117144233, 14, 1},
    {0.3, 0.1353352832366127, 10, 2},
    {0.02, 0.049787068367863944, 136, 3},
    {0.07, 0.006737946999085467, 39, 5},
    {0.0001, 1e-06, 27183, 14},
    {0.0123, 0.0456, 221, 4},
    {1e-06, 0.5, 2718282, 1},
    {0.25, 1e-300, 11, 691},
    {1e-09, 0.5, 0, 0},
    {1e-06, 1e-300, 0, 0},
};
const std::vector<SketchCase> PINNED_SKETCHES = {
    {8, 3, 0, {{'p', "cat", 3}, {'p', "ant", 2}, {'p', "emu", 1}, {'p', "yak", 1}},
     7, {{0, 1, 0, 3, 0, 0, 0, 3}, {0, 1, 0, 0, 0, 3, 0, 3}, {0, 0, 0, 3, 0, 0, 1, 3}},
     {{"cat", 3}, {"ant", 3}, {"emu", 1}, {"yak", 1}, {"never", 0}, {intKey(99), 0}}},
    {8, 3, 0, {{'c', "cat", 3}, {'c', "ant", 2}, {'c', "emu", 1}, {'c', "yak", 1}},
     7, {{0, 1, 0, 2, 0, 0, 0, 3}, {0, 1, 0, 0, 0, 3, 0, 2}, {0, 0, 0, 3, 0, 0, 1, 2}},
     {{"cat", 3}, {"ant", 2}, {"emu", 1}, {"yak", 1}, {"never", 0}, {intKey(99), 0}}},
    {1, 3, 0, {{'p', "a", 2}, {'p', "b", 5}, {'c', intKey(7), 1}},
     8, {{8}, {8}, {8}},
     {{"a", 8}, {"b", 8}, {intKey(7), 8}, {"never", 8}, {intKey(99), 8}}},
    {5, 1, 9, {{'p', "cat", 1}, {'p', "dog", 1}, {'p', "owl", 1}, {'p', "cat", 1}, {'c', "dog", 4}},
     8, {{0, 5, 0, 3, 0}},
     {{"cat", 3}, {"dog", 5}, {"owl", 3}, {"never", 0}, {intKey(99), 5}}},
    {16, 4, 0xffffffffffffffffULL, {{'p', intKey(0), 1}, {'p', intKey(-1), 2}, {'c', intKey(9223372036854775807LL), 3}, {'p', intKey(INT64_MIN), 4}, {'c', intKey(0), 0}},
     10, {{0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 3, 0, 0, 0, 6, 0}, {0, 0, 3, 4, 0, 0, 0, 0, 2, 1, 0, 0, 0, 0, 0, 0}, {0, 1, 0, 0, 0, 0, 0, 6, 0, 0, 0, 0, 3, 0, 0, 0}, {3, 0, 1, 2, 0, 0, 0, 0, 0, 4, 0, 0, 0, 0, 0, 0}},
     {{intKey(0), 1}, {intKey(-1), 2}, {intKey(9223372036854775807LL), 3}, {intKey(INT64_MIN), 4}, {"never", 0}, {intKey(99), 0}}},
    {4, 2, 3, {{'p', "cat", 0}, {'c', "dog", 0}},
     0, {{0, 0, 0, 0}, {0, 0, 0, 0}},
     {{"cat", 0}, {"dog", 0}, {"never", 0}, {intKey(99), 0}}},
    {6, 3, 2, {{'p', "x", 0x000000e8d4a51000ULL}, {'c', "y", 0x000000e8d4a51000ULL}, {'p', "x", 5}},
     0x000001d1a94a2005ULL, {{0, 0x000000e8d4a51005ULL, 0, 0x000000e8d4a51000ULL, 0, 0}, {0x000000e8d4a51000ULL, 0, 0x000000e8d4a51005ULL, 0, 0, 0}, {0, 0x000000e8d4a51000ULL, 0, 0, 0, 0x000000e8d4a51005ULL}},
     {{"x", 0x000000e8d4a51005ULL}, {"y", 0x000000e8d4a51000ULL}, {"never", 0}, {intKey(99), 0}}},
    {16, 1, 0xe2a214e8bbe9c675ULL, {{'c', "cat", 7}, {'p', "ape", 1}, {'c', intKey(1), 1}, {'p', "ant", 1}, {'c', "a b", 7}, {'p', "ant", 1}, {'p', intKey(9), 7}, {'c', "owl", 7}, {'p', intKey(14), 1}, {'c', "bee", 3}, {'p', intKey(8), 1}, {'p', "dog", 1}, {'p', "dog", 7}, {'c', intKey(-5), 7}, {'c', intKey(18), 1}, {'p', "a b", 1}, {'p', "ape", 7}, {'c', "emu", 100}, {'p', "ant", 7}, {'p', intKey(24), 0}, {'c', intKey(22), 1}, {'p', "yak", 2}, {'c', intKey(11), 1}, {'p', "a b", 0}, {'c', intKey(4), 1}, {'p', "dog", 2}, {'p', "ant", 1}, {'p', intKey(20), 100}, {'p', intKey(20), 1}},
     277, {{0, 10, 8, 11, 7, 7, 18, 112, 100, 0, 0, 0, 0, 0, 1, 3}},
     {{"cat", 7}, {"ape", 112}, {intKey(1), 8}, {"ant", 18}, {"a b", 18}, {intKey(9), 8}, {"owl", 10}, {intKey(14), 10}, {"bee", 3}, {intKey(8), 1}, {"dog", 11}, {intKey(-5), 7}, {intKey(18), 11}, {"emu", 100}, {intKey(24), 0}, {intKey(22), 112}, {"yak", 10}, {intKey(11), 112}, {intKey(4), 112}, {intKey(20), 112}, {"never", 0}, {intKey(99), 3}}},
    {18, 4, 0xeda54f6e28b0f89fULL, {{'p', "ant", 1}, {'p', "ape", 100}, {'c', "emu", 100}, {'p', intKey(19), 1}, {'c', "fox", 1}, {'p', "\303\274ber", 3}, {'p', "", 1}, {'p', "a b", 0}, {'c', intKey(22), 1}, {'c', intKey(12), 7}, {'c', intKey(5), 3}, {'c', intKey(7), 1}, {'c', intKey(3), 1}, {'c', intKey(28), 1}, {'p', "bee", 100}, {'p', intKey(0), 3}, {'c', "fox", 2}, {'p', "ant", 2}, {'c', "ant", 1}, {'c', intKey(26), 7}},
     336, {{0, 0, 1, 1, 0, 1, 0, 100, 3, 7, 7, 3, 100, 4, 100, 3, 3, 0}, {0, 0, 101, 3, 0, 4, 7, 1, 0, 0, 3, 100, 0, 0, 7, 100, 4, 1}, {1, 1, 0, 6, 0, 0, 0, 0, 0, 3, 100, 7, 0, 7, 1, 3, 0, 204}, {7, 4, 0, 4, 0, 100, 0, 7, 1, 100, 100, 0, 0, 3, 0, 0, 3, 3}},
     {{"ant", 4}, {"ape", 100}, {"emu", 100}, {intKey(19), 1}, {"fox", 3}, {"\303\274ber", 3}, {"", 1}, {"a b", 1}, {intKey(22), 1}, {intKey(12), 7}, {intKey(5), 3}, {intKey(7), 1}, {intKey(3), 3}, {intKey(28), 1}, {"bee", 100}, {intKey(0), 3}, {intKey(26), 7}, {"never", 0}, {intKey(99), 1}}},
    {20, 3, 0x24857530d5ff9e27ULL, {{'p', "owl", 1}, {'c', intKey(-5), 0}, {'c', "bee", 0}, {'c', "owl", 2}, {'c', intKey(23), 1}, {'c', "cat", 3}, {'p', "owl", 0}, {'p', intKey(4), 1}, {'c', "ant", 7}, {'c', intKey(-5), 7}, {'c', intKey(28), 3}, {'p', intKey(18), 1}, {'p', intKey(-2), 1}, {'p', intKey(21), 1}, {'p', "owl", 2}, {'c', intKey(1), 2}},
     32, {{9, 2, 2, 0, 0, 0, 8, 0, 0, 0, 3, 1, 0, 0, 0, 0, 0, 0, 3, 0}, {0, 0, 8, 0, 0, 1, 7, 5, 0, 0, 0, 0, 0, 0, 0, 1, 2, 4, 0, 0}, {3, 2, 0, 0, 0, 3, 1, 2, 0, 0, 5, 0, 7, 0, 1, 0, 7, 0, 0, 1}},
     {{"owl", 5}, {intKey(-5), 7}, {"bee", 0}, {intKey(23), 1}, {"cat", 3}, {intKey(4), 1}, {"ant", 7}, {intKey(28), 3}, {intKey(18), 2}, {intKey(-2), 1}, {intKey(21), 2}, {intKey(1), 2}, {"never", 0}, {intKey(99), 0}}},
    {20, 5, 0x01d0561c963e7390ULL, {{'p', "emu", 7}, {'p', "bee", 1}, {'p', intKey(20), 7}, {'c', "emu", 1}, {'c', "owl", 2}, {'c', "ant", 1}, {'p', intKey(-4), 1}, {'p', "ape", 0}, {'c', "", 1}, {'c', "\303\274ber", 0}, {'p', "yak", 1}, {'p', intKey(10), 1}, {'p', "ape", 7}, {'c', "", 0}, {'c', intKey(-1), 1}, {'p', intKey(22), 1}, {'c', intKey(-4), 3}, {'c', "owl", 100}, {'c', intKey(12), 0}, {'p', "a b", 100}, {'c', "bee", 2}, {'c', "dog", 7}, {'c', intKey(1), 1}, {'p', intKey(-5), 1}, {'p', "dog", 1}, {'p', "bee", 3}, {'c', intKey(-2), 1}, {'p', intKey(1), 1}, {'c', intKey(2), 1}, {'p', "ant", 3}},
     256, {{2, 109, 1, 107, 0, 9, 15, 0, 0, 1, 0, 0, 0, 0, 1, 0, 4, 0, 0, 1}, {6, 0, 101, 102, 4, 0, 5, 0, 1, 0, 1, 7, 0, 1, 8, 0, 0, 1, 8, 1}, {104, 6, 8, 0, 0, 2, 1, 1, 0, 0, 0, 7, 15, 0, 0, 102, 2, 1, 4, 1}, {1, 0, 4, 1, 6, 11, 0, 0, 101, 0, 8, 0, 0, 103, 0, 1, 0, 2, 7, 1}, {0, 1, 0, 0, 2, 1, 0, 1, 0, 0, 103, 0, 9, 6, 7, 0, 0, 8, 2, 104}},
     {{"emu", 8}, {"bee", 6}, {intKey(20), 7}, {"owl", 102}, {"ant", 4}, {intKey(-4), 4}, {"ape", 7}, {"", 1}, {"\303\274ber", 0}, {"yak", 1}, {intKey(10), 1}, {intKey(-1), 1}, {intKey(22), 1}, {intKey(12), 0}, {"a b", 101}, {"dog", 15}, {intKey(1), 2}, {intKey(-5), 1}, {intKey(-2), 1}, {intKey(2), 1}, {"never", 0}, {intKey(99), 1}}},
    {8, 4, 0x2aa06c0e6ab34897ULL, {{'c', intKey(15), 1}, {'c', intKey(6), 1}, {'c', "cat", 3}, {'p', intKey(29), 2}, {'p', intKey(11), 1}, {'c', intKey(20), 3}, {'p', intKey(20), 7}, {'p', "yak", 1}, {'c', intKey(22), 1}, {'p', "owl", 1}, {'c', intKey(24), 100}, {'p', "yak", 100}, {'c', "a b", 7}, {'c', "ape", 0}, {'c', "fox", 0}, {'p', "yak", 7}, {'c', intKey(25), 2}, {'p', "cat", 3}, {'c', intKey(-5), 1}, {'c', "ape", 0}, {'c', "a b", 2}, {'p', "bee", 1}, {'p', "emu", 2}, {'c', intKey(17), 1}, {'p', "emu", 0}, {'c', intKey(7), 1}, {'c', "\303\274ber", 1}, {'p', "emu", 2}},
     251, {{1, 4, 6, 108, 101, 1, 0, 8}, {5, 7, 101, 10, 3, 118, 3, 0}, {1, 9, 104, 1, 1, 113, 0, 3}, {2, 2, 109, 105, 10, 0, 9, 7}},
     {{intKey(15), 1}, {intKey(6), 1}, {"cat", 7}, {intKey(29), 2}, {intKey(11), 3}, {intKey(20), 10}, {"yak", 108}, {intKey(22), 1}, {"owl", 2}, {intKey(24), 101}, {"a b", 9}, {"ape", 0}, {"fox", 0}, {intKey(25), 3}, {intKey(-5), 1}, {"bee", 3}, {"emu", 5}, {intKey(17), 5}, {intKey(7), 6}, {"\303\274ber", 1}, {"never", 1}, {intKey(99), 0}}},
    {6, 3, 0xab152e67f683f58dULL, {{'c', intKey(17), 1}, {'p', "\303\274ber", 7}, {'c', "cat", 1}, {'c', "yak", 3}, {'p', "ape", 2}, {'c', "yak", 7}},
     21, {{0, 1, 0, 0, 10, 3}, {1, 7, 10, 0, 2, 0}, {9, 0, 0, 10, 0, 1}},
     {{intKey(17), 1}, {"\303\274ber", 7}, {"cat", 1}, {"yak", 10}, {"ape", 2}, {"never", 0}, {intKey(99), 0}}},
    {15, 5, 0x129d7903e4b8efb8ULL, {{'p', "fox", 1}, {'c', intKey(-4), 7}, {'c', intKey(14), 7}, {'c', intKey(26), 2}, {'c', intKey(3), 1}, {'p', "\303\274ber", 100}},
     118, {{7, 2, 0, 0, 0, 0, 0, 7, 1, 0, 0, 1, 100, 0, 0}, {0, 0, 2, 0, 0, 0, 7, 0, 0, 0, 101, 0, 7, 0, 0}, {0, 1, 0, 0, 2, 1, 0, 0, 0, 7, 107, 0, 0, 0, 0}, {0, 0, 7, 0, 0, 0, 7, 0, 0, 0, 0, 100, 1, 0, 1}, {1, 0, 0, 0, 7, 0, 0, 0, 0, 0, 7, 0, 2, 101, 0}},
     {{"fox", 1}, {intKey(-4), 7}, {intKey(14), 7}, {intKey(26), 2}, {intKey(3), 1}, {"\303\274ber", 100}, {"never", 0}, {intKey(99), 0}}},
    {20, 1, 0x3d17034e84aa8470ULL, {{'p', "ant", 2}, {'p', "\303\274ber", 7}, {'c', intKey(23), 0}, {'p', "emu", 3}, {'c', intKey(28), 2}, {'p', "ant", 0}, {'p', intKey(22), 1}, {'p', intKey(27), 1}, {'p', "a b", 1}, {'c', intKey(26), 1}, {'c', intKey(26), 1}, {'p', "\303\274ber", 1}, {'p', "owl", 3}, {'c', intKey(5), 1}, {'p', "ape", 100}},
     124, {{0, 100, 1, 3, 3, 0, 0, 1, 0, 0, 3, 8, 1, 2, 0, 0, 0, 2, 0, 0}},
     {{"ant", 2}, {"\303\274ber", 8}, {intKey(23), 0}, {"emu", 3}, {intKey(28), 3}, {intKey(22), 1}, {intKey(27), 1}, {"a b", 3}, {intKey(26), 2}, {"owl", 3}, {intKey(5), 1}, {"ape", 100}, {"never", 8}, {intKey(99), 1}}},
    {10, 4, 0x924a93a34827be8bULL, {{'p', "cat", 7}, {'p', intKey(17), 3}, {'c', "bee", 1}, {'p', intKey(-3), 7}, {'p', intKey(8), 2}, {'c', "dog", 3}, {'c', "owl", 7}, {'c', intKey(26), 1}, {'p', intKey(14), 0}, {'c', "ape", 100}, {'c', "dog", 2}, {'c', "a b", 1}, {'p', "yak", 0}, {'c', "yak", 0}, {'p', "bee", 1}, {'c', "ant", 3}, {'c', "fox", 1}, {'p', intKey(12), 1}, {'c', intKey(15), 7}, {'c', intKey(14), 1}, {'c', intKey(27), 7}, {'c', intKey(12), 2}, {'c', "bee", 2}, {'c', "emu", 2}, {'c', "bee", 3}, {'p', intKey(1), 1}, {'p', "", 0}, {'p', "", 2}, {'c', intKey(18), 1}},
     168, {{0, 9, 8, 0, 0, 6, 9, 7, 102, 2}, {4, 4, 100, 0, 15, 0, 8, 3, 8, 5}, {8, 9, 1, 0, 2, 5, 100, 7, 8, 3}, {10, 7, 8, 0, 100, 10, 1, 7, 7, 2}},
     {{"cat", 7}, {intKey(17), 3}, {"bee", 7}, {intKey(-3), 7}, {intKey(8), 4}, {"dog", 5}, {"owl", 7}, {intKey(26), 3}, {intKey(14), 2}, {"ape", 100}, {"a b", 1}, {"yak", 7}, {"ant", 3}, {"fox", 2}, {intKey(12), 4}, {intKey(15), 8}, {intKey(27), 7}, {"emu", 2}, {intKey(1), 1}, {"", 4}, {intKey(18), 6}, {"never", 5}, {intKey(99), 0}}},
    {10, 3, 0xdaad1be512db297bULL, {{'p', "yak", 3}, {'c', intKey(16), 3}, {'c', intKey(8), 1}, {'p', intKey(-1), 0}, {'c', intKey(27), 1}, {'c', intKey(6), 1}, {'c', "yak", 1}},
     10, {{0, 0, 0, 3, 0, 1, 0, 0, 4, 0}, {1, 4, 0, 0, 1, 1, 0, 0, 3, 0}, {0, 0, 0, 4, 1, 0, 3, 1, 0, 0}},
     {{"yak", 4}, {intKey(16), 3}, {intKey(8), 1}, {intKey(-1), 0}, {intKey(27), 1}, {intKey(6), 1}, {"never", 0}, {intKey(99), 0}}},
    {3, 1, 0xb125ffcf9dac7155ULL, {{'p', intKey(-2), 2}, {'c', "a b", 100}, {'p', intKey(10), 7}, {'p', "emu", 0}, {'c', "cat", 1}, {'c', "yak", 1}, {'c', "ant", 7}, {'p', intKey(8), 1}, {'p', intKey(21), 3}, {'c', "a b", 1}, {'c', "a b", 1}, {'p', intKey(17), 3}},
     127, {{2, 113, 12}},
     {{intKey(-2), 2}, {"a b", 113}, {intKey(10), 12}, {"emu", 12}, {"cat", 12}, {"yak", 113}, {"ant", 113}, {intKey(8), 12}, {intKey(21), 113}, {intKey(17), 12}, {"never", 2}, {intKey(99), 2}}},
};
const std::vector<MergeCase> PINNED_MERGES = {
    {4, 2, 0x1dbd27326d464d3dULL, {{'c', "bee", 2}, {'c', "ant", 1}, {'p', "a b", 2}, {'p', "ape", 7}, {'p', "ant", 3}, {'c', "", 1}, {'c', "ant", 2}, {'c', "bee", 100}, {'p', intKey(14), 2}, {'p', "fox", 0}, {'c', "\303\274ber", 1}, {'p', "cat", 2}},
     {{'c', intKey(19), 7}, {'c', "a b", 7}, {'p', intKey(30), 1}, {'c', "\303\274ber", 7}, {'p', intKey(23), 1}, {'c', intKey(7), 0}, {'p', intKey(-4), 3}, {'p', intKey(29), 1}},
     150, {{10, 112, 11, 14}, {108, 14, 11, 2}}},
    {10, 4, 0xdd68a74637108149ULL, {{'c', "fox", 7}, {'p', "fox", 7}, {'c', "dog", 0}, {'p', "emu", 0}, {'p', "ant", 0}, {'p', intKey(10), 100}},
     {{'c', intKey(5), 7}, {'p', intKey(11), 1}, {'c', intKey(29), 1}, {'p', intKey(4), 1}, {'c', "\303\274ber", 3}, {'c', intKey(28), 7}},
     134, {{3, 0, 14, 0, 7, 100, 0, 0, 1, 7}, {17, 0, 1, 7, 1, 100, 0, 1, 0, 7}, {0, 0, 0, 0, 100, 17, 7, 7, 2, 0}, {7, 14, 7, 100, 0, 0, 2, 1, 3, 0}}},
    {11, 2, 0x0a1c967c3ea07f2dULL, {{'p', "\303\274ber", 100}, {'p', intKey(16), 1}, {'p', intKey(-5), 2}, {'p', "ant", 0}},
     {},
     103, {{0, 0, 0, 2, 0, 0, 0, 0, 0, 100, 1}, {0, 0, 0, 0, 0, 1, 0, 100, 2, 0, 0}}},
    {12, 4, 0xbd2b2779d8dd0d29ULL, {{'c', intKey(19), 1}, {'p', "emu", 1}, {'c', "a b", 7}, {'p', intKey(-2), 7}, {'c', "emu", 3}},
     {{'c', "cat", 2}, {'p', "fox", 3}},
     24, {{7, 0, 0, 0, 2, 0, 0, 0, 0, 0, 4, 7}, {4, 0, 0, 0, 2, 1, 0, 10, 0, 7, 0, 0}, {0, 1, 0, 7, 4, 0, 0, 0, 7, 2, 3, 0}, {3, 4, 7, 0, 0, 0, 0, 0, 2, 0, 0, 7}}},
    {8, 1, 0x58fd3c67c5b3bbd4ULL, {{'c', intKey(-1), 7}, {'p', "\303\274ber", 100}, {'c', intKey(21), 1}, {'p', intKey(-2), 7}, {'c', "a b", 2}, {'p', "", 0}, {'p', intKey(14), 7}, {'c', "fox", 2}, {'c', "a b", 1}, {'p', "fox", 0}},
     {{'c', "ant", 0}, {'c', "ape", 100}},
     227, {{14, 0, 200, 9, 0, 0, 0, 4}}},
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

void apply(CountMinSketch& sketch, const std::vector<Op>& ops) {
    for (const Op& op : ops) {
        if (op.mode == 'p') {
            sketch.add(op.item, op.count);
        } else {
            sketch.addConservative(op.item, op.count);
        }
    }
}

/** SplitMix64 as a random source: deterministic streams for the property tests. */
struct Rng {
    uint64_t state;
    uint64_t next() {
        state += GOLDEN_GAMMA;
        return mix64(state);
    }
    size_t below(size_t n) { return static_cast<size_t>(next() % n); }
    double unit() { return static_cast<double>(next() >> 11) / 9007199254740992.0; }  // [0, 1)
};

std::vector<std::string> uniformStream(Rng& rng, size_t updates, size_t items) {
    std::vector<std::string> out;
    for (size_t i = 0; i < updates; i++) out.push_back("u" + std::to_string(rng.below(items)));
    return out;
}

/** Item i with probability proportional to 1 / (i + 1)^1.1: a few heavy items, a long tail. */
std::vector<std::string> zipfStream(Rng& rng, size_t updates, size_t items) {
    std::vector<double> cumulative;
    double sum = 0;
    for (size_t i = 0; i < items; i++) {
        sum += 1.0 / std::pow(static_cast<double>(i + 1), 1.1);
        cumulative.push_back(sum);
    }
    std::vector<std::string> out;
    for (size_t k = 0; k < updates; k++) {
        double u = rng.unit() * sum;
        size_t i = 0;
        while (i + 1 < items && cumulative[i] <= u) i++;
        out.push_back("z" + std::to_string(i));
    }
    return out;
}

std::map<std::string, uint64_t> counts(const std::vector<std::string>& stream) {
    std::map<std::string, uint64_t> truth;
    for (const std::string& item : stream) truth[item]++;
    return truth;
}

void testPinnedHashes() {
    for (const HashCase& c : PINNED_HASHES) {
        check(fnv1a64(c.data, c.seed) == c.fnv, "pinned fnv1a64");
        check(hash64(c.data, c.seed) == c.hash, "pinned hash64");
    }
    for (const RowSeedCase& c : PINNED_ROW_SEEDS) check(rowSeeds(c.seed, c.seeds.size()) == c.seeds, "pinned row seeds");
}

void testPinnedSizes() {
    for (const SizeCase& c : PINNED_SIZES) {
        if (c.width == 0) {
            expectThrows<std::invalid_argument>([&] { sketchSize(c.epsilon, c.delta); }, "pinned size: too many counters");
            continue;
        }
        SketchSize size = sketchSize(c.epsilon, c.delta);
        check(size.width == c.width && size.depth == c.depth, "pinned sketchSize");
        if (c.width * c.depth <= 100000) {
            CountMinSketch s = CountMinSketch::fromError(c.epsilon, c.delta);
            check(s.width() == c.width && s.depth() == c.depth, "pinned fromError");
        }
    }
}

void testPinnedSketches() {
    for (const SketchCase& c : PINNED_SKETCHES) {
        CountMinSketch sketch(c.width, c.depth, c.seed);
        apply(sketch, c.ops);
        check(sketch.total() == c.total, "pinned total");
        check(sketch.table() == c.table, "pinned table");
        for (const auto& q : c.queries) check(sketch.estimate(q.first) == q.second, "pinned estimate");
    }
    for (const MergeCase& c : PINNED_MERGES) {
        CountMinSketch a(c.width, c.depth, c.seed), b(c.width, c.depth, c.seed);
        apply(a, c.a);
        apply(b, c.b);
        a.merge(b);
        check(a.total() == c.total, "pinned merge total");
        check(a.table() == c.table, "pinned merge table");
    }
}

void testPublishedValues() {
    // The FNV-1a 64-bit test vectors: seed 0 leaves the offset basis as it is.
    check(fnv1a64("") == 0xcbf29ce484222325ULL, "fnv1a64 of the empty string");
    check(fnv1a64("a") == 0xaf63dc4c8601ec8cULL, "fnv1a64 of a");
    check(fnv1a64("foobar") == 0x85944171f73967e8ULL, "fnv1a64 of foobar");
    for (uint64_t seed : std::vector<uint64_t>{0, 1, 0xdeadbeef, UINT64_MAX}) {
        check(fnv1a64("", seed) == (FNV_OFFSET ^ seed), "the seed is xored into the offset basis");
        check(hash64("cat", seed) == mix64(fnv1a64("cat", seed)), "hash64 is mix64 of fnv1a64");
    }
    // SplitMix64 started at 0 (Vigna's reference code).
    const std::vector<uint64_t> splitmix = {0xe220a8397b1dcdafULL, 0x6e789e6aa1b965f4ULL, 0x06c45d188009454fULL};
    check(rowSeeds(0, 3) == splitmix, "row seeds are the SplitMix64 sequence");
    check(rowSeeds(0, 0).empty(), "no rows, no seeds");
    check(mix64(0) == 0, "mix64(0) = 0");
}

void testIntKey() {
    check(intKey(42) == std::string("\x2a\0\0\0\0\0\0\0", 8), "intKey(42)");
    check(intKey(0) == std::string(8, '\0'), "intKey(0)");
    check(intKey(-1) == std::string(8, '\xff'), "intKey(-1)");
    check(intKey(256) == std::string("\0\1\0\0\0\0\0\0", 8), "intKey(256)");
    check(intKey(INT64_MAX) == std::string("\xff\xff\xff\xff\xff\xff\xff\x7f", 8), "intKey(INT64_MAX)");
    check(intKey(INT64_MIN) == std::string("\0\0\0\0\0\0\0\x80", 8), "intKey(INT64_MIN)");
    CountMinSketch sketch(64, 4);
    check(sketch.columns(intKey(1)) != sketch.columns("1"), "the integer 1 and the text 1 are different items");
}

void testEmptyAndSmall() {
    CountMinSketch empty(10, 4);
    check(empty.total() == 0, "empty total");
    check(empty.table() == Table(4, std::vector<uint64_t>(10, 0)), "empty table");
    for (const std::string& item : std::vector<std::string>{"cat", "", std::string(1, '\0'), intKey(-7)}) {
        check(empty.estimate(item) == 0, "empty sketch estimates 0");
        std::vector<size_t> cols = empty.columns(item);
        check(cols.size() == 4, "one column per row");
        for (size_t c : cols) check(c < 10, "columns are in range");
    }
    for (int mode = 0; mode < 2; mode++) {
        CountMinSketch one(5, 3);
        if (mode == 0) {
            one.add("cat", 4);
            one.add("cat");
        } else {
            one.addConservative("cat", 4);
            one.addConservative("cat");
        }
        check(one.estimate("cat") == 5 && one.total() == 5, "one item is exact");
    }
    CountMinSketch narrow(1, 3);
    narrow.add("a", 2);
    narrow.add("b", 5);
    narrow.add(intKey(7), 1);
    for (const std::string& item : std::vector<std::string>{"a", "b", intKey(7), "never"}) {
        check(narrow.estimate(item) == 8, "width 1: every estimate is the total");
    }
    CountMinSketch thrice(16, 3), once(16, 3);
    for (int i = 0; i < 3; i++) thrice.add("cat");
    once.add("cat", 3);
    check(thrice.table() == once.table() && thrice.total() == once.total(), "duplicates accumulate");
    CountMinSketch zero(8, 3);
    zero.add("cat", 2);
    Table before = zero.table();
    zero.add("dog", 0);
    zero.addConservative("cat", 0);
    zero.addConservative("owl", 0);
    check(zero.table() == before && zero.total() == 2, "count 0 changes nothing");
    check(zero.counter(0, zero.columns("cat")[0]) == 2, "counter reads one cell");
    expectThrows<std::out_of_range>([&] { zero.counter(3, 0); }, "counter: row out of range");
    expectThrows<std::out_of_range>([&] { zero.counter(0, 8); }, "counter: column out of range");
    check(zero.rowSeeds() == rowSeeds(0, 3), "the sketch keeps its row seeds");
}

void testWorkedExample() {
    CountMinSketch plain(8, 3), cons(8, 3);
    const std::vector<std::pair<std::string, uint64_t>> stream = {{"cat", 3}, {"ant", 2}, {"emu", 1}, {"yak", 1}};
    for (const auto& entry : stream) {
        plain.add(entry.first, entry.second);
        cons.addConservative(entry.first, entry.second);
    }
    check(plain.columns("ape") == std::vector<size_t>{7, 7, 7}, "ape's columns");
    check(plain.estimate("ape") == 3 && cons.estimate("ape") == 2, "ape, never added, is overestimated");
    check(plain.estimate("ant") == 3 && cons.estimate("ant") == 2, "conservative update removes ant's overestimate");
    check(std::fabs(plain.epsilon() * static_cast<double>(plain.total()) - 2.378) < 0.001, "epsilon * N = e / 8 * 7");
    check(std::fabs(plain.delta() - 0.0498) < 0.0001, "delta = e^-3");
}

void testNeverUnderestimates() {
    const std::vector<std::pair<size_t, size_t>> shapes = {{4, 2}, {16, 3}, {50, 4}, {7, 1}};
    for (uint64_t trial = 0; trial < 6; trial++) {
        Rng rng{500 + trial};
        std::pair<size_t, size_t> shape = shapes[trial % shapes.size()];
        for (int kind = 0; kind < 2; kind++) {
            std::vector<std::string> stream = kind == 0 ? uniformStream(rng, 1500, 300) : zipfStream(rng, 1500, 300);
            std::map<std::string, uint64_t> truth = counts(stream);
            CountMinSketch plain(shape.first, shape.second, trial), cons(shape.first, shape.second, trial);
            for (const std::string& item : stream) {
                plain.add(item);
                cons.addConservative(item);
            }
            check(plain.total() == stream.size() && cons.total() == stream.size(), "the total is the stream length");
            for (const auto& entry : truth) {
                check(plain.estimate(entry.first) >= entry.second, "plain never underestimates");
                check(cons.estimate(entry.first) >= entry.second, "conservative never underestimates");
            }
            for (int i = 0; i < 100; i++) {
                std::string absent = "absent" + std::to_string(i);
                check(cons.estimate(absent) <= plain.estimate(absent), "absent items: conservative <= plain");
            }
        }
    }
}

void testConservativeNeverAbovePlain() {
    for (uint64_t trial = 0; trial < 4; trial++) {
        Rng rng{900 + trial};
        std::vector<std::string> stream = trial % 2 ? zipfStream(rng, 1200, 200) : uniformStream(rng, 1200, 200);
        CountMinSketch plain(12, 3, trial), cons(12, 3, trial);
        for (const std::string& item : stream) {
            plain.add(item);
            cons.addConservative(item);
            bool below = true;
            for (size_t r = 0; r < 3; r++) {
                for (size_t c = 0; c < 12; c++) below = below && cons.counter(r, c) <= plain.counter(r, c);
            }
            check(below, "every conservative counter <= the plain one, after every update");
        }
        size_t better = 0;
        for (const auto& entry : counts(stream)) {
            check(cons.estimate(entry.first) <= plain.estimate(entry.first), "conservative estimate <= plain");
            if (cons.estimate(entry.first) < plain.estimate(entry.first)) better++;
        }
        check(better > 0, "conservative update is strictly better somewhere");
    }
}

void testMerge() {
    for (uint64_t trial = 0; trial < 5; trial++) {
        Rng rng{300 + trial};
        std::vector<std::string> first = zipfStream(rng, 700, 120), second = uniformStream(rng, 500, 120);
        CountMinSketch a(24, 4, trial), b(24, 4, trial), whole(24, 4, trial), firstAgain(24, 4, trial);
        for (const std::string& item : first) {
            a.add(item);
            whole.add(item);
            firstAgain.add(item);
        }
        for (const std::string& item : second) {
            b.add(item);
            whole.add(item);
        }
        a.merge(b);
        check(a.table() == whole.table() && a.total() == whole.total(), "merge equals the concatenated stream");
        b.merge(firstAgain);
        check(b.table() == whole.table(), "merge in the other order");
    }
    CountMinSketch sketch(8, 3);
    sketch.add("cat");
    sketch.add("dog");
    sketch.add("cat");
    Table before = sketch.table();
    sketch.merge(CountMinSketch(8, 3));
    check(sketch.table() == before, "merging an empty sketch changes nothing");
    sketch.merge(sketch);
    Table doubled = before;
    for (auto& row : doubled) {
        for (uint64_t& c : row) c *= 2;
    }
    check(sketch.table() == doubled && sketch.total() == 6, "merging itself doubles every counter");
    for (const CountMinSketch& other : std::vector<CountMinSketch>{CountMinSketch(9, 3), CountMinSketch(8, 2), CountMinSketch(8, 3, 1)}) {
        expectThrows<std::invalid_argument>([&] { sketch.merge(other); }, "merge with other parameters");
    }
    check(sketch.table() == doubled && sketch.total() == 6, "a refused merge changes nothing");
}

void testInvalidArguments() {
    expectThrows<std::invalid_argument>([] { CountMinSketch(0, 3); }, "width 0");
    expectThrows<std::invalid_argument>([] { CountMinSketch(3, 0); }, "depth 0");
    expectThrows<std::invalid_argument>([] { CountMinSketch(size_t{1} << 20, size_t{1} << 11); }, "more than 2^30 counters");
    expectThrows<std::invalid_argument>([] { CountMinSketch(std::numeric_limits<size_t>::max(), 2); }, "width * depth would overflow size_t");
    const double nan = std::numeric_limits<double>::quiet_NaN();
    const std::vector<std::pair<double, double>> bad = {{0, 0.1}, {1, 0.1}, {-0.5, 0.1}, {1.5, 0.1}, {nan, 0.1}, {0.1, 0}, {0.1, 1}, {0.1, -1}, {0.1, nan}, {1e-9, 0.5}, {5e-324, 0.5}, {0.5, 5e-324}, {1e-6, 1e-300}};
    for (const auto& p : bad) {
        expectThrows<std::invalid_argument>([&] { sketchSize(p.first, p.second); }, "invalid epsilon or delta");
        expectThrows<std::invalid_argument>([&] { CountMinSketch::fromError(p.first, p.second); }, "fromError rejects it too");
    }
    CountMinSketch s = CountMinSketch::fromError(0.01, 0.01, 3);
    check(s.width() == 272 && s.depth() == 5 && s.seed() == 3, "fromError(0.01, 0.01)");
    check(s.epsilon() <= 0.01 && s.delta() <= 0.01, "at least as good as asked");
    check(CountMinSketch(4, 2, UINT64_MAX).seed() == UINT64_MAX, "the largest seed");
}

void testOverflow() {
    for (int mode = 0; mode < 2; mode++) {
        CountMinSketch sketch(8, 3);
        if (mode == 0) {
            sketch.add("x", UINT64_MAX);
        } else {
            sketch.addConservative("x", UINT64_MAX);
        }
        check(sketch.estimate("x") == UINT64_MAX && sketch.total() == UINT64_MAX, "a total of 2^64 - 1 fits");
        Table before = sketch.table();
        expectThrows<std::overflow_error>([&] { sketch.add("y", 1); }, "add past 2^64 - 1");
        expectThrows<std::overflow_error>([&] { sketch.addConservative("y", 1); }, "addConservative past 2^64 - 1");
        expectThrows<std::overflow_error>([&] { sketch.add("x", 1); }, "add to the full counter");
        check(sketch.table() == before && sketch.total() == UINT64_MAX, "a refused add changes nothing");
        sketch.add("y", 0);  // count 0 still fits
        check(sketch.table() == before, "count 0 on a full sketch");
    }
    CountMinSketch a(4, 2), b(4, 2);
    a.add("cat", UINT64_MAX - 5);
    b.add("dog", 6);
    Table before = a.table();
    expectThrows<std::overflow_error>([&] { a.merge(b); }, "merge past 2^64 - 1");
    check(a.table() == before && a.total() == UINT64_MAX - 5, "a refused merge changes nothing");
    expectThrows<std::overflow_error>([&] { a.merge(a); }, "self-merge past 2^64 - 1");
    CountMinSketch c(4, 2);
    c.add("dog", 5);
    a.merge(c);
    check(a.total() == UINT64_MAX, "merge up to exactly 2^64 - 1");
}

}  // namespace

int main() {
    testPinnedHashes();
    testPinnedSizes();
    testPinnedSketches();
    testPublishedValues();
    testIntKey();
    testEmptyAndSmall();
    testWorkedExample();
    testNeverUnderestimates();
    testConservativeNeverAbovePlain();
    testMerge();
    testInvalidArguments();
    testOverflow();
    std::cout << "All Count-Min Sketch tests passed (" << checks << " checks; " << PINNED_HASHES.size() << " hashes, "
              << PINNED_ROW_SEEDS.size() << " row seed lists, " << PINNED_SIZES.size() << " sizes, " << PINNED_SKETCHES.size()
              << " sketches and " << PINNED_MERGES.size() << " merges pinned from Python)\n";
    return 0;
}
