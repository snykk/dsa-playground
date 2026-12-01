import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { InputError } from '../core/types';
import {
  boundText,
  CMS_CONSERVATIVE_CODE,
  CMS_PLAIN_CODE,
  cmsColumns,
  countMinTrace,
  fnv1a64,
  hash64,
  hex64,
  mix64,
  parseCountMin,
  rowSeeds,
  type CmsInput,
  type CmsMode,
  type CmsOp,
} from './countMinSketch';

const fixtures = JSON.parse(readFileSync(new URL('./__fixtures__/hashing.json', import.meta.url), 'utf8'));
const utf8 = (s: string) => new TextEncoder().encode(s);

/** A seeded generator, so the random scripts and the caption scan are the same on every run. */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

const WORDS = ['cat', 'dog', 'owl', 'fox', 'bee', 'ant', 'emu', 'yak', 'ape', 'a', 'p', 'x'];

function randomInput(next: () => number): CmsInput {
  const width = 1 + Math.floor(next() * 16);
  const depth = 1 + Math.floor(next() * 5);
  const seed = next() < 0.5 ? 0n : BigInt(Math.floor(next() * 2 ** 32)) * BigInt(Math.floor(next() * 2 ** 32));
  const ops: CmsOp[] = Array.from({ length: 1 + Math.floor(next() * 20) }, () => {
    const item = WORDS[Math.floor(next() * WORDS.length)];
    return next() < 0.65 ? { kind: 'add', item, count: [0, 1, 1, 2, 3, 7, 40][Math.floor(next() * 7)] } : { kind: 'query', item };
  });
  return { width, depth, seed, ops };
}

describe('hash', () => {
  it('gives the published FNV-1a and SplitMix64 values', () => {
    expect(hex64(fnv1a64(utf8(''), 0n))).toBe('0xcbf29ce484222325');
    expect(hex64(fnv1a64(utf8('a'), 0n))).toBe('0xaf63dc4c8601ec8c');
    expect(hex64(fnv1a64(utf8('foobar'), 0n))).toBe('0x85944171f73967e8');
    expect(rowSeeds(0n, 3).map(hex64)).toEqual(['0xe220a8397b1dcdaf', '0x6e789e6aa1b965f4', '0x06c45d188009454f']);
    expect(mix64(0n)).toBe(0n);
  });

  it('matches the Python hash on every fixture string and seed', () => {
    const rows = fixtures.countMinHash as Array<[string, string, string, string]>;
    expect(rows.length).toBeGreaterThanOrEqual(40);
    for (const [text, seed, fnv, hash] of rows) {
      expect(fnv1a64(utf8(text), BigInt(seed)).toString(16).padStart(16, '0'), `${text} ${seed}`).toBe(fnv);
      expect(hash64(utf8(text), BigInt(seed)).toString(16).padStart(16, '0'), `${text} ${seed}`).toBe(hash);
    }
    for (const [seed, seeds] of fixtures.countMinSeeds as Array<[string, string[]]>) {
      expect(rowSeeds(BigInt(seed), 5).map(String)).toEqual(seeds);
    }
  });
});

