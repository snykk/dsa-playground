import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { InputError, type Frame } from '../core/types';
import type { PersistentTreeState } from '../renderers/PersistentTreeView';
import { SYM } from '../ui/symbols';
import { KTH_CODE, kthTrace, ordinal, parseKth, parsePersistent, persistentTrace, PST_CODE, type KthQuery, type PstNodes, type PstOp } from './persistentSegmentTree';

const fixtures = JSON.parse(readFileSync(new URL('./__fixtures__/rangeQueries.json', import.meta.url), 'utf8'));

/** A seeded generator, so the random runs and the caption scan are the same every time. */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

const X = SYM.times;
const int = (rand: () => number, lo: number, hi: number) => lo + Math.floor(rand() * (hi - lo + 1));

/** The array of a version, read leaf by leaf from the node lists. */
function valuesOf(t: PstNodes, version: number): number[] {
  const out: number[] = [];
  const walk = (node: number, lo: number, hi: number) => {
    if (lo >= t.n) return;
    if (lo === hi) {
      out.push(t.total[node]);
      return;
    }
    const mid = Math.floor((lo + hi) / 2);
    walk(t.left[node], lo, mid);
    walk(t.right[node], mid + 1, hi);
  };
  walk(t.roots[version], 0, t.size - 1);
  return out;
}

function blocksWithNonzero(values: number[], size: number): number {
  const padded = [...values, ...new Array(size - values.length).fill(0)];
  let count = 0;
  for (let width = 1; width <= size; width *= 2) for (let lo = 0; lo < size; lo += width) if (padded.slice(lo, lo + width).some((v) => v !== 0)) count++;
  return count;
}

const toOp = (o: [string, number, number, number?]): PstOp =>
  o[0] === 'query' ? { kind: 'query', version: o[1], left: o[2], right: o[3]! } : o[0] === 'get' ? { kind: 'get', version: o[1], index: o[2] } : { kind: o[0] as 'update' | 'add', version: o[1], index: o[2], value: o[3]! };

/** Every frame: a caption, a line in range, blocks inside the picture, no two blocks of a panel overlapping, and each node drawn in full at most once. */
function frameIssues(frames: Array<Frame<PersistentTreeState>>, codeLines: number): string[] {
  const out: string[] = [];
  for (const f of frames) {
    const s = f.state;
    if (f.caption.length <= 10) out.push(`short caption: ${f.caption}`);
    if (f.line !== undefined && !(f.line >= 0 && f.line < codeLines)) out.push(`line ${f.line}`);
    const full = new Set<string>();
    for (const p of s.panels) {
      const keys = new Set<string>();
      for (const b of p.blocks) {
        if (keys.has(b.key)) out.push(`${p.title}: duplicate block ${b.key}`);
        keys.add(b.key);
        if (!(b.lo >= 0 && b.hi < s.columns && b.lo <= b.hi && b.row >= 0 && b.row < s.rows)) out.push(`${p.title}: block ${b.key} outside the picture`);
        if (!b.dashed && b.badge) {
          if (full.has(b.badge)) out.push(`node ${b.badge} drawn in full twice`);
          full.add(b.badge);
        }
        if (b.dashed && b.badge && b.value !== undefined) out.push(`dashed ${b.badge} carries a value`);
        for (const o of p.blocks) if (o !== b && o.row === b.row && o.lo <= b.hi && b.lo <= o.hi) out.push(`${p.title}: blocks ${b.key} and ${o.key} overlap`);
      }
    }
    if (s.colLabels.length !== s.columns) out.push('column labels');
  }
  return out;
}

