/**
 * Tests for the Hamming code (C++): the bit convention, encode against a reference built group
 * by group, every single and double error on every codeword of Hamming(7, 4) and of the
 * extended (8, 4) code, every single-bit error for each r from 2 to 12, the minimum distance by
 * brute force, the rate, the edge cases and the cases pinned from the Python implementation.
 */

#include <algorithm>
#include <cassert>
#include <climits>
#include <cmath>
#include <cstdint>
#include <iostream>
#include <random>
#include <string>
#include <vector>

#include "hamming_code.cpp"

namespace {

std::vector<int> bitsOf(const std::string& s) {
    std::vector<int> out;
    for (char c : s) out.push_back(c - '0');
    return out;
}

std::string textOf(const std::vector<int>& bits) {
    std::string out;
    for (int b : bits) out += static_cast<char>('0' + b);
    return out;
}

int firstPosition(const HammingCode& code) { return code.extended() ? 0 : 1; }

std::vector<int> flipped(const HammingCode& code, std::vector<int> word, const std::vector<int>& positions) {
    for (int p : positions) word[p - firstPosition(code)] ^= 1;
    return word;
}

/** All 2^k data words, data[i] = bit i of the counter. */
std::vector<std::vector<int>> allData(int k) {
    std::vector<std::vector<int>> out;
    for (uint32_t m = 0; m < (1u << k); m++) {
        std::vector<int> d(k);
        for (int i = 0; i < k; i++) d[i] = (m >> i) & 1;
        out.push_back(d);
    }
    return out;
}

/** Encode from the definition, one parity group at a time; no syndrome trick. */
std::vector<int> referenceEncode(int r, const std::vector<int>& data, bool extended) {
    const int n = (1 << r) - 1;
    std::vector<int> at(n + 1, 0);
    std::vector<int> dataPositions;
    for (int p = 1; p <= n; p++) {
        if ((p & (p - 1)) != 0) dataPositions.push_back(p);
    }
    for (size_t i = 0; i < data.size(); i++) at[dataPositions[i]] = data[i];
    for (int j = 0; j < r; j++) {
        int ones = 0;
        for (int q : dataPositions) {
            if ((q >> j) & 1) ones += at[q];
        }
        at[1 << j] = ones % 2;
    }
    std::vector<int> plain(at.begin() + 1, at.end());
    if (!extended) return plain;
    int ones = 0;
    for (int b : plain) ones += b;
    std::vector<int> word = {ones % 2};
    word.insert(word.end(), plain.begin(), plain.end());
    return word;
}

/** Bit j is 1 when group j (the positions 1..n with bit j set) holds an odd number of 1s. */
int groupChecks(const HammingCode& code, const std::vector<int>& word) {
    int out = 0;
    for (int j = 0; j < code.r(); j++) {
        int ones = 0;
        for (int p = 1; p <= code.n(); p++) {
            if ((p >> j) & 1) ones += word[p - firstPosition(code)];
        }
        out |= (ones % 2) << j;
    }
    return out;
}

int weight(const std::vector<int>& w) {
    int ones = 0;
    for (int b : w) ones += b;
    return ones;
}

int distance(const std::vector<int>& a, const std::vector<int>& b) {
    int d = 0;
    for (size_t i = 0; i < a.size(); i++) d += a[i] != b[i];
    return d;
}

template <typename F>
bool throwsInvalid(F f, const std::string& part) {
    try {
        f();
    } catch (const std::invalid_argument& e) {
        return std::string(e.what()).find(part) != std::string::npos;
    }
    return false;
}

struct PinnedCase {
    int r;
    bool extended;
    std::string data;
    std::vector<int> flips;
    std::string codeword;
    Status status;
    int position;
    std::string decoded;
    int syndrome;
    int overall;
};

// PINNED (generated from Python: hamming_code.py)
const std::vector<PinnedCase> kPinned = {
    {3, false, "1011", {}, "0110011", Status::NoError, -1, "1011", 0, 0},
    {3, false, "1011", {5}, "0110011", Status::Corrected, 5, "1011", 5, 0},
    {3, false, "1011", {1}, "0110011", Status::Corrected, 1, "1011", 1, 0},
    {3, false, "1011", {7}, "0110011", Status::Corrected, 7, "1011", 7, 0},
    {3, false, "1011", {2, 6}, "0110011", Status::Corrected, 4, "1001", 4, 0},
    {3, false, "1011", {1, 2}, "0110011", Status::Corrected, 3, "0011", 3, 0},
    {3, false, "1011", {3, 5, 6}, "0110011", Status::NoError, -1, "0101", 0, 0},
    {3, false, "0000", {4}, "0000000", Status::Corrected, 4, "0000", 4, 0},
    {3, false, "1111", {3}, "1111111", Status::Corrected, 3, "1111", 3, 0},
    {3, true, "1011", {}, "00110011", Status::NoError, -1, "1011", 0, 0},
    {3, true, "1011", {0}, "00110011", Status::Corrected, 0, "1011", 0, 1},
    {3, true, "1011", {5}, "00110011", Status::Corrected, 5, "1011", 5, 1},
    {3, true, "1011", {2, 6}, "00110011", Status::DoubleError, -1, "", 4, 0},
    {3, true, "1011", {0, 7}, "00110011", Status::DoubleError, -1, "", 7, 0},
    {3, true, "1011", {1, 2, 3}, "00110011", Status::Corrected, 0, "0011", 0, 1},
    {3, true, "1011", {0, 1, 2, 3}, "00110011", Status::NoError, -1, "0011", 0, 0},
    {3, true, "0000", {6}, "00000000", Status::Corrected, 6, "0000", 6, 1},
    {2, false, "0", {}, "000", Status::NoError, -1, "0", 0, 0},
    {2, false, "1", {2}, "111", Status::Corrected, 2, "1", 2, 0},
    {2, false, "1", {1, 3}, "111", Status::Corrected, 2, "0", 2, 0},
    {2, true, "1", {0}, "1111", Status::Corrected, 0, "1", 0, 1},
    {2, true, "1", {1, 3}, "1111", Status::DoubleError, -1, "", 2, 0},
    {4, false, "10110011100", {11}, "001001110011100", Status::Corrected, 11, "10110011100", 11, 0},
    {4, false, "11111111111", {8, 9}, "111111111111111", Status::Corrected, 1, "11110111111", 1, 0},
    {4, true, "10110011100", {15}, "1001001110011100", Status::Corrected, 15, "10110011100", 15, 1},
    {4, true, "10110011100", {3, 12}, "1001001110011100", Status::DoubleError, -1, "", 15, 0},
    {5, false, "11111111111111111111111111", {31}, "1111111111111111111111111111111", Status::Corrected, 31, "11111111111111111111111111", 31, 0},
    {5, true, "00000000000000000000000000", {16, 17}, "00000000000000000000000000000000", Status::DoubleError, -1, "", 1, 0},
    {5, true, "00111001010111000111100100", {1}, "01100011110010100111000111100100", Status::Corrected, 1, "00111001010111000111100100", 1, 1},
    {3, true, "1111", {3, 5}, "11111111", Status::DoubleError, -1, "", 6, 0},
    {3, false, "1110", {}, "0010110", Status::NoError, -1, "1110", 0, 0},
    {3, true, "0001", {}, "01101001", Status::NoError, -1, "0001", 0, 0},
    {2, true, "0", {3}, "0000", Status::Corrected, 3, "0", 3, 1},
    {4, false, "00000011110", {6}, "000100000011110", Status::Corrected, 6, "00000011110", 6, 0},
    {2, false, "1", {1, 2, 3}, "111", Status::NoError, -1, "0", 0, 0},
    {2, false, "1", {1}, "111", Status::Corrected, 1, "1", 1, 0},
    {2, true, "0", {2}, "0000", Status::Corrected, 2, "0", 2, 1},
    {5, false, "11000010000111100110110010", {3}, "1010100100100001111100110110010", Status::Corrected, 3, "11000010000111100110110010", 3, 0},
    {4, false, "00000111110", {3}, "010100010111110", Status::Corrected, 3, "00000111110", 3, 0},
    {3, true, "0101", {2, 7}, "10100101", Status::DoubleError, -1, "", 5, 0},
    {4, false, "00100110111", {3}, "110001010110111", Status::Corrected, 3, "00100110111", 3, 0},
    {4, false, "00100101010", {8, 11}, "010101010101010", Status::Corrected, 3, "10100111010", 3, 0},
    {2, true, "0", {1}, "0000", Status::Corrected, 1, "0", 1, 1},
    {4, false, "00101110111", {5, 14}, "010001001110111", Status::Corrected, 11, "01101100101", 11, 0},
};

void testConvention() {
    const HammingCode code(3);
    assert(code.r() == 3 && code.n() == 7 && code.k() == 4 && code.length() == 7);
    assert((code.parityPositions() == std::vector<int>{1, 2, 4}));
    assert((code.dataPositions() == std::vector<int>{3, 5, 6, 7}));
    assert(code.name() == "Hamming(7, 4)");
    assert(HammingCode(3, true).name() == "extended Hamming(8, 4)");
    assert(HammingCode().name() == "Hamming(7, 4)");
    assert((code.encode({1, 0, 1, 1}) == std::vector<int>{0, 1, 1, 0, 0, 1, 1}));
    assert((HammingCode(3, true).encode({1, 0, 1, 1}) == std::vector<int>{0, 0, 1, 1, 0, 0, 1, 1}));
    for (int r = kMinR; r <= kMaxR; r++) {
        for (bool ext : {false, true}) {
            const HammingCode c(r, ext);
            const int n = (1 << r) - 1;
            assert(c.n() == n && c.k() == n - r && c.length() == (ext ? n + 1 : n));
            assert(static_cast<int>(c.dataPositions().size()) == c.k());
            for (int j = 0; j < r; j++) assert(c.parityPositions()[j] == (1 << j));
        }
    }
}

void testEncodeAgainstReference() {
    for (int r = 2; r <= 4; r++) {
        for (bool ext : {false, true}) {
            const HammingCode code(r, ext);
            for (const auto& d : allData(code.k())) assert(code.encode(d) == referenceEncode(r, d, ext));
        }
    }
    std::mt19937 rng(2);
    for (int r = 5; r <= kMaxR; r++) {
        for (bool ext : {false, true}) {
            const HammingCode code(r, ext);
            for (int t = 0; t < 3; t++) {
                std::vector<int> d(code.k());
                for (int& b : d) b = static_cast<int>(rng() & 1);
                const std::vector<int> word = code.encode(d);
                assert(word == referenceEncode(r, d, ext));
                assert(groupChecks(code, word) == 0 && code.syndrome(word) == 0);
                if (ext) assert(weight(word) % 2 == 0);
            }
        }
    }
}

void testFailingGroupsAddUpToTheSyndrome() {
    std::mt19937 rng(4);
    for (int r = kMinR; r <= 7; r++) {
        for (bool ext : {false, true}) {
            const HammingCode code(r, ext);
            for (int t = 0; t < 40; t++) {
                std::vector<int> word(code.length());
                for (int& b : word) b = static_cast<int>(rng() & 1);
                const int failing = groupChecks(code, word);
                assert(code.syndrome(word) == failing);
                int sum = 0;
                for (int p : code.parityPositions()) {
                    if (failing & p) sum += p;
                }
                assert(code.decode(word).syndrome == sum);
            }
        }
    }
}

void testHamming74Exhaustive() {
    const HammingCode code(3);
    int undetectedTriples = 0;
    for (const auto& d : allData(4)) {
        const std::vector<int> sent = code.encode(d);
        DecodeResult res = code.decode(sent);
        assert(res.status == Status::NoError && res.position == -1 && *res.data == d && res.syndrome == 0 && res.overall == 0);
        for (int p = 1; p <= 7; p++) {
            res = code.decode(flipped(code, sent, {p}));
            assert(res.status == Status::Corrected && res.position == p && *res.data == d && res.syndrome == p && res.overall == 0);
        }
        // Two flips: the syndrome p ^ q names a third position, and the data comes out wrong.
        for (int p = 1; p <= 7; p++) {
            for (int q = p + 1; q <= 7; q++) {
                res = code.decode(flipped(code, sent, {p, q}));
                assert(res.status == Status::Corrected && res.position == (p ^ q) && *res.data != d);
                const std::vector<int> landed = code.encode(*res.data);
                assert(landed == flipped(code, sent, {p, q, p ^ q}) && distance(landed, sent) == 3);
            }
        }
        for (int a = 1; a <= 7; a++) {
            for (int b = a + 1; b <= 7; b++) {
                for (int c = b + 1; c <= 7; c++) {
                    res = code.decode(flipped(code, sent, {a, b, c}));
                    assert(*res.data != d);
                    undetectedTriples += res.status == Status::NoError;
                }
            }
        }
    }
    assert(undetectedTriples == 16 * 7);
}

void testExtended84Exhaustive() {
    const HammingCode code(3, true);
    for (const auto& d : allData(4)) {
        const std::vector<int> sent = code.encode(d);
        assert(weight(sent) % 2 == 0);
        DecodeResult res = code.decode(sent);
        assert(res.status == Status::NoError && res.position == -1 && *res.data == d);
        for (int p = 0; p <= 7; p++) {
            res = code.decode(flipped(code, sent, {p}));
            assert(res.status == Status::Corrected && res.position == p && *res.data == d && res.syndrome == p && res.overall == 1);
        }
        for (int p = 0; p <= 7; p++) {
            for (int q = p + 1; q <= 7; q++) {
                res = code.decode(flipped(code, sent, {p, q}));
                assert(res.status == Status::DoubleError && res.position == -1 && !res.data.has_value());
                assert(res.syndrome == (p ^ q) && res.overall == 0);
                for (int c = q + 1; c <= 7; c++) {
                    res = code.decode(flipped(code, sent, {p, q, c}));
                    assert(res.status == Status::Corrected && res.position == (p ^ q ^ c) && *res.data != d);
                }
            }
        }
    }
    int unseen = 0;
    int detected = 0;
    const std::vector<int> sent = code.encode({1, 0, 1, 1});
    for (int m = 0; m < 256; m++) {
        if (__builtin_popcount(m) != 4) continue;
        std::vector<int> flips;
        for (int p = 0; p < 8; p++) {
            if ((m >> p) & 1) flips.push_back(p);
        }
        const Status s = code.decode(flipped(code, sent, flips)).status;
        unseen += s == Status::NoError;
        detected += s == Status::DoubleError;
    }
    assert(unseen == 14 && detected == 56);
}

void testEveryCodewordForSmallR() {
    for (int r = 2; r <= 4; r++) {
        for (bool ext : {false, true}) {
            const HammingCode code(r, ext);
            const int first = firstPosition(code);
            for (const auto& d : allData(code.k())) {
                const std::vector<int> sent = code.encode(d);
                assert(code.decode(sent).status == Status::NoError);
                for (int p = first; p <= code.n(); p++) {
                    const DecodeResult res = code.decode(flipped(code, sent, {p}));
                    assert(res.status == Status::Corrected && res.position == p && *res.data == d);
                }
                if (!ext) continue;
                for (int p = 0; p <= code.n(); p++) {
                    for (int q = p + 1; q <= code.n(); q++) {
                        const DecodeResult res = code.decode(flipped(code, sent, {p, q}));
                        assert(res.status == Status::DoubleError && !res.data.has_value());
                    }
                }
            }
        }
    }
}

void testEverySingleErrorForEveryR() {
    std::mt19937 rng(6);
    for (int r = kMinR; r <= kMaxR; r++) {
        for (bool ext : {false, true}) {
            const HammingCode code(r, ext);
            const int first = firstPosition(code);
            for (int t = 0; t < (r >= 10 ? 1 : 3); t++) {
                std::vector<int> d(code.k());
                for (int& b : d) b = static_cast<int>(rng() & 1);
                const std::vector<int> sent = code.encode(d);
                std::vector<int> word = sent;
                for (int p = first; p <= code.n(); p++) {
                    word[p - first] ^= 1;
                    const DecodeResult res = code.decode(word);
                    assert(res.status == Status::Corrected && res.position == p && *res.data == d);
                    word[p - first] ^= 1;
                }
            }
        }
    }
}

void testSampledDoubleErrorsForEveryR() {
    std::mt19937 rng(7);
    for (int r = kMinR; r <= kMaxR; r++) {
        const HammingCode code(r, true);
        const HammingCode plain(r);
        std::vector<int> d(code.k());
        for (int& b : d) b = static_cast<int>(rng() & 1);
        const std::vector<int> sent = code.encode(d);
        const std::vector<int> sentPlain = plain.encode(d);
        for (int t = 0; t < 60; t++) {
            int p = static_cast<int>(rng() % (code.n() + 1));
            int q = static_cast<int>(rng() % (code.n() + 1));
            if (p == q) continue;
            assert(code.decode(flipped(code, sent, {p, q})).status == Status::DoubleError);
            if (p == 0 || q == 0) continue;
            const DecodeResult res = plain.decode(flipped(plain, sentPlain, {p, q}));
            assert(res.status == Status::Corrected && res.position == (p ^ q) && *res.data != d);
        }
    }
}

int minimumDistance(const HammingCode& code) {
    std::vector<std::vector<int>> words;
    for (const auto& d : allData(code.k())) words.push_back(code.encode(d));
    int best = INT_MAX;
    for (size_t i = 0; i < words.size(); i++) {
        for (size_t j = i + 1; j < words.size(); j++) best = std::min(best, distance(words[i], words[j]));
    }
    return best;
}

void testMinimumDistanceAndWeights() {
    for (int r = 2; r <= 4; r++) {
        assert(minimumDistance(HammingCode(r)) == 3);
        assert(minimumDistance(HammingCode(r, true)) == 4);
    }
    std::vector<int> weights;
    for (const auto& d : allData(4)) weights.push_back(weight(HammingCode(3).encode(d)));
    std::sort(weights.begin(), weights.end());
    assert((weights == std::vector<int>{0, 3, 3, 3, 3, 3, 3, 3, 4, 4, 4, 4, 4, 4, 4, 7}));
}

void testRates() {
    double previous = 0;
    for (int r = kMinR; r <= kMaxR; r++) {
        const HammingCode plain(r);
        const HammingCode secded(r, true);
        assert(plain.rate() == static_cast<double>((1 << r) - r - 1) / ((1 << r) - 1));
        assert(secded.rate() == static_cast<double>((1 << r) - r - 1) / (1 << r));
        assert(plain.rate() > previous && secded.rate() < plain.rate());
        previous = plain.rate();
    }
    assert(std::fabs(HammingCode(3).rate() - 4.0 / 7) < 1e-12);
    assert(HammingCode(3, true).rate() == 0.5);
    assert(HammingCode(12).rate() > 0.997);
}

void testEdgeCases() {
    for (int r : {1, 0, -1, 13, 31, 32, 64, 1000, INT_MIN, INT_MAX}) {
        assert(throwsInvalid([r] { HammingCode c(r); }, "supports r from 2 to 12 (codewords of 3 to 4095 bits)"));
        assert(throwsInvalid([r] { HammingCode c(r, true); }, "r = " + std::to_string(r) + ":"));
    }
    const HammingCode code(3);
    const HammingCode secded(3, true);
    for (const std::vector<int>& d : {std::vector<int>{}, std::vector<int>{1, 0, 1}, std::vector<int>{1, 0, 1, 1, 0}}) {
        assert(throwsInvalid([&] { code.encode(d); }, "data has " + std::to_string(d.size()) + " bits, but Hamming(7, 4) takes 4"));
    }
    for (int bad : {2, -1, INT_MAX}) {
        assert(throwsInvalid([&] { code.encode({1, 0, bad, 1}); }, "data[2] = " + std::to_string(bad) + " is not a bit: every bit must be 0 or 1"));
    }
    assert(throwsInvalid([&] { code.encode({2, 2, 2}); }, "data has 3 bits"));
    const std::vector<int> word = code.encode({1, 0, 1, 1});
    assert(throwsInvalid([&] { secded.decode(word); }, "word has 7 bits, but extended Hamming(8, 4) takes 8"));
    std::vector<int> longer = {0};
    longer.insert(longer.end(), word.begin(), word.end());
    assert(throwsInvalid([&] { code.decode(longer); }, "word has 8 bits, but Hamming(7, 4) takes 7"));
    assert(throwsInvalid([&] { code.syndrome(std::vector<int>(word.begin(), word.begin() + 6)); }, "word has 6 bits"));
    std::vector<int> bad = word;
    bad[6] = 3;
    assert(throwsInvalid([&] { code.decode(bad); }, "word[6] = 3 is not a bit"));
    // decode takes the word by const reference and leaves it alone.
    std::vector<int> received = flipped(code, word, {5});
    const std::vector<int> copy = received;
    assert((*code.decode(received).data == std::vector<int>{1, 0, 1, 1}) && received == copy);
    // r = 2 is the triple repetition code: one flip loses the vote, two flips win it.
    const HammingCode tiny(2);
    assert((tiny.encode({1}) == std::vector<int>{1, 1, 1}) && (tiny.encode({0}) == std::vector<int>{0, 0, 0}));
    assert((*tiny.decode({1, 0, 1}).data == std::vector<int>{1}) && (*tiny.decode({1, 0, 0}).data == std::vector<int>{0}));
    assert(code.syndrome({0, 1, 1, 0, 1, 1, 1}) == 5);
    assert(std::string(statusName(Status::NoError)) == "no error" && std::string(statusName(Status::Corrected)) == "corrected" &&
           std::string(statusName(Status::DoubleError)) == "double error");
}

void testPinned() {
    assert(kPinned.size() >= 40);
    for (const PinnedCase& c : kPinned) {
        const HammingCode code(c.r, c.extended);
        const std::vector<int> sent = code.encode(bitsOf(c.data));
        assert(textOf(sent) == c.codeword);
        const DecodeResult res = code.decode(flipped(code, sent, c.flips));
        assert(res.status == c.status && res.position == c.position && res.syndrome == c.syndrome && res.overall == c.overall);
        assert((res.data ? textOf(*res.data) : std::string()) == c.decoded);
    }
}

}  // namespace

int main() {
    testConvention();
    testEncodeAgainstReference();
    testFailingGroupsAddUpToTheSyndrome();
    testHamming74Exhaustive();
    testExtended84Exhaustive();
    testEveryCodewordForSmallR();
    testEverySingleErrorForEveryR();
    testSampledDoubleErrorsForEveryR();
    testMinimumDistanceAndWeights();
    testRates();
    testEdgeCases();
    testPinned();
    std::cout << "All Hamming code tests passed.\n";
    return 0;
}
