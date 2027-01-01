import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { InputError, type Frame } from '../core/types';
import { stabilizeSweepStatus, type SweepStatusState } from '../renderers/SweepStatusView';
import { bentleyOttmannSpec } from '../specs/geometry';
import {
  BENTLEY_LIMITS,
  BENTLEY_OTTMANN_CODE,
  bentleyOttmannTrace,
  comparePoints,
  crossing,
  eventText,
  fractionText,
  parseBentleyOttmann,
  type EventPt,
} from './bentleyOttmann';
import { expectWellFormedPlane, rng } from './geometryTestKit';
import type { Seg, XY } from './sweepLine';

const fixtures = JSON.parse(readFileSync(new URL('./__fixtures__/geometry.json', import.meta.url), 'utf8'));

interface Case {
  segments: Seg[];
  events: Array<{ p: EventPt; below: number | null; through: number[]; above: number | null; status: number[] }>;
  tests: Array<[Seg, Seg, EventPt | null]>;
  intersections: Array<[string, string, number[]]>;
  counts: [number, number];
}

/* ---------- independent reference: all pairs, with fractions of big integers ---------- */

class Frac {
  readonly n: bigint;
  readonly d: bigint;
  constructor(n: bigint, d: bigint = 1n) {
    let [a, b] = [n < 0n ? -n : n, d < 0n ? -d : d];
    while (b) [a, b] = [b, a % b];
    const s = d < 0n ? -1n : 1n;
    this.n = a ? (s * n) / a : 0n;
    this.d = a ? (s * d) / a : 1n;
  }
  cmp(o: Frac): number {
    const v = this.n * o.d - o.n * this.d;
    return v > 0n ? 1 : v < 0n ? -1 : 0;
  }
  toString() {
    return this.d === 1n ? `${this.n}` : `${this.n}/${this.d}`;
  }
  static of(text: string): Frac {
    const m = /^(-?\d+)(?:\/(\d+))?$/.exec(text);
    if (!m) throw new Error(`not a fraction: ${text}`);
    return new Frac(BigInt(m[1]), BigInt(m[2] ?? 1));
  }
}
type FPoint = [Frac, Frac];
const whole = (p: XY): FPoint => [new Frac(BigInt(p[0])), new Frac(BigInt(p[1]))];
const cmpPoint = (p: FPoint, q: FPoint) => p[0].cmp(q[0]) || p[1].cmp(q[1]);

function contains([a, b]: Seg, [x, y]: FPoint): boolean {
  const [ax, ay, bx, by] = [a[0], a[1], b[0], b[1]].map(BigInt);
  if ((bx - ax) * (y.n - ay * y.d) * x.d !== (by - ay) * (x.n - ax * x.d) * y.d) return false;
  const within = (u: bigint, v: bigint, f: Frac) => (u < v ? u : v) * f.d <= f.n && f.n <= (u < v ? v : u) * f.d;
  return within(ax, bx, x) && within(ay, by, y);
}

/** The point, or the two ends of the overlap, that two segments share. */
function shared(s: Seg, t: Seg): FPoint[] {
  const line = ([a, b]: Seg) => {
    const [A, B] = [BigInt(b[1] - a[1]), BigInt(a[0] - b[0])];
    return [A, B, A * BigInt(a[0]) + B * BigInt(a[1])];
  };
  const [a1, b1, c1] = line(s);
  const [a2, b2, c2] = line(t);
  const det = a1 * b2 - a2 * b1;
  const candidates: FPoint[] = det !== 0n ? [[new Frac(c1 * b2 - c2 * b1, det), new Frac(a1 * c2 - a2 * c1, det)]] : [...s, ...t].map(whole);
  return candidates.filter((p) => contains(s, p) && contains(t, p));
}

function brute(segs: Seg[]): Array<[string, string, number[]]> {
  const points: FPoint[] = [];
  segs.forEach((s, i) => segs.slice(i + 1).forEach((t) => points.push(...shared(s, t))));
  points.sort(cmpPoint);
  return points
    .filter((p, k) => k === 0 || cmpPoint(points[k - 1], p) !== 0)
    .map(([x, y]) => [`${x}`, `${y}`, segs.flatMap((s, i) => (contains(s, [x, y]) ? [i] : []))]);
}

/* ---------- random inputs ---------- */

