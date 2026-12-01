import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { InputError } from '../core/types';
import { hash64, hex64 } from './countMinSketch';
import {
  alpha,
  est2,
  harmonicSum,
  HLL_CODE,
  hllEstimate,
  hyperLogLogTrace,
  parseHyperLogLog,
  splitHash,
  z4,
  type HllInput,
} from './hyperLogLog';

const fixtures = JSON.parse(readFileSync(new URL('./__fixtures__/hashing.json', import.meta.url), 'utf8'));
const utf8 = (s: string) => new TextEncoder().encode(s);

/** Equal, or one unit in the last place apart: linear counting calls Math.log, which V8 computes
 * differently from the C library's log for some inputs (8 of the 112 this visualizer can reach). */
function withinOneUlp(got: number, want: number): boolean {
  if (got === want) return true;
  const view = new DataView(new ArrayBuffer(16));
  view.setFloat64(0, got);
  view.setFloat64(8, want);
  const diff = view.getBigInt64(0) - view.getBigInt64(8);
  return diff === 1n || diff === -1n;
}

/** A seeded generator, so the random scripts and the caption scan are the same on every run. */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

const WORDS = ['cat', 'dog', 'owl', 'fox', 'bee', 'ant', 'emu', 'yak', 'ape', 'a', 'p', 'x'];

function randomInput(next: () => number): HllInput {
  const p = 4 + Math.floor(next() * 3);
  const seed = next() < 0.5 ? 0n : BigInt(Math.floor(next() * 2 ** 32)) * BigInt(Math.floor(next() * 2 ** 32));
  const items = Array.from({ length: Math.floor(next() * 10) }, () => WORDS[Math.floor(next() * WORDS.length)]);
  const start = Math.floor(next() * 500);
  for (let i = 0; i < 1 + Math.floor(next() * 60); i++) items.push(`r${start + i}`);
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(next() * (i + 1));
    [items[i], items[j]] = [items[j], items[i]];
  }
  return { p, seed, items };
}

describe('the hash split', () => {
  it('reads the index from the top bits and the rank from the leading zeros of the rest', () => {
    for (let p = 4; p <= 16; p++) {
      expect(splitHash(0n, p)).toEqual({ index: 0, rank: 65 - p });
      expect(splitHash((1n << 64n) - 1n, p)).toEqual({ index: 2 ** p - 1, rank: 1 });
      expect(splitHash(1n, p)).toEqual({ index: 0, rank: 64 - p });
      expect(splitHash(1n << BigInt(63 - p), p)).toEqual({ index: 0, rank: 1 });
    }
    // The README trace: cat goes to register 10 with rank 1, ant to register 15 with rank 6.
    expect(splitHash(hash64(utf8('cat'), 0n), 4)).toEqual({ index: 10, rank: 1 });
    expect(splitHash(hash64(utf8('ant'), 0n), 4)).toEqual({ index: 15, rank: 6 });
  });

  it('gives the alpha_m of the Python code', () => {
    expect([16, 32, 64].map(alpha)).toEqual([0.673, 0.697, 0.709]);
    expect(alpha(128)).toBe(0.7213 / (1 + 1.079 / 128));
  });
});

