/**
 * Bentley-Ottmann tracer, drawn with SweepStatusView: a vertical line that moves from event
 * point to event point, the status beside the plane, the event queue and the intersections
 * found under it.
 *
 * It mirrors Algorithms/Computational_Geometry/Advanced_Geometry/Bentley_Ottmann/Python/bentley_ottmann.py:
 * an event point is the reduced integer triple [x, y, w] for (x / w, y / w), compared by cross
 * multiplication (EventPoint); the queue holds each point once, with the segments that start
 * there (_EventQueue); _side says whether an event is above, on or below a segment; cut takes
 * the segments through the event out of the status, those that do not end there are ordered by
 * _order_after (slope, a vertical one last, ties by index) and joined again, and the new
 * neighbours are tested with _crossing. The tracer keeps the status as an array, which lists
 * the segments in the order of the module's treap, and the queue as a sorted array.
 *
 * Golden fixtures (__fixtures__/geometry.json, section bentleyOttmann) pin every event with what
 * is below, through and above it, the status after it, every pair test with its result, the
 * intersections and the counts.
 *
 * Coordinates are limited to 99, so every product here is an exact integer: w is at most
 * 8 * 99^2, x and y at most 8 * 99^3, and a product of the two below 2^40.
 *
 * Input: "(0,0) (8,4); (0,3) (3,2); (1,6) (8,1); (2,0) (7,6)"
 */
import { InputError, type Frame, type Role } from '../core/types';
import { boundsOf, type LabelDir, type PlaneLine, type PlanePoint, type PlaneSegment, type PlaneText, type XY } from '../renderers/PlaneView';
import type { StatusItem, SweepStatusState } from '../renderers/SweepStatusView';
import type { StripData } from '../ui/molecules/Strip';
import { approx, ptText } from './pointLineCircle';
import { orient, readPairs, type Seg } from './sweepLine';

export const BENTLEY_LIMITS = { maxSegments: 6, maxCoordinate: 99 };

const EXAMPLE = '(0,0) (8,4); (0,3) (3,2); (1,6) (8,1)';

export function parseBentleyOttmann(text: string): Seg[] {
  const segs = readPairs(text.replace(/^segments?\s*:?/i, ''), 'segments', EXAMPLE);
  const { maxSegments, maxCoordinate } = BENTLEY_LIMITS;
  if (segs.length === 0) throw new InputError(`Add at least one segment, for example "${EXAMPLE}".`);
  if (segs.length > maxSegments) throw new InputError(`At most ${maxSegments} segments, so the run stays short: they can cross in ${(maxSegments * (maxSegments - 1)) / 2} points (got ${segs.length}).`);
  const far = segs.flat().find((p) => Math.max(Math.abs(p[0]), Math.abs(p[1])) > maxCoordinate);
  if (far) throw new InputError(`${ptText(far)} is outside -${maxCoordinate}..${maxCoordinate}: with small coordinates the fractions stay readable.`);
  return segs;
}

/* ---------- the code's arithmetic ---------- */

/** EventPoint: (x / w, y / w) with w > 0 and no common factor. */
export type EventPt = [number, number, number];

const gcd = (a: number, b: number): number => (b === 0 ? Math.abs(a) : gcd(b, a % b));
const whole = (v: number) => v || 0; // no negative zero

const endPoint = (p: XY): EventPt => [p[0], p[1], 1];
export const samePoint = (p: EventPt, q: EventPt) => p[0] === q[0] && p[1] === q[1] && p[2] === q[2];

/** EventPoint.__lt__ as a comparison: by x / w, then y / w. */
export function comparePoints(p: EventPt, q: EventPt): number {
  return p[0] * q[2] - q[0] * p[2] || p[1] * q[2] - q[1] * p[2];
}

/** _side: 1 if p is above s, -1 below, 0 on its line (always 0 for a vertical s in the status). */
export function sideOf(s: Seg, p: EventPt): number {
  const dx = s[1][0] - s[0][0];
  const dy = s[1][1] - s[0][1];
  return Math.sign(dx * p[1] - dy * p[0] + (dy * s[0][0] - dx * s[0][1]) * p[2]);
}

