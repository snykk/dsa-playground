import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { InputError, type Frame } from '../core/types';
import type { HammingState } from '../renderers/HammingGroups';
import { decode, encode, formatHamming, HAMMING_CODE, hammingParams, hammingTrace, parseHamming, type HammingInput, type HammingResult } from './hammingCode';

const fixtures = JSON.parse(readFileSync(new URL('./__fixtures__/greedyAndField.json', import.meta.url), 'utf8'));

interface HammingFixture {
  r: number;
  extended: boolean;
  data: string;
  flips: number[];
  codeword: string;
  status: string;
  position: number;
  decoded: string | null;
  syndrome: number;
  overall: number;
}

/** A seeded generator, so the random runs are the same every time. */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

const bits = (s: string) => [...s].map(Number);
const text = (b: number[]) => b.join('');

function allData(k: number): number[][] {
  return Array.from({ length: 2 ** k }, (_, m) => Array.from({ length: k }, (_, i) => (m >> i) & 1));
}

function flipSets(lo: number, hi: number, max: number): number[][] {
  const out: number[][] = [[]];
  const grow = (start: number, cur: number[]) => {
    for (let p = start; p <= hi; p++) {
      const next = [...cur, p];
      out.push(next);
      if (next.length < max) grow(p + 1, next);
    }
  };
  grow(lo, []);
  return out;
}

/**
 * The reference decoder, independent of the syndrome: compare the received word with every
 * codeword. Plain Hamming is a perfect code, so every word lies at distance 0 or 1 from exactly
 * one codeword, and that codeword is the answer. SECDED: distance 0 is no error, a unique
 * codeword at distance 1 is a correction, and distance 2 (a tie between codewords) is a double error.
 */
const codewords = new Map<string, Array<{ data: number[]; word: number[] }>>();
function bruteDecode(r: number, extended: boolean, received: number[]): Omit<HammingResult, 'syndrome' | 'overall'> {
  const P = hammingParams(r, extended);
  const key = `${r}${extended}`;
  if (!codewords.has(key)) codewords.set(key, allData(P.k).map((data) => ({ data, word: encode(P, data) })));
  let best: { d: number; data: number[]; word: number[] }[] = [];
  for (const { data, word } of codewords.get(key)!) {
    const d = word.reduce((a, b, i) => a + (b !== received[i] ? 1 : 0), 0);
    if (best.length === 0 || d < best[0].d) best = [{ d, data, word }];
    else if (d === best[0].d) best.push({ d, data, word });
  }
  const top = best[0];
  if (top.d === 0) return { status: 'no error', position: -1, data: top.data };
  if (top.d === 1 && best.length === 1) {
    const i = top.word.findIndex((b, k) => b !== received[k]);
    return { status: 'corrected', position: i + P.first, data: top.data };
  }
  return { status: 'double error', position: -1, data: null };
}

function expectWellFormed(input: HammingInput, frames: Array<Frame<HammingState>>) {
  const P = hammingParams(input.r, input.extended);
  for (const f of frames) {
    expect(f.caption.length).toBeGreaterThan(15);
    if (f.line !== undefined) expect(f.line >= 0 && f.line < HAMMING_CODE.length).toBe(true);
    expect(f.state.positions.length).toBe(P.length);
    for (const row of [...f.state.rows, ...f.state.groups]) expect(row.cells.length).toBe(P.length);
    expect(f.state.groups.length).toBe(P.r + (P.extended ? 1 : 0));
    // A group row holds exactly the positions of its group.
    f.state.groups.forEach((g, j) => {
      const want = f.state.positions.map((p) => (j < P.r ? p !== 0 && ((p >> j) & 1) === 1 : true));
      expect(g.cells.map((c) => c !== null)).toEqual(want);
    });
  }
}

describe('hammingTrace matches hamming_code.py (golden fixtures)', () => {
  const cases = fixtures.hamming as HammingFixture[];

  it('every codeword and decode result, for 300 cases', () => {
    expect(cases.length).toBe(300);
    for (const c of cases) {
      const run = hammingTrace({ r: c.r, extended: c.extended, data: bits(c.data), flips: c.flips });
      const got = { codeword: text(run.codeword), status: run.result.status, position: run.result.position, decoded: run.result.data && text(run.result.data), syndrome: run.result.syndrome, overall: run.result.overall };
      expect(got, JSON.stringify(c)).toEqual({ codeword: c.codeword, status: c.status, position: c.position, decoded: c.decoded, syndrome: c.syndrome, overall: c.overall });
    }
  });

  it('the parser rejects the data hamming_code.py rejects, with the same message', () => {
    for (const e of fixtures.hammingErrors as Array<{ r: number; extended: boolean; data: string; error: string }>) {
      const input = `r=${e.r}${e.extended ? ' secded' : ''} data=${e.data}`;
      expect(() => parseHamming(input), input).toThrow(InputError);
      try {
        parseHamming(input);
      } catch (err) {
        expect((err as Error).message.startsWith(e.error), `${(err as Error).message} vs ${e.error}`).toBe(true);
      }
    }
  });
});

