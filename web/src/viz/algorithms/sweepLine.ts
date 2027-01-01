/**
 * Sweep line tracers, drawn with PlaneView: a vertical line that moves from event to event,
 * with the status listed under the plane.
 *
 * Shamos-Hoey mirrors Algorithms/Computational_Geometry/Advanced_Geometry/Sweep_Line/Python/sweep_line.py:
 * shamos_hoey orients each segment from its smaller end in (x, y) order (_oriented), sorts the
 * events (x, kind, y, index) with inserts (0) before removals (1) (_events), and keeps the
 * status ordered by _compare: the heights of two segments at the larger of their left x
 * coordinates, by the sign of cross(left, right, p) for the other segment's left end p (a
 * vertical segment's height is its lower end), equal heights by index. The tracer keeps the
 * status as a sorted array, which lists the segments in the same order as the module's treap
 * and so has the same neighbours. An insert tests the new segment against the neighbour below,
 * then above (segments_intersect(segs[other], segs[i])); a removal tests the two neighbours it
 * leaves next to each other (segments_intersect(segs[below], segs[above])); the first success
 * returns the pair, smaller index first. segments_intersect is Line Intersection's test:
 * o1 = cross(p1, p2, p3), o2 = cross(p1, p2, p4), o3 = cross(p3, p4, p1), o4 = cross(p3, p4, p2),
 * a proper crossing when both pairs have strictly opposite signs, else an end with a zero
 * orientation inside the other's bounding box.
 *
 * The union mirrors rectangle_union_sweep: ys are the distinct y1 and y2, events
 * (x, kind, index) with opens (0) before closes (1), area += covered_length * (x - prev_x)
 * before each update, and _CoverTree.add on [y1, y2) over the elementary intervals, a segment
 * tree that counts the nodes it visits; a rectangle with x1 > x2 or y1 > y2 raises ValueError.
 *
 * Golden fixtures (__fixtures__/geometry.json, sections sweepSegments and rectangleUnion) pin
 * every pair test with its result, the status after every event, the pair and the counts, and
 * for the union the covered length and the area after every event and the node visits.
 *
 * Input: "(0,0) (8,4); (0,3) (3,2); (1,6) (8,1)" or "(0,0) (4,3); (2,1) (6,4); (1,2) (3,5)"
 */
import { InputError, type Frame, type Role } from '../core/types';
import type { PlaneLine, PlanePoint, PlanePolygon, PlaneSegment, PlaneState, PlaneText, XY } from '../renderers/PlaneView';
import type { StripData, StripItem } from '../ui/molecules/Strip';
import { withinBox } from './lineIntersection';
import { approx, cross, lexLess, ptText, readPoints } from './pointLineCircle';

export type { XY } from '../renderers/PlaneView';

export const SWEEP_LIMITS = { maxSegments: 8, maxRectangles: 6 };

/* ---------- input ---------- */

/** Pairs of points: "(0,0) (8,4); (0,3) (3,2)", or all the points in a row, paired in order. */
export function readPairs(text: string, what: string, example: string): Array<[XY, XY]> {
  const body = text.trim();
  if (!body) throw new InputError(`Enter the ${what} as pairs of points, for example "${example}".`);
  const parts = body.includes(';') || body.includes('\n') ? body.split(/[;\n]/).map((t) => t.trim()).filter(Boolean) : [body];
  const out: Array<[XY, XY]> = [];
  for (const part of parts) {
    const pts = readPoints(part.replace(/\)\s*-\s*\(/g, ') ('), part);
    if (parts.length > 1 && pts.length !== 2) throw new InputError(`"${part}" needs exactly two points, as in "${example}".`);
    if (pts.length % 2 !== 0) throw new InputError(`The ${what} need two points each; ${pts.length} points do not pair up.`);
    for (let k = 0; k < pts.length; k += 2) out.push([pts[k], pts[k + 1]]);
  }
  return out;
}

const SEGMENTS_EXAMPLE = '(0,0) (8,4); (0,3) (3,2); (1,6) (8,1)';

