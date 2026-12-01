import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { InputError, type Frame } from '../core/types';
import { labelFits, type WaveletState } from '../renderers/WaveletLevelsView';
import { SYM } from '../ui/symbols';
import { binary, buildLevels, levelsFor, ordinal, parseWavelet, WAVELET_CODE, waveletTrace, type WaveletLevels, type WaveletOp } from './waveletTree';

const fixtures = JSON.parse(readFileSync(new URL('./__fixtures__/rangeQueries.json', import.meta.url), 'utf8'));

/** A seeded generator, so the random runs and the caption scan are the same every time. */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

const int = (rand: () => number, lo: number, hi: number) => lo + Math.floor(rand() * (hi - lo + 1));

type RawOp = [string, number, number?, number?, number?];

const toOp = (o: RawOp): WaveletOp => {
  switch (o[0]) {
    case 'kth':
      return { kind: 'kth', left: o[1], right: o[2]!, k: o[3]! };
    case 'rank':
      return { kind: 'rank', value: o[1], end: o[2]! };
    case 'equal':
      return { kind: 'equal', left: o[1], right: o[2]!, value: o[3]! };
    case 'count':
      return { kind: 'count', left: o[1], right: o[2]!, lo: o[3]!, hi: o[4]! };
    default:
      return { kind: 'access', index: o[1] };
  }
};

/** The answer of a query by brute force, or the error Python raises. */
function brute(arr: number[], op: WaveletOp): number | 'IndexError' | 'ValueError' {
  const n = arr.length;
  const ok = (i: number) => i >= 0 && i < n;
  if (op.kind === 'access') return ok(op.index) ? arr[op.index] : 'IndexError';
  if (op.kind === 'rank') return op.end >= 0 && op.end <= n ? arr.slice(0, op.end).filter((v) => v === op.value).length : 'IndexError';
  if (!ok(op.left) || !ok(op.right) || op.left > op.right) return 'IndexError';
  const part = arr.slice(op.left, op.right + 1);
  if (op.kind === 'equal') return part.filter((v) => v === op.value).length;
  if (op.kind === 'count') return part.filter((v) => op.lo <= v && v <= op.hi).length;
  if (op.k < 1 || op.k > part.length) return 'ValueError';
  return part.sort((a, b) => a - b)[op.k - 1];
}

function randomOps(rand: () => number, arr: number[], count: number): WaveletOp[] {
  const n = arr.length;
  const pool = arr.length ? arr : [0];
  const ops: WaveletOp[] = [];
  for (let i = 0; i < count; i++) {
    const left = rand() < 0.9 ? int(rand, 0, Math.max(0, n - 1)) : int(rand, -1, n);
    const right = rand() < 0.9 ? int(rand, left, Math.max(left, n - 1)) : left - 1;
    const value = rand() < 0.8 ? pool[int(rand, 0, pool.length - 1)] : int(rand, -40, 40);
    const r = rand();
    if (r < 0.35) ops.push({ kind: 'kth', left, right, k: rand() < 0.9 ? int(rand, 1, Math.max(1, right - left + 1)) : int(rand, -1, right - left + 2) });
    else if (r < 0.5) ops.push({ kind: 'rank', value, end: rand() < 0.9 ? int(rand, 0, n) : int(rand, -1, n + 1) });
    else if (r < 0.65) ops.push({ kind: 'equal', left, right, value });
    else if (r < 0.9) {
      const lo = pool[int(rand, 0, pool.length - 1)] + int(rand, -3, 3);
      ops.push({ kind: 'count', left, right, lo, hi: lo + int(rand, -5, 40) });
    } else ops.push({ kind: 'access', index: left });
  }
  return ops;
}