/** Arithmetic and node facts a caption states, checked against the final node lists (nodes never change once made). */
function captionIssues(caption: string, t: PstNodes): string[] {
  const out: string[] = [];
  for (const m of caption.matchAll(/((?:-?\d+ \+ )+-?\d+) = (-?\d+)/g)) {
    const terms = m[1].split(' + ').map(Number);
    if (terms.reduce((a, b) => a + b, 0) !== Number(m[2])) out.push(m[0]);
  }
  for (const m of caption.matchAll(/(?<![\d\]+] )(-?\d+) - (-?\d+) = (-?\d+)/g)) if (Number(m[1]) - Number(m[2]) !== Number(m[3])) out.push(m[0]);
  for (const m of caption.matchAll(/#(\d+) = \((\d+), (\d+), (?:(-?\d+) \+ (-?\d+) = )?(-?\d+)\)/g)) {
    const [node, l, r, a, b, s] = [m[1], m[2], m[3], m[4], m[5], m[6]].map((v) => (v === undefined ? undefined : Number(v)));
    if (t.left[node!] !== l || t.right[node!] !== r || t.total[node!] !== s) out.push(`node fact ${m[0]}`);
    if (a !== undefined && (t.total[l!] !== a || t.total[r!] !== b)) out.push(`children totals ${m[0]}`);
  }
  for (const m of caption.matchAll(/(?<!- )total\[(\d+)\] = (-?\d+)(?! - )/g)) if (t.total[Number(m[1])] !== Number(m[2])) out.push(m[0]);
  for (const m of caption.matchAll(/total\[(\d+)\] - total\[(\d+)\] = (-?\d+) - (-?\d+)/g)) if (t.total[Number(m[1])] !== Number(m[3]) || t.total[Number(m[2])] !== Number(m[4])) out.push(m[0]);
  for (const m of caption.matchAll(/k = (\d+) <= (\d+)/g)) if (!(Number(m[1]) <= Number(m[2]))) out.push(m[0]);
  for (const m of caption.matchAll(/k = (\d+) > (\d+)/g)) if (!(Number(m[1]) > Number(m[2]))) out.push(m[0]);
  for (const m of caption.matchAll(/index (-?\d+) (<=|>) mid (-?\d+)/g)) if ((Number(m[1]) <= Number(m[3])) !== (m[2] === '<=')) out.push(m[0]);
  for (const m of caption.matchAll(/(-?\d+)\.\.(-?\d+)/g)) if (Number(m[1]) > Number(m[2]) && !/greater than|range|out of/.test(caption)) out.push(`range ${m[0]}`);
  return out;
}