export function parseSweepSegments(text: string): Array<[XY, XY]> {
  const segs = readPairs(text.replace(/^segments?\s*:?/i, ''), 'segments', SEGMENTS_EXAMPLE);
  if (segs.length === 0) throw new InputError(`Add at least one segment, for example "${SEGMENTS_EXAMPLE}".`);
  if (segs.length > SWEEP_LIMITS.maxSegments) throw new InputError(`At most ${SWEEP_LIMITS.maxSegments} segments, so the status stays readable (got ${segs.length}).`);
  return segs;
}

export type Rect = [number, number, number, number];

const RECTANGLES_EXAMPLE = '(0,0) (4,3); (2,1) (6,4); (1,2) (3,5)';

/** Each rectangle as its lower-left and upper-right corners, (x1, y1) (x2, y2). */
export function parseRectangles(text: string): Rect[] {
  const pairs = readPairs(text.replace(/^rectangles?\s*:?/i, ''), 'rectangles', RECTANGLES_EXAMPLE);
  if (pairs.length === 0) throw new InputError(`Add at least one rectangle, for example "${RECTANGLES_EXAMPLE}".`);
  if (pairs.length > SWEEP_LIMITS.maxRectangles) throw new InputError(`At most ${SWEEP_LIMITS.maxRectangles} rectangles, so every slab stays readable (got ${pairs.length}).`);
  return pairs.map(([a, b]): Rect => [a[0], a[1], b[0], b[1]]);
}

/* ---------- the code's arithmetic ---------- */

export type Seg = [XY, XY];

const sign = (v: number) => (v > 0 ? 1 : v < 0 ? -1 : 0);

/** _oriented: from the smaller end in (x, y) order to the larger one. */
export const orient = (s: Seg): Seg => (lexLess(s[1], s[0]) ? [s[1], s[0]] : [s[0], s[1]]);

/** An event of _events: [x, kind (0 insert, 1 remove), y, index]. */
export type SweepEvent = [number, 0 | 1, number, number];

const tupleLess = (p: number[], q: number[]) => {
  for (let k = 0; k < p.length; k++) if (p[k] !== q[k]) return p[k] < q[k] ? -1 : 1;
  return 0;
};

export function sweepEvents(segs: Seg[]): SweepEvent[] {
  const events: SweepEvent[] = [];
  segs.forEach((s, i) => events.push([s[0][0], 0, s[0][1], i], [s[1][0], 1, s[1][1], i]));
  return events.sort(tupleLess);
}

/** _height_sign: the sign of p.y minus the height of s at p.x (a vertical s: its lower end). */
export function heightSign(s: Seg, p: XY): number {
  if (s[0][0] === s[1][0]) return sign(p[1] - s[0][1]);
  return sign(cross(s[0], s[1], p));
}

/** _compare: -1 if segment i is below segment j, 1 if above, 0 only for i == j. */
export function compareSegs(segs: Seg[], i: number, j: number): number {
  const [s, t] = [segs[i], segs[j]];
  const c = s[0][0] >= t[0][0] ? heightSign(t, s[0]) : -heightSign(s, t[0]);
  return c !== 0 ? c : sign(i - j);
}

/** The height of a segment at x, for drawing: its lower end if it is vertical. */
export function heightAt(s: Seg, x: number): number {
  if (s[0][0] === s[1][0]) return s[0][1];
  return s[0][1] + ((s[1][1] - s[0][1]) * (x - s[0][0])) / (s[1][0] - s[0][0]);
}

export interface PairTest {
  meets: boolean;
  o: [number, number, number, number];
  /** proper: strictly opposite signs twice; end: an end with a zero orientation in the other's box (which, 1-4); side: one segment's ends on one side of the other; apart: zeros, but outside the boxes. */
  how: 'proper' | 'end' | 'side' | 'apart';
  which?: number;
  at?: XY;
}

