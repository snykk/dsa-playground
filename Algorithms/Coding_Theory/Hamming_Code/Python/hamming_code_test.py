"""
Unit tests for the Hamming code: the bit convention, encode against a reference built group by
group, every single and double error on every codeword of Hamming(7, 4) and of the extended
(8, 4) code, every single-bit error for each r from 2 to 12, the minimum distance by brute
force, the rate, the edge cases and the work (one pass over the word per encode and decode).
"""

import itertools
import random
import unittest
from fractions import Fraction

import hamming_code as module
from hamming_code import MAX_R, MIN_R, HammingCode, Status


def bits(s):
    return [int(c) for c in s]


def text(bs):
    return "".join(str(b) for b in bs)


def first_position(code):
    return 0 if code.extended else 1


def flipped(code, word, positions):
    """A copy of word with the bits at the given positions flipped."""
    out = list(word)
    for p in positions:
        out[p - first_position(code)] ^= 1
    return out


def reference_encode(r, data, extended):
    """Encode from the definition, one parity group at a time: parity bit 2^j is the XOR of
    the data bits whose position has bit j set. No syndrome trick."""
    n = 2**r - 1
    powers = {2**j for j in range(r)}
    data_positions = [p for p in range(1, n + 1) if p not in powers]
    at = dict(zip(data_positions, data))
    for j in range(r):
        at[2**j] = sum(at[q] for q in data_positions if q >> j & 1) % 2
    plain = [at[p] for p in range(1, n + 1)]
    return [sum(plain) % 2] + plain if extended else plain


def group_checks(code, word):
    """Bit j is 1 when group j (the positions 1..n with bit j set) holds an odd number of 1s."""
    first = first_position(code)
    out = 0
    for j in range(code.r):
        ones = sum(word[p - first] for p in range(1, code.n + 1) if p >> j & 1)
        out |= (ones % 2) << j
    return out


def all_data(k):
    return [list(d) for d in itertools.product((0, 1), repeat=k)]


def distance(a, b):
    return sum(x != y for x, y in zip(a, b))


