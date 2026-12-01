import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { InputError } from '../core/types';
import { expectWellFormedPlane, rng } from './geometryTestKit';
import { cross, type XY } from './pointLineCircle';
import {
  compareSegs,
  CoverTree,
  orient,
  pairTest,
  parseRectangles,
  parseSweepSegments,
  rectangleUnionTrace,
  SHAMOS_HOEY_CODE,
  shamosHoeyTrace,
  sweepEvents,
  UNION_CODE,
  type Rect,
  type Seg,
} from './sweepLine';

const fixtures = JSON.parse(readFileSync(new URL('./__fixtures__/geometry.json', import.meta.url), 'utf8'));

interface SegmentsCase {
  segments: Seg[];
  tests: Array<[Seg, Seg, boolean]>;
  statuses: number[][];
  pair: [number, number] | null;
  events: number;
  checks: number;
}

interface UnionCase {
  rects: Rect[];
  error?: string;
  ys: number[];
  covered: number[];
  areas: number[];
  area: number;
  events: number;
  visits: number;
}

/* ---------- independent references ---------- */

const same = (p: XY, q: XY) => p[0] === q[0] && p[1] === q[1];

/** p on the closed segment ef: collinear, and between the ends by a dot product. */
function onSegment(p: XY, e: XY, f: XY): boolean {
  if (same(e, f)) return same(p, e);
  const dot = (p[0] - e[0]) * (f[0] - e[0]) + (p[1] - e[1]) * (f[1] - e[1]);
  return cross(e, f, p) === 0 && dot >= 0 && dot <= (f[0] - e[0]) ** 2 + (f[1] - e[1]) ** 2;
}

/** The parametric test with no division. */
function meet(s: Seg, t: Seg): boolean {
  const [a, b] = s;
  const [c, d] = t;
  const r = [b[0] - a[0], b[1] - a[1]];
  const q = [d[0] - c[0], d[1] - c[1]];
  let rxq = r[0] * q[1] - r[1] * q[0];
  if (rxq !== 0) {
    const w = [c[0] - a[0], c[1] - a[1]];
    let tt = w[0] * q[1] - w[1] * q[0];
    let u = w[0] * r[1] - w[1] * r[0];
    if (rxq < 0) [rxq, tt, u] = [-rxq, -tt, -u];
    return tt >= 0 && tt <= rxq && u >= 0 && u <= rxq;
  }
  return onSegment(a, c, d) || onSegment(b, c, d) || onSegment(c, a, b) || onSegment(d, a, b);
}

function brutePairs(segs: Seg[]): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  for (let i = 0; i < segs.length; i++) for (let j = i + 1; j < segs.length; j++) if (meet(segs[i], segs[j])) out.push([i, j]);
  return out;
}

/** The height at x as a fraction [num, den], den > 0; a vertical segment's lower end. */
function height(s: Seg, x: number): [number, number] {
  const [a, b] = orient(s);
  if (a[0] === b[0]) return [a[1], 1];
  return [a[1] * (b[0] - a[0]) + (b[1] - a[1]) * (x - a[0]), b[0] - a[0]];
}
const heightCmp = (p: [number, number], q: [number, number]) => Math.sign(p[0] * q[1] - q[0] * p[1]);

/** The union area over the compressed grid. */
function gridArea(rects: Rect[]): number {
  const xs = [...new Set(rects.flatMap((r) => [r[0], r[2]]))].sort((a, b) => a - b);
  const ys = [...new Set(rects.flatMap((r) => [r[1], r[3]]))].sort((a, b) => a - b);
  let total = 0;
  for (let i = 0; i + 1 < xs.length; i++) {
    for (let j = 0; j + 1 < ys.length; j++) {
      if (rects.some((r) => r[0] <= xs[i] && xs[i + 1] <= r[2] && r[1] <= ys[j] && ys[j + 1] <= r[3])) total += (xs[i + 1] - xs[i]) * (ys[j + 1] - ys[j]);
    }
  }
  return total;
}