/** segments_intersect(s, t), with the reason, in the order the code tests things. */
export function pairTest(s: Seg, t: Seg): PairTest {
  const [p1, p2] = s;
  const [p3, p4] = t;
  const o: [number, number, number, number] = [cross(p1, p2, p3), cross(p1, p2, p4), cross(p3, p4, p1), cross(p3, p4, p2)];
  if (sign(o[0]) * sign(o[1]) < 0 && sign(o[2]) * sign(o[3]) < 0) {
    const d1x = p2[0] - p1[0];
    const d1y = p2[1] - p1[1];
    const t1 = o[2] / (o[2] - o[3]); // where s crosses the line of t
    return { meets: true, o, how: 'proper', at: [p1[0] + t1 * d1x, p1[1] + t1 * d1y] };
  }
  const ends: Array<[XY, XY, XY]> = [
    [p1, p2, p3],
    [p1, p2, p4],
    [p3, p4, p1],
    [p3, p4, p2],
  ];
  for (let k = 0; k < 4; k++) {
    const [a, b, p] = ends[k];
    if (o[k] === 0 && withinBox(a, b, p)) return { meets: true, o, how: 'end', which: k + 1, at: p };
  }
  if (sign(o[0]) * sign(o[1]) > 0) return { meets: false, o, how: 'side', which: 1 };
  if (sign(o[2]) * sign(o[3]) > 0) return { meets: false, o, how: 'side', which: 3 };
  return { meets: false, o, how: 'apart' };
}

/* ---------- Shamos-Hoey ---------- */

export const SHAMOS_HOEY_CODE = [
  'shamos_hoey(segments): segs = each segment from its smaller end in (x, y) order to its larger end',
  '  events = (left.x, INSERT, left.y, i) and (right.x, REMOVE, right.y, i), sorted   # inserts first at one x',
  '  status = segment indices ordered by _compare: heights at the larger left x, ties by index',
  '  for (x, kind, y, i) in events:',
  '    if kind == INSERT: below, above = status.insert(i)          # its neighbours',
  '      for other in (below, above):',
  '        if other is not None and segments_intersect(segs[other], segs[i]): return (other, i), sorted',
  '    else: below, above = status.remove(i)                    # now next to each other',
  '      if both exist and segments_intersect(segs[below], segs[above]): return (below, above), sorted',
  '  return None                                                # no two segments intersect',
];

const SH = { orient: 0, events: 1, status: 2, insert: 4, test: 6, remove: 7, testRemoved: 8, none: 9 };

export interface ShamosHoeyRun {
  frames: Array<Frame<PlaneState>>;
  pair: [number, number] | null;
  events: number;
  checks: number;
  /** Every pair test, in order: the two oriented segments and the result. */
  tests: Array<[Seg, Seg, boolean]>;
  /** The status, bottom to top, after every event processed. */
  statuses: number[][];
}

const plural = (k: number, word: string) => `${k} ${word}${k === 1 ? '' : 's'}`;