# The cases the C++ and Go tests pin, all computed by this module: (r, extended, data, flips,
# codeword, status, position or -1, decoded data or "" for none, syndrome, overall). The flips
# are positions: 1..n for plain Hamming, 0..n for SECDED.
PINNED = [
    (3, False, "1011", [], "0110011", "no error", -1, "1011", 0, 0),
    (3, False, "1011", [5], "0110011", "corrected", 5, "1011", 5, 0),
    (3, False, "1011", [1], "0110011", "corrected", 1, "1011", 1, 0),
    (3, False, "1011", [7], "0110011", "corrected", 7, "1011", 7, 0),
    (3, False, "1011", [2, 6], "0110011", "corrected", 4, "1001", 4, 0),
    (3, False, "1011", [1, 2], "0110011", "corrected", 3, "0011", 3, 0),
    (3, False, "1011", [3, 5, 6], "0110011", "no error", -1, "0101", 0, 0),
    (3, False, "0000", [4], "0000000", "corrected", 4, "0000", 4, 0),
    (3, False, "1111", [3], "1111111", "corrected", 3, "1111", 3, 0),
    (3, True, "1011", [], "00110011", "no error", -1, "1011", 0, 0),
    (3, True, "1011", [0], "00110011", "corrected", 0, "1011", 0, 1),
    (3, True, "1011", [5], "00110011", "corrected", 5, "1011", 5, 1),
    (3, True, "1011", [2, 6], "00110011", "double error", -1, "", 4, 0),
    (3, True, "1011", [0, 7], "00110011", "double error", -1, "", 7, 0),
    (3, True, "1011", [1, 2, 3], "00110011", "corrected", 0, "0011", 0, 1),
    (3, True, "1011", [0, 1, 2, 3], "00110011", "no error", -1, "0011", 0, 0),
    (3, True, "0000", [6], "00000000", "corrected", 6, "0000", 6, 1),
    (2, False, "0", [], "000", "no error", -1, "0", 0, 0),
    (2, False, "1", [2], "111", "corrected", 2, "1", 2, 0),
    (2, False, "1", [1, 3], "111", "corrected", 2, "0", 2, 0),
    (2, True, "1", [0], "1111", "corrected", 0, "1", 0, 1),
    (2, True, "1", [1, 3], "1111", "double error", -1, "", 2, 0),
    (4, False, "10110011100", [11], "001001110011100", "corrected", 11, "10110011100", 11, 0),
    (4, False, "11111111111", [8, 9], "111111111111111", "corrected", 1, "11110111111", 1, 0),
    (4, True, "10110011100", [15], "1001001110011100", "corrected", 15, "10110011100", 15, 1),
    (4, True, "10110011100", [3, 12], "1001001110011100", "double error", -1, "", 15, 0),
    (5, False, "11111111111111111111111111", [31], "1111111111111111111111111111111", "corrected", 31, "11111111111111111111111111", 31, 0),
    (5, True, "00000000000000000000000000", [16, 17], "00000000000000000000000000000000", "double error", -1, "", 1, 0),
    (5, True, "00111001010111000111100100", [1], "01100011110010100111000111100100", "corrected", 1, "00111001010111000111100100", 1, 1),
    (3, True, "1111", [3, 5], "11111111", "double error", -1, "", 6, 0),
    (3, False, "1110", [], "0010110", "no error", -1, "1110", 0, 0),
    (3, True, "0001", [], "01101001", "no error", -1, "0001", 0, 0),
    (2, True, "0", [3], "0000", "corrected", 3, "0", 3, 1),
    (4, False, "00000011110", [6], "000100000011110", "corrected", 6, "00000011110", 6, 0),
    (2, False, "1", [1, 2, 3], "111", "no error", -1, "0", 0, 0),
    (2, False, "1", [1], "111", "corrected", 1, "1", 1, 0),
    (2, True, "0", [2], "0000", "corrected", 2, "0", 2, 1),
    (5, False, "11000010000111100110110010", [3], "1010100100100001111100110110010", "corrected", 3, "11000010000111100110110010", 3, 0),
    (4, False, "00000111110", [3], "010100010111110", "corrected", 3, "00000111110", 3, 0),
    (3, True, "0101", [2, 7], "10100101", "double error", -1, "", 5, 0),
    (4, False, "00100110111", [3], "110001010110111", "corrected", 3, "00100110111", 3, 0),
    (4, False, "00100101010", [8, 11], "010101010101010", "corrected", 3, "10100111010", 3, 0),
    (2, True, "0", [1], "0000", "corrected", 1, "0", 1, 1),
    (4, False, "00101110111", [5, 14], "010001001110111", "corrected", 11, "01101100101", 11, 0),
]


class TestConvention(unittest.TestCase):
    def test_hamming_7_4_positions(self):
        code = HammingCode(3)
        self.assertEqual((code.r, code.n, code.k, code.length), (3, 7, 4, 7))
        self.assertEqual(code.parity_positions, [1, 2, 4])
        self.assertEqual(code.data_positions, [3, 5, 6, 7])
        self.assertEqual(code.name, "Hamming(7, 4)")
        self.assertEqual(HammingCode(3, extended=True).name, "extended Hamming(8, 4)")
        self.assertEqual(HammingCode().name, "Hamming(7, 4)")

    def test_parameters_for_every_r(self):
        for r in range(MIN_R, MAX_R + 1):
            for extended in (False, True):
                code = HammingCode(r, extended)
                n = 2**r - 1
                self.assertEqual((code.n, code.k), (n, 2**r - r - 1))
                self.assertEqual(code.length, n + 1 if extended else n)
                self.assertEqual(code.parity_positions, [2**j for j in range(r)])
                self.assertEqual(code.data_positions, sorted(set(range(1, n + 1)) - set(code.parity_positions)))
                self.assertEqual(len(code.data_positions), code.k)

    def test_worked_example(self):
        self.assertEqual(HammingCode(3).encode([1, 0, 1, 1]), [0, 1, 1, 0, 0, 1, 1])
        self.assertEqual(HammingCode(3, True).encode([1, 0, 1, 1]), [0, 0, 1, 1, 0, 0, 1, 1])

    def test_extended_word_is_the_overall_bit_then_the_plain_word(self):
        rng = random.Random(1)
        for r in range(MIN_R, MAX_R + 1):
            data = [rng.randint(0, 1) for _ in range(HammingCode(r).k)]
            plain = HammingCode(r).encode(data)
            self.assertEqual(HammingCode(r, True).encode(data), [sum(plain) % 2] + plain)

    def test_encode_matches_the_group_by_group_reference(self):
        for r in (2, 3, 4):
            for extended in (False, True):
                code = HammingCode(r, extended)
                for data in all_data(code.k):
                    self.assertEqual(code.encode(data), reference_encode(r, data, extended), (r, data))
        rng = random.Random(2)
        for r in range(5, MAX_R + 1):
            for extended in (False, True):
                code = HammingCode(r, extended)
                for _ in range(3 if r > 9 else 10):
                    data = [rng.randint(0, 1) for _ in range(code.k)]
                    self.assertEqual(code.encode(data), reference_encode(r, data, extended), r)

    def test_a_codeword_passes_every_group_check(self):
        rng = random.Random(3)
        for r in range(MIN_R, 9):
            for extended in (False, True):
                code = HammingCode(r, extended)
                word = code.encode([rng.randint(0, 1) for _ in range(code.k)])
                self.assertEqual(group_checks(code, word), 0)
                self.assertEqual(code.syndrome(word), 0)
                if extended:
                    self.assertEqual(sum(word) % 2, 0)

    def test_failing_groups_add_up_to_the_syndrome(self):
        # Group j fails exactly when bit j of the syndrome is 1, for any word at all, so the
        # positions 2^j of the failing parity bits add up to the syndrome.
        rng = random.Random(4)
        for r in range(MIN_R, 8):
            for extended in (False, True):
                code = HammingCode(r, extended)
                for _ in range(40):
                    word = [rng.randint(0, 1) for _ in range(code.length)]
                    failing = group_checks(code, word)
                    self.assertEqual(code.syndrome(word), failing)
                    self.assertEqual(code.decode(word).syndrome, sum(p for p in code.parity_positions if failing & p))