/** The union of [y1, y2) intervals, as sorted disjoint runs. */
function runsOf(intervals: Array<[number, number]>): Array<[number, number]> {
  const sorted = intervals.filter(([a, b]) => a < b).sort((p, q) => p[0] - q[0]);
  const out: Array<[number, number]> = [];
  for (const [a, b] of sorted) {
    const last = out[out.length - 1];
    if (last && a <= last[1]) last[1] = Math.max(last[1], b);
    else out.push([a, b]);
  }
  return out;
}
const runsText = (runs: Array<[number, number]>) => (runs.length ? runs.map(([a, b]) => `[${a}, ${b})`).join(', ') : 'nothing');

/* ---------- random inputs ---------- */

function randomSegments(rand: () => number, n: number, span: number): Seg[] {
  const c = () => Math.floor(rand() * (2 * span + 1)) - span;
  const segs: Seg[] = [];
  for (let k = 0; k < n; k++) {
    const a: XY = [c(), c()];
    const r = rand();
    let b: XY;
    if (r < 0.15) b = [a[0], c()];
    else if (r < 0.22) b = [a[0], a[1]];
    else if (r < 0.32 && segs.length) b = [...segs[Math.floor(rand() * segs.length)][Math.floor(rand() * 2)]] as XY;
    else if (r < 0.66) b = [a[0] + Math.floor(rand() * 4), a[1] + Math.floor(rand() * 5) - 2];
    else b = [c(), c()];
    segs.push(rand() < 0.5 ? [a, b] : [b, a]);
  }
  return segs;
}

function randomRects(rand: () => number, n: number, span: number): Rect[] {
  const c = () => Math.floor(rand() * (2 * span + 1)) - span;
  return Array.from({ length: n }, (): Rect => {
    const [x1, x2] = [c(), c()].sort((a, b) => a - b);
    const [y1, y2] = [c(), c()].sort((a, b) => a - b);
    return [x1, y1, x2, y2];
  });
}

/* ---------- captions ---------- */

const plural = (k: number, word: string) => `${k} ${word}${k === 1 ? '' : 's'}`;
const pt = (s: string): XY => {
  const m = s.match(/^\((-?\d+), (-?\d+)\)$/);
  if (!m) throw new Error(`not a point: ${s}`);
  return [Number(m[1]), Number(m[2])];
};

const checkedSweep: Record<string, number> = { insert: 0, why: 0, status: 0, remove: 0, test: 0, proper: 0, end: 0, side: 0, found: 0, none: 0 };

