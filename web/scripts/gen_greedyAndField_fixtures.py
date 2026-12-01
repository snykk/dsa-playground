"""Generate golden fixtures for Huffman coding, job scheduling, GF(2^8), the Hamming code and the CRC from the repository's Python code.

The web visualizer re-implements five topics in TypeScript:

- web/src/viz/algorithms/huffmanCoding.ts ports build_huffman_tree, build_codes, huffman_encode and
  calculate_compression_ratio (Algorithms/Greedy/Huffman_Coding/Python/huffman_coding.py), including
  the exact moves of Python's heapq on HuffmanNode objects that compare by frequency only;
- web/src/viz/algorithms/jobScheduling.ts ports the three rules of
  Algorithms/Greedy/Job_Scheduling/Python/job_scheduling.py;
- web/src/viz/algorithms/galoisField.ts ports GF256 and _slow_multiply of
  Algorithms/Coding_Theory/Galois_Field/Python/galois_field.py;
- web/src/viz/algorithms/hammingCode.ts ports HammingCode.encode and decode of
  Algorithms/Coding_Theory/Hamming_Code/Python/hamming_code.py;
- web/src/viz/algorithms/cyclicRedundancyCheck.ts ports long_division, make_crc32_table and
  crc32_table_driven of
  Algorithms/Coding_Theory/Cyclic_Redundancy_Check/Python/cyclic_redundancy_check.py.

These fixtures pin each port to its reference:

- huffman: every heappush / heappop the real code makes (wrapped so the heap is recorded after each
  call; nodes are numbered in the order they are first pushed), which pins every tie heapq breaks,
  then the code table in dict order, the encoded bits, the ratio and the savings;
- deadline / edf / smith: the return value of each rule (ZeroDivisionError for a processing time
  of 0 in Smith's rule), with many tied profits, deadlines and ratios;
- field: the exp and log tables, _slow_multiply on random pairs and the result (or the exception)
  of every add / sub / mul / div / inv / pow of random scripts;
- hamming: for r = 2, 3 and 4, plain and SECDED, the codeword of each data word and the decode
  result (status, position, data, syndrome, overall) after zero to three flips, every case for
  r = 2 and random ones above (its own seed, so the other sections do not move), plus the
  ValueError message for data of the wrong length or with a value that is not a bit;
- crcDivision / crc32 / crc32Table / crcErrors: the quotient and remainder of long_division for
  every message of up to 6 bits by four generators and for random ones (with the empty message),
  the CRC-32 of random data from 0 to 40 bytes (crc32_table_driven, equal to crc32_bitwise and
  zlib.crc32), all 256 entries of CRC32_TABLE, and the ValueError message of bad generators; its
  own seed again.

Run from anywhere:

    python3 web/scripts/gen_greedyAndField_fixtures.py

then commit web/src/viz/algorithms/__fixtures__/greedyAndField.json. CI regenerates the file and
fails if it changed, which means the two implementations drifted.
"""

import heapq
import itertools
import json
import random
import sys
import zlib
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
for folder in (
    ROOT / "Algorithms" / "Greedy" / "Huffman_Coding" / "Python",
    ROOT / "Algorithms" / "Greedy" / "Job_Scheduling" / "Python",
    ROOT / "Algorithms" / "Coding_Theory" / "Galois_Field" / "Python",
    ROOT / "Algorithms" / "Coding_Theory" / "Hamming_Code" / "Python",
    ROOT / "Algorithms" / "Coding_Theory" / "Cyclic_Redundancy_Check" / "Python",
):
    sys.path.insert(0, str(folder))

import huffman_coding  # noqa: E402
from galois_field import GF, _slow_multiply  # noqa: E402
from cyclic_redundancy_check import CRC32_TABLE, crc32_bitwise, crc32_table_driven, long_division  # noqa: E402
from hamming_code import HammingCode  # noqa: E402
from job_scheduling import (  # noqa: E402
    job_scheduling_deadline,
    job_scheduling_earliest_deadline,
    job_scheduling_weighted_completion_time,
)

OUT = ROOT / "web" / "src" / "viz" / "algorithms" / "__fixtures__" / "greedyAndField.json"


# ---------- Huffman coding ----------