class TestHamming74Exhaustive(unittest.TestCase):
    """Every one of the 16 codewords of Hamming(7, 4)."""

    code = HammingCode(3)

    def test_clean_words(self):
        for data in all_data(4):
            res = self.code.decode(self.code.encode(data))
            self.assertEqual(res, (Status.NO_ERROR, None, data, 0, 0))

    def test_every_single_bit_error_is_corrected(self):
        for data in all_data(4):
            sent = self.code.encode(data)
            for p in range(1, 8):
                res = self.code.decode(flipped(self.code, sent, [p]))
                self.assertEqual(res, (Status.CORRECTED, p, data, p, 0), (data, p))

    def test_every_double_error_is_miscorrected(self):
        # Two flips at p and q give the syndrome p ^ q, a third position: the decoder flips it,
        # lands on the codeword at distance 3 that holds all three flips, and returns wrong data.
        for data in all_data(4):
            sent = self.code.encode(data)
            for p, q in itertools.combinations(range(1, 8), 2):
                res = self.code.decode(flipped(self.code, sent, [p, q]))
                self.assertEqual((res.status, res.position, res.syndrome), (Status.CORRECTED, p ^ q, p ^ q))
                self.assertNotEqual(res.data, data, (data, p, q))
                landed = self.code.encode(res.data)
                self.assertEqual(landed, flipped(self.code, sent, [p, q, p ^ q]))
                self.assertEqual(distance(landed, sent), 3)

    def test_three_flips_always_give_wrong_data(self):
        undetected = 0
        for data in all_data(4):
            sent = self.code.encode(data)
            for flips in itertools.combinations(range(1, 8), 3):
                res = self.code.decode(flipped(self.code, sent, flips))
                self.assertNotEqual(res.data, data)
                undetected += res.status is Status.NO_ERROR
        # Three flips at positions that XOR to 0 (7 of the 35 triples) form a codeword: no error is seen.
        self.assertEqual(undetected, 16 * 7)


