/**
 * Tests for the Cyclic Redundancy Check (C++): long division against the shift register, the
 * parametrised CRC against every published check value and against the long division, CRC-32
 * bitwise against table-driven and against values computed by the Python code (which equal
 * zlib.crc32), the incremental use, the detection guarantees (exhaustive on CRC-8 and a toy
 * generator, sampled on real CRC-16 and CRC-32 codewords), the forged collision, the edge cases
 * and the cases pinned from the Python implementation.
 */

#include <algorithm>
#include <cassert>
#include <climits>
#include <cstdint>
#include <iostream>
#include <random>
#include <string>
#include <utility>
#include <vector>

#include "cyclic_redundancy_check.cpp"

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

/** width bits of value, highest power first. */
std::vector<int> bitsOfValue(uint64_t value, int width) {
    std::vector<int> out;
    for (int i = width - 1; i >= 0; i--) out.push_back(static_cast<int>((value >> i) & 1u));
    return out;
}

uint64_t valueOf(const std::vector<int>& bits) {
    uint64_t out = 0;
    for (int b : bits) out = (out << 1) | static_cast<uint64_t>(b);
    return out;
}

std::string fromHex(const std::string& hex) {
    std::string out;
    for (size_t i = 0; i + 1 < hex.size(); i += 2) out += static_cast<char>(std::stoi(hex.substr(i, 2), nullptr, 16));
    return out;
}

std::string toHex(const std::string& bytes) {
    static const char* digits = "0123456789abcdef";
    std::string out;
    for (char c : bytes) {
        const unsigned b = static_cast<unsigned char>(c);
        out += digits[b >> 4];
        out += digits[b & 15u];
    }
    return out;
}

std::string randomBytes(std::mt19937& rng, size_t n) {
    std::string out(n, '\0');
    for (char& c : out) c = static_cast<char>(rng() & 0xFFu);
    return out;
}

std::vector<int> randomBits(std::mt19937& rng, size_t n) {
    std::vector<int> out(n);
    for (int& b : out) b = static_cast<int>(rng() & 1u);
    return out;
}

const CrcParams& byName(const std::string& name) {
    for (const CrcParams& p : kStandards) {
        if (p.name == name) return p;
    }
    throw std::logic_error("no standard " + name);
}

std::vector<int> generatorBits(const CrcParams& p) {
    std::vector<int> out = {1};
    const std::vector<int> rest = bitsOfValue(p.poly, p.width);
    out.insert(out.end(), rest.begin(), rest.end());
    return out;
}

/* ---------- polynomials over GF(2) in a uint64_t, bit i = the coefficient of x^i ---------- */

int degree(uint64_t a) { return 63 - __builtin_clzll(static_cast<unsigned long long>(a)); }

/** a mod g, for any a and a g of degree 1 to 63. */
uint64_t gf2Mod(uint64_t a, uint64_t g) {
    const int dg = degree(g);
    while (a != 0 && degree(a) >= dg) a ^= g << (degree(a) - dg);
    return a;
}

/** a * b mod g, with a and b already reduced (degree below that of g, at most 32). */
uint64_t gf2MulMod(uint64_t a, uint64_t b, uint64_t g) {
    uint64_t out = 0;
    for (int i = 0; i < 64 && (b >> i) != 0; i++) {
        if ((b >> i) & 1u) out ^= a << i;
    }
    return gf2Mod(out, g);
}

uint64_t gf2PowMod(uint64_t base, uint64_t e, uint64_t g) {
    uint64_t out = 1;
    base = gf2Mod(base, g);
    while (e != 0) {
        if (e & 1u) out = gf2MulMod(out, base, g);
        base = gf2MulMod(base, base, g);
        e >>= 1;
    }
    return out;
}

/** The smallest e > 0 with x^e = 1 mod g, stepping x^1, x^2, ... */
uint64_t period(uint64_t g) {
    uint64_t e = 1;
    uint64_t power = gf2Mod(2, g);
    while (power != 1) {
        power = gf2Mod(power << 1, g);
        e++;
    }
    return e;
}

/** The bits of data in the order the CRC reads them. */
std::vector<int> messageBits(const std::string& data, bool refin) {
    std::vector<int> out;
    for (char c : data) {
        const unsigned b = static_cast<unsigned char>(c);
        for (int k = 0; k < 8; k++) out.push_back(static_cast<int>((b >> (refin ? k : 7 - k)) & 1u));
    }
    return out;
}

/** The parametrised CRC rebuilt from longDivision, with init XORed into the first width bits. */
uint64_t crcByLongDivision(const std::string& data, const CrcParams& p) {
    std::vector<int> msg = messageBits(data, p.refin);
    assert(static_cast<int>(msg.size()) >= p.width);
    const std::vector<int> init = bitsOfValue(p.init, p.width);
    for (int i = 0; i < p.width; i++) msg[static_cast<size_t>(i)] ^= init[static_cast<size_t>(i)];
    uint64_t reg = valueOf(longDivision(msg, generatorBits(p)).remainder);
    if (p.refout) reg = reflect(reg, p.width);
    return reg ^ p.xorout;
}