describe('countMinTrace', () => {
  it('matches the Python sketch (golden fixtures): columns, counters, total and estimates after every operation', () => {
    const cases = fixtures.countMin as Array<{
      width: number;
      depth: number;
      seed: string;
      mode: CmsMode;
      ops: Array<[string, string, number?]>;
      steps: Array<{ columns: number[]; estimate: number | null; table: number[][]; total: number }>;
    }>;
    expect(cases.length).toBeGreaterThanOrEqual(60);
    expect(new Set(cases.map((c) => c.mode))).toEqual(new Set(['plain', 'conservative']));
    for (const c of cases) {
      const ops = c.ops.map(([kind, item, count]): CmsOp => (kind === 'add' ? { kind: 'add', item, count: count! } : { kind: 'query', item }));
      const run = countMinTrace({ width: c.width, depth: c.depth, seed: BigInt(c.seed), ops }, c.mode);
      c.steps.forEach((want, i) => {
        const got = run.steps[i];
        const where = `${c.mode} ${c.width}x${c.depth} seed ${c.seed}, op ${i}`;
        expect(got.columns, where).toEqual(want.columns);
        expect(got.estimate, where).toBe(want.estimate);
        expect(got.table, where).toEqual(want.table);
        expect(got.total, where).toBe(want.total);
      });
    }
  });

  it('shows the article example: plain overestimates ant and ape, conservative gets ant right', () => {
    const input = parseCountMin('w 8, d 3; add cat 3, add ant 2, add emu, add yak, query ant, query ape, query fox');
    const plain = countMinTrace(input, 'plain');
    const cons = countMinTrace(input, 'conservative');
    expect(plain.steps.map((s) => s.columns)).toEqual([[7, 5, 3], [3, 7, 7], [3, 7, 6], [1, 1, 7], [3, 7, 7], [7, 7, 7], [4, 4, 4]]);
    expect(plain.steps.at(-1)!.table).toEqual([[0, 1, 0, 3, 0, 0, 0, 3], [0, 1, 0, 0, 0, 3, 0, 3], [0, 0, 0, 3, 0, 0, 1, 3]]);
    expect(cons.steps.at(-1)!.table).toEqual([[0, 1, 0, 2, 0, 0, 0, 3], [0, 1, 0, 0, 0, 3, 0, 2], [0, 0, 0, 3, 0, 0, 1, 2]]);
    expect(plain.steps.slice(4).map((s) => s.estimate)).toEqual([3, 3, 0]);
    expect(cons.steps.slice(4).map((s) => s.estimate)).toEqual([2, 2, 0]);
    const ape = plain.frames.find((f) => f.caption.startsWith('estimate = min(3, 3, 3) = 3. \'ape\''))!;
    expect(ape.caption).toContain('more than epsilon * N = e / 8 * 7 = 2.38');
    expect(ape.caption).toContain("row 0: 'cat'; row 1: 'ant' and 'emu'; row 2: 'ant' and 'yak'");
    // The minimum is marked bad when it is too high and good when it is exact.
    expect(ape.state.rows[0][7].role).toBe('bad');
    const consAnt = cons.frames.find((f) => f.caption.startsWith('estimate = min(2, 2, 2) = 2.'))!;
    expect(consAnt.caption).toContain('The plain update gives 3 on this stream.');
    expect(consAnt.state.rows[0][3].role).toBe('good');
  });

  it('never underestimates, and conservative never exceeds plain (random scripts)', () => {
    const next = rng(20261128);
    for (let t = 0; t < 400; t++) {
      const input = randomInput(next);
      const plain = countMinTrace(input, 'plain');
      const cons = countMinTrace(input, 'conservative');
      const truth = new Map<string, number>();
      input.ops.forEach((op, i) => {
        if (op.kind === 'add') truth.set(op.item, (truth.get(op.item) ?? 0) + op.count);
        const p = plain.steps[i];
        const c = cons.steps[i];
        expect(p.columns).toEqual(cmsColumns(op.item, input.width, rowSeeds(input.seed, input.depth)).map((h) => h.col));
        p.table.forEach((row, r) => row.forEach((v, j) => expect(c.table[r][j]).toBeLessThanOrEqual(v)));
        if (op.kind === 'query') {
          expect(c.estimate!).toBeGreaterThanOrEqual(truth.get(op.item) ?? 0);
          expect(c.estimate!).toBeLessThanOrEqual(p.estimate!);
        } else {
          // A conservative add raises the item's estimate by exactly its count.
          const before = i === 0 ? null : cons.steps[i - 1].table;
          const minOf = (table: number[][] | null) => Math.min(...c.columns.map((col, r) => (table ? table[r][col] : 0)));
          expect(minOf(c.table)).toBe(minOf(before) + op.count);
        }
      });
      // A plain counter is the sum of the counts of the items that hash to it.
      const want = Array.from({ length: input.depth }, () => new Array<number>(input.width).fill(0));
      for (const op of input.ops) if (op.kind === 'add') p_cols(input, op.item).forEach((c, r) => (want[r][c] += op.count));
      expect(plain.steps.at(-1)!.table).toEqual(want);
      for (const run of [plain, cons]) {
        for (const f of run.frames) {
          expect(f.state.rows.length).toBe(input.depth);
          expect(f.state.rows[0].length).toBe(input.width);
        }
      }
    }
  });
});

