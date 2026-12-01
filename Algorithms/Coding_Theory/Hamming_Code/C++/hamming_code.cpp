/**
 * Hamming Code (C++)
 *
 * A Hamming code adds r parity bits to k = 2^r - r - 1 data bits, making a codeword of
 * n = 2^r - 1 bits, and corrects any one flipped bit. Hamming(7, 4) (r = 3) is the classic one.
 * The extended code (SECDED) adds one overall parity bit, n + 1 bits in all, and also detects
 * any two flipped bits.
 *
 * The bit convention, the same as the Python and Go versions:
 * - positions 1..n; the parity bits sit at the powers of two 1, 2, 4, ..., 2^(r-1), and the data
 *   bits fill the other positions in increasing order (data[0] at 3, data[1] at 5, ...);
 * - the parity bit at 2^j covers every position whose index has bit j set, itself included;
 * - a plain codeword is n bits, word[i] holding position i + 1; an extended codeword is n + 1
 *   bits, word[i] holding position i, with the overall parity bit at word[0].
 *
 * The syndrome is the XOR of the positions 1..n that hold a 1: 0 for a codeword, and the
 * flipped position after one flip. Encoding and decoding read the word once, in O(n).
 *
 * Supported r: 2 to 12 (kMinR to kMaxR), codewords of 3 to 4095 bits. r is checked before
 * 1 << r is formed: a shift by 64 or by a negative count is undefined behaviour in C++.
 * Invalid input throws std::invalid_argument.
 */

#include <iostream>
#include <optional>
#include <stdexcept>
#include <string>
#include <vector>

constexpr int kMinR = 2;
constexpr int kMaxR = 12;

/** What decode found. */
enum class Status { NoError, Corrected, DoubleError };

/** "no error", "corrected" or "double error": the words the Python version uses. */
inline const char* statusName(Status s) {
    switch (s) {
        case Status::NoError:
            return "no error";
        case Status::Corrected:
            return "corrected";
        default:
            return "double error";
    }
}

/** The result of HammingCode::decode. */
struct DecodeResult {
    Status status = Status::NoError;
    // The position flipped back: 1..n, or 0 for the overall bit of SECDED; -1 when no bit was
    // flipped (no error, or a double error that SECDED only detects).
    int position = -1;
    // The k data bits after the correction; empty (std::nullopt) for a detected double error.
    std::optional<std::vector<int>> data;
    // The XOR of the positions 1..n that hold a 1 in the received word.
    int syndrome = 0;
    // SECDED: the parity of all n + 1 received bits. Always 0 for plain Hamming.
    int overall = 0;
};

/** The Hamming code with r parity bits, plain or extended (SECDED). */
class HammingCode {
public:
    /** HammingCode(3) is Hamming(7, 4). Throws std::invalid_argument for r outside 2..12. */
    explicit HammingCode(int r = 3, bool extended = false) : r_(r), extended_(extended) {
        if (r < kMinR || r > kMaxR) {
            throw std::invalid_argument("r = " + std::to_string(r) + ": this code supports r from " + std::to_string(kMinR) + " to " +
                                        std::to_string(kMaxR) + " (codewords of " + std::to_string((1 << kMinR) - 1) + " to " +
                                        std::to_string((1 << kMaxR) - 1) + " bits)");
        }
        n_ = (1 << r) - 1;
        k_ = n_ - r;
        length_ = extended ? n_ + 1 : n_;
        first_ = extended ? 0 : 1;
        for (int j = 0; j < r; j++) parity_.push_back(1 << j);
        for (int p = 1; p <= n_; p++) {
            if ((p & (p - 1)) != 0) data_.push_back(p);
        }
        name_ = extended ? "extended Hamming(" + std::to_string(n_ + 1) + ", " + std::to_string(k_) + ")"
                         : "Hamming(" + std::to_string(n_) + ", " + std::to_string(k_) + ")";
    }

    int r() const { return r_; }
    int n() const { return n_; }
    int k() const { return k_; }
    bool extended() const { return extended_; }
    /** Bits in a codeword: n, or n + 1 for SECDED. */
    int length() const { return length_; }
    /** k / n, or k / (n + 1) for SECDED. */
    double rate() const { return static_cast<double>(k_) / length_; }
    /** "Hamming(7, 4)" or "extended Hamming(8, 4)". */
    const std::string& name() const { return name_; }
    /** 1, 2, 4, ..., 2^(r-1). */
    const std::vector<int>& parityPositions() const { return parity_; }
    /** The other positions of 1..n, increasing: data[i] goes to dataPositions()[i]. */
    const std::vector<int>& dataPositions() const { return data_; }

    /**
     * The codeword of k data bits, in one pass: place the data with every parity bit at 0, take
     * the syndrome, and set parity bit 2^j to its bit j. SECDED then sets word[0] so that the
     * whole word has an even number of 1s. Throws std::invalid_argument for data of the wrong
     * length or a value that is not 0 or 1.
     */
    std::vector<int> encode(const std::vector<int>& data) const {
        checkBits(data, k_, "data");
        std::vector<int> word(length_, 0);
        for (int i = 0; i < k_; i++) word[data_[i] - first_] = data[i];
        const Scan s = scan(word);
        for (int j = 0; j < r_; j++) word[(1 << j) - first_] = (s.syndrome >> j) & 1;
        if (extended_) {
            int ones = s.parity;  // the data's ones, then the parity bits' ones
            for (int j = 0; j < r_; j++) ones += (s.syndrome >> j) & 1;
            word[0] = ones & 1;
        }
        return word;
    }