/** Wrong plurals and leftovers of string building. */
function wordingIssues(caption: string): string[] {
  const out: string[] = [];
  if (/undefined|NaN|\bnull\b|\[object|#-\d/.test(caption)) out.push('a value did not print');
  if (/\b1 (nodes|calls|blocks|steps|levels|values|versions|queries|positions|ranks|new nodes|distinct values)\b/.test(caption)) out.push('plural after 1');
  if (/\b(0|[2-9]|\d{2,}) (node|call|block|step|level|value|version|query|position|distinct value)\b(?!s)/.test(caption)) out.push('singular after a count');
  if (/\s{2}|\s[.,:]|\.\./.test(caption.replace(/-?\d+\.\.-?\d+/g, 'R'))) out.push('stray space or dots');
  return out;
}

describe('persistentTrace (sums, path copying)', () => {
  it('reproduces every golden fixture: the nodes, roots, results, errors and query calls', () => {
    const cases = fixtures.persistentSegmentTree as Array<{
      arr: number[];
      size: number;
      build: { nodes: number[][]; root: number };
      ops: Array<[string, number, number, number?]>;
      steps: Array<{ result?: number; error?: string; made: number[][]; calls?: number[][] }>;
      roots: number[];
    }>;
    expect(cases.length).toBe(50);
    for (const c of cases) {
      const run = persistentTrace({ arr: c.arr, ops: c.ops.map(toOp) });
      const where = JSON.stringify([c.arr, c.ops]);
      expect(run.nodes.size, where).toBe(c.size);
      expect(run.build, where).toEqual(c.build);
      expect(run.nodes.roots, where).toEqual(c.roots);
      c.steps.forEach((want, i) => {
        const got = run.steps[i];
        if (want.error) expect(got.error, where).toBe(want.error);
        else expect(got.result, where).toBe(want.result);
        expect(got.made, where).toEqual(want.made);
        if (want.calls) expect(got.calls, where).toEqual(want.calls);
      });
    }
  });

  it('keeps every version equal to a brute-force copy, with height + 1 nodes per update', () => {
    const rand = rng(20261128);
    for (let trial = 0; trial < 300; trial++) {
      const n = int(rand, 1, 8);
      const arr = Array.from({ length: n }, () => (rand() < 0.3 ? 0 : int(rand, -50, 50)));
      const ops: PstOp[] = [];
      const copies = [[...arr]];
      for (let u = 0; u < 4; u++) {
        const version = int(rand, 0, copies.length - 1);
        const index = int(rand, 0, n - 1);
        const value = int(rand, -50, 50);
        const add = rand() < 0.4;
        ops.push(add ? { kind: 'add', version, index, value } : { kind: 'update', version, index, value });
        const copy = [...copies[version]];
        copy[index] = add ? copy[index] + value : value;
        copies.push(copy);
        const l = int(rand, 0, n - 1);
        ops.push({ kind: 'query', version: int(rand, 0, copies.length - 1), left: l, right: int(rand, l, n - 1) });
      }
      const run = persistentTrace({ arr, ops });
      const t = run.nodes;
      copies.forEach((copy, v) => expect(valuesOf(t, v)).toEqual(copy));
      const build = blocksWithNonzero(arr, t.size);
      expect(run.build.nodes.length).toBe(build);
      expect(t.count).toBe(1 + build + 4 * (t.height + 1));
      ops.forEach((op, i) => {
        const step = run.steps[i];
        if (op.kind === 'query') {
          const versionNo = ops.slice(0, i).filter((o) => o.kind !== 'query').length;
          if (op.version <= versionNo) {
            const want = copies[op.version].slice(op.left, op.right + 1).reduce((a, b) => a + b, 0);
            expect(step.result).toBe(want);
            expect(step.calls!.length).toBeLessThanOrEqual(Math.max(1, 4 * t.height - 1));
          } else expect(step.error).toBe('IndexError');
        } else expect(step.made.length).toBe(t.height + 1);
      });
      expect(frameIssues(run.frames, PST_CODE.length)).toEqual([]);
    }
  });

  it('draws the README example: version 0, then two copies of its paths', () => {
    const run = persistentTrace(parsePersistent('[1, 3, 5, 7]; update 0 2 10, update 0 0 4, query 1 0 3, query 2 1 2'));
    const t = run.nodes;
    expect(t.left).toEqual([0, 0, 0, 1, 0, 0, 4, 3, 0, 8, 3, 0, 11, 12]);
    expect(t.right).toEqual([0, 0, 0, 2, 0, 0, 5, 6, 0, 5, 9, 0, 2, 6]);
    expect(t.total).toEqual([0, 1, 3, 4, 5, 7, 12, 16, 10, 17, 21, 4, 7, 19]);
    expect(t.roots).toEqual([7, 10, 13]);
    expect(run.steps.map((s) => s.result)).toEqual([1, 2, 21, 8]);
    const captions = run.frames.map((f) => f.caption);
    expect(captions).toContain('At the leaf (position 2): make node #8 = (0, 0, 10). The old leaf #4 stays as it is.');
    expect(captions.some((c) => c.includes('the old right child #5 is kept, shared. Make node #9 = (8, 5, 10 + 7 = 17).'))).toBe(true);
    expect(captions.some((c) => c.includes('the old left child #3 is kept, shared. Make node #10 = (3, 9, 4 + 17 = 21).'))).toBe(true);
    // Side by side, version 1 draws its own three nodes and points at #3 and #5, drawn in version 0.
    const ready = run.frames.find((f) => f.caption.startsWith('roots.append(#10)'))!;
    const [v0, v1] = ready.state.panels;
    expect(v0.blocks.filter((b) => !b.dashed).map((b) => b.badge)).toEqual(['#7', '#3', '#1', '#2', '#6', '#4', '#5']);
    expect(v1.blocks.map((b) => [b.badge, b.dashed ?? false])).toEqual([
      ['#10', false],
      ['#3', true],
      ['#9', false],
      ['#8', false],
      ['#5', true],
    ]);
    // The last frame shows all three versions, each node in full once.
    const last = run.frames[run.frames.length - 1];
    expect(last.state.panels.map((p) => p.title)).toEqual(['version 0', 'version 1', 'version 2']);
    expect(last.caption).toContain(`14 nodes = 1 + 7 (build) + 2 ${X} 3`);
    expect(last.state.panels[2].blocks.map((b) => [b.badge, b.dashed ?? false])).toEqual([
      ['#13', false],
      ['#12', false],
      ['#11', false],
      ['#2', true],
      ['#6', true],
    ]);
  });

  it('collapses zeros into node 0 and reports IndexError without making a node', () => {
    const zeros = persistentTrace(parsePersistent('[0, 5, 0, 0, 2]; update 0 4 0, query 1 0 4, get 0 3'));
    expect(zeros.build.nodes.length).toBe(blocksWithNonzero([0, 5, 0, 0, 2], 8));
    const v0 = zeros.frames.find((f) => f.caption.startsWith('Version 0 is root'))!.state.panels[0];
    expect(v0.blocks.filter((b) => b.badge === '#0').map((b) => b.key)).toEqual(['3:0', '2:2', '3:5', '2:6']);
    expect(zeros.steps.map((s) => s.result)).toEqual([1, 5, 0]);
    const bad = persistentTrace(parsePersistent('[1, 3, 5, 7]; update 1 0 5, get 0 4, query 0 3 2, update 0 3 1, query 1 0 3'));
    expect(bad.steps.map((s) => s.error ?? s.result)).toEqual(['IndexError', 'IndexError', 'IndexError', 1, 10]);
    expect(bad.steps.slice(0, 3).every((s) => s.made.length === 0)).toBe(true);
    const notes = bad.frames.filter((f) => f.state.note).map((f) => f.state.note);
    expect(notes).toEqual([
      `${SYM.cross} IndexError: version 1 does not exist (versions 0..0).`,
      `${SYM.cross} IndexError: index 4 out of range for size 4. Valid indices are 0..3.`,
      `${SYM.cross} IndexError: left 3 is greater than right 2.`,
    ]);
    const empty = persistentTrace(parsePersistent('[]; query 0 0 0'));
    expect(empty.nodes.roots).toEqual([0]);
    expect(empty.steps[0].error).toBe('IndexError');
  });

  it('parses the script and rejects bad input', () => {
    expect(parsePersistent('[1, 2]; u 0 1 5, a 1 0 -2, q 2 0 1, g 0 1').ops.map((o) => o.kind)).toEqual(['update', 'add', 'query', 'get']);
    expect(() => parsePersistent('[1, 2, 3, 4, 5, 6, 7, 8, 9]')).toThrow(InputError);
    expect(() => parsePersistent('[1, 2]; update 0 1')).toThrow(/version, index, value/);
    expect(() => parsePersistent('[1, 2]; jump 0 1 2')).toThrow(/Unknown operation/);
    expect(() => parsePersistent('[1]; u 0 0 1, u 0 0 1, u 0 0 1, u 0 0 1, u 0 0 1')).toThrow(/At most 4 updates/);
  });
});

describe('kthTrace (prefix versions, the k-th smallest)', () => {
  it('reproduces every golden fixture: values, nodes, roots, answers, errors and the totals read', () => {
    const cases = fixtures.persistentKth as Array<{
      arr: number[];
      values: number[];
      nodes: number[][];
      roots: number[];
      queries: Array<{ q: [number, number, number]; result?: number; error?: string; reads?: number[] }>;
    }>;
    expect(cases.length).toBe(50);
    for (const c of cases) {
      const queries = c.queries.map(({ q }): KthQuery => ({ left: q[0], right: q[1], k: q[2] }));
      const run = kthTrace({ arr: c.arr, queries });
      const where = JSON.stringify([c.arr, queries]);
      expect(run.values, where).toEqual(c.values);
      expect(run.nodes.triples(1), where).toEqual(c.nodes);
      expect(run.nodes.roots, where).toEqual(c.roots);
      c.queries.forEach((want, i) => {
        const got = run.steps[i];
        if (want.error) expect(got.error, where).toBe(want.error);
        else {
          expect(got.result, where).toBe(want.result);
          expect(got.reads, where).toEqual(want.reads);
        }
      });
    }
  });

  it('agrees with a sorted slice on random arrays with duplicates, reading 2h totals', () => {
    const rand = rng(1128);
    for (let trial = 0; trial < 400; trial++) {
      const n = int(rand, 1, 10);
      const pool = Array.from({ length: int(rand, 1, 8) }, () => int(rand, -40, 40));
      const arr = Array.from({ length: n }, () => pool[int(rand, 0, pool.length - 1)]);
      const queries: KthQuery[] = [];
      for (let q = 0; q < 4; q++) {
        const left = int(rand, 0, n - 1);
        const right = int(rand, left, n - 1);
        queries.push({ left, right, k: int(rand, 1, right - left + 1) });
      }
      const run = kthTrace({ arr, queries });
      const t = run.nodes;
      expect(t.count).toBe(1 + n * (t.height + 1));
      expect(t.roots[0]).toBe(0);
      queries.forEach((q, i) => {
        const sorted = arr.slice(q.left, q.right + 1).sort((a, b) => a - b);
        expect(run.steps[i].result).toBe(sorted[q.k - 1]);
        expect(run.steps[i].reads!.length).toBe(2 * t.height);
      });
      expect(frameIssues(run.frames, KTH_CODE.length)).toEqual([]);
    }
  });

  it('walks versions 7 and 2 for kth_smallest(2, 6, 3) (the README trace)', () => {
    const run = kthTrace(parseKth('[3, 1, 4, 1, 5, 9, 2, 6]; kth 2 6 3, kth 1 3 2'));
    expect(run.values).toEqual([1, 2, 3, 4, 5, 6, 9]);
    expect(run.nodes.count).toBe(33);
    expect(run.nodes.roots).toEqual([0, 4, 8, 12, 16, 20, 24, 28, 32]);
    expect(run.steps.map((s) => s.result)).toEqual([4, 1]);
    const walk = run.frames.filter((f) => f.line === 7 || f.line === 8).slice(0, 3).map((f) => f.caption);
    expect(walk[0]).toContain('= 5 - 2 = 3 of the values. k = 3 <= 3');
    expect(walk[1]).toContain('= 3 - 1 = 2 of the values. k = 3 > 2, so skip them: k = 3 - 2 = 1, go right.');
    expect(walk[2]).toContain('= 1 - 1 = 0 of the values. k = 1 > 0');
    const end = run.frames.find((f) => f.line === 9)!;
    expect(end.caption).toContain('kth_smallest returns values[3] = 4. Sorted, a[2..6] is [1, 2, 4, 5, 9], and its 3rd value is 4.');
    // Three panels: version 2, version 7 (its nodes shared with version 2 dashed) and the difference.
    expect(end.state.panels.map((p) => p.title)).toEqual(['version 2', 'version 7', 'difference']);
    const diff = end.state.panels[2];
    expect(diff.blocks.find((b) => b.key === '0:0')!.value).toBe(5);
    expect(diff.blocks.find((b) => b.key === '3:2')).toMatchObject({ value: 0, dashed: true });
  });

  it('reports IndexError and ValueError as Python does', () => {
    const run = kthTrace(parseKth('[5, 2, 8, 2]; kth 1 3 4, kth 3 2 1, kth 0 4 1, kth 1 3 3'));
    expect(run.steps.map((s) => s.error ?? s.result)).toEqual(['ValueError', 'IndexError', 'IndexError', 8]);
    const empty = kthTrace(parseKth('[]; kth 0 0 1'));
    expect(empty.steps[0].error).toBe('IndexError');
    expect(empty.nodes.count).toBe(1);
    expect(() => parseKth('[1, 2, 3, 4, 5, 6, 7, 8, 9]')).toThrow(/At most 8 distinct values/);
    expect(() => parseKth('[1, 2]; kth 0 1')).toThrow(/left, right and k/);
  });
});

describe('captions', () => {
  it('state the right numbers and words over thousands of random runs', { timeout: 60000 }, () => {
    const rand = rng(77);
    const issues: string[] = [];
    let captions = 0;
    for (let trial = 0; trial < 1500; trial++) {
      const n = int(rand, 0, 8);
      const arr = Array.from({ length: n }, () => (rand() < 0.3 ? 0 : int(rand, -60, 60)));
      const ops: PstOp[] = [];
      let versions = 1;
      for (let i = int(rand, 1, 8); i > 0 && ops.length < 8; i--) {
        const r = rand();
        const version = rand() < 0.9 ? int(rand, 0, versions - 1) : int(rand, -1, versions);
        const index = rand() < 0.9 ? int(rand, 0, Math.max(0, n - 1)) : int(rand, -1, n);
        if (r < 0.45 && ops.filter((o) => o.kind === 'update' || o.kind === 'add').length < 4) {
          ops.push(rand() < 0.6 ? { kind: 'update', version, index, value: int(rand, -60, 60) } : { kind: 'add', version, index, value: int(rand, -9, 9) });
          versions += 1;
        } else if (r < 0.85) {
          const left = int(rand, 0, Math.max(0, n - 1));
          ops.push({ kind: 'query', version, left, right: rand() < 0.9 ? int(rand, left, Math.max(left, n - 1)) : left - 1 });
        } else ops.push({ kind: 'get', version, index });
      }
      const run = persistentTrace({ arr, ops });
      for (const f of run.frames) {
        captions++;
        for (const issue of [...captionIssues(f.caption, run.nodes), ...wordingIssues(f.caption)]) issues.push(`${JSON.stringify([arr, ops])}: ${issue}: ${f.caption}`);
      }
    }
    for (let trial = 0; trial < 1500; trial++) {
      const n = int(rand, 0, 10);
      const pool = Array.from({ length: int(rand, 1, 8) }, () => int(rand, -60, 60));
      const arr = Array.from({ length: n }, () => pool[int(rand, 0, pool.length - 1)]);
      const queries: KthQuery[] = Array.from({ length: int(rand, 1, 4) }, () => {
        const left = int(rand, -1, Math.max(0, n - 1));
        const right = int(rand, left, n);
        return { left, right, k: int(rand, 0, right - left + 2) };
      });
      const run = kthTrace({ arr, queries });
      for (const f of run.frames) {
        captions++;
        for (const issue of [...captionIssues(f.caption, run.nodes), ...wordingIssues(f.caption)]) issues.push(`${JSON.stringify([arr, queries])}: ${issue}: ${f.caption}`);
        const ord = f.caption.match(/its (\d+)(st|nd|rd|th) value is (-?\d+)/);
        if (ord && ordinal(Number(ord[1])) !== `${ord[1]}${ord[2]}`) issues.push(`ordinal: ${f.caption}`);
      }
      // The answer a caption names is the k-th of the sorted slice.
      queries.forEach((q, i) => {
        const step = run.steps[i];
        if (step.result !== undefined) {
          const sorted = arr.slice(q.left, q.right + 1).sort((a, b) => a - b);
          if (step.result !== sorted[q.k - 1]) issues.push(`answer ${JSON.stringify([arr, q])}`);
        }
      });
    }
    expect(captions).toBeGreaterThan(20000);
    expect(issues.slice(0, 10)).toEqual([]);
  });

  it('ordinal', () => {
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 101, 111].map(ordinal)).toEqual(['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd', '101st', '111th']);
  });
});