class TestExtended84Exhaustive(unittest.TestCase):
    """Every one of the 16 codewords of the extended (8, 4) code (SECDED)."""

    code = HammingCode(3, extended=True)

    def test_clean_words(self):
        for data in all_data(4):
            word = self.code.encode(data)
            self.assertEqual(sum(word) % 2, 0)
            self.assertEqual(self.code.decode(word), (Status.NO_ERROR, None, data, 0, 0))

    def test_every_single_bit_error_is_corrected(self):
        for data in all_data(4):
            sent = self.code.encode(data)
            for p in range(0, 8):
                res = self.code.decode(flipped(self.code, sent, [p]))
                self.assertEqual(res, (Status.CORRECTED, p, data, p, 1), (data, p))

    def test_every_double_bit_error_is_detected(self):
        for data in all_data(4):
            sent = self.code.encode(data)
            for p, q in itertools.combinations(range(0, 8), 2):
                res = self.code.decode(flipped(self.code, sent, [p, q]))
                self.assertEqual(res, (Status.DOUBLE_ERROR, None, None, p ^ q, 0), (data, p, q))

    def test_three_flips_are_miscorrected(self):
        for data in all_data(4):
            sent = self.code.encode(data)
            for a, b, c in itertools.combinations(range(0, 8), 3):
                res = self.code.decode(flipped(self.code, sent, [a, b, c]))
                self.assertEqual((res.status, res.position, res.overall), (Status.CORRECTED, a ^ b ^ c, 1))
                self.assertNotEqual(res.data, data)

    def test_four_flips_are_detected_unless_they_form_a_codeword(self):
        outcomes = {Status.NO_ERROR: 0, Status.DOUBLE_ERROR: 0}
        sent = self.code.encode([1, 0, 1, 1])
        for flips in itertools.combinations(range(0, 8), 4):
            res = self.code.decode(flipped(self.code, sent, flips))
            outcomes[res.status] += 1
        # The extended (8, 4) code has 14 codewords of weight 4: those 14 patterns go unseen.
        self.assertEqual(outcomes, {Status.NO_ERROR: 14, Status.DOUBLE_ERROR: 56})


class TestGeneralCode(unittest.TestCase):
    def test_every_codeword_and_single_error_for_r_up_to_4(self):
        for r in (2, 3, 4):
            for extended in (False, True):
                code = HammingCode(r, extended)
                first = first_position(code)
                seen = set()
                for data in all_data(code.k):
                    sent = code.encode(data)
                    seen.add(tuple(sent))
                    self.assertEqual(code.decode(sent).status, Status.NO_ERROR)
                    for p in range(first, code.n + 1):
                        res = code.decode(flipped(code, sent, [p]))
                        self.assertEqual((res.status, res.position, res.data), (Status.CORRECTED, p, data))
                self.assertEqual(len(seen), 2**code.k)  # encode is one-to-one

    def test_every_double_error_is_detected_for_r_up_to_4(self):
        for r in (2, 3, 4):
            code = HammingCode(r, True)
            for data in all_data(code.k):
                sent = code.encode(data)
                for p, q in itertools.combinations(range(0, code.n + 1), 2):
                    res = code.decode(flipped(code, sent, [p, q]))
                    self.assertIs(res.status, Status.DOUBLE_ERROR)
                    self.assertIsNone(res.data)

    def test_r_5_every_single_and_double_error_on_sampled_codewords(self):
        rng = random.Random(5)
        plain, secded = HammingCode(5), HammingCode(5, True)
        for _ in range(25):
            data = [rng.randint(0, 1) for _ in range(26)]
            sent, sent_ext = plain.encode(data), secded.encode(data)
            for p in range(1, 32):
                self.assertEqual(plain.decode(flipped(plain, sent, [p]))[:3], (Status.CORRECTED, p, data))
            for p in range(0, 32):
                self.assertEqual(secded.decode(flipped(secded, sent_ext, [p]))[:3], (Status.CORRECTED, p, data))
            for p, q in itertools.combinations(range(0, 32), 2):
                self.assertIs(secded.decode(flipped(secded, sent_ext, [p, q])).status, Status.DOUBLE_ERROR)

    def test_every_single_error_for_every_r(self):
        # 2^k codewords are too many past r = 4, so each r gets seeded random codewords, and
        # every position of each is flipped in turn.
        rng = random.Random(6)
        for r in range(MIN_R, MAX_R + 1):
            for extended in (False, True):
                code = HammingCode(r, extended)
                first = first_position(code)
                for _ in range(1 if r >= 10 else 3):
                    data = [rng.randint(0, 1) for _ in range(code.k)]
                    sent = code.encode(data)
                    for p in range(first, code.n + 1):
                        res = code.decode(flipped(code, sent, [p]))
                        if res[:3] != (Status.CORRECTED, p, data):
                            self.fail(f"r = {r}, extended = {extended}, position {p}: {res[:2]}")

    def test_sampled_double_errors_for_every_r(self):
        rng = random.Random(7)
        for r in range(MIN_R, MAX_R + 1):
            code = HammingCode(r, True)
            plain = HammingCode(r)
            data = [rng.randint(0, 1) for _ in range(code.k)]
            sent, sent_plain = code.encode(data), plain.encode(data)
            for _ in range(60):
                p, q = rng.sample(range(0, code.n + 1), 2)
                self.assertEqual(code.decode(flipped(code, sent, [p, q]))[:3], (Status.DOUBLE_ERROR, None, None))
                p, q = rng.sample(range(1, code.n + 1), 2)
                res = plain.decode(flipped(plain, sent_plain, [p, q]))
                self.assertEqual((res.status, res.position), (Status.CORRECTED, p ^ q))
                self.assertNotEqual(res.data, data)