class RecordingHeapq:
    """Stands in for the heapq module inside huffman_coding: calls the real heapq, then records
    the heap. A node's number is the order in which it was first pushed (the leaves in Counter
    order, then each merged node)."""

    def __init__(self):
        self.number = {}
        self.keep = []
        self.log = []

    def heappush(self, heap, item):
        if id(item) not in self.number:
            self.number[id(item)] = len(self.keep)
            self.keep.append(item)
        heapq.heappush(heap, item)
        self.log.append(["push", self.number[id(item)], [self.number[id(n)] for n in heap]])

    def heappop(self, heap):
        item = heapq.heappop(heap)
        self.log.append(["pop", self.number[id(item)], [self.number[id(n)] for n in heap]])
        return item


def huffman_case(text):
    shim = RecordingHeapq()
    huffman_coding.heapq = shim
    try:
        encoded, codes, tree = huffman_coding.huffman_encode(text)
    finally:
        huffman_coding.heapq = heapq
    ratio, savings = huffman_coding.calculate_compression_ratio(text, encoded, codes)
    assert huffman_coding.huffman_decode(encoded, tree) == text
    return {
        "text": text,
        "log": shim.log,
        "codes": [[c, code] for c, code in codes.items()],
        "encoded": encoded,
        "ratio": ratio,
        "savings": savings,
    }


HUFFMAN_FIXED = [
    "",
    "a",
    "aaaa",
    "ab",
    "hello",
    "abracadabra",
    "mississippi",
    "aaaaabbbcc",
    "abcdef",
    "abcdefgh" * 3,
    "aabbccdd",
    "to be or not to be",
    "a" * 45 + "b" * 13 + "c" * 12 + "d" * 16 + "e" * 9 + "f" * 5,
    "abbcccddddeeeee",
    "aabbbbcccccccc",
    "ABRACADABRA, said the cat!",
]


def huffman_cases(rng, count):
    cases = [huffman_case(t) for t in HUFFMAN_FIXED]
    alphabet = "abcdefghijklmnop .,!AB01"
    while len(cases) < count:
        k = rng.randint(1, 12)
        symbols = rng.sample(alphabet, k)
        n = rng.randint(1, 64)
        # Few distinct weights, so equal frequencies (and heapq's tie-breaking) are common.
        weights = [rng.choice([1, 1, 2, 3]) for _ in symbols]
        text = "".join(rng.choices(symbols, weights=weights, k=n))
        cases.append(huffman_case(text))
    return cases


# ---------- job scheduling ----------


def job_id(rng, i):
    roll = rng.random()
    if roll < 0.15:
        return -1 - i
    if roll < 0.3:
        return "J" + str(i + 1)
    return i + 1


def deadline_cases(rng, count):
    fixed = [
        [(1, 2, 100), (2, 1, 19), (3, 2, 27), (4, 1, 25), (5, 3, 15)],
        [(1, 0, 50), (2, 1, 5)],
        [(-1, 1, 100), (2, 1, 50)],
        [(-1, 2, 100), (2, 1, 50), (3, 2, 40)],
        [(1, 1, 10), (2, 1, 10), (3, 1, 10)],
        [(1, -2, 30), (2, 0, 20)],
        [(1, 3, -5), (2, 1, 7)],
    ]
    cases = []
    for jobs in fixed:
        profit, scheduled = job_scheduling_deadline(list(jobs))
        cases.append({"jobs": [list(j) for j in jobs], "profit": profit, "scheduled": scheduled})
    while len(cases) < count:
        n = rng.randint(1, 12)
        jobs = [(job_id(rng, i), rng.randint(-2, 8), rng.choice([rng.randint(-5, 60), rng.randint(1, 4) * 10])) for i in range(n)]
        profit, scheduled = job_scheduling_deadline(list(jobs))
        cases.append({"jobs": [list(j) for j in jobs], "profit": profit, "scheduled": scheduled})
    return cases


def edf_cases(rng, count):
    cases = [{"jobs": [[1, 4, 5], [2, 2, 3], [3, 6, 4]], "order": job_scheduling_earliest_deadline([(1, 4, 5), (2, 2, 3), (3, 6, 4)])}]
    while len(cases) < count:
        n = rng.randint(1, 10)
        jobs = [(job_id(rng, i), rng.randint(-3, 12), rng.randint(0, 9)) for i in range(n)]
        cases.append({"jobs": [list(j) for j in jobs], "order": job_scheduling_earliest_deadline(list(jobs))})
    return cases


def smith_case(jobs):
    try:
        order, total = job_scheduling_weighted_completion_time(list(jobs))
        return {"jobs": [list(j) for j in jobs], "order": order, "total": total}
    except ZeroDivisionError:
        return {"jobs": [list(j) for j in jobs], "error": "ZeroDivisionError"}