/** Every frame: a caption, a line in range, n cells per row, counts and bands inside the row, nodes that tile it, labels that fit, links that permute it. */
function frameIssues(frames: Array<Frame<WaveletState>>, L: WaveletLevels): string[] {
  const out: string[] = [];
  for (const f of frames) {
    const s = f.state;
    if (f.caption.length <= 10) out.push(`short caption: ${f.caption}`);
    if (f.line !== undefined && !(f.line >= 0 && f.line < WAVELET_CODE.length)) out.push(`line ${f.line}`);
    if (s.columns !== L.n) out.push('columns');
    s.rows.forEach((row, d) => {
      if (row.cells.length !== L.n) out.push(`${row.title}: ${row.cells.length} cells`);
      if (row.zeros && row.zeros.length !== L.n + 1) out.push(`${row.title}: ${row.zeros.length} counts`);
      if (row.band && !(row.band.lo >= 0 && row.band.lo <= row.band.hi && row.band.hi <= L.n)) out.push(`${row.title}: band ${row.band.lo}..${row.band.hi}`);
      let next = 0;
      for (const node of row.nodes) {
        if (node.lo !== next || node.hi <= node.lo) out.push(`${row.title}: node ${node.lo}..${node.hi}`);
        next = node.hi;
      }
      if (L.n && next !== L.n) out.push(`${row.title}: nodes end at ${next}`);
      row.cells.forEach((c, i) => {
        if (c.value !== L.alphabet[L.rows[d][i]]) out.push(`${row.title}: cell ${i}`);
        if (c.role === 'muted') out.push('muted text');
      });
    });
    const byRow = new Map<number, number[]>();
    for (const l of s.links) {
      if (!(l.from >= 0 && l.from < L.n && l.to >= 0 && l.to < L.n && l.row + 1 < s.rows.length)) out.push(`link ${l.row}:${l.from}->${l.to}`);
      byRow.set(l.row, [...(byRow.get(l.row) ?? []), l.to]);
    }
    for (const [row, tos] of byRow) if (new Set(tos).size !== L.n || tos.length !== L.n) out.push(`links of row ${row} are not a permutation`);
  }
  return out;
}

/** Arithmetic and facts a caption states, checked against the levels. */
function captionIssues(caption: string, L: WaveletLevels, arr: number[]): string[] {
  const out: string[] = [];
  const level = Number(caption.match(/[Ll]evel (\d+)/)?.[1] ?? -1);
  const z = L.zeros[level];
  for (const m of caption.matchAll(/(?<![\d\])] )((?:-?\d+ [-+] )+-?\d+) = (-?\d+)/g)) {
    const terms = m[1].split(' ');
    let v = Number(terms[0]);
    for (let i = 1; i < terms.length; i += 2) v = terms[i] === '+' ? v + Number(terms[i + 1]) : v - Number(terms[i + 1]);
    if (v !== Number(m[2])) out.push(`arithmetic ${m[0]}`);
  }
  for (const m of caption.matchAll(/\[(\d+) \+ (\d+), (\d+) \+ (\d+)\) = \[(\d+), (\d+)\)/g)) {
    const [a, b, c, d, x, y] = m.slice(1).map(Number);
    if (a + b !== x || c + d !== y) out.push(`landing ${m[0]}`);
  }
  for (const m of caption.matchAll(/\[(-?\d+), (-?\d+)\)/g)) if (Number(m[1]) > Number(m[2])) out.push(`range ${m[0]}`);
  for (const m of caption.matchAll(/(?<!- )zeros\[(\d+)\] = (\d+)(?! -)/g)) if (!z || z[Number(m[1])] !== Number(m[2])) out.push(`zeros fact ${m[0]} on level ${level}`);
  for (const m of caption.matchAll(/zeros\[(\d+)\] - zeros\[(\d+)\] = (\d+) - (\d+)/g)) {
    if (!z || z[Number(m[1])] !== Number(m[3]) || z[Number(m[2])] !== Number(m[4])) out.push(`zeros difference ${m[0]} on level ${level}`);
  }
  for (const m of caption.matchAll(/bits\[(\d+)\]\[(\d+)\] = (\d)/g)) if (L.bits[Number(m[1])]?.[Number(m[2])] !== Number(m[3])) out.push(`bit ${m[0]}`);
  for (const m of caption.matchAll(/alphabet\[(\d+)\] = (-?\d+)/g)) if (L.alphabet[Number(m[1])] !== Number(m[2])) out.push(`alphabet ${m[0]}`);
  for (const m of caption.matchAll(/(?:code|is) ([01]+) = (\d+)/g)) if (parseInt(m[1], 2) !== Number(m[2])) out.push(`binary ${m[0]}`);
  for (const m of caption.matchAll(/of (\d+) = ([01]+) is (\d)/g)) if (parseInt(m[2], 2) !== Number(m[1])) out.push(`binary ${m[0]}`);
  for (const m of caption.matchAll(/bit (\d+) of (?:code )?(\d+)(?: = [01]+)? is (\d)/g)) if (((Number(m[2]) >> Number(m[1])) & 1) !== Number(m[3])) out.push(`bit of code ${m[0]}`);
  for (const m of caption.matchAll(/k = (\d+) <= (\d+)/g)) if (!(Number(m[1]) <= Number(m[2]))) out.push(m[0]);
  for (const m of caption.matchAll(/k = (\d+) > (\d+)/g)) if (!(Number(m[1]) > Number(m[2]))) out.push(m[0]);
  for (const m of caption.matchAll(/ceil\(log2 (\d+)\) = (\d+)/g)) if (levelsFor(Number(m[1])) !== Number(m[2]) || Number(m[2]) !== L.height) out.push(m[0]);
  for (const m of caption.matchAll(/sigma = (\d+) distinct/g)) if (Number(m[1]) !== L.alphabet.length) out.push(m[0]);
  for (const m of caption.matchAll(/(\d+) of the (\d+) values? have bit 0/g)) if (!z || z[L.n] !== Number(m[1]) || Number(m[2]) !== L.n) out.push(m[0]);
  for (const m of caption.matchAll(/code_lo = (\d+) >= code_hi = (\d+)/g)) if (!(Number(m[1]) >= Number(m[2]))) out.push(m[0]);
  const bottom = caption.match(/in their order in the array: ([-\d, |]+)\./);
  if (bottom) {
    const shown = bottom[1].split(/[,|]/).map((t) => Number(t.trim()));
    if (JSON.stringify(shown) !== JSON.stringify([...arr].sort((a, b) => a - b))) out.push('bottom row');
  }
  const ord = caption.match(/its (\d+)(st|nd|rd|th) value is (-?\d+)/);
  if (ord && ordinal(Number(ord[1])) !== `${ord[1]}${ord[2]}`) out.push(`ordinal ${ord[0]}`);
  return out;
}