class TestMinimumDistance(unittest.TestCase):
    """The smallest distance between two codewords, by comparing every pair."""

    def minimum_distance(self, code):
        words = [int(text(code.encode(d)), 2) for d in all_data(code.k)]
        return min(bin(a ^ b).count("1") for a, b in itertools.combinations(words, 2))

    def test_plain_hamming_has_distance_3(self):
        for r in (2, 3, 4):
            self.assertEqual(self.minimum_distance(HammingCode(r)), 3, r)

    def test_secded_has_distance_4(self):
        for r in (2, 3, 4):
            self.assertEqual(self.minimum_distance(HammingCode(r, True)), 4, r)

    def test_weights_of_hamming_7_4(self):
        weights = sorted(sum(HammingCode(3).encode(d)) for d in all_data(4))
        self.assertEqual(weights, [0] + [3] * 7 + [4] * 7 + [7])
        weights = sorted(sum(HammingCode(3, True).encode(d)) for d in all_data(4))
        self.assertEqual(weights, [0] + [4] * 14 + [8])


class TestRate(unittest.TestCase):
    def test_rate_for_every_r(self):
        previous = 0
        for r in range(MIN_R, MAX_R + 1):
            plain, secded = HammingCode(r), HammingCode(r, True)
            self.assertEqual(Fraction(plain.rate).limit_denominator(10**6), Fraction(2**r - r - 1, 2**r - 1))
            self.assertEqual(Fraction(secded.rate).limit_denominator(10**6), Fraction(2**r - r - 1, 2**r))
            self.assertAlmostEqual(plain.rate, plain.k / plain.n)
            self.assertGreater(plain.rate, previous)
            self.assertLess(secded.rate, plain.rate)
            previous = plain.rate

    def test_known_rates(self):
        self.assertAlmostEqual(HammingCode(2).rate, 1 / 3)
        self.assertAlmostEqual(HammingCode(3).rate, 4 / 7)
        self.assertAlmostEqual(HammingCode(3, True).rate, 0.5)
        self.assertAlmostEqual(HammingCode(12).rate, 4083 / 4095)
        self.assertGreater(HammingCode(12).rate, 0.997)