def smith_cases(rng, count):
    fixed = [
        [(1, 3, 10), (2, 1, 20), (3, 2, 15)],
        [("J1", 3, 1), ("J2", 1, 2), ("J3", 2, 3)],
        [(1, 2, 4), (2, 1, 2), (3, 4, 8)],
        [(1, 2, 3), (2, 0, 5)],
    ]
    cases = [smith_case(j) for j in fixed]
    while len(cases) < count:
        n = rng.randint(1, 10)
        jobs = [(job_id(rng, i), rng.choice([rng.randint(1, 6), rng.randint(1, 6), 0 if rng.random() < 0.1 else 2]), rng.randint(0, 9)) for i in range(n)]
        cases.append(smith_case(jobs))
    return cases


# ---------- GF(2^8) ----------


def field_op(name, args):
    try:
        if name == "add":
            return GF.add(*args)
        if name == "sub":
            return GF.sub(*args)
        if name == "mul":
            return GF.mul(*args)
        if name == "div":
            return GF.div(*args)
        if name == "inv":
            return GF.inv(*args)
        return GF.pow(*args)
    except (ZeroDivisionError, ValueError) as exc:
        return type(exc).__name__


def field_section(rng):
    pairs = [[0x53, 0xCA], [0, 7], [7, 0], [1, 255], [255, 255], [2, 0x80], [3, 3]]
    while len(pairs) < 300:
        pairs.append([rng.randint(0, 255), rng.randint(0, 255)])
    slow = [[a, b, _slow_multiply(a, b)] for a, b in pairs]
    fixed = [
        ["mul", 0x53, 0xCA], ["add", 0x53, 0xCA], ["inv", 0x53], ["inv", 0xCA], ["div", 1, 0x53],
        ["div", 1, 0], ["div", 0, 9], ["inv", 0], ["inv", 1], ["pow", 0, 0], ["pow", 0, -3],
        ["pow", 0x53, 4], ["pow", 3, 255], ["pow", 3, -1], ["pow", 2, 51], ["mul", 0xFF, 0xFF],
        ["sub", 5, 3], ["mul", 2, 0x80],
    ]
    ops = [[name] + args + [field_op(name, args)] for name, *args in fixed]
    names = ["add", "sub", "mul", "div", "inv", "pow"]
    while len(ops) < 400:
        name = rng.choice(names)
        byte = lambda: rng.choice([0, 1, rng.randint(0, 255), rng.randint(0, 255)])  # noqa: E731
        args = [byte()] if name == "inv" else [byte(), rng.randint(-600, 600)] if name == "pow" else [byte(), byte()]
        ops.append([name] + args + [field_op(name, args)])
    return {"exp": list(GF.exp_table), "log": list(GF.log_table), "slow": slow, "ops": ops}


# ---------- Hamming code ----------


def hamming_case(r, extended, data, flips):
    code = HammingCode(r, extended)
    codeword = code.encode([int(c) for c in data])
    received = list(codeword)
    first = 0 if extended else 1
    for p in flips:
        received[p - first] ^= 1
    res = code.decode(received)
    return {
        "r": r,
        "extended": extended,
        "data": data,
        "flips": flips,
        "codeword": "".join(map(str, codeword)),
        "status": res.status.value,
        "position": -1 if res.position is None else res.position,
        "decoded": None if res.data is None else "".join(map(str, res.data)),
        "syndrome": res.syndrome,
        "overall": res.overall,
    }


def hamming_section():
    rng = random.Random(20261128)
    cases = []
    for r, extended, data, flips in [
        (3, False, "1011", [5]),
        (3, False, "1011", [2, 6]),
        (3, True, "1011", [2, 6]),
        (3, True, "1011", [0]),
        (4, False, "10110011100", [11]),
        (3, False, "1011", []),
        (3, False, "1011", [3, 5, 6]),
        (3, True, "1011", [1, 2, 3]),
    ]:
        cases.append(hamming_case(r, extended, data, flips))
    # r = 2: every data word and every set of up to three flips.
    for extended in (False, True):
        positions = range(0 if extended else 1, 4)
        for data in ("0", "1"):
            for size in range(4):
                for flips in itertools.combinations(positions, size):
                    cases.append(hamming_case(2, extended, data, list(flips)))
    while len(cases) < 300:
        r = rng.choice([3, 3, 4])
        extended = rng.random() < 0.5
        k = 2**r - r - 1
        data = "".join(rng.choice("01") for _ in range(k))
        first = 0 if extended else 1
        flips = sorted(rng.sample(range(first, 2**r), rng.choice([0, 1, 1, 2, 2, 3])))
        if not any((c["r"], c["extended"], c["data"], c["flips"]) == (r, extended, data, flips) for c in cases):
            cases.append(hamming_case(r, extended, data, flips))
    errors = []
    for r, extended, data in [(3, False, [1, 0, 1]), (3, True, [1, 0, 1, 1, 0]), (4, False, [1] * 4), (2, False, [1, 1]), (3, False, [1, 0, 2, 1]), (4, True, [0] * 10 + [3])]:
        try:
            HammingCode(r, extended).encode(data)
        except ValueError as exc:
            errors.append({"r": r, "extended": extended, "data": "".join(map(str, data)), "error": str(exc)})
    return cases, errors