function p_cols(input: CmsInput, item: string): number[] {
  return cmsColumns(item, input.width, rowSeeds(input.seed, input.depth)).map((h) => h.col);
}

/** Every number a caption states, recomputed. */
function captionIssues(caption: string, input: CmsInput, mode: CmsMode, seen = new Set<string>()): string[] {
  const out: string[] = [];
  const hit = (name: string) => seen.add(name);
  const { width, depth } = input;
  for (const m of caption.matchAll(/(\d+) \+ (\d+) = (\d+)/g)) {
    hit('sum');
    if (Number(m[1]) + Number(m[2]) !== Number(m[3])) out.push(m[0]);
  }
  for (const m of caption.matchAll(/min\(([\d, ]+)\) = (\d+)/g)) {
    hit('min');
    if (Math.min(...m[1].split(', ').map(Number)) !== Number(m[2])) out.push(m[0]);
    if (m[1].split(', ').length !== depth) out.push(`${m[0]}: not one value per row`);
  }
  for (const m of caption.matchAll(/(0x[0-9a-f]{16}) % (\d+) = (\d+)/g)) {
    hit('mod');
    if (BigInt(m[1]) % BigInt(m[2]) !== BigInt(m[3]) || Number(m[2]) !== width) out.push(m[0]);
  }
  for (const m of caption.matchAll(/'([^']+)' once per row[^.]*\. Row 0: hash64 = (0x[0-9a-f]{16})/g)) {
    hit('hash');
    if (hex64(hash64(utf8(m[1]), rowSeeds(input.seed, 1)[0])) !== m[2]) out.push(`hash of ${m[1]}`);
  }
  for (const m of caption.matchAll(/(\d+) < (\d+), so it becomes (\d+)/g)) {
    hit('raise');
    if (!(Number(m[1]) < Number(m[2])) || m[2] !== m[3]) out.push(m[0]);
  }
  for (const m of caption.matchAll(/(\d+) is not below (\d+), so it stays (\d+)/g)) {
    hit('keep');
    if (Number(m[1]) < Number(m[2]) || m[1] !== m[3]) out.push(m[0]);
  }
  for (const m of caption.matchAll(/e \/ (\d+) \* (\d+) = (\d+(?:\.\d+)?)/g)) {
    hit('bound');
    if (Number(m[1]) !== width || boundText(width, Number(m[2])) !== m[3]) out.push(m[0]);
  }
  for (const m of caption.matchAll(/epsilon = e \/ (\d+) = (\d+(?:\.\d+)?)/g)) {
    hit('epsilon');
    if ((Math.E / Number(m[1])).toFixed(2) !== m[2]) out.push(m[0]);
  }
  for (const m of caption.matchAll(/delta = e\^-(\d+) = (\d+(?:\.\d+)?)/g)) {
    hit('delta');
    if (Math.exp(-Number(m[1])).toFixed(3) !== m[2] || Number(m[1]) !== depth) out.push(m[0]);
  }
  for (const m of caption.matchAll(/probability at least (\d+(?:\.\d+)?)/g)) {
    hit('probability');
    if ((1 - Math.exp(-depth)).toFixed(3) !== m[1]) out.push(m[0]);
  }
  for (const m of caption.matchAll(/within epsilon \* N = e \/ \d+ \* (\d+) = \d+(?:\.\d+)?/g)) {
    hit('within');
    const over = Number(caption.match(/The estimate is (\d+) too high/)?.[1]);
    if (!(over <= (Math.E / width) * Number(m[1]))) out.push(m[0]);
  }
  for (const m of caption.matchAll(/more than epsilon \* N = e \/ \d+ \* (\d+) = \d+(?:\.\d+)?/g)) {
    hit('more than');
    const over = Number(caption.match(/The estimate is (\d+) too high/)?.[1]);
    if (!(over > (Math.E / width) * Number(m[1]))) out.push(m[0]);
  }
  for (const m of caption.matchAll(/probability at most delta = (\d+(?:\.\d+)?)/g)) {
    hit('miss');
    if (Math.exp(-depth).toFixed(3) !== m[1]) out.push(m[0]);
  }
  for (const m of caption.matchAll(/Done: N = \d+ in (\d+) counters?\./g)) {
    hit('cells');
    if (Number(m[1]) !== width * depth) out.push(m[0]);
  }
  if (mode === 'plain' && /plain update gives/.test(caption)) out.push('the plain tab compares with itself');
  if (/undefined|NaN|\bnull\b|\[object/.test(caption)) out.push('a value did not print');
  if (/\b1 (rows|counters|times)\b/.test(caption)) out.push('plural after 1');
  if (/\b(0|[2-9]|\d{2,}) (row|counter|time) of\b/.test(caption)) out.push('singular after a count');
  if (/all 1 row\b/.test(caption)) out.push('"all 1 row"');
  if (/\s{2}|\s[.,:;]|\.\./.test(caption)) out.push('stray space or dots');
  if (/''/.test(caption)) out.push('empty item list');
  return out;
}