class TestEdgeCases(unittest.TestCase):
    def test_r_outside_the_supported_range(self):
        for r in (1, 0, -1, 13, 64, 1000):
            with self.assertRaisesRegex(ValueError, r"supports r from 2 to 12 \(codewords of 3 to 4095 bits\)"):
                HammingCode(r)
            with self.assertRaises(ValueError):
                HammingCode(r, True)

    def test_r_that_is_not_an_int(self):
        for r in (3.0, "3", None):
            with self.assertRaises(TypeError):
                HammingCode(r)

    def test_data_of_the_wrong_length(self):
        code = HammingCode(3)
        for data in ([], [1, 0, 1], [1, 0, 1, 1, 0], [1, 0, 1, 1, 0, 1, 1]):
            with self.assertRaisesRegex(ValueError, rf"data has {len(data)} bits, but Hamming\(7, 4\) takes 4"):
                code.encode(data)

    def test_values_that_are_not_bits(self):
        code = HammingCode(3)
        for bad in (2, -1, 1.0, None, "1"):
            with self.assertRaisesRegex(ValueError, r"data\[2\] = .* is not a bit: every bit must be 0 or 1"):
                code.encode([1, 0, bad, 1])

    def test_the_length_is_checked_before_the_bits(self):
        with self.assertRaisesRegex(ValueError, "data has 3 bits"):
            HammingCode(3).encode([2, 2, 2])

    def test_words_of_the_wrong_length_or_with_bad_bits(self):
        plain, secded = HammingCode(3), HammingCode(3, True)
        word = plain.encode([1, 0, 1, 1])
        with self.assertRaisesRegex(ValueError, r"word has 7 bits, but extended Hamming\(8, 4\) takes 8"):
            secded.decode(word)
        with self.assertRaisesRegex(ValueError, r"word has 8 bits, but Hamming\(7, 4\) takes 7"):
            plain.decode([0] + word)
        with self.assertRaisesRegex(ValueError, r"word has 6 bits"):
            plain.syndrome(word[:6])
        with self.assertRaisesRegex(ValueError, r"word\[6\] = 3 is not a bit"):
            plain.decode(word[:6] + [3])
        with self.assertRaisesRegex(ValueError, r"word\[0\] = -1 is not a bit"):
            secded.syndrome([-1] + word)

    def test_bools_are_bits_and_the_output_is_ints(self):
        code = HammingCode(3)
        word = code.encode([True, False, True, True])
        self.assertEqual(word, [0, 1, 1, 0, 0, 1, 1])
        self.assertTrue(all(type(b) is int for b in word))
        res = code.decode([bool(b) for b in word])
        self.assertEqual(res.data, [1, 0, 1, 1])
        self.assertTrue(all(type(b) is int for b in res.data))

    def test_input_is_not_changed_and_tuples_work(self):
        code = HammingCode(3)
        received = flipped(code, code.encode([1, 0, 1, 1]), [5])
        copy = list(received)
        self.assertEqual(code.decode(tuple(received)).data, [1, 0, 1, 1])
        code.decode(received)
        self.assertEqual(received, copy)
        self.assertEqual(code.encode((1, 0, 1, 1)), [0, 1, 1, 0, 0, 1, 1])

    def test_r_2_is_the_triple_repetition_code(self):
        code = HammingCode(2)
        self.assertEqual((code.encode([0]), code.encode([1])), ([0, 0, 0], [1, 1, 1]))
        # One flip: the majority wins. Two flips: the majority is wrong, and so is the decoder.
        self.assertEqual(code.decode([1, 0, 1]).data, [1])
        self.assertEqual(code.decode([1, 0, 0]).data, [0])

    def test_syndrome_of_a_received_word(self):
        code = HammingCode(3)
        self.assertEqual(code.syndrome([0, 1, 1, 0, 1, 1, 1]), 5)
        self.assertEqual(HammingCode(3, True).syndrome([1, 0, 1, 1, 0, 0, 1, 1]), 0)


class TestWork(unittest.TestCase):
    """Counts the passes over the word, through the module-level _scan."""

    def setUp(self):
        real = module._scan
        self.calls = []

        def counted(bits, first):
            self.calls.append(len(bits))
            return real(bits, first)

        module._scan = counted
        self.addCleanup(setattr, module, "_scan", real)

    def test_one_pass_per_call_for_every_r(self):
        rng = random.Random(8)
        for r in range(MIN_R, MAX_R + 1):
            for extended in (False, True):
                code = HammingCode(r, extended)
                data = [rng.randint(0, 1) for _ in range(code.k)]
                del self.calls[:]
                word = code.encode(data)
                self.assertEqual(self.calls, [code.length], "encode reads the word once, not once per parity bit")
                del self.calls[:]
                code.decode(flipped(code, word, [code.n]))
                self.assertEqual(self.calls, [code.length], "decode reads the word once")
                del self.calls[:]
                code.syndrome(word)
                self.assertEqual(self.calls, [code.length])


class TestPinned(unittest.TestCase):
    def test_pinned_cases(self):
        self.assertGreaterEqual(len(PINNED), 40)
        for r, extended, data, flips, codeword, status, position, decoded, syndrome, overall in PINNED:
            code = HammingCode(r, extended)
            sent = code.encode(bits(data))
            self.assertEqual(text(sent), codeword)
            res = code.decode(flipped(code, sent, flips))
            got = (
                res.status.value,
                -1 if res.position is None else res.position,
                "" if res.data is None else text(res.data),
                res.syndrome,
                res.overall,
            )
            self.assertEqual(got, (status, position, decoded, syndrome, overall), (r, extended, data, flips))


if __name__ == "__main__":
    unittest.main()