# ---------- cyclic redundancy check ----------


def crc_section():
    rng = random.Random(20261129)
    bits = lambda s: [int(c) for c in s]  # noqa: E731
    text = lambda bs: "".join(map(str, bs))  # noqa: E731
    division = []

    def divide(message, generator):
        d = long_division(bits(message), bits(generator))
        division.append({"message": message, "generator": generator, "quotient": text(d.quotient), "remainder": text(d.remainder)})

    divide("11010011101100", "1011")
    divide("", "1011")
    for generator in ("11", "1011", "10011", "100000111"):
        for n in range(1, 7):
            for m in itertools.product("01", repeat=n):
                divide("".join(m), generator)
    while len(division) < 600:
        generator = "1" + "".join(rng.choice("01") for _ in range(rng.randint(1, 8)))
        divide("".join(rng.choice("01") for _ in range(rng.randint(1, 24))), generator)
    crc32 = []
    for data in [b"123456789", b"", b"a", b"IEND", b"\x00", b"\xff" * 4]:
        crc32.append({"data": data.hex(), "crc": crc32_table_driven(data)})
    while len(crc32) < 120:
        data = bytes(rng.randrange(256) for _ in range(rng.randint(0, 40)))
        crc32.append({"data": data.hex(), "crc": crc32_table_driven(data)})
    for case in crc32:
        data = bytes.fromhex(case["data"])
        assert crc32_bitwise(data) == case["crc"] == zlib.crc32(data)
    errors = []
    for message, generator in [("101", ""), ("101", "1"), ("101", "0111"), ("101", "1021"), ("101", "01"), ("1", "0")]:
        try:
            long_division(bits(message), [int(c) for c in generator])
        except ValueError as exc:
            errors.append({"message": message, "generator": generator, "error": str(exc)})
    return division, crc32, list(CRC32_TABLE), errors


def main():
    rng = random.Random(20261115)
    sections = {
        "huffman": huffman_cases(rng, 140),
        "deadline": deadline_cases(rng, 150),
        "edf": edf_cases(rng, 80),
        "smith": smith_cases(rng, 100),
    }
    field = field_section(rng)
    hamming, hamming_errors = hamming_section()
    crc_division, crc32, crc32_table, crc_errors = crc_section()
    header = {
        "generator": "web/scripts/gen_greedyAndField_fixtures.py",
        "reference": "Algorithms/Greedy (huffman_coding.py, job_scheduling.py) and Algorithms/Coding_Theory (galois_field.py, hamming_code.py, cyclic_redundancy_check.py)",
    }
    parts = []
    for key, cases in sections.items():
        lines = [json.dumps(c, separators=(",", ":")) for c in cases]
        parts.append(json.dumps(key) + ": [\n" + ",\n".join(lines) + "\n]")
    field_lines = [json.dumps(k) + ":" + json.dumps(v, separators=(",", ":")) for k, v in field.items()]
    parts.append('"field": {\n' + ",\n".join(field_lines) + "\n}")
    for key, cases in (("hamming", hamming), ("hammingErrors", hamming_errors), ("crcDivision", crc_division), ("crc32", crc32), ("crcErrors", crc_errors)):
        parts.append(json.dumps(key) + ": [\n" + ",\n".join(json.dumps(c, separators=(",", ":")) for c in cases) + "\n]")
    parts.append('"crc32Table": ' + json.dumps(crc32_table, separators=(",", ":")))
    body = json.dumps(header)[:-1] + ",\n" + ",\n".join(parts) + "\n}\n"
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(body, encoding="ascii")
    counts = ", ".join(f"{len(c)} {k}" for k, c in sections.items())
    print(f"wrote {counts} cases, the field tables, {len(hamming)} Hamming cases and {len(crc_division)} + {len(crc32)} CRC cases to {OUT.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