/** "s0, s1 and s2". */
function nameList(names: string[]): string {
  return names.length <= 1 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

const at2 = (p: XY) => `(${approx(p[0], 2)}, ${approx(p[1], 2)})`;

export function shamosHoeyTrace(input: Array<[XY, XY]>): ShamosHoeyRun {
  const n = input.length;
  const segs = input.map(orient);
  const flipped = input.map((s) => lexLess(s[1], s[0]));
  const name = (i: number) => `s${i}`;
  const frames: Array<Frame<PlaneState>> = [];
  const events = sweepEvents(segs);
  const status: number[] = [];
  const removed = new Set<number>();
  const tests: Array<[Seg, Seg, boolean]> = [];
  const statuses: number[][] = [];
  let done = 0;
  let checks = 0;
  const allPairs = (n * (n - 1)) / 2;
  const ys = segs.flatMap((s) => [s[0][1], s[1][1]]);
  const yLow = Math.min(...ys);
  // The sweep line's "x = ..." sits above everything the segments draw, so no segment crosses it.
  const yTop = Math.max(...ys) + Math.max(0.6, 0.08 * (Math.max(...ys) - yLow));

  const eventStrip = (current: number): StripData => ({
    label: 'Events',
    items: events.map((e, k): StripItem => ({ text: `${e[1] === 0 ? '+' : '-'}${name(e[3])}`, role: k === current ? 'active' : k < done ? 'done' : undefined })),
  });
  const statusStrip = (roles: Record<number, Role>): StripData => ({
    label: 'Status, bottom to top',
    items: status.length ? status.map((k): StripItem => ({ text: name(k), role: roles[k] })) : [{ text: 'empty' }],
  });

  interface Pic {
    x?: number;
    /** Roles over the defaults: the event's segment, the pair under test. */
    roles?: Record<number, Role>;
    meet?: { at: XY; text: string };
    current?: number;
    found?: [number, number];
  }
  const snap = (line: number | undefined, caption: string, label: string, pic: Pic, vars: Array<[string, string | number]>) => {
    const roles = pic.roles ?? {};
    const inStatus = new Set(status);
    const roleOf = (k: number): Role => roles[k] ?? (pic.found?.includes(k) ? 'bad' : inStatus.has(k) ? 'done' : removed.has(k) ? 'muted' : 'idle');
    const segments: PlaneSegment[] = segs.map((s, k) => {
      const role = roleOf(k);
      const pending = role === 'idle';
      return { id: name(k), a: s[0], b: s[1], role, dashed: pending, thin: pending || role === 'muted', label: role === 'muted' ? undefined : name(k) };
    });
    const points: PlanePoint[] = [];
    const lines: PlaneLine[] = [];
    const texts: PlaneText[] = [];
    if (pic.x !== undefined) {
      lines.push({ id: 'sweep', at: [pic.x, yLow], dir: [0, 1], role: 'idle', dashed: true });
      texts.push({ id: 'sweep-x', at: [pic.x, yTop], text: `x = ${pic.x}`, role: 'idle' });
      // The dots carry no label, so no role that adds a glyph: a found pair's dots stay compare.
      for (const k of status) {
        const role = roleOf(k);
        points.push({ id: `h${k}`, at: [pic.x, heightAt(segs[k], pic.x)], role: role === 'active' || role === 'compare' ? role : role === 'bad' ? 'compare' : 'done' });
      }
    }
    if (pic.meet) points.push({ id: 'meet', at: pic.meet.at, role: 'bad', label: pic.meet.text, labelDir: 'n' });
    frames.push({
      line,
      caption,
      vars,
      state: { label, points, segments, lines, texts, include: [[segs[0][0][0], yTop]], strips: [eventStrip(pic.current ?? -1), statusStrip(roles)] },
    });
  };
  const vars = (x: number | string): Array<[string, string | number]> => [
    ['x', x],
    ['status size', status.length],
    ['events', done],
    ['pair tests', checks],
  ];

  const given = flipped.some(Boolean) ? ` ${nameList(flipped.flatMap((f, i) => (f ? [name(i)] : [])))} ${flipped.filter(Boolean).length === 1 ? 'was' : 'were'} given right to left and ${flipped.filter(Boolean).length === 1 ? 'is' : 'are'} turned around.` : '';
  snap(
    SH.events,
    `${plural(n, 'segment')}, each from its smaller end in (x, y) order to its larger end.${given} ${plural(2 * n, 'event')}: + inserts a segment at its left end, - removes it at its right end; sorted by x, inserts before removals, then by y, then by index. cross(s, p), from the left end of s to its right end and then p, is positive when p is above s.`,
    'the segments and their events',
    {},
    vars('-'),
  );

  /** Why k (already in the status) is below or above the new segment i, from _compare. */
  const why = (k: number, i: number): string => {
    const p = segs[i][0];
    const s = segs[k];
    if (s[0][0] === s[1][0]) {
      const d = p[1] - s[0][1];
      return d === 0
        ? `${name(k)} is vertical and starts at ${ptText(p)} too: equal heights, so the lower index goes first`
        : `${name(k)} is vertical, so its height is its lower end ${ptText(s[0])}, ${d > 0 ? 'below' : 'above'} ${ptText(p)}`;
    }
    const c = cross(s[0], s[1], p);
    return c === 0
      ? `cross(${name(k)}, ${ptText(p)}) = 0: ${ptText(p)} is on ${name(k)}, equal heights, so the lower index goes first`
      : `cross(${name(k)}, ${ptText(p)}) = ${c} ${c > 0 ? '> 0 puts' : '< 0 puts'} ${ptText(p)} ${c > 0 ? 'above' : 'below'} ${name(k)}`;
  };

  /** The caption of one pair test, in the code's terms. */
  const testText = (a: number, b: number, r: PairTest): string => {
    const [o1, o2, o3, o4] = r.o;
    const head = `segments_intersect(${name(a)}, ${name(b)}): o1 = ${o1}, o2 = ${o2}, o3 = ${o3}, o4 = ${o4}.`;
    if (r.how === 'proper') return `${head} o1 and o2 have opposite signs, and so do o3 and o4: a proper crossing, at ${at2(r.at!)}.`;
    if (r.how === 'end') {
      const [owner, end] = r.which! <= 2 ? [a, b] : [b, a];
      return `${head} o${r.which} = 0 and ${ptText(r.at!)}, an end of ${name(end)}, is in the box of ${name(owner)}: it lies on ${name(owner)}, so they meet there.`;
    }
    if (r.how === 'side') {
      const [line, other, pair] = r.which === 1 ? [a, b, 'o1 and o2'] : [b, a, 'o3 and o4'];
      return `${head} ${pair} have the same sign: both ends of ${name(other)} are on one side of ${name(line)}, so they do not meet.`;
    }
    return `${head} The zeros put an end on the other segment's line, but outside its box: they do not meet.`;
  };

  // A holder, not a plain variable: runTest sets it from inside a closure.
  const result: { pair: [number, number] | null } = { pair: null };
  const runTest = (a: number, b: number, line: number, x: number, roles: Record<number, Role>, current: number, label: string): boolean => {
    const r = pairTest(segs[a], segs[b]);
    checks += 1;
    tests.push([segs[a], segs[b], r.meets]);
    snap(
      line,
      testText(a, b, r),
      label,
      { x, roles: { ...roles, [a]: r.meets ? 'bad' : 'compare', [b]: r.meets ? 'bad' : 'compare' }, current, meet: r.meets ? { at: r.at!, text: at2(r.at!) } : undefined },
      vars(x),
    );
    if (r.meets) result.pair = a < b ? [a, b] : [b, a];
    return r.meets;
  };

  for (let k = 0; k < events.length && !result.pair; k++) {
    const [x, kind, , i] = events[k];
    done += 1;
    if (kind === 0) {
      let pos = 0;
      while (pos < status.length && compareSegs(segs, status[pos], i) < 0) pos++;
      const below = pos > 0 ? status[pos - 1] : undefined;
      const above = pos < status.length ? status[pos] : undefined;
      status.splice(pos, 0, i);
      statuses.push([...status]);
      const label = `x = ${x}: insert ${name(i)}`;
      snap(
        SH.insert,
        `x = ${x}: insert ${name(i)}, from ${ptText(segs[i][0])} to ${ptText(segs[i][1])}. ` +
          (below === undefined ? 'Nothing is below it. ' : `Below it: ${name(below)}, since ${why(below, i)}. `) +
          (above === undefined ? 'Nothing is above it. ' : `Above it: ${name(above)}, since ${why(above, i)}. `) +
          `Status, bottom to top: ${status.map(name).join(', ')}.`,
        label,
        { x, roles: { [i]: 'active' }, current: k },
        vars(x),
      );
      for (const other of [below, above]) {
        if (other === undefined) continue;
        if (runTest(other, i, SH.test, x, { [i]: 'active' }, k, label)) break;
      }
    } else {
      const pos = status.indexOf(i);
      const below = pos > 0 ? status[pos - 1] : undefined;
      const above = pos + 1 < status.length ? status[pos + 1] : undefined;
      status.splice(pos, 1);
      removed.add(i);
      statuses.push([...status]);
      const label = `x = ${x}: remove ${name(i)}`;
      const both = below !== undefined && above !== undefined;
      snap(
        SH.remove,
        `x = ${x}: remove ${name(i)} at its right end ${ptText(segs[i][1])}. ` +
          (both
            ? `It was between ${name(below!)} and ${name(above!)}, which are now next to each other: test them. `
            : `It had ${below === undefined && above === undefined ? 'no neighbours' : below === undefined ? 'nothing below it' : 'nothing above it'}, so no two segments become neighbours. `) +
          `Status, bottom to top: ${status.length ? status.map(name).join(', ') : 'empty'}.`,
        label,
        { x, roles: both ? { [below!]: 'compare', [above!]: 'compare' } : {}, current: k },
        vars(x),
      );
      if (both) runTest(below!, above!, SH.testRemoved, x, {}, k, label);
    }
  }

  const lastX = done > 0 ? events[done - 1][0] : '-';
  const pair = result.pair;
  if (pair) {
    const [i, j] = pair;
    const meet = pairTest(segs[i], segs[j]).at!;
    const ahead = typeof lastX === 'number' && meet[0] > lastX ? ` They meet at x = ${approx(meet[0], 2)}, right of the line: the test looks at the whole segments, not only where the line is.` : '';
    snap(
      SH.test,
      `Found: shamos_hoey returns (${i}, ${j}) after ${plural(done, 'event')} and ${plural(checks, 'pair test')}, where testing all pairs would take ${allPairs}.${ahead}`,
      `${name(i)} and ${name(j)} intersect`,
      { x: typeof lastX === 'number' ? lastX : undefined, found: pair, meet: { at: meet, text: at2(meet) }, current: done - 1 },
      vars(lastX),
    );
  } else {
    snap(
      SH.none,
      `All ${plural(2 * n, 'event')} done and no test succeeded: no two segments intersect, and shamos_hoey returns None after ${plural(checks, 'pair test')}, where testing all pairs would take ${allPairs}.`,
      'no two segments intersect',
      { current: -1 },
      vars('-'),
    );
  }
  return { frames, pair, events: done, checks, tests, statuses };
}

/* ---------- union of rectangles ---------- */

export const UNION_CODE = [
  'rectangle_union_sweep(rectangles): ValueError if a rectangle has x1 > x2 or y1 > y2',
  '  ys = the distinct y1 and y2, sorted            # elementary intervals [ys[k], ys[k + 1])',
  '  events = (x1, OPEN, i) and (x2, CLOSE, i), sorted    # opens first at one x',
  '  area = 0; prev_x = the first event\'s x',
  '  for (x, kind, i) in events:',
  '    area += tree.covered_length() * (x - prev_x)       # the slab since the last event',
  '    tree.add(y1, y2, +1 if kind == OPEN else -1)        # cover counts on O(log n) nodes',
  '    prev_x = x',
  '  return area',
];

const UL = { check: 0, ys: 1, events: 2, slab: 5, add: 6, done: 8 };

/** _CoverTree: count and covered per node, and the nodes the updates visit. */
export class CoverTree {
  readonly m: number;
  readonly count: number[];
  readonly covered: number[];
  visits = 0;

  constructor(readonly ys: number[]) {
    this.m = Math.max(ys.length - 1, 0);
    const size = 4 * Math.max(this.m, 1);
    this.count = new Array(size).fill(0);
    this.covered = new Array(size).fill(0);
  }

  coveredLength(): number {
    return this.m > 0 ? this.covered[1] : 0;
  }

  add(y1: number, y2: number, delta: number): void {
    const lo = this.ys.indexOf(y1);
    const hi = this.ys.indexOf(y2);
    if (lo < hi) this.update(1, 0, this.m, lo, hi, delta);
  }

  private update(node: number, lo: number, hi: number, left: number, right: number, delta: number): void {
    this.visits += 1;
    if (right <= lo || hi <= left) return;
    if (left <= lo && hi <= right) {
      this.count[node] += delta;
    } else {
      const mid = Math.floor((lo + hi) / 2);
      this.update(2 * node, lo, mid, left, right, delta);
      this.update(2 * node + 1, mid, hi, left, right, delta);
    }
    if (this.count[node] > 0) this.covered[node] = this.ys[hi] - this.ys[lo];
    else if (hi - lo === 1) this.covered[node] = 0;
    else this.covered[node] = this.covered[2 * node] + this.covered[2 * node + 1];
  }
}

export interface UnionRun {
  frames: Array<Frame<PlaneState>>;
  error?: string;
  area: number;
  events: number;
  visits: number;
  ys: number[];
  /** The covered length and the area after every event. */
  covered: number[];
  areas: number[];
}

/** Runs of elementary intervals with a positive count, as [y_low, y_high] pairs. */
function coveredRuns(ys: number[], counts: number[]): Array<[number, number]> {
  const runs: Array<[number, number]> = [];
  counts.forEach((c, k) => {
    if (c <= 0) return;
    const last = runs[runs.length - 1];
    if (last && last[1] === ys[k]) last[1] = ys[k + 1];
    else runs.push([ys[k], ys[k + 1]]);
  });
  return runs;
}

const runText = (runs: Array<[number, number]>) => (runs.length ? runs.map(([a, b]) => `[${a}, ${b})`).join(', ') : 'nothing');

export function rectangleUnionTrace(rects: Rect[]): UnionRun {
  const frames: Array<Frame<PlaneState>> = [];
  const n = rects.length;
  const name = (i: number) => `r${i}`;
  const bad = rects.findIndex((r) => r[0] > r[2] || r[1] > r[3]);
  const outline = (r: Rect): XY[] => [
    [r[0], r[1]],
    [r[2], r[1]],
    [r[2], r[3]],
    [r[0], r[3]],
    [r[0], r[1]],
  ];
  if (bad >= 0) {
    const r = rects[bad];
    const error = `ValueError: rectangle ${bad} (${r.join(', ')}) has x1 > x2 or y1 > y2`;
    frames.push({
      line: UL.check,
      caption: `Rectangle ${bad} is given as (${r[0]}, ${r[1]}) (${r[2]}, ${r[3]}), so x1 = ${r[0]}, y1 = ${r[1]}, x2 = ${r[2]}, y2 = ${r[3]}: ${r[0] > r[2] ? 'x1 > x2' : 'y1 > y2'}. rectangle_union_sweep raises ${error}. Give the lower-left corner first.`,
      state: {
        label: 'a rectangle with its corners swapped',
        points: [
          { id: 'c1', at: [r[0], r[1]], role: 'bad', label: '(x1, y1)' },
          { id: 'c2', at: [r[2], r[3]], role: 'bad', label: '(x2, y2)' },
        ],
        polygons: [{ id: name(bad), pts: outline(r), role: 'bad', open: true }],
      },
    });
    return { frames, error, area: 0, events: 0, visits: 0, ys: [], covered: [], areas: [] };
  }

  const ys = [...new Set(rects.flatMap((r) => [r[1], r[3]]))].sort((a, b) => a - b);
  const events: Array<[number, 0 | 1, number]> = [];
  rects.forEach((r, i) => events.push([r[0], 0, i], [r[2], 1, i]));
  events.sort(tupleLess);
  const tree = new CoverTree(ys);
  const counts = new Array(Math.max(ys.length - 1, 0)).fill(0);
  const pieces: Array<{ pts: XY[]; slab: number }> = [];
  const state = new Array(n).fill(0); // 0 pending, 1 open, 2 closed
  let area = 0;
  let done = 0;
  let slabs = 0;
  const covered: number[] = [];
  const areas: number[] = [];
  const yBottom = Math.min(...ys);
  const yTop = Math.max(...ys) + Math.max(0.6, 0.08 * (Math.max(...ys) - yBottom));

  const eventStrip = (current: number): StripData => ({
    label: 'Events',
    items: events.map((e, k): StripItem => ({ text: `${e[1] === 0 ? '+' : '-'}${name(e[2])}`, role: k === current ? 'active' : k < done ? 'done' : undefined })),
  });
  const countStrip = (changed: [number, number] | null): StripData => ({
    label: 'Cover counts',
    items: counts.length
      ? counts.map((c, k): StripItem => {
          const inChange = changed && ys[k] >= changed[0] && ys[k + 1] <= changed[1];
          return { text: `[${ys[k]}, ${ys[k + 1]}): ${c}`, role: inChange ? 'active' : c > 0 ? 'compare' : undefined };
        })
      : [{ text: 'no elementary interval' }],
  });

  interface Pic {
    x?: number;
    current: number;
    changed?: [number, number] | null;
    newSlab?: number;
  }
  const snap = (line: number | undefined, caption: string, label: string, pic: Pic) => {
    const runs = coveredRuns(ys, counts);
    const polygons: PlanePolygon[] = pieces.map((p, k) => ({ id: `u${k}`, pts: p.pts, role: p.slab === pic.newSlab ? 'compare' : 'done' }));
    rects.forEach((r, i) => {
      const role: Role = state[i] === 1 ? 'active' : 'idle';
      polygons.push({ id: name(i), pts: outline(r), role, open: true, dashed: state[i] === 0 });
    });
    const texts: PlaneText[] = rects.map((r, i) => ({ id: `t${i}`, at: [(r[0] + r[2]) / 2, (r[1] + r[3]) / 2], text: name(i), role: state[i] === 1 ? 'active' : 'idle' }));
    const segments: PlaneSegment[] = [];
    const lines: PlaneLine[] = [];
    if (pic.x !== undefined) {
      lines.push({ id: 'sweep', at: [pic.x, yBottom], dir: [0, 1], role: 'idle', dashed: true });
      texts.push({ id: 'sweep-x', at: [pic.x, yTop], text: `x = ${pic.x}`, role: 'idle' });
      runs.forEach(([a, b], k) => segments.push({ id: `c${k}`, a: [pic.x!, a], b: [pic.x!, b], role: 'active' }));
    }
    frames.push({
      line,
      caption,
      vars: [
        ['x', pic.x ?? '-'],
        ['covered', tree.coveredLength()],
        ['area', area],
      ],
      state: { label, points: [], polygons, texts, segments, lines, include: [...rects.flatMap((r): XY[] => [[r[0], r[1]], [r[2], r[3]]]), [rects[0][0], yTop]], strips: [eventStrip(pic.current), countStrip(pic.changed ?? null)] },
    });
  };

  const m = Math.max(ys.length - 1, 0);
  snap(
    UL.events,
    `${plural(n, 'rectangle')}. The distinct y coordinates of their edges, sorted, are ${ys.join(', ')}: ${m === 0 ? 'no elementary interval between them, so nothing can be covered' : `${plural(m, 'elementary interval')} between them, the leaves of the segment tree`}. ${plural(2 * n, 'event')}: + opens a rectangle at x1, - closes it at x2; sorted by x, opens first, then by index.`,
    'the rectangles and their events',
    { current: -1 },
  );

  let prevX = events.length ? events[0][0] : 0;
  for (let k = 0; k < events.length; k++) {
    const [x, kind, i] = events[k];
    const length = tree.coveredLength();
    const width = x - prevX;
    if (width > 0) {
      const runs = coveredRuns(ys, counts);
      slabs += 1;
      for (const [a, b] of runs) pieces.push({ slab: slabs, pts: [[prevX, a], [x, a], [x, b], [prevX, b]] });
      area += length * width;
      snap(
        UL.slab,
        `From x = ${prevX} to x = ${x} the line meets the same covered intervals, ${runText(runs)}, of total length ${length}: the slab adds ${length} * ${width} = ${length * width}. Area ${area}.`,
        `the slab from x = ${prevX} to x = ${x}`,
        { x, current: k, newSlab: slabs },
      );
    }
    done += 1;
    const r = rects[i];
    const before = tree.visits;
    tree.add(r[1], r[3], kind === 0 ? 1 : -1);
    const lo = ys.indexOf(r[1]);
    const hi = ys.indexOf(r[3]);
    for (let c = lo; c < hi; c++) counts[c] += kind === 0 ? 1 : -1;
    state[i] = kind === 0 ? 1 : 2;
    covered.push(tree.coveredLength());
    areas.push(area);
    const visited = tree.visits - before;
    const sameX = k > 0 && width === 0 ? ' The previous event was at the same x, so no slab lies between them.' : '';
    snap(
      UL.add,
      `x = ${x}: ${kind === 0 ? 'open' : 'close'} ${name(i)}, ` +
        (r[1] === r[3]
          ? `whose height is 0: [${r[1]}, ${r[3]}) holds no elementary interval, and the tree is not touched.`
          : `so every elementary interval of [${r[1]}, ${r[3]}) is covered once ${kind === 0 ? 'more' : 'less'}; the update visits ${plural(visited, 'node')}.`) +
        ` Covered at the line: ${runText(coveredRuns(ys, counts))}, length ${tree.coveredLength()}.${sameX}`,
      `x = ${x}: ${kind === 0 ? 'open' : 'close'} ${name(i)}`,
      { x, current: k, changed: lo < hi ? [r[1], r[3]] : null },
    );
    prevX = x;
  }

  const total = rects.reduce((s, r) => s + (r[2] - r[0]) * (r[3] - r[1]), 0);
  snap(
    UL.done,
    `Done: the union area is ${area}, after ${plural(2 * n, 'event')} whose tree updates visited ${plural(tree.visits, 'node')}. ` +
      (total === area ? `It equals the sum of the rectangles' own areas, ${total}: no two of them share any area.` : `The rectangles' own areas add up to ${total}; the union counts every overlapping part once.`),
    `the union, area ${area}`,
    { current: -1 },
  );
  return { frames, area, events: events.length, visits: tree.visits, ys, covered, areas };
}