/* ---------- codewords on bits ---------- */

const std::vector<int> kCrc8Generator = bitsOf("100000111");  // x^8 + x^2 + x + 1
const std::vector<int> kToyGenerator = bitsOf("1011");        // x^3 + x + 1

std::vector<int> codeword(const std::vector<int>& message, const std::vector<int>& generator) {
    std::vector<int> out = message;
    const std::vector<int> crc = shiftRegister(message, generator);
    out.insert(out.end(), crc.begin(), crc.end());
    return out;
}

/** The recomputed CRC XOR the received CRC: zero when the receiver accepts the word. */
std::vector<int> syndrome(const std::vector<int>& word, const std::vector<int>& error, const std::vector<int>& generator) {
    const size_t r = generator.size() - 1;
    std::vector<int> received(word.size());
    for (size_t i = 0; i < word.size(); i++) received[i] = word[i] ^ error[i];
    const std::vector<int> msg(received.begin(), received.end() - static_cast<std::ptrdiff_t>(r));
    std::vector<int> out = shiftRegister(msg, generator);
    for (size_t i = 0; i < r; i++) out[i] ^= received[word.size() - r + i];
    return out;
}

bool undetected(const std::vector<int>& word, const std::vector<int>& error, const std::vector<int>& generator) {
    const std::vector<int> s = syndrome(word, error, generator);
    return std::all_of(s.begin(), s.end(), [](int b) { return b == 0; });
}

std::vector<int> place(const std::vector<int>& pattern, size_t at, size_t length) {
    std::vector<int> error(length, 0);
    for (size_t i = 0; i < pattern.size(); i++) error[at + i] = pattern[i];
    return error;
}

/** Every burst of exactly size bits: first and last bit 1, the inside free. */
std::vector<std::vector<int>> burstPatterns(int size) {
    if (size == 1) return {{1}};
    std::vector<std::vector<int>> out;
    for (uint32_t inside = 0; inside < (1u << (size - 2)); inside++) {
        std::vector<int> p = {1};
        for (int k = size - 3; k >= 0; k--) p.push_back(static_cast<int>((inside >> k) & 1u));
        p.push_back(1);
        out.push_back(p);
    }
    return out;
}

/* ---------- codewords on bytes ---------- */

void flipBit(std::string& word, size_t k, bool reflected) {
    word[k / 8] = static_cast<char>(static_cast<unsigned char>(word[k / 8]) ^ (1u << (reflected ? k % 8 : 7 - k % 8)));
}

std::string crc32Codeword(const std::string& data) {
    const uint32_t c = crc32TableDriven(data);
    std::string out = data;
    for (int k = 0; k < 4; k++) out += static_cast<char>((c >> (8 * k)) & 0xFFu);
    return out;
}

bool crc32Accepts(const std::string& word) {
    uint32_t received = 0;
    for (int k = 3; k >= 0; k--) received = (received << 8) | static_cast<unsigned char>(word[word.size() - 4 + static_cast<size_t>(k)]);
    return crc32TableDriven(std::string_view(word).substr(0, word.size() - 4)) == received;
}

std::string ccittCodeword(const std::string& data) {
    const uint64_t c = checksum(data, kCrc16CcittFalse);
    return data + static_cast<char>((c >> 8) & 0xFFu) + static_cast<char>(c & 0xFFu);
}