describe('hyperLogLogTrace', () => {
  it('matches the Python sketch (golden fixtures): hash, index, rank, raw estimate and estimate after every add', () => {
    const cases = fixtures.hyperLogLog as Array<{
      p: number;
      seed: string;
      items: string[];
      registers: number[];
      steps: Array<{ hash: string; index: number; rank: number; rose: boolean; raw: number; zeros: number; estimate: number }>;
    }>;
    expect(cases.length).toBeGreaterThanOrEqual(30);
    let linear = 0;
    let raw = 0;
    for (const c of cases) {
      const run = hyperLogLogTrace({ p: c.p, seed: BigInt(c.seed), items: c.items });
      expect(run.steps).toHaveLength(c.steps.length);
      c.steps.forEach((want, i) => {
        const got = run.steps[i];
        const where = `p ${c.p}, seed ${c.seed}, add ${i} (${c.items[i]})`;
        expect(got.hash.toString(16).padStart(16, '0'), where).toBe(want.hash);
        expect([got.index, got.rank, got.rose], where).toEqual([want.index, want.rank, want.rose]);
        // Only +, * and / in Python's order: the same double.
        expect(got.estimate.raw, where).toBe(want.raw);
        expect(got.estimate.zeros, where).toBe(want.zeros);
        if (got.estimate.linear) {
          linear++;
          expect(withinOneUlp(got.estimate.estimate, want.estimate), `${where}: ${got.estimate.estimate} vs ${want.estimate}`).toBe(true);
        } else {
          raw++;
          expect(got.estimate.estimate, where).toBe(want.estimate);
        }
      });
      expect(run.steps.at(-1)!.registers).toEqual(c.registers);
    }
    expect(linear).toBeGreaterThan(100);
    expect(raw).toBeGreaterThan(100);
  });

  it('shows the README trace', () => {
    const run = hyperLogLogTrace(parseHyperLogLog('p 4; cat, dog, owl, ant, emu, pig, rat, cat, eel, dog'));
    expect(run.steps.map((s) => [s.index, s.rank, s.rose])).toEqual([
      [10, 1, true],
      [8, 3, true],
      [14, 1, true],
      [15, 6, true],
      [4, 2, true],
      [4, 1, false],
      [15, 3, false],
      [10, 1, false],
      [2, 2, true],
      [8, 3, false],
    ]);
    expect(run.steps.at(-1)!.registers).toEqual([0, 0, 2, 0, 2, 0, 0, 0, 3, 0, 1, 0, 0, 0, 1, 6]);
    expect(est2(run.steps.at(-1)!.estimate.raw)).toBe('14.80');
    expect(est2(run.steps.at(-1)!.estimate.estimate)).toBe('7.52');
    const last = run.frames.find((f) => f.caption.startsWith('Z = sum of 2^-M[j] = 11.6406'))!;
    expect(last.caption).toContain('so raw = 0.673 * 16 * 16 / 11.6406 = 14.80');
    expect(last.caption).toContain('16 * ln(16 / 10) = 7.52. The true distinct count is 8.');
    const pig = run.frames.find((f) => f.caption.startsWith('Register 4 holds 2'))!;
    expect(pig.caption).toContain("'pig' is a new item, but it leaves no trace");
    expect(run.frames.some((f) => f.caption.startsWith("'cat' was added before"))).toBe(true);
  });

  it('keeps the largest rank per register; duplicates and order change nothing (random scripts)', () => {
    const next = rng(20261129);
    for (let t = 0; t < 300; t++) {
      const input = randomInput(next);
      const run = hyperLogLogTrace(input);
      const want = new Array<number>(2 ** input.p).fill(0);
      for (const item of input.items) {
        const { index, rank } = splitHash(hash64(utf8(item), input.seed), input.p);
        want[index] = Math.max(want[index], rank);
      }
      expect(run.steps.at(-1)!.registers).toEqual(want);
      const again = hyperLogLogTrace({ ...input, items: [...input.items].reverse().concat(input.items) });
      expect(again.steps.at(-1)!.registers).toEqual(want);
      expect(again.steps.slice(input.items.length).every((s) => !s.rose)).toBe(true);
      for (const s of run.steps) {
        const e = hllEstimate(s.registers);
        expect(s.estimate).toEqual(e);
        expect(e.linear).toBe(e.raw <= 2.5 * 2 ** input.p && e.zeros > 0);
      }
      for (const f of run.frames) expect(f.state.registers).toHaveLength(2 ** input.p);
    }
  });

  it('estimates 0 for an empty sketch', () => {
    for (const p of [4, 5, 6]) {
      const empty = hllEstimate(new Array<number>(2 ** p).fill(0));
      expect(empty).toEqual({ raw: alpha(2 ** p) * 2 ** p, zeros: 2 ** p, linear: true, estimate: 0 });
    }
  });
});

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Every number a caption states, recomputed from the input and the frame's registers. */
function captionIssues(caption: string, input: HllInput, registers: number[], distinct: number, seen = new Set<string>()): string[] {
  const out: string[] = [];
  const hit = (name: string) => seen.add(name);
  const { p } = input;
  const m = 2 ** p;
  for (const mm of caption.matchAll(/m = 2\^(\d+) = (\d+) registers/g)) {
    hit('m');
    if (Number(mm[1]) !== p || 2 ** p !== Number(mm[2])) out.push(mm[0]);
  }
  for (const mm of caption.matchAll(/1\.04 \/ sqrt\((\d+)\) = (\d+)%/g)) {
    hit('standard error');
    if (Number(mm[1]) !== m || Math.round(104 / Math.sqrt(m)) !== Number(mm[2])) out.push(mm[0]);
  }
  const split = caption.match(/^add\('([^']+)'\): hash64 = (0x[0-9a-f]{16})\. Its top (\d+) bits, ([01]+), pick register (\d+)\. (.*)$/);
  if (split) {
    hit('hash');
    const [, item, hex, top, topBits, index, rest] = split;
    const h = hash64(utf8(item), input.seed);
    const bits = h.toString(2).padStart(64, '0');
    if (hex64(h) !== hex) out.push(`hash of ${item}`);
    if (Number(top) !== p || topBits !== bits.slice(0, p) || parseInt(topBits, 2) !== Number(index)) out.push(`index of ${item}`);
    const want = splitHash(h, p);
    const run = rest.match(/^The other (\d+) bits start ([01]+): (\d+) leading zeros? before the first 1, so the rank is (\d+)\.$/);
    const all = rest.match(/^The other (\d+) bits are all 0, so the rank is (\d+), the largest a register holds\.$/);
    if (run) {
      hit('rank');
      const [, restBits, prefix, zeros, rank] = run;
      if (Number(restBits) !== 64 - p || prefix !== bits.slice(p, p + Number(rank)) || prefix !== `${'0'.repeat(Number(zeros))}1`) out.push(`run of ${item}`);
      if (Number(rank) !== want.rank || Number(zeros) !== want.rank - 1) out.push(`rank of ${item}`);
      if (!rest.includes(plural(Number(zeros), 'leading zero', 'leading zeros'))) out.push('plural of zeros');
    } else if (!all || Number(all[2]) !== 65 - p || want.rank !== 65 - p) {
      out.push(`unreadable split: ${rest}`);
    }
  }
  for (const mm of caption.matchAll(/held (\d+), less than the rank (\d+), so it becomes (\d+)\./g)) {
    hit('raise');
    if (!(Number(mm[1]) < Number(mm[2])) || mm[2] !== mm[3]) out.push(mm[0]);
  }
  for (const mm of caption.matchAll(/holds (\d+), not less than the rank (\d+), so it stays (\d+):/g)) {
    hit('keep');
    if (Number(mm[1]) < Number(mm[2]) || mm[1] !== mm[3]) out.push(mm[0]);
  }
  const e = hllEstimate(registers);
  for (const mm of caption.matchAll(/Z = sum of 2\^-M\[j\] = ([\d.]+), so raw = ([\d.]+) \* (\d+) \* (\d+) \/ ([\d.]+) = ([\d.]+)\./g)) {
    hit('raw');
    const z = harmonicSum(registers);
    if (mm[1] !== z4(z) || mm[5] !== z4(z) || mm[2] !== String(alpha(m)) || Number(mm[3]) !== m || Number(mm[4]) !== m || mm[6] !== est2(e.raw)) out.push(mm[0]);
  }
  for (const mm of caption.matchAll(/(at most|more than) 2\.5 \* (\d+) = (\d+)/g)) {
    hit('threshold');
    if (Number(mm[2]) !== m || Number(mm[3]) !== 2.5 * m || (mm[1] === 'at most') !== e.raw <= 2.5 * m) out.push(mm[0]);
  }
  for (const mm of caption.matchAll(/(\d+) registers? (?:is|are) 0, so the estimate is linear counting: (\d+) \* ln\((\d+) \/ (\d+)\) = ([\d.]+)\./g)) {
    hit('linear');
    if (!e.linear || Number(mm[1]) !== e.zeros || Number(mm[4]) !== e.zeros || Number(mm[2]) !== m || Number(mm[3]) !== m || mm[5] !== est2(m * Math.log(m / e.zeros))) out.push(mm[0]);
    if (!caption.includes(plural(e.zeros, 'register is', 'registers are'))) out.push('plural of registers');
  }
  for (const mm of caption.matchAll(/so the estimate is the raw one: ([\d.]+)\./g)) {
    hit('raw branch');
    if (e.linear || mm[1] !== est2(e.raw)) out.push(mm[0]);
  }
  if (/but no register is 0/.test(caption)) {
    hit('no zero');
    if (e.zeros !== 0 || e.raw > 2.5 * m) out.push('no register is 0');
  }
  for (const mm of caption.matchAll(/The estimate stays ([\d.]+); the true distinct count is (\d+)\./g)) {
    hit('stays');
    if (mm[1] !== est2(e.estimate) || Number(mm[2]) !== distinct) out.push(mm[0]);
  }
  for (const mm of caption.matchAll(/The true distinct count is (\d+)\./g)) {
    hit('distinct');
    if (Number(mm[1]) !== distinct) out.push(mm[0]);
  }
  const done = caption.match(/^Done: (\d+) adds?, (\d+) distinct items?, estimated at ([\d.]+) \((linear counting|the raw estimate)\), (?:([\d.]+)% (below|above) the true count|within 0\.1% of the true count)\. With (\d+) registers the standard error is about (\d+)%\.$/);
  if (done) {
    hit('done');
    const error = (e.estimate / distinct - 1) * 100;
    if (Number(done[1]) !== input.items.length || Number(done[2]) !== distinct || done[3] !== est2(e.estimate)) out.push('done: counts');
    if ((done[4] === 'linear counting') !== e.linear) out.push('done: branch');
    if (done[5] !== undefined && (done[5] !== Math.abs(error).toFixed(1) || (done[6] === 'below') !== error < 0)) out.push('done: error');
    if (Number(done[7]) !== m || Number(done[8]) !== Math.round(104 / Math.sqrt(m))) out.push('done: standard error');
  } else if (caption.startsWith('Done')) {
    out.push('unreadable done caption');
  }
  if (/undefined|NaN|\bnull\b|\[object|Infinity/.test(caption)) out.push('a value did not print');
  if (/\b1 (registers|leading zeros|adds|distinct items)\b/.test(caption)) out.push('plural after 1');
  if (/\b(0|[2-9]|\d{2,}) (register is|leading zero before|add,|distinct item,)/.test(caption)) out.push('singular after a count');
  if (/\s{2}|\s[.,:;]|\.\./.test(caption)) out.push('stray space or dots');
  return out;
}

describe('captions', () => {
  it('state the right numbers and wording over a few thousand random scripts', () => {
    const next = rng(4242);
    const issues: string[] = [];
    const seen = new Set<string>();
    const scripts = [
      ...Array.from({ length: 3000 }, () => randomInput(next)),
      parseHyperLogLog('p 4, seed 326; w0..w41'),
      parseHyperLogLog('p 4; ant, bee, ant, ant, bee, owl, bee, ant'),
    ];
    for (const input of scripts) {
      const run = hyperLogLogTrace(input);
      const distinct = new Set<string>();
      let n = -1;
      for (const f of run.frames) {
        const add = f.caption.match(/^add\('([^']+)'\)/);
        if (add) {
          n++;
          distinct.add(input.items[n]);
          // The split frame shows the registers before the add.
          for (const issue of captionIssues(f.caption, input, n === 0 ? new Array(2 ** input.p).fill(0) : run.steps[n - 1].registers, distinct.size, seen)) issues.push(`${issue}: ${f.caption}`);
          continue;
        }
        const registers = f.state.registers.map((r) => r.value);
        for (const issue of captionIssues(f.caption, input, registers, distinct.size, seen)) issues.push(`${issue}: ${f.caption}`);
        if (f.line !== undefined) expect(f.line).toBeLessThan(HLL_CODE.length);
      }
    }
    expect(issues.slice(0, 5)).toEqual([]);
    // Every check above ran on some caption.
    expect([...seen].sort()).toEqual(
      ['distinct', 'done', 'hash', 'keep', 'linear', 'm', 'no zero', 'raise', 'rank', 'raw', 'raw branch', 'standard error', 'stays', 'threshold'].sort(),
    );
  });

  it('the checker catches wrong numbers and wording', () => {
    const input = { p: 4, seed: 0n, items: ['cat'] };
    const empty = new Array(16).fill(0);
    expect(captionIssues("add('cat'): hash64 = 0xabc55d317f9d6792. Its top 4 bits, 1010, pick register 11. The other 60 bits start 1: 0 leading zeros before the first 1, so the rank is 1.", input, empty, 1)).toHaveLength(1);
    expect(captionIssues("add('cat'): hash64 = 0xabc55d317f9d6792. Its top 4 bits, 1010, pick register 10. The other 60 bits start 01: 1 leading zero before the first 1, so the rank is 2.", input, empty, 1).length).toBeGreaterThan(0);
    expect(captionIssues('Register 10 held 2, less than the rank 1, so it becomes 1.', input, empty, 1)).toHaveLength(1);
    expect(captionIssues('Register 4 holds 1, not less than the rank 2, so it stays 1:', input, empty, 1)).toHaveLength(1);
    expect(captionIssues('The true distinct count is 3.', input, empty, 2)).toHaveLength(1);
    expect(captionIssues('so 1 registers are 0', input, empty, 1)).toHaveLength(1);
  });
});

describe('parseHyperLogLog', () => {
  it('reads the precision, the seed, the items and ranges', () => {
    expect(parseHyperLogLog('p 4; cat, dog')).toEqual({ p: 4, seed: 0n, items: ['cat', 'dog'] });
    expect(parseHyperLogLog('p 6 seed 18446744073709551615; add cat, x1..x3, add(dog)')).toEqual({ p: 6, seed: 2n ** 64n - 1n, items: ['cat', 'x1', 'x2', 'x3', 'dog'] });
    expect(parseHyperLogLog('cat dog cat').items).toEqual(['cat', 'dog', 'cat']);
    expect(parseHyperLogLog('k7..9').items).toEqual(['k7', 'k8', 'k9']);
  });

  it('gives friendly errors that name what Python raises', () => {
    expect(() => parseHyperLogLog('')).toThrow(InputError);
    expect(() => parseHyperLogLog('p 3; cat')).toThrow(/ValueError for p = 3/);
    expect(() => parseHyperLogLog('p 17; cat')).toThrow(/ValueError for p = 17/);
    expect(() => parseHyperLogLog('p 7; cat')).toThrow(/up to 6/);
    expect(() => parseHyperLogLog('seed 18446744073709551616; cat')).toThrow(/ValueError for seed/);
    expect(() => parseHyperLogLog('toolongitem')).toThrow(/1 to 8/);
    expect(() => parseHyperLogLog('x1..y3')).toThrow(/one prefix/);
    expect(() => parseHyperLogLog('x5..x3')).toThrow(/backwards/);
    expect(() => parseHyperLogLog('x1..x101')).toThrow(/At most 100/);
    expect(() => parseHyperLogLog('x1..x60, y1..y41')).toThrow(/At most 100 items, please \(got 101\)/);
  });
});
