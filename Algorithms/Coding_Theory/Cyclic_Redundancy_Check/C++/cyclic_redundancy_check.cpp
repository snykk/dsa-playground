/**
 * Cyclic Redundancy Check (C++)
 *
 * A CRC treats a message as a polynomial over GF(2), where adding is XOR: the bits 1101 are
 * x^3 + x^2 + 1. To protect a message M(x) with a generator G(x) of degree r, append r zero bits,
 * divide by G(x) and keep the remainder: those r bits are the CRC. The codeword is then a
 * multiple of G(x), and a nonzero remainder at the receiver means the data changed.
 *
 * The same three steps as the Python and Go versions:
 * - longDivision: the teaching form, on bits, the generator XORed in under every leading 1;
 * - shiftRegister: the same remainder from an r-bit register, one message bit per clock;
 * - the parametrised CRC of the Rocksoft model (width, poly, init, refin, refout, xorout): the
 *   Crc class and checksum, bit by bit; and CRC-32 (zlib, gzip, PNG, Ethernet) bitwise and with
 *   a 256-entry table, plus crc32Forge, which finds the 4 bytes that give any chosen CRC-32.
 *
 * Bits are written highest power first and a generator includes its leading x^r term (1011 is
 * x^3 + x + 1). CrcParams::poly leaves that term out: CRC-32 is width 32, poly 0x04C11DB7, and
 * 0xEDB88320 is the same polynomial reflected. Widths run from 1 to 64: the register is a
 * uint64_t, the mask of a 64-bit CRC is ~0 (1 << 64 would be undefined behaviour), and a poly,
 * init, xorout or check wider than the CRC is reported, not masked. Invalid input throws
 * std::invalid_argument.
 */

#include <array>
#include <cstdint>
#include <cstdio>
#include <iostream>
#include <stdexcept>
#include <string>
#include <string_view>
#include <vector>

constexpr int kMaxWidth = 64;
// CRC-32 without its x^32 term: normal form (highest power first) and reflected.
constexpr uint32_t kCrc32Poly = 0x04C11DB7u;
constexpr uint32_t kCrc32PolyReflected = 0xEDB88320u;

/** The result of longDivision; both written highest power first. */
struct Division {
    // One bit per message bit: 1 where the generator was XORed in under that bit.
    std::vector<int> quotient;
    // The r bits left after the last subtraction: the CRC.
    std::vector<int> remainder;
};

/** A CRC in the Rocksoft model, the format of the catalogue of standard CRCs. */
struct CrcParams {
    std::string name;
    int width;        // 1 to 64
    uint64_t poly;    // the generator without its x^width term
    uint64_t init;    // the register before the first bit
    bool refin;       // read each byte from its lowest bit
    bool refout;      // reverse the register before the final XOR
    uint64_t xorout;  // XORed into the register at the end
    uint64_t check;   // the published CRC of "123456789"; not used to compute
};

const CrcParams kCrc5Usb{"CRC-5/USB", 5, 0x05, 0x1F, true, true, 0x1F, 0x19};
const CrcParams kCrc8Smbus{"CRC-8/SMBUS", 8, 0x07, 0x00, false, false, 0x00, 0xF4};
const CrcParams kCrc16Arc{"CRC-16/ARC", 16, 0x8005, 0x0000, true, true, 0x0000, 0xBB3D};
const CrcParams kCrc16CcittFalse{"CRC-16/CCITT-FALSE", 16, 0x1021, 0xFFFF, false, false, 0x0000, 0x29B1};
const CrcParams kCrc16Xmodem{"CRC-16/XMODEM", 16, 0x1021, 0x0000, false, false, 0x0000, 0x31C3};
const CrcParams kCrc32{"CRC-32", 32, kCrc32Poly, 0xFFFFFFFF, true, true, 0xFFFFFFFF, 0xCBF43926};
const CrcParams kCrc32Bzip2{"CRC-32/BZIP2", 32, kCrc32Poly, 0xFFFFFFFF, false, false, 0xFFFFFFFF, 0xFC891918};
const CrcParams kCrc32c{"CRC-32C", 32, 0x1EDC6F41, 0xFFFFFFFF, true, true, 0xFFFFFFFF, 0xE3069283};
const CrcParams kCrc64Xz{"CRC-64/XZ", 64, 0x42F0E1EBA9EA3693ULL, 0xFFFFFFFFFFFFFFFFULL, true, true, 0xFFFFFFFFFFFFFFFFULL, 0x995DC9BBDF1939FAULL};
const std::vector<CrcParams> kStandards = {kCrc5Usb, kCrc8Smbus, kCrc16Arc, kCrc16CcittFalse, kCrc16Xmodem, kCrc32, kCrc32Bzip2, kCrc32c, kCrc64Xz};