function randomSegs(rand: () => number): Seg[] {
  const span = [2, 3, 4, 6, 10, 99][Math.floor(rand() * 6)];
  const low = rand() < 0.3 ? -span : 0;
  const c = () => low + Math.floor(rand() * (span - low + 1));
  // One input in ten is a star: several segments through one centre.
  const star = rand() < 0.1;
  const centre = c();
  if (star)
    return Array.from({ length: 3 + Math.floor(rand() * 4) }, (): Seg => {
      const [dx, dy] = [c(), c()].map((v) => Math.trunc(v / 2));
      const half = Math.trunc(centre / 2);
      return [[half - dx, half - dy], [half + dx, half + dy]];
    });
  return Array.from({ length: 1 + Math.floor(rand() * BENTLEY_LIMITS.maxSegments) }, (): Seg => {
    const a: XY = [c(), c()];
    return [a, rand() < 0.07 ? [a[0], a[1]] : [c(), c()]];
  });
}

const found = (run: ReturnType<typeof bentleyOttmannTrace>) => run.intersections.map(({ p, segments }): [string, string, number[]] => [fractionText(p[0], p[2]), fractionText(p[1], p[2]), segments]);

/* ---------- captions ---------- */

const plural = (k: number, word: string) => `${k} ${word}${k === 1 ? '' : 's'}`;
const seen: Record<string, number> = {
  start: 0, turned: 0, event: 0, reported: 0, alone: 0, startsHere: 0, endsHere: 0, passes: 0, single: 0, takeOut: 0, put: 0, slopes: 0, vertical: 0,
  swapped: 0, reversed: 0, status: 0, test: 0, newEvent: 0, waiting: 0, passed: 0, noMeet: 0, done: 0, none: 0,
};

const readPoint = (text: string): FPoint => {
  const m = /^\((\S+), (\S+)\)$/.exec(text);
  if (!m) throw new Error(`not a point: ${text}`);
  return [Frac.of(m[1]), Frac.of(m[2])];
};
const readNames = (text: string): number[] => {
  if (!/^s\d+((, s\d+)* and s\d+)?$/.test(text)) throw new Error(`not a list of names: ${text}`);
  return [...text.matchAll(/s(\d+)/g)].map((m) => Number(m[1]));
};
const value = (f: Frac) => Number(f.n) / Number(f.d);