bool ccittAccepts(const std::string& word) {
    const uint64_t received = (static_cast<uint64_t>(static_cast<unsigned char>(word[word.size() - 2])) << 8) |
                              static_cast<unsigned char>(word[word.size() - 1]);
    return checksum(std::string_view(word).substr(0, word.size() - 2), kCrc16CcittFalse) == received;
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

struct PinnedCrc {
    std::string name;
    std::string data;
    uint64_t value;
};

struct PinnedDivision {
    std::string message;
    std::string generator;
    std::string quotient;
    std::string remainder;
};

struct PinnedForge {
    std::string prefix;
    uint32_t target;
    std::string suffix;
};

// PINNED (generated from Python: cyclic_redundancy_check.py)
const std::vector<PinnedCrc> kPinnedCrc = {
    {"CRC-5/USB", "313233343536373839", 0x19ULL},
    {"CRC-8/SMBUS", "313233343536373839", 0xF4ULL},
    {"CRC-16/ARC", "313233343536373839", 0xBB3DULL},
    {"CRC-16/CCITT-FALSE", "313233343536373839", 0x29B1ULL},
    {"CRC-16/XMODEM", "313233343536373839", 0x31C3ULL},
    {"CRC-32", "313233343536373839", 0xCBF43926ULL},
    {"CRC-32/BZIP2", "313233343536373839", 0xFC891918ULL},
    {"CRC-32C", "313233343536373839", 0xE3069283ULL},
    {"CRC-64/XZ", "313233343536373839", 0x995DC9BBDF1939FAULL},
    {"CRC-5/USB", "", 0x0ULL},
    {"CRC-8/SMBUS", "", 0x0ULL},
    {"CRC-16/ARC", "", 0x0ULL},
    {"CRC-16/CCITT-FALSE", "", 0xFFFFULL},
    {"CRC-16/XMODEM", "", 0x0ULL},
    {"CRC-32", "", 0x0ULL},
    {"CRC-32/BZIP2", "", 0x0ULL},
    {"CRC-32C", "", 0x0ULL},
    {"CRC-64/XZ", "", 0x0ULL},
    {"CRC-5/USB", "3a3007c9c7", 0x12ULL},
    {"CRC-8/SMBUS", "1d77b7", 0xF6ULL},
    {"CRC-16/ARC", "fd", 0x81C1ULL},
    {"CRC-16/CCITT-FALSE", "f789", 0x97F8ULL},
    {"CRC-16/XMODEM", "173f74", 0xED4BULL},
    {"CRC-32", "d2d6d7ad542caa7263d90f495d", 0x912E2FC5ULL},
    {"CRC-32/BZIP2", "c0c1849e717389f1bf6b1f61752b242c30b93a03c9", 0x511CF901ULL},
    {"CRC-32C", "0397cebda5541670346a6fc1d5ccf718bda518cddc", 0xD93F0DB6ULL},
    {"CRC-64/XZ", "ea1e12dcf05e1fcdfd1d9b86d341a6f914132d4ade", 0xD41D5FE9FE3546CAULL},
    {"CRC-32", "00", 0xD202EF8DULL},
    {"CRC-32", "ff", 0xFF000000ULL},
    {"CRC-32", "0000000000000000", 0x6522DF69ULL},
    {"CRC-32", "ffffffff", 0xFFFFFFFFULL},
    {"CRC-32", "54686520717569636b2062726f776e20666f78206a756d7073206f76657220746865206c617a7920646f67", 0x414FA339ULL},
};
const std::vector<PinnedDivision> kPinnedDivision = {
    {"11010011101100", "1011", "11110001111100", "100"},
    {"", "1011", "", "000"},
    {"1", "11", "1", "1"},
    {"11010011101100100", "1011", "11110001111100000", "000"},
    {"10110", "100000111", "10110", "01100010"},
    {"11001100", "10010001", "11010111", "0100111"},
    {"01000100110010110001", "110001", "01111010000100101111", "11111"},
    {"011011110011000111010100", "10111", "011110011110100001001011", "0001"},
    {"00100011101011", "1110011", "00110101000110", "101010"},
};
const std::vector<PinnedForge> kPinnedForge = {
    {"", 0x00000000u, "9d0ad96d"},
    {"506179204d616c6c6f727920393030206575726f732e", 0x894D9C4Cu, "9cd22a88"},
    {"313233343536373839", 0xDEADBEEFu, "e5e1d0cd"},
    {"471daab2992e569f006932", 0x3C19C840u, "e8d08d61"},
};
const std::vector<std::pair<int, uint32_t>> kPinnedTable = {{0x00, 0x00000000u}, {0x01, 0x77073096u}, {0x02, 0xEE0E612Cu}, {0x03, 0x990951BAu}, {0x80, 0xEDB88320u}, {0xCE, 0x7CDCEFB7u}, {0xFF, 0x2D02EF8Du}};

void testLongDivision() {
    const Division div = longDivision(bitsOf("11010011101100"), bitsOf("1011"));
    assert(textOf(div.quotient) == "11110001111100" && textOf(div.remainder) == "100");
    assert(textOf(shiftRegister(bitsOf("11010011101100"), bitsOf("1011"))) == "100");
    const Division empty = longDivision({}, bitsOf("1011"));
    assert(empty.quotient.empty() && textOf(empty.remainder) == "000");
    assert(textOf(shiftRegister({}, kCrc8Generator)) == "00000000");
    std::mt19937 rng(1);
    for (int t = 0; t < 300; t++) {
        std::vector<int> gen = {1};
        const std::vector<int> rest = randomBits(rng, 1 + rng() % 16);
        gen.insert(gen.end(), rest.begin(), rest.end());
        const std::vector<int> msg = randomBits(rng, rng() % 41);
        const Division d = longDivision(msg, gen);
        const size_t r = gen.size() - 1;
        assert(d.quotient.size() == msg.size() && d.remainder.size() == r);
        // message * x^r == quotient * generator + remainder, in a uint64_t (40 + 16 bits).
        uint64_t product = 0;
        const uint64_t q = valueOf(d.quotient);
        const uint64_t g = valueOf(gen);
        for (int i = 0; i < 64; i++) {
            if ((q >> i) & 1u) product ^= g << i;
        }
        assert((valueOf(msg) << r) == (product ^ valueOf(d.remainder)));
        // The codeword leaves remainder zero.
        std::vector<int> word = msg;
        word.insert(word.end(), d.remainder.begin(), d.remainder.end());
        assert(longDivision(word, gen).remainder == std::vector<int>(r, 0));
    }
    // The generator x + 1 gives the parity bit.
    for (int t = 0; t < 100; t++) {
        const std::vector<int> msg = randomBits(rng, rng() % 41);
        int ones = 0;
        for (int b : msg) ones += b;
        assert(longDivision(msg, {1, 1}).remainder == std::vector<int>{ones % 2});
        assert(shiftRegister(msg, {1, 1}) == std::vector<int>{ones % 2});
    }
}

void testShiftRegisterEqualsLongDivision() {
    for (const char* g : {"11", "1011", "10011", "100000111", "110"}) {
        const std::vector<int> gen = bitsOf(g);
        for (int n = 0; n <= 10; n++) {
            for (uint32_t m = 0; m < (1u << n); m++) {
                const std::vector<int> msg = bitsOfValue(m, n);
                assert(shiftRegister(msg, gen) == longDivision(msg, gen).remainder);
            }
        }
    }
    std::mt19937 rng(4);
    for (int t = 0; t < 500; t++) {
        std::vector<int> gen = {1};
        const std::vector<int> rest = randomBits(rng, 1 + rng() % 64);
        gen.insert(gen.end(), rest.begin(), rest.end());
        const std::vector<int> msg = randomBits(rng, rng() % 201);
        assert(shiftRegister(msg, gen) == longDivision(msg, gen).remainder);
    }
}

void testParametrisedCrc() {
    assert(kStandards.size() == 9);
    for (const CrcParams& p : kStandards) assert(checksum("123456789", p) == p.check);
    assert(reflect(kCrc32Poly, 32) == kCrc32PolyReflected);
    std::mt19937 rng(7);
    for (const CrcParams& p : kStandards) {
        for (int n = p.width / 8 + 1; n < p.width / 8 + 12; n++) {
            const std::string data = randomBytes(rng, static_cast<size_t>(n));
            assert(checksum(data, p) == crcByLongDivision(data, p));
        }
        // The empty input: init, reflected when refout, XOR xorout.
        assert(checksum("", p) == ((p.refout ? reflect(p.init, p.width) : p.init) ^ p.xorout));
    }
    assert(checksum("", kCrc32) == 0 && checksum("", kCrc16CcittFalse) == 0xFFFF);
    // Width 1 with poly 1 (x + 1) is the parity of the bits.
    const CrcParams parity{"CRC-1", 1, 1, 0, false, false, 0, 1};
    for (int n = 0; n < 30; n++) {
        const std::string data = randomBytes(rng, static_cast<size_t>(n));
        int ones = 0;
        for (char c : data) ones += __builtin_popcount(static_cast<unsigned char>(c));
        assert(checksum(data, parity) == static_cast<uint64_t>(ones % 2));
    }
    // Widths that are not a multiple of 8.
    for (int width : {1, 3, 5, 7, 12, 31, 33, 63}) {
        const uint64_t mask = (uint64_t{1} << width) - 1;
        const CrcParams p{"custom", width, (rng() & mask) | 1u, rng() & mask, (rng() & 1u) != 0, (rng() & 1u) != 0, rng() & mask, 0};
        for (int n = width / 8 + 1; n < width / 8 + 5; n++) {
            const std::string data = randomBytes(rng, static_cast<size_t>(n));
            assert(checksum(data, p) == crcByLongDivision(data, p));
            assert((checksum(data, p) >> width) == 0);
        }
    }
    // CRC-32 is the long division of the reflected message, init complementing its first 32 bits.
    std::vector<int> msg = messageBits("123456789", true);
    for (int i = 0; i < 32; i++) msg[static_cast<size_t>(i)] ^= 1;
    std::vector<int> gen = {1};
    const std::vector<int> rest = bitsOfValue(0x04C11DB7u, 32);
    gen.insert(gen.end(), rest.begin(), rest.end());
    assert((reflect(valueOf(longDivision(msg, gen).remainder), 32) ^ 0xFFFFFFFFu) == 0xCBF43926u);
}

void testIncremental() {
    std::mt19937 rng(10);
    for (const CrcParams& p : kStandards) {
        const std::string data = randomBytes(rng, 24);
        const uint64_t whole = checksum(data, p);
        for (size_t cut = 0; cut <= data.size(); cut++) {
            Crc running(p);
            running.update(std::string_view(data).substr(0, cut)).update(std::string_view(data).substr(cut));
            assert(running.value() == whole);
        }
    }
    Crc running(kCrc16CcittFalse);
    running.update("1234");
    assert(running.value() == checksum("1234", kCrc16CcittFalse));
    assert(running.update("56789").value() == 0x29B1 && running.value() == 0x29B1);
    const std::string data = randomBytes(rng, 64);
    const uint32_t whole = crc32TableDriven(data);
    for (size_t cut = 0; cut <= data.size(); cut++) {
        const std::string_view a = std::string_view(data).substr(0, cut);
        const std::string_view b = std::string_view(data).substr(cut);
        assert(crc32Bitwise(b, crc32Bitwise(a)) == whole && crc32TableDriven(b, crc32TableDriven(a)) == whole);
    }
    assert(crc32TableDriven("56789", crc32TableDriven("1234")) == 0xCBF43926u);
}

void testCrc32() {
    assert(crc32Bitwise("123456789") == 0xCBF43926u && crc32TableDriven("123456789") == 0xCBF43926u);
    assert(crc32Bitwise("") == 0 && crc32TableDriven("") == 0);
    std::mt19937 rng(13);
    for (size_t n = 0; n < 300; n++) {
        const std::string data = randomBytes(rng, n);
        const uint32_t start = static_cast<uint32_t>(rng());
        assert(crc32Bitwise(data) == crc32TableDriven(data));
        assert(crc32Bitwise(data, start) == crc32TableDriven(data, start));
        assert(crc32TableDriven(data) == static_cast<uint32_t>(checksum(data, kCrc32)));
    }
    assert(makeCrc32Table() == kCrc32Table);
    std::vector<int> tops;
    for (uint32_t i = 0; i < 256; i++) {
        uint32_t reg = i;
        for (int k = 0; k < 8; k++) reg = (reg & 1u) ? (reg >> 1) ^ 0xEDB88320u : reg >> 1;
        assert(kCrc32Table[i] == reg);
        tops.push_back(static_cast<int>(kCrc32Table[i] >> 24));
    }
    std::sort(tops.begin(), tops.end());
    for (int i = 0; i < 256; i++) assert(tops[static_cast<size_t>(i)] == i);
    // The table equals the bitwise CRC for every byte value, from several start values.
    for (uint32_t start : {0u, 0xFFFFFFFFu, 0x12345678u, 0xCBF43926u, 0x80000001u}) {
        for (int b = 0; b < 256; b++) {
            const std::string one(1, static_cast<char>(b));
            assert(crc32TableDriven(one, start) == crc32Bitwise(one, start));
        }
    }
    assert(crc32TableDriven("The quick brown fox jumps over the lazy dog") == 0x414FA339u);
    assert(crc32TableDriven("IEND") == 0xAE426082u);
    // A codeword with its CRC appended, least significant byte first, has the CRC 0x2144DF1C.
    for (size_t n = 0; n < 40; n++) assert(crc32TableDriven(crc32Codeword(randomBytes(rng, n))) == 0x2144DF1Cu);
    // Linearity for messages of equal length.
    for (size_t n = 0; n < 40; n++) {
        const std::string a = randomBytes(rng, n);
        const std::string b = randomBytes(rng, n);
        const std::string c = randomBytes(rng, n);
        std::string mixed(n, '\0');
        for (size_t i = 0; i < n; i++) mixed[i] = static_cast<char>(a[i] ^ b[i] ^ c[i]);
        assert(crc32TableDriven(mixed) == (crc32TableDriven(a) ^ crc32TableDriven(b) ^ crc32TableDriven(c)));
    }
}

void testForge() {
    const std::string sent = "Pay Alice 100 euros.";
    const std::string prefix = "Pay Mallory 900 euros.";
    const std::string forged = prefix + crc32Forge(prefix, crc32TableDriven(sent));
    assert(forged != sent && crc32TableDriven(forged) == crc32TableDriven(sent));
    std::mt19937 rng(19);
    for (size_t n = 0; n < 24; n++) {
        const std::string p = randomBytes(rng, n);
        for (uint32_t target : {0u, 0xFFFFFFFFu, static_cast<uint32_t>(rng())}) {
            const std::string suffix = crc32Forge(p, target);
            assert(suffix.size() == 4 && crc32TableDriven(p + suffix) == target && crc32Bitwise(p + suffix) == target);
        }
    }
}

void testDetection() {
    std::mt19937 rng(20);
    // Every single-bit error.
    for (const std::vector<int>& gen : {kCrc8Generator, kToyGenerator, std::vector<int>{1, 1}}) {
        const std::vector<int> word = codeword(randomBits(rng, 255), gen);
        for (size_t k = 0; k < word.size(); k++) assert(!undetected(word, place({1}, k, word.size()), gen));
    }
    const std::string data64 = randomBytes(rng, 64);
    for (size_t k = 0; k < 8 * 68; k++) {
        std::string word = crc32Codeword(data64);
        flipBit(word, k, true);
        assert(!crc32Accepts(word));
    }
    // The periods: CRC-8 127, the toy 7, both CRC-16 generators 32767, CRC-32 2^32 - 1.
    assert(period(0x107) == 127 && period(0xB) == 7 && period(0x11021) == 32767 && period(0x18005) == 32767);
    const uint64_t g32 = (uint64_t{1} << 32) | kCrc32Poly;
    const uint64_t n32 = 0xFFFFFFFFull;
    assert(3ull * 5 * 17 * 257 * 65537 == n32 && gf2PowMod(2, n32, g32) == 1);
    for (uint64_t p : {3ull, 5ull, 17ull, 257ull, 65537ull}) assert(gf2PowMod(2, n32 / p, g32) != 1);
    // Every two-bit error within 127 bits for CRC-8; at 128 bits the pair (0, 127) slips through.
    for (size_t length : {127u, 128u}) {
        const std::vector<int> word = codeword(randomBits(rng, length - 8), kCrc8Generator);
        std::vector<std::pair<size_t, size_t>> missed;
        for (size_t i = 0; i < length; i++) {
            for (size_t j = i + 1; j < length; j++) {
                std::vector<int> error(length, 0);
                error[i] = error[j] = 1;
                if (undetected(word, error, kCrc8Generator)) missed.emplace_back(i, j);
            }
        }
        assert(length == 127 ? missed.empty() : (missed.size() == 1 && missed[0] == std::make_pair(size_t{0}, size_t{127})));
    }
    // CRC-16/CCITT-FALSE: in a 32768-bit codeword, flips 32767 apart slip through, closer ones do not.
    {
        const std::string word = ccittCodeword(randomBytes(rng, 4094));
        assert(word.size() * 8 == 32768);
        std::string far = word;
        flipBit(far, 0, false);
        flipBit(far, 32767, false);
        assert(ccittAccepts(far));
        std::string near = word;
        flipBit(near, 1, false);
        flipBit(near, 32767, false);
        assert(!ccittAccepts(near));
    }
    const std::string data256 = randomBytes(rng, 256);
    for (int t = 0; t < 1500; t++) {
        std::string word = crc32Codeword(data256);
        const size_t i = rng() % (8 * word.size());
        size_t j = rng() % (8 * word.size());
        if (i == j) j = (j + 1) % (8 * word.size());
        flipBit(word, i, true);
        flipBit(word, j, true);
        assert(!crc32Accepts(word));
    }
    // (x + 1) divides G exactly when G has an even number of terms.
    for (const CrcParams& p : kStandards) {
        const int terms = __builtin_popcountll(static_cast<unsigned long long>(p.poly)) + 1;
        const bool expected = p.name == "CRC-8/SMBUS" || p.name == "CRC-16/ARC" || p.name == "CRC-16/CCITT-FALSE" ||
                              p.name == "CRC-16/XMODEM" || p.name == "CRC-32C" || p.name == "CRC-64/XZ";
        assert((terms % 2 == 0) == expected);
    }
    // Every odd-weight error on a 20-bit CRC-8 codeword: 2^19 patterns, all caught.
    {
        const std::vector<int> word = codeword(randomBits(rng, 12), kCrc8Generator);
        uint32_t odd = 0;
        for (uint32_t e = 1; e < (1u << 20); e++) {
            if (__builtin_popcount(e) % 2 == 1) {
                odd++;
                assert(!undetected(word, bitsOfValue(e, 20), kCrc8Generator));
            }
        }
        assert(odd == (1u << 19));
    }
    const std::string data64b = randomBytes(rng, 64);
    for (int t = 0; t < 500; t++) {
        std::string word = ccittCodeword(data64b);
        std::vector<size_t> positions(8 * word.size());
        for (size_t k = 0; k < positions.size(); k++) positions[k] = k;
        std::shuffle(positions.begin(), positions.end(), rng);
        const int count = std::vector<int>{3, 5, 7, 9, 21}[rng() % 5];
        for (int k = 0; k < count; k++) flipBit(word, positions[static_cast<size_t>(k)], false);
        assert(!ccittAccepts(word));
    }
    // Without (x + 1): x^3 + x + 1 misses itself as a 3-bit error; CRC-32 has 15 terms.
    {
        const std::vector<int> word = codeword(randomBits(rng, 20), kToyGenerator);
        for (size_t at = 0; at + 4 <= word.size(); at++) assert(undetected(word, place(kToyGenerator, at, word.size()), kToyGenerator));
        assert(__builtin_popcountll(g32) == 15);
    }
    // Every burst of 1 to 8 bits at every position of a 64-bit CRC-8 codeword.
    {
        const std::vector<int> word = codeword(randomBits(rng, 56), kCrc8Generator);
        int tried = 0;
        for (int size = 1; size <= 8; size++) {
            for (const std::vector<int>& p : burstPatterns(size)) {
                for (size_t at = 0; at + static_cast<size_t>(size) <= 64; at++) {
                    tried++;
                    assert(!undetected(word, place(p, at, 64), kCrc8Generator));
                }
            }
        }
        assert(tried == 7423);
    }
    const std::string data100 = randomBytes(rng, 100);
    for (int t = 0; t < 1500; t++) {
        for (bool reflected : {true, false}) {
            const size_t size = reflected ? 1 + rng() % 32 : 1 + rng() % 16;
            std::string word = reflected ? crc32Codeword(data100) : ccittCodeword(data100);
            const size_t at = rng() % (8 * word.size() - size + 1);
            for (size_t k = at; k < at + size; k++) {
                if (k == at || k == at + size - 1 || (rng() & 1u)) flipBit(word, k, reflected);
            }
            assert(reflected ? !crc32Accepts(word) : !ccittAccepts(word));
        }
    }
    // Longer CRC-8 bursts: 1 of 2^7 at 9 bits, then 1 in 2^8 at every length up to 18.
    {
        const std::vector<int> word = codeword(randomBits(rng, 32), kCrc8Generator);
        for (int size = 9; size <= 18; size++) {
            uint32_t missed = 0;
            const std::vector<std::vector<int>> patterns = burstPatterns(size);
            for (const std::vector<int>& p : patterns) missed += undetected(word, place(p, 5, 40), kCrc8Generator) ? 1u : 0u;
            assert(patterns.size() == (size_t{1} << (size - 2)));
            assert(missed == (size == 9 ? 1u : 1u << (size - 10)));
        }
    }
    // Every nonzero error on a 16-bit CRC-8 codeword: 255 of 65535 slip through.
    {
        const std::vector<int> word = codeword(bitsOf("01101001"), kCrc8Generator);
        int missed = 0;
        for (uint32_t e = 1; e < (1u << 16); e++) missed += undetected(word, bitsOfValue(e, 16), kCrc8Generator) ? 1 : 0;
        assert(missed == 255);
    }
}

void testWhatACrcDoesNot() {
    std::mt19937 rng(29);
    // A flip at i and a flip at i + 127 leave the same remainder: the receiver cannot say where.
    const std::vector<int> word = codeword(randomBits(rng, 247), kCrc8Generator);
    for (size_t i = 0; i < 128; i++) {
        const std::vector<int> one = syndrome(word, place({1}, i, 255), kCrc8Generator);
        assert(one != std::vector<int>(8, 0) && one == syndrome(word, place({1}, i + 127, 255), kCrc8Generator));
    }
    // x^3 + x + 1 on 7 bits: the cyclic Hamming(7, 4) code, minimum distance 3, 7 distinct syndromes.
    std::vector<std::vector<int>> words;
    for (uint32_t m = 0; m < 16; m++) words.push_back(codeword(bitsOfValue(m, 4), kToyGenerator));
    int best = INT_MAX;
    for (size_t a = 0; a < words.size(); a++) {
        for (size_t b = a + 1; b < words.size(); b++) {
            int d = 0;
            for (size_t i = 0; i < 7; i++) d += words[a][i] != words[b][i];
            best = std::min(best, d);
        }
    }
    assert(best == 3);
    std::vector<uint64_t> seen;
    for (size_t k = 0; k < 7; k++) seen.push_back(valueOf(syndrome(std::vector<int>(7, 0), place({1}, k, 7), kToyGenerator)));
    std::sort(seen.begin(), seen.end());
    assert((seen == std::vector<uint64_t>{1, 2, 3, 4, 5, 6, 7}));
}

void testEdgeCases() {
    const std::vector<int> msg = {1, 0, 1};
    assert(throwsInvalid([&] { longDivision(msg, {}); }, "the generator has 0 bits, but a generator needs at least 2 (degree 1 or more)"));
    assert(throwsInvalid([&] { shiftRegister(msg, {1}); }, "the generator has 1 bits, but a generator needs at least 2"));
    assert(throwsInvalid([&] { longDivision(msg, {0, 1, 1}); }, "the generator starts with 0, but its first bit is the x^2 term and must be 1"));
    assert(throwsInvalid([&] { shiftRegister(msg, {1, 2, 1}); }, "generator[1] = 2 is not a bit: every bit must be 0 or 1"));
    for (int bad : {2, -1, INT_MAX, INT_MIN}) {
        assert(throwsInvalid([&] { longDivision({1, bad, 0}, {1, 0, 1, 1}); }, "message[1] = " + std::to_string(bad) + " is not a bit"));
        assert(throwsInvalid([&] { shiftRegister({1, bad, 0}, {1, 0, 1, 1}); }, "message[1] = " + std::to_string(bad) + " is not a bit"));
    }
    assert(throwsInvalid([&] { longDivision({2}, {0, 1}); }, "the generator starts with 0"));
    // Degree 65: long division takes it, the 64-bit register does not.
    std::vector<int> wide(66, 0);
    wide[0] = wide[65] = 1;
    assert(longDivision(msg, wide).remainder.size() == 65);
    assert(throwsInvalid([&] { shiftRegister(msg, wide); }, "the generator has degree 65, but the register holds at most 64 bits"));
    // Degree 64 works in both and agrees.
    std::vector<int> g64 = generatorBits(kCrc64Xz);
    assert(shiftRegister(bitsOf("1101"), g64) == longDivision(bitsOf("1101"), g64).remainder);
    for (int width : {0, -1, 65, 128, INT_MIN, INT_MAX}) {
        const CrcParams p{"bad", width, 1, 0, false, false, 0, 0};
        assert(throwsInvalid([&] { Crc c(p); }, "width = " + std::to_string(width) + ": a CRC here is 1 to 64 bits wide"));
        assert(throwsInvalid([&] { reflect(0, width); }, "a CRC here is 1 to 64 bits wide"));
    }
    CrcParams p = kCrc8Smbus;
    p.poly = 0x1FF;
    assert(throwsInvalid([&] { checksum("", p); }, "poly = 0x1FF does not fit in 8 bits"));
    p = kCrc8Smbus;
    p.init = 0x100;
    assert(throwsInvalid([&] { checksum("", p); }, "init = 0x100 does not fit in 8 bits"));
    p = kCrc8Smbus;
    p.xorout = UINT64_MAX;
    assert(throwsInvalid([&] { checksum("", p); }, "xorout = 0xFFFFFFFFFFFFFFFF does not fit in 8 bits"));
    p = kCrc8Smbus;
    p.check = 0x100;
    assert(throwsInvalid([&] { checksum("", p); }, "check = 0x100 does not fit in 8 bits"));
    assert(throwsInvalid([&] { reflect(16, 4); }, "value = 0x10 does not fit in 4 bits"));
    // The largest values are accepted: 64-bit CRCs mask nothing.
    assert(reflect(UINT64_MAX, 64) == UINT64_MAX && reflect(1, 64) == (uint64_t{1} << 63));
    assert(reflect(0x1, 4) == 0x8 && reflect(0xD, 4) == 0xB && reflect(1, 1) == 1);
    assert(crc32TableDriven("", 0xFFFFFFFFu) == 0xFFFFFFFFu);
    p = kCrc64Xz;
    p.poly = UINT64_MAX;
    assert(Crc(p).value() == checksum("", p));
    // Bytes with the high bit set and zero bytes inside the data.
    const std::string zeros("\0\0\0\0\0\0\0\0", 8);
    assert(crc32TableDriven(zeros) == 0x6522DF69u && crc32TableDriven(std::string(1, '\xff')) == 0xFF000000u);
}

void testPinned() {
    assert(kPinnedCrc.size() + kPinnedDivision.size() + kPinnedForge.size() + kPinnedTable.size() >= 40);
    for (const PinnedCrc& c : kPinnedCrc) {
        const std::string data = fromHex(c.data);
        assert(checksum(data, byName(c.name)) == c.value);
        if (c.name == "CRC-32") assert(crc32Bitwise(data) == c.value && crc32TableDriven(data) == c.value);
    }
    for (const PinnedDivision& c : kPinnedDivision) {
        const Division d = longDivision(bitsOf(c.message), bitsOf(c.generator));
        assert(textOf(d.quotient) == c.quotient && textOf(d.remainder) == c.remainder);
        assert(textOf(shiftRegister(bitsOf(c.message), bitsOf(c.generator))) == c.remainder);
    }
    for (const PinnedForge& c : kPinnedForge) {
        assert(toHex(crc32Forge(fromHex(c.prefix), c.target)) == c.suffix);
        assert(crc32TableDriven(fromHex(c.prefix + c.suffix)) == c.target);
    }
    for (const auto& [index, entry] : kPinnedTable) assert(kCrc32Table[static_cast<size_t>(index)] == entry);
}

}  // namespace

int main() {
    testLongDivision();
    testShiftRegisterEqualsLongDivision();
    testParametrisedCrc();
    testIncremental();
    testCrc32();
    testForge();
    testDetection();
    testWhatACrcDoesNot();
    testEdgeCases();
    testPinned();
    std::cout << "All Cyclic Redundancy Check tests passed.\n";
    return 0;
}