/** _crossing: the one point two segments on lines of different directions share, or null. */
export function crossing(s: Seg, t: Seg): EventPt | null {
  const [rx, ry] = [s[1][0] - s[0][0], s[1][1] - s[0][1]];
  const [qx, qy] = [t[1][0] - t[0][0], t[1][1] - t[0][1]];
  let d = rx * qy - ry * qx;
  if (d === 0) return null;
  const [wx, wy] = [t[0][0] - s[0][0], t[0][1] - s[0][1]];
  let u = wx * qy - wy * qx;
  let v = wx * ry - wy * rx;
  if (d < 0) [d, u, v] = [-d, -u, -v];
  if (!(u >= 0 && u <= d && v >= 0 && v <= d)) return null;
  const x = s[0][0] * (d - u) + s[1][0] * u;
  const y = s[0][1] * (d - u) + s[1][1] * u;
  const g = gcd(gcd(x, y), d);
  return [whole(x / g), whole(y / g), d / g];
}

/** _order_after: negative if i is below j just right of a point both continue from. */
export function orderAfter(segs: Seg[], i: number, j: number): number {
  const [s, t] = [segs[i], segs[j]];
  const turn = (s[1][0] - s[0][0]) * (t[1][1] - t[0][1]) - (s[1][1] - s[0][1]) * (t[1][0] - t[0][0]);
  return turn !== 0 ? -turn : i - j;
}

/* ---------- words ---------- */

/** A reduced fraction as text: 24/7, or 2 for a whole number. */
export function fractionText(num: number, den: number): string {
  const g = gcd(num, den);
  return den / g === 1 ? String(whole(num / g)) : `${num / g}/${den / g}`;
}

export const eventText = (p: EventPt) => `(${fractionText(p[0], p[2])}, ${fractionText(p[1], p[2])})`;
const decimals = (p: EventPt) => `(${approx(p[0] / p[2], 2)}, ${approx(p[1] / p[2], 2)})`;

const plural = (k: number, word: string) => `${k} ${word}${k === 1 ? '' : 's'}`;
function nameList(names: string[]): string {
  return names.length <= 1 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/* ---------- labels ---------- */

/** The distance from p to the segment ab. */
function distance(p: XY, [a, b]: Seg): number {
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2));
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
}

const DIRECTIONS: Array<[LabelDir, number, number]> = [
  ['n', 0, 1],
  ['s', 0, -1],
  ['ne', 0.75, 0.75],
  ['nw', -0.75, 0.75],
  ['se', 0.75, -0.75],
  ['sw', -0.75, -0.75],
  ['e', 1, 0],
  ['w', -1, 0],
];

/**
 * Where the names go, once for the whole run: each segment's name beside the segment and each
 * intersection's name beside its point, at the place farthest from the other segments, points
 * and names. `px` is the size of one pixel in data units. An intersection whose name would cover
 * another point or name is `crowded`: its name shows only while it is the latest one found.
 */
function placeNames(segs: Seg[], marks: XY[], found: XY[], px: number): { names: XY[]; dirs: LabelDir[]; crowded: boolean[] } {
  const taken: XY[] = [...marks];
  const room = (at: XY, others: Seg[]) => Math.min(24 * px, ...others.map((s) => distance(at, s) * 1.2), ...taken.map((q) => Math.hypot((at[0] - q[0]) * 0.8, at[1] - q[1])));
  const near = (p: XY, q: XY, w: number, h: number) => Math.abs(p[0] - q[0]) < w * px && Math.abs(p[1] - q[1]) < h * px;
  const shown: XY[] = [];
  const crowded: boolean[] = [];
  // The points come first: they have fewer places to go.
  const dirs = found.map((p) => {
    let best: LabelDir = 'n';
    let most = -1;
    let centre = p;
    for (const [dir, dx, dy] of DIRECTIONS) {
      // The middle of a name of about 26 pixels ("P12" and a check mark).
      const at: XY = [p[0] + (dx * 11 + Math.sign(dx) * 13) * px, p[1] + dy * 11 * px];
      const others = taken.filter((q) => q !== p);
      const space = Math.min(24 * px, ...segs.map((s) => distance(at, s) * 1.2), ...others.map((q) => Math.hypot((at[0] - q[0]) * 0.8, at[1] - q[1])));
      if (space > most + 1e-9) [best, most, centre] = [dir, space, at];
    }
    const covers = found.some((q) => q !== p && near(q, centre, 19, 12)) || shown.some((q) => near(q, centre, 30, 13));
    crowded.push(covers);
    if (!covers) {
      shown.push(centre);
      taken.push(centre);
    }
    return best;
  });
  const names = segs.map((s, i) => {
    const [dx, dy] = [s[1][0] - s[0][0], s[1][1] - s[0][1]];
    const len = Math.hypot(dx, dy);
    const [nx, ny] = len === 0 ? [0, 1] : [-dy / len, dx / len];
    let best: XY = s[0];
    let most = -1;
    for (let k = 1; k <= 19; k++) {
      for (const side of [1, -1]) {
        const at: XY = [s[0][0] + (dx * k) / 20 + nx * side * 12 * px, s[0][1] + (dy * k) / 20 + ny * side * 12 * px];
        const space = room(at, segs.filter((_, j) => j !== i));
        if (space > most + 1e-9) [best, most] = [at, space];
      }
    }
    taken.push(best);
    return best;
  });
  return { names, dirs, crowded };
}