    /** The XOR of the positions 1..n that hold a 1: 0 for a codeword. Throws like decode. */
    int syndrome(const std::vector<int>& word) const {
        checkBits(word, length_, "word");
        return scan(word).syndrome;
    }

    /**
     * Correct up to one flipped bit, and with SECDED detect two, in one pass. Plain Hamming
     * flips the bit the syndrome names, so two flips at p and q make it flip p ^ q and return
     * wrong data as Status::Corrected. SECDED: syndrome 0 and even parity is no error; odd
     * parity is one flip at the syndrome (0 = the overall bit); a nonzero syndrome with even
     * parity is a double error, detected and not corrected. Throws std::invalid_argument for a
     * word of the wrong length or a value that is not 0 or 1.
     */
    DecodeResult decode(const std::vector<int>& word) const {
        checkBits(word, length_, "word");
        const Scan s = scan(word);
        DecodeResult res;
        res.syndrome = s.syndrome;
        res.overall = extended_ ? s.parity : 0;
        if (extended_ && s.syndrome != 0 && s.parity == 0) {
            res.status = Status::DoubleError;
            return res;
        }
        std::vector<int> corrected = word;
        if (s.syndrome != 0 || res.overall != 0) {
            res.status = Status::Corrected;
            res.position = s.syndrome;
            corrected[s.syndrome - first_] ^= 1;
        }
        std::vector<int> data(k_);
        for (int i = 0; i < k_; i++) data[i] = corrected[data_[i] - first_];
        res.data = std::move(data);
        return res;
    }

private:
    struct Scan {
        int syndrome = 0;  // XOR of the positions holding a 1
        int parity = 0;    // the number of 1s, mod 2
    };

    /** One pass over a word whose bits[i] sits at position first_ + i. */
    Scan scan(const std::vector<int>& bits) const {
        Scan s;
        for (int i = 0; i < static_cast<int>(bits.size()); i++) {
            if (bits[i] != 0) {
                s.syndrome ^= first_ + i;
                s.parity ^= 1;
            }
        }
        return s;
    }

    /** The length first, then every value; the messages match the Python version. */
    void checkBits(const std::vector<int>& bits, int length, const char* what) const {
        if (static_cast<int>(bits.size()) != length) {
            throw std::invalid_argument(std::string(what) + " has " + std::to_string(bits.size()) + " bits, but " + name_ + " takes " +
                                        std::to_string(length));
        }
        for (size_t i = 0; i < bits.size(); i++) {
            if (bits[i] != 0 && bits[i] != 1) {
                throw std::invalid_argument(std::string(what) + "[" + std::to_string(i) + "] = " + std::to_string(bits[i]) +
                                            " is not a bit: every bit must be 0 or 1");
            }
        }
    }

    int r_;
    bool extended_;
    int n_ = 0;
    int k_ = 0;
    int length_ = 0;
    int first_ = 1;  // the position of word[0]: 1 for plain, 0 for SECDED
    std::vector<int> parity_;
    std::vector<int> data_;
    std::string name_;
};

#ifndef IS_TEST_BUILD
namespace {
std::string bitsText(const std::vector<int>& bits) {
    std::string out;
    for (int b : bits) out += static_cast<char>('0' + b);
    return out;
}
}  // namespace

int main() {
    const HammingCode code(3);
    const std::vector<int> data = {1, 0, 1, 1};
    const std::vector<int> sent = code.encode(data);
    std::cout << code.name() << ": data " << bitsText(data) << " -> codeword " << bitsText(sent) << " (positions 1..7)\n";
    std::vector<int> received = sent;
    received[5 - 1] ^= 1;
    DecodeResult res = code.decode(received);
    std::cout << "flip position 5: " << bitsText(received) << " -> syndrome " << res.syndrome << ", " << statusName(res.status) << " at "
              << res.position << ", data " << bitsText(*res.data) << "\n";

    const HammingCode secded(3, true);
    std::vector<int> twice = secded.encode(data);
    std::cout << secded.name() << ": codeword " << bitsText(twice) << " (positions 0..7)\n";
    twice[2] ^= 1;
    twice[6] ^= 1;
    res = secded.decode(twice);
    std::cout << "flip positions 2 and 6: syndrome " << res.syndrome << ", overall " << res.overall << " -> " << statusName(res.status)
              << "\n";

    std::vector<int> plain = sent;
    plain[2 - 1] ^= 1;
    plain[6 - 1] ^= 1;
    res = code.decode(plain);
    std::cout << "plain " << code.name() << ", the same two flips: " << statusName(res.status) << " at " << res.position << ", data "
              << bitsText(*res.data) << " (sent " << bitsText(data) << ")\n";

    for (int r = kMinR; r <= kMaxR; r++) {
        const HammingCode c(r);
        std::cout << "r = " << r << ": " << c.name() << ", rate " << c.rate() << "\n";
    }
    return 0;
}
#endif