/** Every number and claim of the captions, recomputed from the input alone. */
function captionIssues(input: Seg[], captions: string[]): string[] {
  const out: string[] = [];
  const say = (what: string, c: string) => out.push(`${what}: ${c}`);
  const n = input.length;
  const segs = input.map(([a, b]): Seg => (a[0] < b[0] || (a[0] === b[0] && a[1] <= b[1]) ? [a, b] : [b, a]));
  const ends = segs.map((s) => s.map(whole));
  const expected = brute(input);
  let p: FPoint | null = null;
  let events = 0;
  let tests = 0;
  let reports = 0;
  const handled: FPoint[] = [];
  const queue: FPoint[] = [];
  const enqueue = (q: FPoint) => !queue.some((e) => cmpPoint(e, q) === 0) && queue.push(q);
  ends.flat().forEach(enqueue);
  let status: number[] = []; // top to bottom
  const active = () => segs.flatMap((_, i) => (cmpPoint(ends[i][0], p!) <= 0 && cmpPoint(p!, ends[i][1]) < 0 ? [i] : []));
  for (const c of captions) {
    if (/undefined|NaN|\bnull\b|\[object|Infinity|\s{2}|\s[.,:;]|\.\.|-0(?![.\d])/.test(c)) say('stray text', c);
    if (/\b1 (segments|events|pair tests|intersections|distinct ends)\b/.test(c)) say('plural after 1', c);
    if (/\b(0|[2-9]|\d{2,}) (segment|event|pair test|intersection|distinct end)\b(?!s)/.test(c)) say('singular after a count', c);
    if (!/^[\x20-\x7e]+$/.test(c)) say('not ASCII', c);

    const start = c.match(/^(\d+) segments?, each from its smaller end in \(x, y\) order to its larger end\.(?: (.+?) (was|were) given the other way round and (is|are) turned\.)? The queue starts with their (\d+) distinct ends?, by x, then by y\. A crossing joins it when two neighbours in the status are found to meet ahead of the line\.$/);
    const event = c.match(/^Event (\([^)]*\))(?:, about \((-?[\d.]+), (-?[\d.]+)\))?: (.+?)\. (?:(\d+) segments contain the point, so it is reported as P(\d+), once, with (.+)\.|No other segment contains the point: nothing to report\.)$/);
    const moved = c.match(/^(.+) Status, top to bottom: (.+)\.$/);
    const test = c.match(/^Test the neighbours s(\d+) \(below\) and s(\d+) \(above\)\. (.+)$/);
    const done = c.match(/^The queue is empty\. (?:No point lies on two segments|(\d+) intersections? found), after (\d+) events? and (\d+) pair tests?\. Testing all pairs would take (\d+) pair tests?\.$/);
    if (start) {
      seen.start++;
      const turned = input.flatMap((s, i) => (cmpPoint(whole(s[0]), ends[i][0]) !== 0 ? [i] : []));
      if (Number(start[1]) !== n || Number(start[5]) !== queue.length) say('start', c);
      if (turned.length !== (start[2] ? readNames(start[2]).length : 0) || (start[2] && readNames(start[2]).join() !== turned.join())) say('turned', c);
      if (start[2]) {
        seen.turned++;
        if ((start[3] === 'was') !== (turned.length === 1) || (start[4] === 'is') !== (turned.length === 1)) say('turned words', c);
      }
    } else if (event) {
      seen.event++;
      events++;
      const q = readPoint(event[1]);
      p = q;
      queue.sort(cmpPoint);
      const next = queue.shift();
      if (!next || cmpPoint(next, q) !== 0) say('not the next event', c);
      if (handled.length && cmpPoint(handled[handled.length - 1], q) >= 0) say('events out of order', c);
      handled.push(q);
      if ((q[0].d === 1n && q[1].d === 1n) !== (event[2] === undefined)) say('about', c);
      if (event[2] !== undefined && (Math.abs(Number(event[2]) - value(q[0])) > 0.0051 || Math.abs(Number(event[3]) - value(q[1])) > 0.0051)) say('decimals', c);
      const here = segs.flatMap((s, i) => (contains(s, q) ? [i] : []));
      const told: number[] = [];
      for (const part of event[4].split('; ')) {
        const m = part.match(/^(.+) (is this single point|are this single point|starts here|start here|passes through|pass through|ends here|end here)$/);
        if (!m) {
          say('unread part', c);
          continue;
        }
        const ids = readNames(m[1]);
        told.push(...ids);
        if (/^(is|starts|passes|ends)/.test(m[2]) !== (ids.length === 1)) say('verb', c);
        for (const i of ids) {
          const [first, last] = [cmpPoint(ends[i][0], q) === 0, cmpPoint(ends[i][1], q) === 0];
          const kind = first && last ? 'single' : first ? 'start' : last ? 'end' : 'pass';
          if (!m[2].includes(kind)) say('what a segment does', c);
          seen[{ single: 'single', start: 'startsHere', end: 'endsHere', pass: 'passes' }[kind]]++;
        }
      }
      if (told.sort((a, b) => a - b).join() !== here.join()) say('segments at the event', c);
      if (event[5]) {
        seen.reported++;
        const want = expected[reports++];
        if (!want || Number(event[6]) !== reports || Number(event[5]) !== here.length || readNames(event[7]).join() !== here.join() || want[0] !== `${q[0]}` || want[1] !== `${q[1]}`) say('report', c);
      } else {
        seen.alone++;
        if (here.length !== 1) say('nothing to report', c);
      }
    } else if (moved && p) {
      seen.status++;
      const before = status;
      status = moved[2] === 'empty' ? [] : moved[2].split(', ').map((t) => Number(t.slice(1)));
      if ([...status].sort((a, b) => a - b).join() !== active().join()) say('status members', c);
      // Above or below the event, by the exact height; through it, by slope.
      const key = (i: number): [number, number] => {
        const [a, b] = segs[i];
        if (contains(segs[i], p!)) return [0, a[0] === b[0] ? Infinity : (b[1] - a[1]) / (b[0] - a[0])];
        const h = new Frac(BigInt(a[1]) * BigInt(b[0] - a[0]) * p![0].d + BigInt(b[1] - a[1]) * (p![0].n - BigInt(a[0]) * p![0].d), BigInt(b[0] - a[0]) * p![0].d);
        return [h.cmp(p![1]), value(h)];
      };
      for (let k = 0; k + 1 < status.length; k++) {
        const [u, v] = [key(status[k]), key(status[k + 1])];
        if (u[0] < v[0] || (u[0] === v[0] && u[1] < v[1] - 1e-9)) say('status order', c);
      }
      const goingOn = status.filter((i) => contains(segs[i], p!)).reverse();
      const rest = status.filter((i) => !contains(segs[i], p!));
      const above = rest.filter((i) => key(i)[0] > 0).pop();
      const below = rest.find((i) => key(i)[0] < 0);
      const place = above === undefined && below === undefined ? 'alone in the status' : below === undefined ? `below s${above}` : above === undefined ? `above s${below}` : `between s${below} and s${above}`;
      const take = moved[1].match(/^(?:Take (.+) out of the status|A single point never enters the status)(?:: s(\d+) and s(\d+) (?:are now|stay) next to each other\.|\. No two segments become neighbours\.)$/);
      const one = moved[1].match(/^(Put|Put back) s(\d+), (.+)\.$/);
      const many = moved[1].match(/^The order just right of the point is by slope, lowest first: (.+)\. Put them (.+?)\.(?: (.+) have swapped\.| The order of (.+) is reversed\.)?$/);
      if (take) {
        seen.takeOut++;
        const gone = before.filter((i) => !status.includes(i)).sort((a, b) => a - b);
        if (goingOn.length || (take[1] ? readNames(take[1]) : []).join() !== gone.join()) say('taken out', c);
        if ((take[2] !== undefined) !== (above !== undefined && below !== undefined)) say('new neighbours', c);
        if (take[2] !== undefined && (Number(take[2]) !== below || Number(take[3]) !== above)) say('which neighbours', c);
      } else if (one) {
        seen.put++;
        if (goingOn.join() !== one[2] || one[3] !== place || (one[1] === 'Put back') !== before.includes(Number(one[2]))) say('put', c);
      } else if (many) {
        seen.slopes++;
        const list = many[1].split(/, (?=s\d)/).map((t) => t.match(/^s(\d+) \((vertical, so last|-?\d+(?:\/\d+)?)\)$/));
        if (list.map((m) => m?.[1]).join() !== goingOn.join() || many[2] !== place) say('order at the point', c);
        list.forEach((m, k) => {
          const [a, b] = segs[goingOn[k]];
          const slope = a[0] === b[0] ? 'vertical, so last' : `${new Frac(BigInt(b[1] - a[1]), BigInt(b[0] - a[0]))}`;
          if (a[0] === b[0]) seen.vertical++;
          if (m?.[2] !== slope) say('slope', c);
        });
        const stayed = goingOn.filter((i) => before.includes(i));
        const was = [...before].reverse().filter((i) => stayed.includes(i));
        const turned = many[3] ?? many[4];
        if (many[3]) seen.swapped++;
        if (many[4]) seen.reversed++;
        const isReversed = stayed.length > 1 && was.reverse().join() === stayed.join();
        if ((turned !== undefined) !== isReversed || (turned && readNames(turned).join() !== stayed.join()) || (many[3] !== undefined && stayed.length !== 2) || (many[4] !== undefined && stayed.length < 3)) say('swap', c);
      } else say('unread move', c);
    } else if (test) {
      seen.test++;
      tests++;
      const [i, j] = [Number(test[1]), Number(test[2])];
      const at = status.indexOf(i);
      if (at < 1 || status[at - 1] !== j) say('not neighbours', c);
      const common = shared(segs[i], segs[j]);
      const ahead = test[3].match(/^They meet ahead of the line, at (\([^)]*\)): (a new event|that point is waiting in the queue already)\.$/);
      const passed = test[3].match(/^They meet at (\([^)]*\)), which the line has passed: nothing to add\.$/);
      if (ahead) {
        const q = readPoint(ahead[1]);
        const isNew = ahead[2] === 'a new event';
        seen[isNew ? 'newEvent' : 'waiting']++;
        if (common.length !== 1 || cmpPoint(common[0], q) !== 0 || cmpPoint(p!, q) >= 0) say('crossing ahead', c);
        if (isNew === queue.some((e) => cmpPoint(e, q) === 0)) say('new or waiting', c);
        enqueue(q);
      } else if (passed) {
        seen.passed++;
        const q = readPoint(passed[1]);
        if (common.length !== 1 || cmpPoint(common[0], q) !== 0 || cmpPoint(p!, q) < 0) say('crossing passed', c);
      } else if (test[3] === 'They do not meet.') {
        seen.noMeet++;
        if (common.length) say('they do meet', c);
      } else say('unread test', c);
    } else if (done) {
      seen.done++;
      if (done[1] === undefined) seen.none++;
      if (Number(done[1] ?? 0) !== expected.length || reports !== expected.length || Number(done[2]) !== events || Number(done[3]) !== tests || Number(done[4]) !== (n * (n - 1)) / 2 || queue.length) say('done', c);
      if (!c.includes(`after ${plural(events, 'event')} and ${plural(tests, 'pair test')}`)) say('done words', c);
    } else say('unread caption', c);
  }
  return out;
}