/* ---------- the sweep ---------- */

export const BENTLEY_OTTMANN_CODE = [
  'bentley_ottmann(segments): segs = each segment from its smaller end in (x, y) order to its larger end',
  '  queue = every end, by x, then y, no point twice; each keeps the segments that start there',
  '  while the queue is not empty:',
  '    p, starting = queue.pop()                    # the next event point',
  '    below, through, above = status.cut(p)        # take out the segments through p',
  '    if through + starting are two or more: report p with all of them',
  '    going_on = those that do not end at p, by slope, a vertical one last',
  '    status.join(going_on)                        # put back: at a crossing, swapped',
  '    pairs = (below, lowest), (highest, above) of going_on; (below, above) if it is empty',
  '    for (i, j) in pairs, if both exist: q = _crossing(segs[i], segs[j])',
  '      if q is not None and p < q: queue.add(q)   # a new event, unless it is waiting',
  '  return the points reported',
];

const BO = { queue: 1, cut: 4, report: 5, join: 7, test: 9, add: 10, done: 11 };

export interface BentleyEvent {
  p: EventPt;
  below: number | null;
  through: number[];
  above: number | null;
  /** The status after the event, bottom to top. */
  status: number[];
}

export interface BentleyRun {
  frames: Array<Frame<SweepStatusState>>;
  intersections: Array<{ p: EventPt; segments: number[] }>;
  events: BentleyEvent[];
  tests: Array<[Seg, Seg, EventPt | null]>;
}

export function bentleyOttmannTrace(input: Seg[]): BentleyRun {
  // The names of the intersections are placed once, so the run is made twice: the first time
  // only to learn where they are.
  return run(input, run(input, null).intersections);
}