describe('hammingTrace against a brute-force nearest-codeword decoder', () => {
  it('every codeword of r = 2, 3 and 4, plain and SECDED, with every set of up to three flips (up to two for r = 4)', () => {
    for (const r of [2, 3, 4]) {
      for (const extended of [false, true]) {
        const P = hammingParams(r, extended);
        const datas = r === 4 ? allData(P.k).filter((_, i) => i % 97 === 0) : allData(P.k);
        const sets = flipSets(P.first, P.n, r === 4 ? 2 : 3);
        for (const data of datas) {
          const sent = encode(P, data);
          for (const flips of sets) {
            const received = [...sent];
            for (const p of flips) received[p - P.first] ^= 1;
            const got = decode(P, received);
            const want = bruteDecode(r, extended, received);
            if (got.status !== want.status || got.position !== want.position || text(got.data ?? []) !== text(want.data ?? []))
              expect({ r, extended, data, flips, got }).toEqual({ r, extended, data, flips, got: want });
          }
        }
      }
    }
  });

  it('the trace agrees with decode and stays well formed on random inputs', () => {
    const next = rng(20261128);
    for (let t = 0; t < 400; t++) {
      const r = 2 + Math.floor(next() * 3);
      const extended = next() < 0.5;
      const P = hammingParams(r, extended);
      const data = Array.from({ length: P.k }, () => (next() < 0.5 ? 1 : 0));
      const pool = Array.from({ length: P.length }, (_, i) => P.first + i);
      const flips: number[] = [];
      const count = Math.floor(next() * 4);
      while (flips.length < count) {
        const p = pool[Math.floor(next() * pool.length)];
        if (!flips.includes(p)) flips.push(p);
      }
      flips.sort((a, b) => a - b);
      const input = { r, extended, data, flips };
      const run = hammingTrace(input);
      const received = encode(P, data);
      for (const p of flips) received[p - P.first] ^= 1;
      expect(run.received).toEqual(received);
      expect(run.result).toEqual(decode(P, received));
      expectWellFormed(input, run.frames);
      expect(parseHamming(formatHamming(input))).toEqual(input);
    }
  });
});