function leftovers(caption: string): string[] {
  const out: string[] = [];
  if (/undefined|NaN|\bnull\b|\[object|Infinity/.test(caption)) out.push('a value did not print');
  if (/\b1 (events|pair tests|rectangles|nodes|segments|elementary intervals)\b/.test(caption)) out.push('plural after 1');
  if (/\b(0|[2-9]|\d{2,}) (event|pair test|rectangle|node|segment|elementary interval)\b(?!s)/.test(caption)) out.push('singular after a count');
  if (/\s{2}|\s[.,:]|\.\./.test(caption)) out.push('stray space or dot');
  return out;
}

/** Every number and claim in the Shamos-Hoey captions, recomputed from the input. */
function sweepCaptionIssues(input: Seg[], captions: string[]): string[] {
  const out: string[] = [];
  const segs = input.map(orient);
  const n = segs.length;
  const inStatus = new Set<number>();
  let lastStatus: number[] = [];
  let events = 0;
  let tests = 0;
  let foundAt: number | null = null;
  for (const c of captions) {
    out.push(...leftovers(c));
    const ins = c.match(/^x = (-?\d+): insert s(\d+), from (\([^)]*\)) to (\([^)]*\))\. /);
    if (ins) {
      checkedSweep.insert++;
      events++;
      foundAt = Number(ins[1]);
      const i = Number(ins[2]);
      if (!same(pt(ins[3]), segs[i][0]) || !same(pt(ins[4]), segs[i][1]) || segs[i][0][0] !== Number(ins[1])) out.push(`insert ends ${c}`);
      inStatus.add(i);
      for (const m of c.matchAll(/(Below|Above) it: s(\d+), since (.*?)\. /g)) {
        checkedSweep.why++;
        const k = Number(m[2]);
        const p = segs[i][0];
        const s = segs[k];
        const want = m[1] === 'Below' ? -1 : 1;
        if (compareSegs(segs, k, i) !== want) out.push(`neighbour side ${m[0]}`);
        const cm = m[3].match(/^cross\(s(\d+), (\([^)]*\))\) = (-?\d+)(?: (>|<) 0 puts (\([^)]*\)) (above|below) s(\d+)|: (\([^)]*\)) is on s(\d+), equal heights, so the lower index goes first)$/);
        const vm = m[3].match(/^s(\d+) is vertical(?:, so its height is its lower end (\([^)]*\)), (below|above) (\([^)]*\))| and starts at (\([^)]*\)) too: equal heights, so the lower index goes first)$/);
        if (cm) {
          const v = cross(s[0], s[1], p);
          if (Number(cm[1]) !== k || !same(pt(cm[2]), p) || Number(cm[3]) !== v) out.push(`cross value ${m[0]}`);
          if (cm[4] && ((cm[4] === '>') !== v > 0 || (cm[6] === 'above') !== v > 0)) out.push(`cross words ${m[0]}`);
          if (!cm[4] && v !== 0) out.push(`on it ${m[0]}`);
          if (s[0][0] === s[1][0]) out.push(`a vertical segment explained by a cross product ${m[0]}`);
        } else if (vm) {
          if (s[0][0] !== s[1][0] || Number(vm[1]) !== k) out.push(`not vertical ${m[0]}`);
          if (vm[2] && (!same(pt(vm[2]), s[0]) || (vm[3] === 'below') !== s[0][1] < p[1])) out.push(`vertical words ${m[0]}`);
          if (vm[5] && s[0][1] !== p[1]) out.push(`vertical tie ${m[0]}`);
        } else out.push(`unread reason ${m[0]}`);
      }
    }
    const rem = c.match(/^x = (-?\d+): remove s(\d+) at its right end (\([^)]*\))\. /);
    if (rem) {
      checkedSweep.remove++;
      events++;
      foundAt = Number(rem[1]);
      const i = Number(rem[2]);
      if (!same(pt(rem[3]), segs[i][1]) || segs[i][1][0] !== Number(rem[1])) out.push(`remove end ${c}`);
      const between = c.match(/It was between s(\d+) and s(\d+), which are now next to each other/);
      const pos = lastStatus.indexOf(i);
      if (between && (lastStatus[pos - 1] !== Number(between[1]) || lastStatus[pos + 1] !== Number(between[2]))) out.push(`neighbours ${c}`);
      if (!between && pos > 0 && pos + 1 < lastStatus.length) out.push(`missed neighbours ${c}`);
      inStatus.delete(i);
    }
    const st = c.match(/Status, bottom to top: (.*)\.$/);
    if (st) {
      checkedSweep.status++;
      const listed = st[1] === 'empty' ? [] : st[1].split(', ').map((t) => Number(t.slice(1)));
      if ([...listed].sort().join() !== [...inStatus].sort().join()) out.push(`status members ${c}`);
      const x = foundAt!;
      for (let k = 0; k + 1 < listed.length; k++) {
        if (heightCmp(height(segs[listed[k]], x), height(segs[listed[k + 1]], x)) > 0) out.push(`status order at x = ${x}: ${c}`);
      }
      lastStatus = listed;
    }
    const t = c.match(/^segments_intersect\(s(\d+), s(\d+)\): o1 = (-?\d+), o2 = (-?\d+), o3 = (-?\d+), o4 = (-?\d+)\. (.*)$/);
    if (t) {
      checkedSweep.test++;
      tests++;
      const [a, b] = [Number(t[1]), Number(t[2])];
      const [p1, p2] = segs[a];
      const [p3, p4] = segs[b];
      const o = [cross(p1, p2, p3), cross(p1, p2, p4), cross(p3, p4, p1), cross(p3, p4, p2)];
      if ([3, 4, 5, 6].map((k) => Number(t[k])).join() !== o.join()) out.push(`orientations ${c}`);
      const met = meet(segs[a], segs[b]);
      const rest = t[7];
      const proper = rest.match(/^o1 and o2 have opposite signs, and so do o3 and o4: a proper crossing, at \((-?[\d.]+), (-?[\d.]+)\)\.$/);
      const end = rest.match(/^o(\d) = 0 and (\([^)]*\)), an end of s(\d+), is in the box of s(\d+): it lies on s\d+, so they meet there\.$/);
      const side = rest.match(/^(o1 and o2|o3 and o4) have the same sign: both ends of s(\d+) are on one side of s(\d+), so they do not meet\.$/);
      if (proper) {
        checkedSweep.proper++;
        const q: XY = [Number(proper[1]), Number(proper[2])];
        if (!(Math.sign(o[0]) * Math.sign(o[1]) < 0 && Math.sign(o[2]) * Math.sign(o[3]) < 0) || !met) out.push(`proper ${c}`);
        for (const [e, f] of [segs[a], segs[b]]) {
          const len = Math.hypot(f[0] - e[0], f[1] - e[1]);
          if (Math.abs(cross(e, f, q)) / len > 0.02) out.push(`crossing point off ${c}`);
        }
      } else if (end) {
        checkedSweep.end++;
        const k = Number(end[1]);
        const p = pt(end[2]);
        const [owner, other] = k <= 2 ? [a, b] : [b, a];
        if (o[k - 1] !== 0 || Number(end[3]) !== other || Number(end[4]) !== owner || !onSegment(p, segs[owner][0], segs[owner][1]) || !segs[other].some((e) => same(e, p))) out.push(`end ${c}`);
      } else if (side) {
        checkedSweep.side++;
        const [x1, x2] = side[1] === 'o1 and o2' ? [o[0], o[1]] : [o[2], o[3]];
        if (Math.sign(x1) * Math.sign(x2) <= 0 || met) out.push(`same side ${c}`);
      } else if (rest !== "The zeros put an end on the other segment's line, but outside its box: they do not meet." || met) out.push(`unread test ${c}`);
    }
    const found = c.match(/^Found: shamos_hoey returns \((\d+), (\d+)\) after (\d+) events? and (\d+) pair tests?, where testing all pairs would take (\d+)\./);
    if (found) {
      checkedSweep.found++;
      const [i, j] = [Number(found[1]), Number(found[2])];
      if (!(i < j) || !meet(segs[i], segs[j]) || Number(found[3]) !== events || Number(found[4]) !== tests || Number(found[5]) !== (n * (n - 1)) / 2) out.push(`found ${c}`);
      if (!c.includes(`after ${plural(events, 'event')} and ${plural(tests, 'pair test')}`)) out.push(`found plural ${c}`);
      const ahead = c.match(/They meet at x = (-?[\d.]+), right of the line/);
      if (ahead && !(Number(ahead[1]) > foundAt!)) out.push(`ahead ${c}`);
    }
    const none = c.match(/^All (\d+) events? done and no test succeeded: no two segments intersect, and shamos_hoey returns None after (\d+) pair tests?, where testing all pairs would take (\d+)\.$/);
    if (none) {
      checkedSweep.none++;
      if (Number(none[1]) !== 2 * n || events !== 2 * n || Number(none[2]) !== tests || Number(none[3]) !== (n * (n - 1)) / 2 || brutePairs(input).length > 0) out.push(`none ${c}`);
    }
  }
  return out;
}