function run(input: Seg[], known: BentleyRun['intersections'] | null): BentleyRun {
  const segs = input.map(orient);
  const n = segs.length;
  const name = (i: number) => `s${i}`;
  const frames: Array<Frame<SweepStatusState>> = [];
  const queue: Array<{ p: EventPt; starting: number[]; crossing: boolean }> = [];
  const add = (p: EventPt, isCrossing: boolean) => {
    let k = 0;
    while (k < queue.length && comparePoints(queue[k].p, p) < 0) k++;
    const isNew = k === queue.length || !samePoint(queue[k].p, p);
    if (isNew) queue.splice(k, 0, { p, starting: [], crossing: isCrossing });
    return { entry: queue[k], isNew };
  };
  segs.forEach((s, i) => {
    add(endPoint(s[0]), false).entry.starting.push(i);
    add(endPoint(s[1]), false);
  });
  let status: number[] = []; // bottom to top
  const ended = new Set<number>();
  const intersections: BentleyRun['intersections'] = [];
  const events: BentleyEvent[] = [];
  const tests: BentleyRun['tests'] = [];

  const ys = segs.flatMap((s) => [s[0][1], s[1][1]]);
  const yLow = Math.min(...ys);
  // The sweep line's "x = ..." sits above everything the segments draw.
  const yTop = Math.max(...ys) + Math.max(0.6, 0.1 * (Math.max(...ys) - yLow));
  const at = (p: EventPt): XY => [p[0] / p[2], p[1] / p[2]];
  const corner: XY = [segs[0][0][0], yTop];
  const box = boundsOf([...segs.flat(), corner]);
  const px = Math.max((box.x1 - box.x0) / 540, (box.y1 - box.y0) / 380, 1 / 44);
  const places = known ? placeNames(segs, segs.flat(), known.map((r) => at(r.p)), px) : null;

  interface Pic {
    p?: EventPt;
    roles?: Record<number, Role>;
    before?: number[];
    /** The crossing a test has just put in the queue, or found there. */
    hit?: EventPt;
  }
  const snap = (line: number, caption: string, label: string, pic: Pic) => {
    if (!places) return;
    const roles = pic.roles ?? {};
    const inStatus = new Set([...status, ...(pic.before ?? [])]);
    const roleOf = (k: number): Role => roles[k] ?? (ended.has(k) ? 'muted' : inStatus.has(k) ? 'done' : 'idle');
    const segments: PlaneSegment[] = segs.map((s, k) => {
      const role = roleOf(k);
      return { id: name(k), a: s[0], b: s[1], role, dashed: role === 'idle', thin: role === 'idle' || role === 'muted' };
    });
    const texts: PlaneText[] = segs.map((_, k) => ({ id: name(k), at: places.names[k], text: name(k), role: roleOf(k) }));
    const lines: PlaneLine[] = [];
    const points: PlanePoint[] = [];
    // A segment of length 0 is a dot.
    segs.forEach((s, k) => {
      if (samePoint(endPoint(s[0]), endPoint(s[1]))) points.push({ id: `dot${k}`, at: s[0], role: roleOf(k) });
    });
    if (pic.p) {
      const [x] = at(pic.p);
      lines.push({ id: 'sweep', at: [x, yLow], dir: [0, 1], role: 'idle', dashed: true });
      // Beside the line, or its dashes would run through the equals sign.
      const text = `x = ${approx(x, 2)}`;
      const aside = (text.length * 3.5 + 6) * px;
      texts.push({ id: 'sweep-x', at: [x + 2 * aside <= box.x1 ? x + aside : x - aside, yTop], text, role: 'idle' });
    }
    for (const e of queue) if (e.crossing) points.push({ id: `q${e.p.join()}`, at: at(e.p), role: 'compare' });
    if (pic.p && !intersections.some((r) => samePoint(r.p, pic.p!))) points.push({ id: 'event', at: at(pic.p), role: 'active' });
    intersections.forEach((r, k) => points.push({ id: `P${k + 1}`, at: at(r.p), role: 'good', label: places.crowded[k] && k < intersections.length - 1 ? undefined : `P${k + 1}`, labelDir: places.dirs[k] }));
    const column = (order: number[]): StatusItem[] => [...order].reverse().map((k) => ({ id: name(k), role: roles[k] ?? 'done' }));
    frames.push({
      line,
      caption,
      vars: [
        ['event', pic.p ? eventText(pic.p) : '-'],
        ['events handled', events.length],
        ['pair tests', tests.length],
        ['found', intersections.length],
      ],
      state: {
        label,
        points,
        segments,
        lines,
        texts,
        include: [corner],
        status: column(status),
        before: pic.before && column(pic.before),
        lists: [
          {
            label: 'Event queue',
            items: queue.length
              ? queue.map((e) => ({ text: eventText(e.p), role: pic.hit && samePoint(e.p, pic.hit) ? 'active' : e.crossing ? 'compare' : undefined }))
              : [{ text: 'empty' }],
          } satisfies StripData,
          {
            label: 'Intersections',
            items: intersections.length ? intersections.map((r, k) => ({ text: `P${k + 1} ${eventText(r.p)}: ${r.segments.map(name).join(', ')}` })) : [{ text: 'none yet' }],
          } satisfies StripData,
        ],
      },
    });
  };

  const flipped = input.flatMap((s, i) => (samePoint(endPoint(s[0]), endPoint(segs[i][0])) ? [] : [name(i)]));
  snap(
    BO.queue,
    `${plural(n, 'segment')}, each from its smaller end in (x, y) order to its larger end.` +
      (flipped.length ? ` ${nameList(flipped)} ${flipped.length === 1 ? 'was given the other way round and is' : 'were given the other way round and are'} turned.` : '') +
      ` The queue starts with their ${plural(queue.length, 'distinct end')}, by x, then by y. A crossing joins it when two neighbours in the status are found to meet ahead of the line.`,
    'the segments before the sweep',
    {},
  );

  /** Why the segments put back stand in this order, lowest first. */
  const slopeText = (i: number) => {
    const [a, b] = segs[i];
    const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
    return dx === 0 ? `${name(i)} (vertical, so last)` : `${name(i)} (${fractionText(dy, dx)})`;
  };
  const statusText = () => (status.length ? [...status].reverse().map(name).join(', ') : 'empty');

  while (queue.length) {
    const { p, starting } = queue.shift()!;
    const sides = status.map((k) => sideOf(segs[k], p));
    const low = status.filter((_, k) => sides[k] > 0);
    const through = status.filter((_, k) => sides[k] === 0);
    const high = status.filter((_, k) => sides[k] < 0);
    const below = low.length ? low[low.length - 1] : null;
    const above = high.length ? high[0] : null;
    const here = [...through, ...starting].sort((i, j) => i - j);
    const endsHere = (i: number) => samePoint(endPoint(segs[i][1]), p);
    const goingOn = here.filter((i) => !endsHere(i)).sort((i, j) => orderAfter(segs, i, j));
    const reported = here.length > 1;
    if (reported) intersections.push({ p, segments: here });
    const event: BentleyEvent = { p, below, through, above, status: [] };
    events.push(event);

    const roles: Record<number, Role> = Object.fromEntries(here.map((i) => [i, 'active' as Role]));
    const fractional = p[2] > 1 ? `, about ${decimals(p)}` : '';
    const groups: Array<[number[], string, string]> = [
      [here.filter((i) => endsHere(i) && starting.includes(i)), 'is this single point', 'are this single point'],
      [starting.filter((i) => !endsHere(i)), 'starts here', 'start here'],
      [through.filter((i) => !endsHere(i)), 'passes through', 'pass through'],
      [through.filter(endsHere), 'ends here', 'end here'],
    ];
    const what = groups.flatMap(([ids, one, many]) => (ids.length ? [`${nameList([...ids].sort((i, j) => i - j).map(name))} ${ids.length === 1 ? one : many}`] : [])).join('; ');
    const label = `the event at ${eventText(p)}`;
    snap(
      reported ? BO.report : BO.cut,
      `Event ${eventText(p)}${fractional}: ${what}. ` +
        (reported ? `${here.length} segments contain the point, so it is reported as P${intersections.length}, once, with ${nameList(here.map(name))}.` : 'No other segment contains the point: nothing to report.'),
      label,
      { p, roles },
    );

    const before = status;
    status = [...low, ...goingOn, ...high];
    event.status = [...status];
    here.filter(endsHere).forEach((i) => ended.add(i));
    const place =
      below === null && above === null
        ? 'alone in the status'
        : below === null
          ? `below ${name(above!)}`
          : above === null
            ? `above ${name(below)}`
            : `between ${name(below)} and ${name(above)}`;
    const turned = goingOn.filter((i) => through.includes(i));
    const old = through.filter((i) => !endsHere(i));
    const swapped = turned.length > 1 && turned.every((i, k) => i === old[old.length - 1 - k]);
    let move: string;
    if (goingOn.length === 0) {
      move = through.length ? `Take ${nameList([...through].sort((i, j) => i - j).map(name))} out of the status` : 'A single point never enters the status';
      if (below !== null && above !== null) move += through.length ? `: ${name(below)} and ${name(above)} are now next to each other.` : `: ${name(below)} and ${name(above)} stay next to each other.`;
      else move += '. No two segments become neighbours.';
    } else if (goingOn.length === 1) {
      const [i] = goingOn;
      move = `${starting.includes(i) ? 'Put' : 'Put back'} ${name(i)}, ${place}.`;
    } else {
      move = `The order just right of the point is by slope, lowest first: ${goingOn.map(slopeText).join(', ')}. Put them ${place}.`;
      if (swapped) move += turned.length === 2 ? ` ${nameList(turned.map(name))} have swapped.` : ` The order of ${nameList(turned.map(name))} is reversed.`;
    }
    snap(BO.join, `${move} Status, top to bottom: ${statusText()}.`, `the status after ${eventText(p)}`, { p, roles: Object.fromEntries(goingOn.map((i) => [i, 'active' as Role])), before });

    const pairs: Array<[number | null, number | null]> = goingOn.length
      ? [
          [below, goingOn[0]],
          [goingOn[goingOn.length - 1], above],
        ]
      : [[below, above]];
    for (const [i, j] of pairs) {
      if (i === null || j === null) continue;
      const q = crossing(segs[i], segs[j]);
      tests.push([segs[i], segs[j], q]);
      let result: string;
      let line = BO.test;
      let hit: EventPt | undefined;
      if (q === null) result = 'They do not meet.';
      else if (comparePoints(p, q) < 0) {
        const { isNew } = add(q, true);
        line = BO.add;
        hit = q;
        result = `They meet ahead of the line, at ${eventText(q)}: ${isNew ? 'a new event' : 'that point is waiting in the queue already'}.`;
      } else result = `They meet at ${eventText(q)}, which the line has passed: nothing to add.`;
      snap(line, `Test the neighbours ${name(i)} (below) and ${name(j)} (above). ${result}`, `testing ${name(i)} and ${name(j)}`, { p, roles: { [i]: 'compare', [j]: 'compare' }, hit });
    }
  }

  const k = intersections.length;
  snap(
    BO.done,
    `The queue is empty. ${k === 0 ? 'No point lies on two segments' : `${plural(k, 'intersection')} found`}, after ${plural(events.length, 'event')} and ${plural(tests.length, 'pair test')}. Testing all pairs would take ${plural((n * (n - 1)) / 2, 'pair test')}.`,
    k === 0 ? 'no intersection' : plural(k, 'intersection'),
    {},
  );
  return { frames, intersections, events, tests };
}