namespace crc_detail {

/** 0x1FF: the form the Python and Go messages use. */
inline std::string hexOf(uint64_t value) {
    char buf[24];
    std::snprintf(buf, sizeof buf, "0x%llX", static_cast<unsigned long long>(value));
    return buf;
}

inline void checkBits(const std::vector<int>& bits, const char* what) {
    for (size_t i = 0; i < bits.size(); i++) {
        if (bits[i] != 0 && bits[i] != 1) {
            throw std::invalid_argument(std::string(what) + "[" + std::to_string(i) + "] = " + std::to_string(bits[i]) +
                                        " is not a bit: every bit must be 0 or 1");
        }
    }
}

/** The bits first, then the length (degree 1 or more), then the leading 1. */
inline void checkGenerator(const std::vector<int>& generator) {
    checkBits(generator, "generator");
    if (generator.size() < 2) {
        throw std::invalid_argument("the generator has " + std::to_string(generator.size()) +
                                    " bits, but a generator needs at least 2 (degree 1 or more)");
    }
    if (generator[0] != 1) {
        throw std::invalid_argument("the generator starts with 0, but its first bit is the x^" + std::to_string(generator.size() - 1) +
                                    " term and must be 1");
    }
}

inline void checkWidth(int width) {
    if (width < 1 || width > kMaxWidth) {
        throw std::invalid_argument("width = " + std::to_string(width) + ": a CRC here is 1 to " + std::to_string(kMaxWidth) + " bits wide");
    }
}

/** A value wider than the CRC is reported instead of masked. Assumes a checked width. */
inline void checkFits(uint64_t value, int width, const char* what) {
    if (width < 64 && (value >> width) != 0) {
        throw std::invalid_argument(std::string(what) + " = " + hexOf(value) + " does not fit in " + std::to_string(width) + " bits");
    }
}

/** All ones in the low width bits; width 64 is handled apart, since 1 << 64 is undefined. */
inline uint64_t maskOf(int width) { return width == 64 ? ~uint64_t{0} : (uint64_t{1} << width) - 1; }

/** One clock of the register: the bit falling out of the top, XORed with the incoming bit,
 *  decides whether poly is XORed in after the shift. */
inline uint64_t shiftIn(uint64_t reg, int bit, uint64_t top, uint64_t mask, uint64_t poly) {
    const int feedback = ((reg & top) != 0 ? 1 : 0) ^ bit;
    reg = (reg << 1) & mask;
    return feedback ? reg ^ poly : reg;
}

/** One clock of the reflected CRC-32 register: shift right, XOR 0xEDB88320 if a 1 fell out. */
inline uint32_t reflectedStep(uint32_t reg) { return (reg & 1u) ? (reg >> 1) ^ kCrc32PolyReflected : reg >> 1; }

}  // namespace crc_detail

/**
 * Divide message(x) * x^r by generator(x) over GF(2), on bits: O(n r). The message gets r zeros
 * appended; for each message bit from the left, a running 1 means XOR the generator in under it
 * (quotient bit 1), a 0 means skip it. The r bits left are the remainder, the CRC. Throws
 * std::invalid_argument for a value other than 0 or 1, a generator shorter than 2 bits or one
 * that does not start with 1 (the generator is checked first).
 */
inline Division longDivision(const std::vector<int>& message, const std::vector<int>& generator) {
    crc_detail::checkGenerator(generator);
    crc_detail::checkBits(message, "message");
    const size_t r = generator.size() - 1;
    const size_t n = message.size();
    std::vector<int> bits(message);
    bits.resize(n + r, 0);
    Division out;
    out.quotient.assign(n, 0);
    for (size_t i = 0; i < n; i++) {
        if (bits[i] == 1) {
            out.quotient[i] = 1;
            for (size_t j = 0; j <= r; j++) bits[i + j] ^= generator[j];
        }
    }
    out.remainder.assign(bits.begin() + static_cast<std::ptrdiff_t>(n), bits.end());
    return out;
}