describe('captions', () => {
  it('state the right numbers and wording over a few thousand random scripts', () => {
    const next = rng(4242);
    const issues: string[] = [];
    const seen = new Set<string>();
    for (let t = 0; t < 3000; t++) {
      const input = randomInput(next);
      for (const mode of ['plain', 'conservative'] as const) {
        const run = countMinTrace(input, mode);
        const truth = new Map<string, number>();
        let step = 0;
        for (const f of run.frames) {
          for (const issue of captionIssues(f.caption, input, mode, seen)) issues.push(`${mode} ${t}: ${issue}: ${f.caption}`);
          // "N = 7" in a caption is the total the frame shows.
          for (const m of f.caption.matchAll(/(?<!\* )N = (\d+)(?!\.\d)/g)) {
            seen.add('total');
            if (Number(m[1]) !== f.vars!.find(([k]) => k === 'N (total)')![1]) issues.push(`${mode} ${t}: N: ${f.caption}`);
          }
          // "estimate = min(...) = m. ... The estimate is k too high" agrees with the stream so far.
          const est = f.caption.match(/^estimate = min\([\d, ]+\) = (\d+)\./);
          if (est) {
            for (let op = input.ops[step]; op.kind === 'add'; op = input.ops[++step]) truth.set(op.item, (truth.get(op.item) ?? 0) + op.count);
            const op = input.ops[step] as Extract<CmsOp, { kind: 'query' }>;
            if (run.steps[step].estimate !== Number(est[1])) issues.push(`${mode} ${t}: estimate differs from the step: ${f.caption}`);
            const over = Number(est[1]) - (truth.get(op.item) ?? 0);
            const said = f.caption.match(/The estimate is (\d+) too high/);
            if (over > 0 && Number(said?.[1]) !== over) issues.push(`${mode} ${t}: overestimate ${over}: ${f.caption}`);
            if (over === 0 && !f.caption.includes('The estimate is exact')) issues.push(`${mode} ${t}: exact not said: ${f.caption}`);
            step++;
          }
          if (f.line !== undefined) expect(f.line).toBeLessThan((mode === 'plain' ? CMS_PLAIN_CODE : CMS_CONSERVATIVE_CODE).length);
        }
      }
    }
    expect(issues.slice(0, 5)).toEqual([]);
    // Every check above ran on some caption.
    expect([...seen].sort()).toEqual(['bound', 'cells', 'delta', 'epsilon', 'hash', 'keep', 'min', 'miss', 'mod', 'more than', 'probability', 'raise', 'sum', 'total', 'within']);
  });

  it('the checker catches wrong numbers and wording', () => {
    const input = { width: 8, depth: 3, seed: 0n, ops: [] };
    expect(captionIssues('Row 0, column 7: 0 + 3 = 4.', input, 'plain')).toHaveLength(1);
    expect(captionIssues('estimate = min(3, 2, 3) = 3.', input, 'plain')).toHaveLength(1);
    expect(captionIssues('and 0xb626a97e8b46a9af % 8 = 6.', input, 'plain')).toHaveLength(1);
    expect(captionIssues('e / 8 * 7 = 2.37', input, 'plain')).toHaveLength(1);
    expect(captionIssues('Row 1, column 7: 2 < 1, so it becomes 1.', input, 'conservative')).toHaveLength(1);
    expect(captionIssues('in 1 counters', input, 'plain')).toHaveLength(1);
  });

  it('print a bound close to a whole number with enough digits', () => {
    expect(boundText(16, 465)).toBe('79.0001');
    expect(boundText(8, 7)).toBe('2.38');
    expect(boundText(4, 0)).toBe('0.00');
  });
});