const checkedUnion: Record<string, number> = { start: 0, slab: 0, update: 0, done: 0, error: 0 };

/** Every number in the union captions, recomputed from the rectangles. */
function unionCaptionIssues(rects: Rect[], captions: string[]): string[] {
  const out: string[] = [];
  const open = new Set<number>();
  let area = 0;
  let updates = 0;
  for (const c of captions) {
    out.push(...leftovers(c));
    const start = c.match(/^(\d+) rectangles?\. The distinct y coordinates of their edges, sorted, are ([-\d, ]+): (?:no elementary interval|(\d+) elementary intervals?) between them/);
    if (start) {
      checkedUnion.start++;
      const ys = [...new Set(rects.flatMap((r) => [r[1], r[3]]))].sort((a, b) => a - b);
      if (Number(start[1]) !== rects.length || start[2] !== ys.join(', ') || Number(start[3] ?? 0) !== ys.length - 1) out.push(`start ${c}`);
      if (!c.includes(`${plural(2 * rects.length, 'event')}:`)) out.push(`event count ${c}`);
    }
    const slab = c.match(/^From x = (-?\d+) to x = (-?\d+) the line meets the same covered intervals, (.*), of total length (\d+): the slab adds (\d+) \* (\d+) = (\d+)\. Area (\d+)\.$/);
    if (slab) {
      checkedUnion.slab++;
      const [x0, x1] = [Number(slab[1]), Number(slab[2])];
      const runs = runsOf(rects.filter((r) => r[0] <= x0 && x1 <= r[2]).map((r): [number, number] => [r[1], r[3]]));
      const len = runs.reduce((s, [a, b]) => s + b - a, 0);
      if (slab[3] !== runsText(runs) || Number(slab[4]) !== len || Number(slab[5]) !== len || Number(slab[6]) !== x1 - x0 || Number(slab[7]) !== len * (x1 - x0)) out.push(`slab ${c}`);
      area += len * (x1 - x0);
      if (Number(slab[8]) !== area) out.push(`running area ${c}`);
    }
    const up = c.match(/^x = (-?\d+): (open|close) r(\d+), (?:so every elementary interval of \[(-?\d+), (-?\d+)\) is covered once (more|less); the update visits (\d+) nodes?\.|whose height is 0: \[(-?\d+), (-?\d+)\) holds no elementary interval, and the tree is not touched\.) Covered at the line: (.*), length (\d+)\./);
    if (up) {
      checkedUnion.update++;
      updates++;
      const i = Number(up[3]);
      const r = rects[i];
      const opening = up[2] === 'open';
      if (Number(up[1]) !== (opening ? r[0] : r[2])) out.push(`event x ${c}`);
      if (up[4] !== undefined && (Number(up[4]) !== r[1] || Number(up[5]) !== r[3] || (up[6] === 'more') !== opening || r[1] === r[3])) out.push(`interval ${c}`);
      if (up[8] !== undefined && (Number(up[8]) !== r[1] || Number(up[9]) !== r[3] || r[1] !== r[3])) out.push(`flat ${c}`);
      if (opening) open.add(i);
      else open.delete(i);
      const runs = runsOf([...open].map((k): [number, number] => [rects[k][1], rects[k][3]]));
      if (up[10] !== runsText(runs) || Number(up[11]) !== runs.reduce((s, [a, b]) => s + b - a, 0)) out.push(`covered ${c}`);
    }
    const done = c.match(/^Done: the union area is (\d+), after (\d+) events? whose tree updates visited (\d+) nodes?\. (.*)$/);
    if (done) {
      checkedUnion.done++;
      const total = rects.reduce((s, r) => s + (r[2] - r[0]) * (r[3] - r[1]), 0);
      if (Number(done[1]) !== gridArea(rects) || Number(done[1]) !== area || Number(done[2]) !== 2 * rects.length || updates !== 2 * rects.length) out.push(`done ${c}`);
      const words = total === area ? `It equals the sum of the rectangles' own areas, ${total}: no two of them share any area.` : `The rectangles' own areas add up to ${total}; the union counts every overlapping part once.`;
      if (done[4] !== words) out.push(`total ${c}`);
    }
    if (c.includes('raises ValueError')) {
      checkedUnion.error++;
      const bad = rects.findIndex((r) => r[0] > r[2] || r[1] > r[3]);
      if (bad < 0 || !c.startsWith(`Rectangle ${bad} `)) out.push(`error ${c}`);
    }
  }
  return out;
}