/** What the picture must show in every frame, next to the captions. */
function pictureIssues(frames: Array<Frame<SweepStatusState>>): string[] {
  const out: string[] = [];
  for (const { state: s, caption } of frames) {
    const status = caption.match(/Status, top to bottom: (.+)\.$/)?.[1];
    if (status && status !== (s.status.map((i) => i.id).join(', ') || 'empty')) out.push(`status column: ${caption}`);
    if ((status !== undefined) !== (s.before !== undefined)) out.push(`before and after: ${caption}`);
    if (s.status.length > s.slots! || (s.before?.length ?? 0) > s.slots!) out.push(`slots: ${caption}`);
    if (s.lists.map((l) => l.label).join() !== 'Event queue,Intersections') out.push(`lists: ${caption}`);
  }
  return out;
}

describe('bentleyOttmannTrace', () => {
  it('follows the Python code on every golden case', () => {
    const cases: Case[] = fixtures.bentleyOttmann;
    expect(cases.length).toBeGreaterThan(80);
    for (const c of cases) {
      const run = bentleyOttmannTrace(c.segments);
      expect(run.events, JSON.stringify(c.segments)).toEqual(c.events);
      expect(run.tests).toEqual(c.tests);
      expect(found(run)).toEqual(c.intersections);
      expect([run.events.length, run.tests.length]).toEqual(c.counts);
      expectWellFormedPlane(run.frames, BENTLEY_OTTMANN_CODE.length);
    }
  });

  it('runs the README trace: three crossings, 11 events, 7 pair tests', () => {
    const run = bentleyOttmannTrace(parseBentleyOttmann('(0,0) (8,4); (0,3) (3,2); (1,6) (8,1); (2,0) (7,6)'));
    expect(found(run)).toEqual([
      ['24/7', '12/7', [0, 3]],
      ['319/67', '222/67', [2, 3]],
      ['94/17', '47/17', [0, 2]],
    ]);
    expect([run.events.length, run.tests.length]).toEqual([11, 7]);
    const captions = run.frames.map((f) => f.caption);
    expect(captions).toContain('Event (24/7, 12/7), about (3.43, 1.71): s0 and s3 pass through. 2 segments contain the point, so it is reported as P1, once, with s0 and s3.');
    expect(captions).toContain('The order just right of the point is by slope, lowest first: s0 (1/2), s3 (6/5). Put them below s2. s0 and s3 have swapped. Status, top to bottom: s2, s3, s0.');
  });

  it('shows the swap in the status column: the order before and the order after', () => {
    const run = bentleyOttmannTrace(parseBentleyOttmann('(0,0) (4,4); (0,4) (4,0)'));
    const swap = run.frames.find((f) => f.caption.includes('have swapped'))!.state;
    expect(swap.before!.map((i) => i.id)).toEqual(['s1', 's0']);
    expect(swap.status.map((i) => i.id)).toEqual(['s0', 's1']);
  });

  it('finds what all pairs find and states only correct facts, over thousands of random inputs', { timeout: 60000 }, () => {
    const rand = rng(2027);
    const issues: string[] = [];
    let longest = 0;
    for (let t = 0; t < 4000 && issues.length < 10; t++) {
      const segs = randomSegs(rand);
      const run = bentleyOttmannTrace(segs);
      const text = JSON.stringify(segs);
      if (JSON.stringify(found(run)) !== JSON.stringify(brute(segs))) issues.push(`${text}: wrong intersections`);
      issues.push(...captionIssues(segs, run.frames.map((f) => f.caption)).map((i) => `${text}: ${i}`));
      issues.push(...pictureIssues(stabilizeSweepStatus(run.frames)).map((i) => `${text}: ${i}`));
      expectWellFormedPlane(run.frames, BENTLEY_OTTMANN_CODE.length);
      longest = Math.max(longest, run.frames.length);
    }
    expect(issues).toEqual([]);
    for (const [kind, count] of Object.entries(seen)) expect(count, kind).toBeGreaterThan(50);
    expect(longest).toBeLessThanOrEqual(120);
  });

  it('stays under 120 frames when six segments cross in 15 points', { timeout: 60000 }, () => {
    const rand = rng(7);
    let most = 0;
    let longest = 0;
    for (let t = 0; t < 400; t++) {
      // Six segments from the left side to the right side, in opposite orders.
      const segs = Array.from({ length: 6 }, (_, k): Seg => [
        [Math.floor(rand() * 6), k * 12 + Math.floor(rand() * 6)],
        [90 + Math.floor(rand() * 9), (5 - k) * 12 + Math.floor(rand() * 6)],
      ]);
      const run = bentleyOttmannTrace(segs);
      most = Math.max(most, run.intersections.length);
      longest = Math.max(longest, run.frames.length);
    }
    expect(most).toBe(15);
    expect(longest).toBeLessThanOrEqual(120);
  });

  it('hides the names of crowded intersections, except the latest one', () => {
    const run = bentleyOttmannTrace(parseBentleyOttmann('(-99,-83) (97,95); (-97,-61) (98,53); (-98,-13) (95,29); (-96,11) (99,-17); (-95,47) (97,-59); (-99,89) (98,-91)'));
    expect(run.intersections.length).toBe(15);
    const last = run.frames[run.frames.length - 1].state.points.filter((p) => p.role === 'good');
    expect(last.length).toBe(15);
    expect(last.some((p) => p.label === undefined)).toBe(true);
    for (const f of run.frames) {
      const good = f.state.points.filter((p) => p.role === 'good');
      if (good.length) expect(good[good.length - 1].label).toBe(`P${good.length}`);
    }
  });

  it('keeps one size for the whole run', () => {
    for (const e of bentleyOttmannSpec.examples) {
      const frames = bentleyOttmannSpec.trace(bentleyOttmannSpec.parse(e.value));
      for (const f of frames) {
        expect(f.state.slots).toBe(frames[0].state.slots);
        expect(f.state.bounds).toEqual(frames[0].state.bounds);
        expect(f.state.listsSizer).toEqual(frames[0].state.listsSizer);
      }
      // No example is so crowded that an intersection loses its name.
      for (const p of frames[frames.length - 1].state.points) expect(p.label, e.label).toMatch(/^P\d+$/);
    }
  });
});