describe('parseCountMin', () => {
  it('reads the size, the seed and the operations', () => {
    expect(parseCountMin('w 8, d 3; add cat 3, query cat')).toEqual({
      width: 8,
      depth: 3,
      seed: 0n,
      ops: [
        { kind: 'add', item: 'cat', count: 3 },
        { kind: 'query', item: 'cat' },
      ],
    });
    expect(parseCountMin("width 4 depth 2 seed 18446744073709551615; add('dog', 2), estimate dog, a x, q x")).toMatchObject({ width: 4, depth: 2, seed: 2n ** 64n - 1n });
    expect(parseCountMin('add cat')).toMatchObject({ width: 8, depth: 3, seed: 0n, ops: [{ kind: 'add', item: 'cat', count: 1 }] });
    expect(parseCountMin('add cat 0').ops[0]).toEqual({ kind: 'add', item: 'cat', count: 0 });
  });

  it('gives friendly errors that name what Python raises', () => {
    expect(() => parseCountMin('')).toThrow(InputError);
    expect(() => parseCountMin('w 0; add cat')).toThrow(/ValueError for width = 0/);
    expect(() => parseCountMin('d 0; add cat')).toThrow(/ValueError for depth = 0/);
    expect(() => parseCountMin('w 17; add cat')).toThrow(/up to 16/);
    expect(() => parseCountMin('d 6; add cat')).toThrow(/up to 5/);
    expect(() => parseCountMin('seed 18446744073709551616; add cat')).toThrow(/ValueError for seed/);
    expect(() => parseCountMin('add cat -1')).toThrow(/ValueError for the count -1/);
    expect(() => parseCountMin('add cat 100')).toThrow(/up to 99/);
    expect(() => parseCountMin('query cat 3')).toThrow(/only the item/);
    expect(() => parseCountMin('remove cat')).toThrow(/Cannot read/);
    expect(() => parseCountMin('add toolongitem')).toThrow(/1 to 8/);
    expect(() => parseCountMin(Array.from({ length: 21 }, () => 'add a').join(', '))).toThrow(/At most 20/);
    expect(() => parseCountMin(Array.from({ length: 11 }, () => 'add a 99').join(', '))).toThrow(/add up to 1089/);
  });
});