/* ---------- tests ---------- */

describe('shamosHoeyTrace', () => {
  it('matches the Python sweep (golden fixtures)', () => {
    const cases = fixtures.sweepSegments as SegmentsCase[];
    expect(cases.length).toBe(98);
    for (const c of cases) {
      const run = shamosHoeyTrace(c.segments);
      const msg = JSON.stringify(c.segments);
      expect(run.tests, msg).toEqual(c.tests);
      expect(run.statuses, msg).toEqual(c.statuses);
      expect(run.pair, msg).toEqual(c.pair);
      expect([run.events, run.checks], msg).toEqual([c.events, c.checks]);
      expectWellFormedPlane(run.frames, SHAMOS_HOEY_CODE.length);
    }
  });

  it('agrees with a brute force over all pairs on random degenerate sets', () => {
    const rand = rng(1129);
    let found = 0;
    for (let t = 0; t < 3000; t++) {
      const segs = randomSegments(rand, 1 + Math.floor(rand() * 8), 2 + Math.floor(rand() * 5));
      const run = shamosHoeyTrace(segs);
      const pairs = brutePairs(segs);
      expect(run.pair !== null, JSON.stringify(segs)).toBe(pairs.length > 0);
      if (run.pair) {
        found++;
        expect(pairs.map(String), JSON.stringify(segs)).toContain(String(run.pair));
      } else expect(run.events).toBe(2 * segs.length);
      expect(run.checks).toBeLessThanOrEqual(3 * segs.length);
    }
    expect(found).toBeGreaterThan(600);
    expect(found).toBeLessThan(2700);
  });

  it('traces the README example: found at the removal of s1', () => {
    const run = shamosHoeyTrace(parseSweepSegments('(0,0) (8,4); (0,3) (3,2); (1,6) (8,1)'));
    expect(run.pair).toEqual([0, 2]);
    expect([run.events, run.checks]).toEqual([4, 3]);
    expect(run.statuses).toEqual([[0], [0, 1], [0, 1, 2], [0, 2]]);
    const captions = run.frames.map((f) => f.caption);
    expect(captions).toContain('x = 0: insert s1, from (0, 3) to (3, 2). Below it: s0, since cross(s0, (0, 3)) = 24 > 0 puts (0, 3) above s0. Nothing is above it. Status, bottom to top: s0, s1.');
    expect(captions).toContain('x = 3: remove s1 at its right end (3, 2). It was between s0 and s2, which are now next to each other: test them. Status, bottom to top: s0, s2.');
    expect(captions).toContain('segments_intersect(s0, s2): o1 = 44, o2 = -24, o3 = -47, o4 = 21. o1 and o2 have opposite signs, and so do o3 and o4: a proper crossing, at (5.53, 2.76).');
    expect(captions[captions.length - 1]).toBe(
      'Found: shamos_hoey returns (0, 2) after 4 events and 3 pair tests, where testing all pairs would take 3. They meet at x = 5.53, right of the line: the test looks at the whole segments, not only where the line is.',
    );
  });

  it('touching, vertical and repeated segments, and the event order at one x', () => {
    expect(shamosHoeyTrace(parseSweepSegments('(0,0) (2,0); (2,0) (3,1)')).pair).toEqual([0, 1]);
    expect(shamosHoeyTrace(parseSweepSegments('(3,0) (3,6); (3,2) (5,2); (0,9) (9,9)')).pair).toEqual([0, 1]);
    expect(shamosHoeyTrace(parseSweepSegments('(3,0) (3,1); (3,5) (3,6); (3,3) (6,3)')).pair).toBeNull();
    expect(shamosHoeyTrace(parseSweepSegments('(0,0) (2,1); (5,5) (6,6); (2,1) (0,0)')).pair).toEqual([0, 2]);
    expect(sweepEvents([orient([[0, 2], [2, 2]]), orient([[0, 0], [2, 0]]), orient([[2, 1], [0, 1]])])).toEqual([
      [0, 0, 0, 1],
      [0, 0, 1, 2],
      [0, 0, 2, 0],
      [2, 1, 0, 1],
      [2, 1, 1, 2],
      [2, 1, 2, 0],
    ]);
    const vertical = shamosHoeyTrace(parseSweepSegments('(3,0) (3,6); (3,2) (5,2); (0,9) (9,9)'));
    expect(vertical.frames.map((f) => f.caption)).toContain(
      'x = 3: insert s1, from (3, 2) to (5, 2). Below it: s0, since s0 is vertical, so its height is its lower end (3, 0), below (3, 2). Above it: s2, since cross(s2, (3, 2)) = -63 < 0 puts (3, 2) below s2. Status, bottom to top: s0, s1, s2.',
    );
    expect(pairTest(orient([[0, 0], [1, 0]]), orient([[2, 0], [3, 0]])).how).toBe('apart');
    expect(pairTest(orient([[0, 0], [4, 0]]), orient([[2, 0], [2, 3]]))).toMatchObject({ meets: true, how: 'end', which: 1, at: [2, 0] });
  });

  it('keeps every frame its own lists', () => {
    const run = shamosHoeyTrace(parseSweepSegments('(0,0) (8,4); (0,3) (3,2); (1,6) (8,1)'));
    const status = (k: number) => run.frames[k].state.strips?.find((s) => s.label === 'Status, bottom to top')?.items.map((i) => i.text);
    expect(run.frames.map((_, k) => status(k)?.join(' '))).toEqual(['empty', 's0', 's0 s1', 's0 s1', 's0 s1 s2', 's0 s1 s2', 's0 s2', 's0 s2', 's0 s2']);
  });

  it('states only correct numbers and words in its captions, over thousands of random inputs', () => {
    const rand = rng(2911);
    const issues: string[] = [];
    for (let t = 0; t < 3000 && issues.length < 20; t++) {
      const segs = randomSegments(rand, 1 + Math.floor(rand() * 8), 2 + Math.floor(rand() * 6));
      const run = shamosHoeyTrace(segs);
      for (const issue of sweepCaptionIssues(segs, run.frames.map((f) => f.caption))) issues.push(`${JSON.stringify(segs)}: ${issue}`);
      expectWellFormedPlane(run.frames, SHAMOS_HOEY_CODE.length);
    }
    expect(issues).toEqual([]);
    for (const [kind, count] of Object.entries(checkedSweep)) expect(count, kind).toBeGreaterThan(300);
  });
});