/** Wrong plurals and leftovers of string building. */
function wordingIssues(caption: string): string[] {
  const out: string[] = [];
  if (/undefined|NaN|\bnull\b|\[object|\.\.-1\]/.test(caption)) out.push('a value did not print');
  if (/\b1 (values|levels|nodes|queries|bits|counts)\b/.test(caption)) out.push('plural after 1');
  if (/\b1 of the range have\b|The 1 value of the range with bit 0 \([^)]*\) have\b|\b(0|[2-9]|\d{2,}) of the range has\b/.test(caption)) out.push('verb after a count');
  if (/\b(0|[2-9]|\d{2,}) (value|level|node|query|bit)\b(?!s)/.test(caption)) out.push('singular after a count');
  if (/\s{2}|\s[.,:]|[^.]\.\.(?!-?\d)|\.\.$/.test(caption)) out.push('stray space or dots');
  return out;
}

describe('waveletTrace', () => {
  it('reproduces every golden fixture: alphabet, bits, counts, answers, errors and the counts each query read', () => {
    const cases = fixtures.waveletTree as Array<{
      arr: number[];
      alphabet: number[];
      height: number;
      bits: number[][];
      zeros: number[][];
      ops: RawOp[];
      steps: Array<{ result?: number; error?: string; reads?: number[][] }>;
    }>;
    expect(cases.length).toBe(50);
    for (const c of cases) {
      const run = waveletTrace({ arr: c.arr, ops: c.ops.map(toOp) });
      const where = JSON.stringify([c.arr, c.ops]);
      expect(run.levels.alphabet, where).toEqual(c.alphabet);
      expect(run.levels.height, where).toBe(c.height);
      expect(run.levels.bits, where).toEqual(c.bits);
      expect(run.levels.zeros, where).toEqual(c.zeros);
      expect(run.steps.length, where).toBe(c.steps.length);
      c.steps.forEach((want, i) => {
        const got = run.steps[i];
        if (want.error) expect(got.error, where).toBe(want.error);
        else {
          expect(got.result, where).toBe(want.result);
          expect(got.reads, where).toEqual(want.reads);
        }
      });
    }
  });

  it('agrees with a brute force on random arrays with duplicates, reading at most 4 counts per level and walk', () => {
    const rand = rng(20261129);
    for (let trial = 0; trial < 400; trial++) {
      const n = int(rand, 0, 12);
      const pool = Array.from({ length: int(rand, 1, 12) }, () => int(rand, -40, 40));
      const arr = Array.from({ length: n }, () => pool[int(rand, 0, pool.length - 1)]);
      const ops = randomOps(rand, arr, int(rand, 1, 6));
      const run = waveletTrace({ arr, ops });
      const L = run.levels;
      expect(L.height).toBe(levelsFor(new Set(arr).size));
      // The bottom row is the array sorted, stably.
      expect(L.rows[L.height].map((c) => L.alphabet[c])).toEqual([...arr].sort((a, b) => a - b));
      ops.forEach((op, i) => {
        const want = brute(arr, op);
        const step = run.steps[i];
        if (typeof want === 'string') expect(step.error).toBe(want);
        else {
          expect(step.result).toBe(want);
          const walks = op.kind === 'count' ? 2 : 1;
          step.reads!.forEach((r) => expect(r.length).toBeLessThanOrEqual(4 * walks));
          if (op.kind === 'kth') step.reads!.forEach((r) => expect(r.length).toBe(4));
        }
      });
      expect(frameIssues(run.frames, L)).toEqual([]);
    }
  });

  it('walks the README trace of kth_smallest(2, 6, 3) and count_range(1, 6, 2, 5)', () => {
    const run = waveletTrace(parseWavelet('[3, 1, 4, 1, 5, 9, 2, 6]; kth 2 6 3, count 1 6 2 5'));
    const L = run.levels;
    expect(L.alphabet).toEqual([1, 2, 3, 4, 5, 6, 9]);
    expect(L.height).toBe(3);
    expect(L.bits.map((b) => b.join(''))).toEqual(['00001101', '10100010', '00101010']);
    expect(L.rows.map((r) => r.map((c) => L.alphabet[c]))).toEqual([
      [3, 1, 4, 1, 5, 9, 2, 6],
      [3, 1, 4, 1, 2, 5, 9, 6],
      [1, 1, 2, 3, 4, 5, 6, 9],
      [1, 1, 2, 3, 4, 5, 6, 9],
    ]);
    expect(run.steps.map((s) => s.result)).toEqual([4, 3]);
    const walk = run.frames.filter((f) => f.line === 6).map((f) => f.caption);
    expect(walk[0]).toContain('zeros[7] - zeros[2] = 5 - 2 = 3 of the range have bit 0. k = 3 <= 3');
    expect(walk[0]).toContain('[0 + 2, 0 + 5) = [2, 5) of the left child [0, 5)');
    expect(walk[1]).toContain('zeros[5] - zeros[2] = 3 - 1 = 2 of the range have bit 0. k = 3 > 2, so skip them: k = 3 - 2 = 1, go right');
    expect(walk[1]).toContain('[3 + 1, 3 + 2) = [4, 5) of the right child [3, 5)');
    expect(walk[2]).toContain('zeros[5] - zeros[4] = 3 - 3 = 0 of the range have bit 0. k = 1 > 0');
    const end = run.frames.find((f) => f.line === 7)!;
    expect(end.caption).toContain('the code is 011 = 3: kth_smallest returns alphabet[3] = 4. Sorted, a[2..6] is [1, 2, 4, 5, 9], and its 3rd value is 4.');
    const counted = run.frames.filter((f) => f.line === 11).map((f) => f.caption);
    expect(counted.some((c) => c.includes('count = 0 + 4 = 4'))).toBe(true);
    expect(counted).toContain('_count_less(5) = 5.');
    expect(counted).toContain('_count_less(1) = 2.');
    expect(run.frames.find((f) => f.line === 12)!.caption).toBe('count_range(1, 6, 2, 5) returns 5 - 2 = 3: the values 4, 5, 2 of a[1..6].');
    // The level-1 row has two nodes, 1..4 and 5..9, and a walk marks the counts it reads.
    const step1 = run.frames.filter((f) => f.line === 6)[1].state;
    expect(step1.rows[1].nodes.map((nd) => [nd.lo, nd.hi, nd.label])).toEqual([
      [0, 5, '1..4'],
      [5, 8, '5..9'],
    ]);
    // The node ends 0 and 5 and the range ends 2 and 5: where they meet, the range's colour wins.
    expect(step1.rows[1].zeroRoles).toEqual({ 0: 'active', 5: 'compare', 2: 'compare' });
    expect(step1.rows[1].band).toEqual({ lo: 2, hi: 5, role: 'active' });
    expect(step1.rows[0].band).toEqual({ lo: 2, hi: 7, role: 'compare' });
  });

  it('handles the edge cases: empty, one value, all equal, empty value ranges and the errors', () => {
    const empty = waveletTrace(parseWavelet('[]; kth 0 0 1, rank 5 0, rank 5 1'));
    expect(empty.steps.map((s) => s.error ?? s.result)).toEqual(['IndexError', 0, 'IndexError']);
    expect(empty.levels.height).toBe(0);
    const equal = waveletTrace(parseWavelet('[7, 7, 7, 7]; kth 0 3 2, rank 7 3, count 0 3 8 9'));
    expect(equal.levels.height).toBe(0);
    expect(equal.steps.map((s) => s.result)).toEqual([7, 3, 0]);
    const ranges = waveletTrace(parseWavelet('[10, 20, 30, 20, 10]; count 0 4 11 19, count 0 4 25 15, count 0 4 10 30'));
    expect(ranges.steps.map((s) => s.result)).toEqual([0, 0, 5]);
    expect(ranges.frames.some((f) => f.caption.includes('(lo > hi, an empty value range)'))).toBe(true);
    const bad = waveletTrace(parseWavelet('[5, 2, 8, 2]; kth 1 3 4, kth 3 2 1, rank 2 5, kth 1 3 3'));
    expect(bad.steps.map((s) => s.error ?? s.result)).toEqual(['ValueError', 'IndexError', 'IndexError', 8]);
    expect(bad.frames.filter((f) => f.state.note).map((f) => f.state.note)).toEqual([
      `${SYM.cross} ValueError: k = 4: a[1..3] has 3 values.`,
      `${SYM.cross} IndexError: left 3 is greater than right 2.`,
      `${SYM.cross} IndexError: end 5 out of range 0..4.`,
    ]);
  });

  it('parses the script and rejects bad input', () => {
    expect(parseWavelet('[1, 2]; k 0 1 1, r 2 2, e 0 1 2, c 0 1 0 5, a 1').ops.map((o) => o.kind)).toEqual(['kth', 'rank', 'equal', 'count', 'access']);
    expect(() => parseWavelet('[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]')).toThrow(InputError);
    expect(() => parseWavelet('[1, 2]; kth 0 1')).toThrow(/left, right, k/);
    expect(() => parseWavelet('[1, 2]; jump 0 1')).toThrow(/Unknown query/);
    expect(() => parseWavelet('[1]; a 0, a 0, a 0, a 0, a 0, a 0, a 0')).toThrow(/At most 6 queries/);
  });

  it('helpers', () => {
    expect([0, 1, 2, 3, 4, 5, 7, 8, 9, 16, 17].map(levelsFor)).toEqual([0, 0, 1, 2, 2, 3, 3, 3, 4, 4, 5]);
    expect([binary(3, 3), binary(0, 0), binary(5, 4)]).toEqual(['011', '0', '0101']);
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 101, 111].map(ordinal)).toEqual(['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd', '101st', '111th']);
    expect(labelFits({ lo: 0, hi: 1, label: '-45..-9' })).toBe(false);
    expect(labelFits({ lo: 0, hi: 2, label: '1..4' })).toBe(true);
    expect(buildLevels([5, -5, 5, 5, -5]).zeros).toEqual([[0, 0, 1, 1, 1, 2]]);
  });
});

describe('captions', () => {
  it('state the right numbers and words over thousands of random runs', { timeout: 60000 }, () => {
    const rand = rng(77);
    const issues: string[] = [];
    let captions = 0;
    for (let trial = 0; trial < 2500; trial++) {
      const n = int(rand, 0, 12);
      const pool = Array.from({ length: int(rand, 1, 12) }, () => int(rand, -60, 60));
      const arr = Array.from({ length: n }, () => pool[int(rand, 0, pool.length - 1)]);
      const ops = randomOps(rand, arr, int(rand, 1, 6));
      const run = waveletTrace({ arr, ops });
      for (const f of run.frames) {
        captions++;
        for (const issue of [...captionIssues(f.caption, run.levels, arr), ...wordingIssues(f.caption)]) issues.push(`${JSON.stringify([arr, ops])}: ${issue}: ${f.caption}`);
      }
    }
    expect(captions).toBeGreaterThan(20000);
    expect(issues.slice(0, 10)).toEqual([]);
  });
});