/**
 * The same remainder from an r-bit register, one message bit per clock and no zeros appended:
 * O(n). Generators of degree 1 to 64. Throws like longDivision, and for a degree above 64.
 */
inline std::vector<int> shiftRegister(const std::vector<int>& message, const std::vector<int>& generator) {
    crc_detail::checkGenerator(generator);
    crc_detail::checkBits(message, "message");
    const int r = static_cast<int>(generator.size()) - 1;
    if (r > kMaxWidth) {
        throw std::invalid_argument("the generator has degree " + std::to_string(r) + ", but the register holds at most 64 bits");
    }
    uint64_t poly = 0;
    for (size_t j = 1; j < generator.size(); j++) poly = (poly << 1) | static_cast<uint64_t>(generator[j]);
    const uint64_t top = uint64_t{1} << (r - 1);
    const uint64_t mask = crc_detail::maskOf(r);
    uint64_t reg = 0;
    for (int bit : message) reg = crc_detail::shiftIn(reg, bit, top, mask, poly);
    std::vector<int> out(static_cast<size_t>(r));
    for (int i = 0; i < r; i++) out[static_cast<size_t>(i)] = static_cast<int>((reg >> (r - 1 - i)) & 1u);
    return out;
}

/** The low width bits of value in the opposite order. Throws for a width outside 1..64 or a
 *  value that does not fit in width bits. */
inline uint64_t reflect(uint64_t value, int width) {
    crc_detail::checkWidth(width);
    crc_detail::checkFits(value, width, "value");
    uint64_t out = 0;
    for (int i = 0; i < width; i++) {
        out = (out << 1) | (value & 1u);
        value >>= 1;
    }
    return out;
}

/**
 * A running CRC with any parameters: update with data in pieces, read value() at any time.
 * One clock per bit, O(8 n). Throws std::invalid_argument for a width outside 1..64 or a poly,
 * init, xorout or check that does not fit in width bits.
 */
class Crc {
public:
    explicit Crc(const CrcParams& params) : params_(params) {
        crc_detail::checkWidth(params.width);
        crc_detail::checkFits(params.poly, params.width, "poly");
        crc_detail::checkFits(params.init, params.width, "init");
        crc_detail::checkFits(params.xorout, params.width, "xorout");
        crc_detail::checkFits(params.check, params.width, "check");
        top_ = uint64_t{1} << (params.width - 1);
        mask_ = crc_detail::maskOf(params.width);
        reg_ = params.init;
    }

    /** Feed bytes; returns *this, so calls chain. */
    Crc& update(std::string_view data) {
        for (char c : data) {
            unsigned byte = static_cast<unsigned char>(c);
            if (params_.refin) byte = static_cast<unsigned>(reflect(byte, 8));
            for (int i = 7; i >= 0; i--) reg_ = crc_detail::shiftIn(reg_, static_cast<int>((byte >> i) & 1u), top_, mask_, params_.poly);
        }
        return *this;
    }

    /** The CRC of everything fed so far; the running state does not change. */
    uint64_t value() const { return (params_.refout ? reflect(reg_, params_.width) : reg_) ^ params_.xorout; }

    const CrcParams& params() const { return params_; }

private:
    CrcParams params_;
    uint64_t top_ = 0;
    uint64_t mask_ = 0;
    uint64_t reg_ = 0;
};

/** The CRC of data with the given parameters: Crc(params).update(data).value(). */
inline uint64_t checksum(std::string_view data, const CrcParams& params) { return Crc(params).update(data).value(); }

/** table[i] is the register after 8 clocks starting from i. O(256 * 8). */
inline std::array<uint32_t, 256> makeCrc32Table() {
    std::array<uint32_t, 256> table{};
    for (uint32_t i = 0; i < 256; i++) {
        uint32_t reg = i;
        for (int k = 0; k < 8; k++) reg = crc_detail::reflectedStep(reg);
        table[i] = reg;
    }
    return table;
}

const std::array<uint32_t, 256> kCrc32Table = makeCrc32Table();

namespace crc_detail {
/** The top byte of kCrc32Table[i] is different for every i, so it names i. */
inline std::array<uint8_t, 256> makeIndexOfTop() {
    std::array<uint8_t, 256> out{};
    for (int i = 0; i < 256; i++) out[kCrc32Table[static_cast<size_t>(i)] >> 24] = static_cast<uint8_t>(i);
    return out;
}
const std::array<uint8_t, 256> kIndexOfTop = makeIndexOfTop();
}  // namespace crc_detail