describe('rectangleUnionTrace', () => {
  it('matches the Python sweep (golden fixtures)', () => {
    const cases = fixtures.rectangleUnion as UnionCase[];
    expect(cases.length).toBe(71);
    for (const c of cases) {
      const run = rectangleUnionTrace(c.rects);
      const msg = JSON.stringify(c.rects);
      if (c.error) {
        expect(run.error, msg).toBe(c.error);
        continue;
      }
      expect(run.error, msg).toBeUndefined();
      expect([run.ys, run.covered, run.areas], msg).toEqual([c.ys, c.covered, c.areas]);
      expect([run.area, run.events, run.visits], msg).toEqual([c.area, c.events, c.visits]);
      expectWellFormedPlane(run.frames, UNION_CODE.length);
    }
  });

  it('agrees with the compressed grid on random rectangles', () => {
    const rand = rng(1130);
    for (let t = 0; t < 2000; t++) {
      const rects = randomRects(rand, 1 + Math.floor(rand() * 6), 2 + Math.floor(rand() * 8));
      expect(rectangleUnionTrace(rects).area, JSON.stringify(rects)).toBe(gridArea(rects));
    }
  });

  it('traces the README example, slab by slab', () => {
    const run = rectangleUnionTrace(parseRectangles('(0,0) (4,3); (2,1) (6,4); (1,2) (3,5)'));
    expect([run.area, run.events, run.visits]).toEqual([23, 6, 34]);
    expect(run.covered).toEqual([3, 5, 5, 4, 3, 0]);
    expect(run.areas).toEqual([0, 3, 8, 13, 17, 23]);
    const captions = run.frames.map((f) => f.caption);
    expect(captions).toContain('From x = 4 to x = 6 the line meets the same covered intervals, [1, 4), of total length 3: the slab adds 3 * 2 = 6. Area 23.');
    expect(captions).toContain('x = 2: open r1, so every elementary interval of [1, 4) is covered once more; the update visits 9 nodes. Covered at the line: [0, 5), length 5.');
    const tree = new CoverTree([0, 1, 2, 3, 4, 5]);
    tree.add(0, 3, 1);
    tree.add(2, 5, 1);
    expect(tree.coveredLength()).toBe(5);
  });

  it('flat rectangles add nothing, and swapped corners raise ValueError', () => {
    expect(rectangleUnionTrace(parseRectangles('(1,0) (1,5); (0,0) (2,2); (0,1) (9,1)')).area).toBe(4);
    const flat = rectangleUnionTrace(parseRectangles('(0,3) (5,3)'));
    expect([flat.area, flat.events, flat.visits]).toEqual([0, 2, 0]);
    expect(flat.frames.some((f) => f.caption.includes('whose height is 0'))).toBe(true);
    const bad = rectangleUnionTrace(parseRectangles('(0,0) (1,1); (3,0) (1,4)'));
    expect(bad.error).toBe('ValueError: rectangle 1 (3, 0, 1, 4) has x1 > x2 or y1 > y2');
    expect(bad.frames).toHaveLength(1);
  });

  it('states only correct numbers and words in its captions, over thousands of random inputs', () => {
    const rand = rng(3011);
    const issues: string[] = [];
    for (let t = 0; t < 3000 && issues.length < 20; t++) {
      const rects = randomRects(rand, 1 + Math.floor(rand() * 6), 2 + Math.floor(rand() * 6));
      if (rand() < 0.05) rects[0] = [rects[0][2] + 1, rects[0][1], rects[0][0], rects[0][3]];
      const run = rectangleUnionTrace(rects);
      for (const issue of unionCaptionIssues(rects, run.frames.map((f) => f.caption))) issues.push(`${JSON.stringify(rects)}: ${issue}`);
      expectWellFormedPlane(run.frames, UNION_CODE.length);
    }
    expect(issues).toEqual([]);
    for (const [kind, count] of Object.entries(checkedUnion)) expect(count, kind).toBeGreaterThan(100);
  });
});