describe('hammingTrace scenarios', () => {
  it('README trace: 1011 encodes to 0110011, a flip at 5 fails groups 1 and 4, and 1 + 4 = 5', () => {
    const run = hammingTrace(parseHamming('r=3 data=1011 flip=5'));
    expect(text(run.codeword)).toBe('0110011');
    expect(text(run.received)).toBe('0110111');
    expect(run.result).toEqual({ status: 'corrected', position: 5, data: [1, 0, 1, 1], syndrome: 5, overall: 0 });
    const captions = run.frames.map((f) => f.caption);
    expect(captions).toContain('The failing groups are 1 and 4: 1 + 4 = 5, the syndrome. Position 5 is the only position in all of those groups and in no other.');
    expect(captions.some((c) => c.startsWith('decode reads the received word once: 2 XOR 3 XOR 5 XOR 6 XOR 7 = 5.'))).toBe(true);
    expect(captions.some((c) => c.startsWith('Parity bit 2 = bit 1 of 2 = 1.'))).toBe(true);
    // The corrected row puts position 5 right, with a check.
    const last = run.frames[run.frames.length - 2].state;
    const corrected = last.rows.find((r) => r.key === 'corrected')!;
    expect(corrected.cells[5 - 1]).toMatchObject({ v: 0, role: 'good' });
  });

  it('two flips: plain Hamming flips a third bit and returns wrong data; SECDED reports a double error', () => {
    const plain = hammingTrace(parseHamming('r=3 data=1011 flip=2,6'));
    expect(plain.result).toEqual({ status: 'corrected', position: 4, data: [1, 0, 0, 1], syndrome: 4, overall: 0 });
    expect(plain.frames.some((f) => f.caption.includes('two flips at 2 and 6 look like one at 2 XOR 6 = 4'))).toBe(true);
    const wrong = plain.frames.find((f) => f.state.rows.some((r) => r.key === 'corrected'))!;
    expect(wrong.state.rows[2].cells.filter((c) => c?.role === 'bad').length).toBe(3);
    const secded = hammingTrace(parseHamming('r=3 secded data=1011 flip=2,6'));
    expect(secded.result).toEqual({ status: 'double error', position: -1, data: null, syndrome: 4, overall: 0 });
    expect(secded.frames.some((f) => f.line === 7 && f.caption.includes('SECDED reports a double error'))).toBe(true);
  });

  it('SECDED: a flip of the overall bit gives syndrome 0 with odd parity, and position 0 is corrected', () => {
    const run = hammingTrace(parseHamming('r=3 secded data=1011 flip=0'));
    expect(run.result).toEqual({ status: 'corrected', position: 0, data: [1, 0, 1, 1], syndrome: 0, overall: 1 });
    expect(run.frames.some((f) => f.caption.includes('position 0, the overall parity bit itself'))).toBe(true);
  });

  it('three flips that XOR to 0 go unseen by plain Hamming', () => {
    const run = hammingTrace(parseHamming('r=3 data=1011 flip=3,5,6'));
    expect(run.result.status).toBe('no error');
    expect(text(run.result.data!)).toBe('0101');
    expect(run.frames.some((f) => f.caption.includes('Positions 3, 5 and 6 XOR to 0'))).toBe(true);
  });

  it('Hamming(15, 11) and the triple repetition code', () => {
    const run = hammingTrace(parseHamming('r=4 data=10110011100 flip=11'));
    expect(text(run.codeword)).toBe('001001110011100');
    expect(run.result.position).toBe(11);
    const tiny = hammingTrace(parseHamming('data=1 flip=2'));
    expect(text(tiny.codeword)).toBe('111');
    expect(tiny.result.data).toEqual([1]);
  });
});

/* ---------- the caption scan ---------- */