/**
 * CRC-32 one bit at a time, O(8 n): the register starts at crc XOR 0xFFFFFFFF, takes each byte
 * into its low bits and clocks 8 times; the result is the register XOR 0xFFFFFFFF. crc is the
 * CRC of the data before, so crc32Bitwise(b, crc32Bitwise(a)) == crc32Bitwise(a + b).
 */
inline uint32_t crc32Bitwise(std::string_view data, uint32_t crc = 0) {
    uint32_t reg = crc ^ 0xFFFFFFFFu;
    for (char c : data) {
        reg ^= static_cast<unsigned char>(c);
        for (int k = 0; k < 8; k++) reg = crc_detail::reflectedStep(reg);
    }
    return reg ^ 0xFFFFFFFFu;
}

/** CRC-32 with one table lookup per byte, O(n); equal to crc32Bitwise. */
inline uint32_t crc32TableDriven(std::string_view data, uint32_t crc = 0) {
    uint32_t reg = crc ^ 0xFFFFFFFFu;
    for (char c : data) reg = (reg >> 8) ^ kCrc32Table[(reg ^ static_cast<unsigned char>(c)) & 0xFFu];
    return reg ^ 0xFFFFFFFFu;
}

/**
 * The 4 bytes that, appended to prefix, make the CRC-32 equal target: run four zero-byte table
 * steps backwards from the target register (the top byte of an entry names its index), then
 * XOR with the register after the prefix. O(len(prefix)).
 */
inline std::string crc32Forge(std::string_view prefix, uint32_t target) {
    const uint32_t start = crc32TableDriven(prefix) ^ 0xFFFFFFFFu;
    uint32_t reg = target ^ 0xFFFFFFFFu;
    for (int k = 0; k < 4; k++) {
        const uint32_t index = crc_detail::kIndexOfTop[reg >> 24];
        reg = ((reg ^ kCrc32Table[index]) << 8) | index;
    }
    const uint32_t p = reg ^ start;
    std::string out(4, '\0');
    for (int k = 0; k < 4; k++) out[static_cast<size_t>(k)] = static_cast<char>((p >> (8 * k)) & 0xFFu);
    return out;
}

#ifndef IS_TEST_BUILD
namespace {
std::string bitsText(const std::vector<int>& bits) {
    std::string out;
    for (int b : bits) out += static_cast<char>('0' + b);
    return out;
}

std::vector<int> bitsOf(const std::string& s) {
    std::vector<int> out;
    for (char c : s) out.push_back(c - '0');
    return out;
}

std::string hexPadded(uint64_t value, int width) {
    char buf[24];
    std::snprintf(buf, sizeof buf, "0x%0*llX", (width + 3) / 4, static_cast<unsigned long long>(value));
    return buf;
}
}  // namespace

int main() {
    const std::vector<int> message = bitsOf("11010011101100");
    const std::vector<int> generator = bitsOf("1011");
    const Division div = longDivision(message, generator);
    std::cout << "long division: " << bitsText(message) << " + 000 divided by 1011 -> quotient " << bitsText(div.quotient)
              << ", remainder " << bitsText(div.remainder) << "\n";
    std::cout << "shift register: remainder " << bitsText(shiftRegister(message, generator)) << "\n";

    const std::string data = "123456789";
    std::cout << "CRC-32 of \"123456789\": bitwise " << hexPadded(crc32Bitwise(data), 32) << ", table-driven "
              << hexPadded(crc32TableDriven(data), 32) << "\n";
    for (const CrcParams& p : kStandards) {
        std::cout << p.name << ": check " << hexPadded(checksum(data, p), p.width) << " (published " << hexPadded(p.check, p.width)
                  << ")\n";
    }
    std::cout << "in two pieces: " << hexPadded(crc32TableDriven("56789", crc32TableDriven("1234")), 32) << "\n";

    const std::string sent = "Pay Alice 100 euros.";
    const std::string prefix = "Pay Mallory 900 euros.";
    const std::string forged = prefix + crc32Forge(prefix, crc32TableDriven(sent));
    std::cout << "\"" << sent << "\" and the forged message both have CRC-32 " << hexPadded(crc32TableDriven(sent), 32) << " "
              << hexPadded(crc32TableDriven(forged), 32) << "\n";
    return 0;
}
#endif