describe('parsing', () => {
  it('reads segments and rectangles as pairs of points', () => {
    expect(parseSweepSegments('(0,0) (8,4); (0,3) (3,2)')).toEqual([
      [
        [0, 0],
        [8, 4],
      ],
      [
        [0, 3],
        [3, 2],
      ],
    ]);
    expect(parseSweepSegments('(0,0)-(8,4) (0,3)-(3,2)')).toHaveLength(2);
    expect(parseRectangles('(0,0) (4,3); (2,1) (6,4)')).toEqual([
      [0, 0, 4, 3],
      [2, 1, 6, 4],
    ]);
  });

  it('rejects bad input', () => {
    expect(() => parseSweepSegments('')).toThrow(InputError);
    expect(() => parseSweepSegments('(0,0) (1,1) (2,2)')).toThrow(/do not pair up/);
    expect(() => parseSweepSegments('(0,0) (1,1); (2,2)')).toThrow(/exactly two points/);
    expect(() => parseSweepSegments(Array.from({ length: 9 }, (_, i) => `(${i},0) (${i},1)`).join('; '))).toThrow(/At most 8 segments/);
    expect(() => parseRectangles(Array.from({ length: 7 }, (_, i) => `(${i},0) (${i + 1},1)`).join('; '))).toThrow(/At most 6 rectangles/);
    expect(() => parseSweepSegments('(0,0) (1.5,1)')).toThrow(/whole numbers/);
  });
});