/** Every number a caption computes must be right. */
function arithmeticIssues(caption: string): string[] {
  const out: string[] = [];
  for (const m of caption.matchAll(/(\d+(?: XOR \d+)+) = (\d+)/g)) {
    const v = m[1].split(' XOR ').reduce((a, x) => a ^ Number(x), 0);
    if (v !== Number(m[2])) out.push(m[0]);
  }
  for (const m of caption.matchAll(/(?<![(\d] ?)(\d+(?: \+ \d+)+) = (\d+)/g)) {
    const v = m[1].split(' + ').reduce((a, x) => a + Number(x), 0);
    if (v !== Number(m[2])) out.push(m[0]);
  }
  for (const m of caption.matchAll(/\((\d+) \+ (\d+)\) & 1 = (\d+)/g)) if (((Number(m[1]) + Number(m[2])) & 1) !== Number(m[3])) out.push(m[0]);
  for (const m of caption.matchAll(/bit (\d+) of (\d+) = (\d+)/g)) if (((Number(m[2]) >> Number(m[1])) & 1) !== Number(m[3])) out.push(m[0]);
  for (const m of caption.matchAll(/Parity bit (\d+) = bit (\d+) of/g)) if (Number(m[1]) !== 1 << Number(m[2])) out.push(m[0]);
  for (const m of caption.matchAll(/(\d+) \(binary ([01]+)\)/g)) if (parseInt(m[2], 2) !== Number(m[1])) out.push(m[0]);
  return out;
}

/** Wrong plurals, lists and leftovers of string building. */
function wordingIssues(caption: string): string[] {
  const out: string[] = [];
  if (/undefined|NaN|\bnull\b|\[object/.test(caption)) out.push('a value did not print');
  if (/\b1 (ones|bits|data bits|positions|groups)\b/.test(caption)) out.push('plural after 1');
  if (/\b(0|[2-9]|\d{2,}) (one|bit|data bit|position|group)\b(?![s-])/.test(caption)) out.push('singular after a count');
  if (/\bpositions \d+\b(?!,| and| to| XOR)/.test(caption)) out.push('"positions" before a single number');
  if (/\s{2}|\s[.,:]|\.\./.test(caption)) out.push('stray space or dot');
  return out;
}

/** "Group G (a, b and c) holds N ones" must name the group's positions and count the 1s drawn in its row. */
function groupIssues(f: Frame<HammingState>): string[] {
  const out: string[] = [];
  const m = f.caption.match(/^Group (\d+) \(([\d, and]+)\) holds (\d+) ones?/);
  if (!m) return out;
  const g = Number(m[1]);
  const listed = m[2].split(/, | and /).map(Number);
  const want = f.state.positions.filter((p) => p !== 0 && (p & g) !== 0);
  if (listed.join() !== want.join()) out.push(`group ${g} lists ${listed} instead of ${want}`);
  const row = f.state.groups[Math.log2(g)];
  const ones = row.cells.filter((c) => c && c.v === 1).length;
  if (ones !== Number(m[3])) out.push(`group ${g}: caption counts ${m[3]}, the row holds ${ones}`);
  return out;
}

describe('captions', () => {
  it('have right arithmetic, counts and wording over a few thousand random inputs', () => {
    const next = rng(31);
    const issues: string[] = [];
    for (let t = 0; t < 3000; t++) {
      const r = 2 + Math.floor(next() * 3);
      const extended = next() < 0.5;
      const P = hammingParams(r, extended);
      const data = Array.from({ length: P.k }, () => (next() < 0.5 ? 1 : 0));
      const flips: number[] = [];
      const count = Math.floor(next() * 4);
      while (flips.length < count) {
        const p = P.first + Math.floor(next() * P.length);
        if (!flips.includes(p)) flips.push(p);
      }
      flips.sort((a, b) => a - b);
      const input = { r, extended, data, flips };
      for (const f of hammingTrace(input).frames) {
        for (const issue of [...arithmeticIssues(f.caption), ...wordingIssues(f.caption), ...groupIssues(f)]) issues.push(`${formatHamming(input)}: ${issue}: ${f.caption}`);
      }
    }
    expect(issues.slice(0, 5)).toEqual([]);
  });

  it('the checks above catch wrong captions', () => {
    expect(arithmeticIssues('3 XOR 6 XOR 7 = 3')).toHaveLength(1);
    expect(arithmeticIssues('1 + 4 = 6')).toHaveLength(1);
    expect(arithmeticIssues('Parity bit 4 = bit 1 of 2 = 1.')).toHaveLength(1);
    expect(arithmeticIssues('(3 + 1) & 1 = 1')).toHaveLength(1);
    expect(wordingIssues('holds 1 ones')).toHaveLength(1);
    expect(wordingIssues('holds 2 one')).toHaveLength(1);
    expect(wordingIssues('at positions 3.')).toHaveLength(1);
  });
});

describe('parseHamming', () => {
  it('reads r, data, flips and the SECDED flag, and infers r from the data', () => {
    expect(parseHamming('r=3 data=1011 flip=5')).toEqual({ r: 3, extended: false, data: [1, 0, 1, 1], flips: [5] });
    expect(parseHamming('r = 3; secded; data = 1,0,1,1; flips = 6, 2')).toEqual({ r: 3, extended: true, data: [1, 0, 1, 1], flips: [2, 6] });
    expect(parseHamming('data=10110011100')).toMatchObject({ r: 4, extended: false });
    expect(parseHamming('ext data=1 flip=0')).toEqual({ r: 2, extended: true, data: [1], flips: [0] });
  });

  it('gives friendly errors', () => {
    expect(() => parseHamming('')).toThrow(/data bits/);
    expect(() => parseHamming('r=5 data=1')).toThrow(/r from 2 to 4/);
    expect(() => parseHamming('r=1 data=1')).toThrow(/r from 2 to 4/);
    expect(() => parseHamming('data=10')).toThrow(/fit no code/);
    expect(() => parseHamming('r=3 data=1011 flip=0')).toThrow(/positions 1 to 7/);
    expect(() => parseHamming('r=3 data=1011 flip=8')).toThrow(/not in Hamming\(7, 4\)/);
    expect(() => parseHamming('r=3 data=1011 flip=2,2')).toThrow(/once/);
    expect(() => parseHamming('r=3 secded data=1011 flip=0,1,2,3')).toThrow(/At most 3/);
    expect(() => parseHamming('r=3 data=1011 foo=1')).toThrow(/Unknown field/);
    expect(() => parseHamming('r=3 data=1011 banana')).toThrow(/Cannot read/);
    expect(() => parseHamming('r=x data=1011')).toThrow(/whole number/);
    expect(() => parseHamming('r=3 data=1011 flip=x')).toThrow(/not a position/);
  });
});