describe('the arithmetic', () => {
  it('reduces a crossing and orders points by their exact value', () => {
    expect(crossing([[0, 0], [8, 4]], [[1, 6], [8, 1]])).toEqual([94, 47, 17]);
    expect(crossing([[0, 0], [2, 0]], [[1, 0], [3, 0]])).toBeNull();
    expect(eventText([24, 12, 7])).toBe('(24/7, 12/7)');
    expect(eventText([0, -4, 2])).toBe('(0, -2)');
    expect(comparePoints([1, 0, 3], [2, 0, 5])).toBeLessThan(0);
    expect(comparePoints([1, 1, 3], [1, 0, 3])).toBeGreaterThan(0);
  });
});

describe('parseBentleyOttmann', () => {
  it('reads pairs of points', () => {
    expect(parseBentleyOttmann('(0,0) (8,4); (0,3)-(3,2)')).toEqual([
      [[0, 0], [8, 4]],
      [[0, 3], [3, 2]],
    ]);
  });

  it('rejects bad input', () => {
    expect(() => parseBentleyOttmann('')).toThrow(InputError);
    expect(() => parseBentleyOttmann('(0,0) (1,1); (2,2)')).toThrow(/exactly two points/);
    expect(() => parseBentleyOttmann(Array.from({ length: 7 }, (_, i) => `(${i},0) (${i},1)`).join('; '))).toThrow(/At most 6 segments.*15 points \(got 7\)/);
    expect(() => parseBentleyOttmann('(0,0) (100,1)')).toThrow(/\(100, 1\) is outside -99\.\.99/);
    expect(() => parseBentleyOttmann('(0,0) (1.5,1)')).toThrow(/whole numbers/);
  });
});
