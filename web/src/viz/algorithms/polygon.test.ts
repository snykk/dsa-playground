import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { InputError } from '../core/types';
import { expectWellFormedPlane, rng } from './geometryTestKit';
import { cross, type XY } from './pointLineCircle';
import { areaText, edgeCrossing, parsePolygon, POLYGON_CODE, polygonTrace, shoelaceTerm, type EdgeResult, type Loc } from './polygon';

const fixtures = JSON.parse(readFileSync(new URL('./__fixtures__/geometry.json', import.meta.url), 'utf8'));

interface FixturePoint {
  p: XY;
  edges: Array<[EdgeResult, number | null]>;
  evenOdd: Loc;
  winding: number | 'ValueError';
  nonzero: Loc;
}

interface FixtureCase {
  polygon: XY[];
  terms: number[];
  area2: number;
  orientation: number;
  points: FixturePoint[];
}

/* ---------- independent references ---------- */

const dot = (o: XY, a: XY, b: XY) => (a[0] - o[0]) * (b[0] - o[0]) + (a[1] - o[1]) * (b[1] - o[1]);
const onSegmentByDot = (p: XY, a: XY, b: XY) => cross(a, b, p) === 0 && dot(p, a, b) <= 0;
const onBoundary = (p: XY, pts: XY[]) => pts.some((a, i) => onSegmentByDot(p, a, pts[(i + 1) % pts.length]));

/** The winding number as the sum of the signed angles a -> p -> b over the edges, over 2 pi. */
function windingByAngles(p: XY, pts: XY[]): number {
  let total = 0;
  pts.forEach((a, i) => {
    const b = pts[(i + 1) % pts.length];
    total += Math.atan2(cross(p, a, b), dot(p, a, b));
  });
  const turns = total / (2 * Math.PI);
  expect(Math.abs(turns - Math.round(turns))).toBeLessThan(1e-6);
  return Math.round(turns) + 0;
}

/** A fan of triangles from vertex k: twice the signed area, computed another way. */
function fanArea2(pts: XY[], k: number): number {
  const n = pts.length;
  let total = 0;
  for (let i = 1; i + 1 < n; i++) total += cross(pts[k], pts[(k + i) % n], pts[(k + i + 1) % n]);
  return total;
}

function randomPolygon(rand: () => number, span: number): XY[] {
  const n = 1 + Math.floor(rand() * 10);
  const coord = () => Math.floor(rand() * (2 * span + 1)) - span;
  let pts: XY[] = Array.from({ length: n }, (): XY => [coord(), coord()]);
  if (rand() < 0.4 && n >= 3) {
    const uniq = [...new Map(pts.map((p) => [`${p[0]},${p[1]}`, p])).values()];
    const cx = uniq.reduce((s, p) => s + p[0], 0) / uniq.length;
    const cy = uniq.reduce((s, p) => s + p[1], 0) / uniq.length;
    pts = uniq.sort((a, b) => Math.atan2(a[1] - cy, a[0] - cx) - Math.atan2(b[1] - cy, b[0] - cx));
  }
  return pts;
}

/* ---------- captions ---------- */

const plural = (k: number, word: string) => `${k} ${word}${k === 1 ? '' : 's'}`;

/** How many captions of each kind the scan checked, so it cannot pass by matching nothing. */
const checked: Record<string, number> = { term: 0, total: 0, cross: 0, straddle: 0, skip: 0, running: 0, verdict: 0 };

/** Every number a caption states, recomputed from the input; wrong plurals and leftovers. */
function captionIssues(caption: string, polygon: XY[], p: XY | null, state: { total: number; crossings: number; winding: number }): string[] {
  const out: string[] = [];
  const n = polygon.length;
  const term = caption.match(/^Edge v(\d+) -> v(\d+): x(\d+) \* y(\d+) - x(\d+) \* y(\d+) = (-?\d+) \* (-?\d+) - (-?\d+) \* (-?\d+) = (-?\d+), .* Total so far: (-?\d+)\.$/);
  if (term) {
    checked.term++;
    const [i, j] = [Number(term[1]), Number(term[2])];
    const [a, b] = [polygon[i], polygon[j]];
    if (j !== (i + 1) % n || Number(term[3]) !== i || Number(term[4]) !== j || Number(term[5]) !== j || Number(term[6]) !== i) out.push('edge indices');
    if ([7, 8, 9, 10].map((k) => Number(term[k])).join() !== [a[0], b[1], b[0], a[1]].join()) out.push('coordinates');
    const t = Number(term[11]);
    if (t !== a[0] * b[1] - b[0] * a[1]) out.push('term');
    state.total += t;
    if (Number(term[12]) !== state.total) out.push('running total');
    if (t > 0 !== caption.includes('positive') || (t < 0) !== caption.includes('negative')) out.push('sign word');
  }
  const total = caption.match(/^Twice the signed area is (-?\d+)\./);
  if (total) {
    checked.total++;
    const v = Number(total[1]);
    if (v !== state.total) out.push('area2');
    const area = caption.match(/The area is (\d+) \/ 2 = (\d+(?:\.5)?)\./);
    if (v !== 0 && (!area || Number(area[1]) !== Math.abs(v) || Number(area[2]) !== Math.abs(v) / 2)) out.push('area');
    if (v === 0 && !caption.includes('polygon_orientation gives 0')) out.push('orientation 0');
  }
  for (const m of caption.matchAll(/cross_product\(v(\d+), v(\d+), p\) = (-?\d+)/g)) {
    checked.cross++;
    if (!p || Number(m[3]) !== cross(polygon[Number(m[1])], polygon[Number(m[2])], p)) out.push(`cross ${m[0]}`);
  }
  const ups = caption.match(/goes (up|down) across y = (-?\d+) \(v(\d+) is above it, v(\d+) is not\)/);
  if (ups && p) {
    checked.straddle++;
    const [above, below] = [polygon[Number(ups[3])], polygon[Number(ups[4])]];
    if (Number(ups[2]) !== p[1] || !(above[1] > p[1]) || below[1] > p[1]) out.push('straddle');
  }
  const skip = caption.match(/^Edges? (.*) do(?:es)? not straddle the line y = (-?\d+) \(both ends/);
  if (skip && p) {
    checked.skip++;
    for (const e of skip[1].split(/, | and /)) {
      const m = e.match(/^v(\d+) -> v(\d+)$/);
      if (!m) {
        out.push(`edge name ${e}`);
        continue;
      }
      const [a, b] = [polygon[Number(m[1])], polygon[Number(m[2])]];
      const inBox = Math.min(a[0], b[0]) <= p[0] && p[0] <= Math.max(a[0], b[0]) && Math.min(a[1], b[1]) <= p[1] && p[1] <= Math.max(a[1], b[1]);
      if (a[1] > p[1] !== b[1] > p[1] || inBox) out.push(`skipped ${e}`);
    }
  }
  const running = caption.match(/: ([+-]1)\. Crossings (\d+), winding (-?\d+)\.$/);
  if (running) {
    checked.running++;
    state.crossings += 1;
    state.winding += Number(running[1]);
    if (Number(running[2]) !== state.crossings || Number(running[3]) !== state.winding) out.push('running crossings');
  }
  const verdict = caption.match(/^(\d+) crossings?, an (odd|even) number, so point_in_polygon returns (INSIDE|OUTSIDE)\. The winding number is (-?\d+), (not 0|0), so point_in_polygon_nonzero returns (INSIDE|OUTSIDE)\./);
  if (verdict) {
    checked.verdict++;
    const k = Number(verdict[1]);
    const w = Number(verdict[4]);
    if (k !== state.crossings || w !== state.winding) out.push('verdict counts');
    if (!caption.startsWith(plural(k, 'crossing'))) out.push('plural');
    if ((k % 2 === 1) !== (verdict[2] === 'odd') || (verdict[2] === 'odd') !== (verdict[3] === 'INSIDE')) out.push('parity');
    if ((w !== 0) !== (verdict[5] === 'not 0') || (w !== 0) !== (verdict[6] === 'INSIDE')) out.push('nonzero');
    if (p && !onBoundary(p, polygon) && w !== windingByAngles(p, polygon)) out.push('winding vs angles');
  }
  // "the winding number is undefined on the boundary" is a sentence; a bare undefined is a value that did not print.
  if (/(?<!is )undefined|NaN|\bnull\b|\[object|Infinity/.test(caption)) out.push('a value did not print');
  if (/\b1 (crossings|edges|points|vertices)\b/.test(caption)) out.push('plural after 1');
  if (/\b(0|[2-9]|\d{2,}) (crossing|edge|point|vertex)\b(?![s-])/.test(caption)) out.push('singular after a count');
  if (/\s{2}|\s[.,:]|\.\./.test(caption)) out.push('stray space or dot');
  return out;
}

describe('polygonTrace', () => {
  it('matches the Python functions (golden fixtures)', () => {
    const cases = fixtures.polygon as FixtureCase[];
    expect(cases.length).toBe(75);
    for (const c of cases) {
      const run = polygonTrace({ polygon: c.polygon, points: c.points.map((q) => q.p) });
      const msg = JSON.stringify(c.polygon);
      expect(run.terms, msg).toEqual(c.terms);
      expect(run.area2, msg).toBe(c.area2);
      expect(run.orientation, msg).toBe(c.orientation);
      run.points.forEach((r, k) => {
        const want = c.points[k];
        expect(r.edges, `${msg} ${want.p}`).toEqual(want.edges);
        expect([r.evenOdd, r.winding, r.nonzero], `${msg} ${want.p}`).toEqual([want.evenOdd, want.winding, want.nonzero]);
      });
      expectWellFormedPlane(run.frames, POLYGON_CODE.length);
    }
  });

  it('agrees with triangle fans and the angle sum on random polygons', () => {
    const rand = rng(28);
    for (let t = 0; t < 400; t++) {
      const polygon = randomPolygon(rand, 5);
      const points: XY[] = Array.from({ length: 4 }, (): XY => [Math.floor(rand() * 13) - 6, Math.floor(rand() * 13) - 6]);
      const run = polygonTrace({ polygon, points });
      const msg = JSON.stringify(polygon);
      if (polygon.length >= 3) for (let k = 0; k < polygon.length; k++) expect(fanArea2(polygon, k), msg).toBe(run.area2);
      else expect(run.area2).toBe(0);
      run.points.forEach((r) => {
        if (onBoundary(r.p, polygon)) {
          expect([r.evenOdd, r.winding, r.nonzero], `${msg} ${r.p}`).toEqual(['boundary', 'ValueError', 'boundary']);
          return;
        }
        const w = windingByAngles(r.p, polygon);
        expect(r.winding, `${msg} ${r.p}`).toBe(w);
        expect(r.evenOdd).toBe(w % 2 ? 'inside' : 'outside');
        expect(r.nonzero).toBe(w ? 'inside' : 'outside');
      });
    }
  });

  it('computes a cross product only for edges that straddle the ray line or hold p in their box', () => {
    const rand = rng(29);
    for (let t = 0; t < 300; t++) {
      const polygon = randomPolygon(rand, 5);
      const p: XY = [Math.floor(rand() * 13) - 6, Math.floor(rand() * 13) - 6];
      for (let i = 0; i < polygon.length; i++) {
        const a = polygon[i];
        const b = polygon[(i + 1) % polygon.length];
        const e = edgeCrossing(p, a, b);
        expect(e.c !== null).toBe(e.straddles || e.inBox);
        expect(e.r === 'on').toBe(onSegmentByDot(p, a, b));
      }
    }
  });

  it('traces the L-shape of the README: terms, then one crossing for (1, 2)', () => {
    const run = polygonTrace(parsePolygon('(0,0) (4,0) (4,2) (2,2) (2,4) (0,4); points (1,2) (3,2) (5,2)'));
    expect(run.terms).toEqual([0, 8, 4, 4, 8, 0]);
    expect(run.area2).toBe(24);
    expect(run.points.map((r) => [r.evenOdd, r.winding])).toEqual([
      ['inside', 1],
      ['boundary', 'ValueError'],
      ['outside', 0],
    ]);
    expect(run.points[0].edges).toEqual([
      [0, null],
      [0, null],
      [0, null],
      [1, 2],
      [0, null],
      [0, 4],
    ]);
    const captions = run.frames.map((f) => f.caption);
    expect(captions).toContain('Edge v1 -> v2: x1 * y2 - x2 * y1 = 4 * 2 - 4 * 0 = 8, positive: seen from O the edge runs counterclockwise, so its triangle is added. Total so far: 8.');
    expect(captions.some((c) => c.startsWith('Twice the signed area is 24. Positive, so the vertices run counterclockwise: polygon_orientation gives 2. The area is 24 / 2 = 12.'))).toBe(true);
    expect(captions).toContain(
      'Edges v0 -> v1, v1 -> v2 and v2 -> v3 do not straddle the line y = 2 (both ends above it, or both on or below it), and p is outside their boxes: 0 for each, decided by comparisons alone, without a cross product.',
    );
    expect(captions.some((c) => c.startsWith('1 crossing, an odd number, so point_in_polygon returns INSIDE.'))).toBe(true);
  });

  it('gives every frame its own lists: a new point starts with no crossings', () => {
    const run = polygonTrace(parsePolygon('(2,0) (4,2) (2,4) (0,2); points (1,2) (-1,2) (-1,0)'));
    const crossings = (f: (typeof run.frames)[number]) => f.state.strips?.find((s) => s.label === 'Crossings')?.items.map((i) => i.text);
    const heads = run.frames.filter((f) => f.caption.startsWith('Point p = '));
    expect(heads.map(crossings)).toEqual([[], [], []]);
    const ends = run.frames.filter((f) => / crossings?, an /.test(f.caption));
    expect(ends.map(crossings)).toEqual([['+1 v1 -> v2'], ['+1 v1 -> v2', '-1 v2 -> v3'], ['+1 v0 -> v1', '-1 v3 -> v0']]);
    const terms = run.frames.find((f) => f.caption.startsWith('Edge v1 -> v2: x1'))!.state.strips![0];
    expect(terms.items).toEqual([
      { text: '+4', role: 'compare' },
      { text: '+12', role: 'compare' },
    ]);
  });

  it('the half-open rule on the diamond, edge by edge', () => {
    const run = polygonTrace(parsePolygon('(2,0) (4,2) (2,4) (0,2); points (1,2) (-1,2) (-1,0) (-1,4)'));
    expect(run.points.map((r) => r.edges.map((e) => e[0]))).toEqual([
      [0, 1, 0, 0],
      [0, 1, -1, 0],
      [1, 0, 0, -1],
      [0, 0, 0, 0],
    ]);
    expect(run.points.map((r) => r.evenOdd)).toEqual(['inside', 'outside', 'outside', 'outside']);
  });

  it('the pentagram: two crossings, winding 2, and a caption that says the rules disagree', () => {
    const run = polygonTrace(parsePolygon('(0,5) (-3,-4) (5,1) (-5,1) (3,-4); points (0,0)'));
    expect(run.area2).toBe(74);
    expect(run.points[0]).toMatchObject({ evenOdd: 'outside', winding: 2, nonzero: 'inside' });
    const verdict = run.frames.find((f) => f.caption.startsWith('2 crossings'))!;
    expect(verdict.caption).toContain('The rules disagree: the boundary goes around p 2 times in the same direction');
    expect(verdict.state.points.find((q) => q.id === 'p')?.role).toBe('active');
  });

  it('degenerate polygons: one vertex, two, a flat one, and an odd area', () => {
    expect(polygonTrace(parsePolygon('(3,3); (3,3) (0,0)')).points.map((r) => r.evenOdd)).toEqual(['boundary', 'outside']);
    const flat = polygonTrace(parsePolygon('(0,0) (2,0) (4,0) (4,0); points (3,0) (5,0) (1,1)'));
    expect(flat.area2).toBe(0);
    expect(flat.points.map((r) => r.evenOdd)).toEqual(['boundary', 'outside', 'outside']);
    expect(flat.frames.some((f) => f.caption.includes('All the vertices lie on one line'))).toBe(true);
    expect(polygonTrace(parsePolygon('(0,0) (4,2); (2,1)')).frames.some((f) => f.caption.includes('Fewer than three vertices'))).toBe(true);
    const eight = polygonTrace(parsePolygon('(0,0) (4,4) (4,0) (0,4); points (1,2) (3,2)'));
    expect(eight.area2).toBe(0);
    expect(eight.points.map((r) => r.winding)).toEqual([1, -1]);
    expect(eight.frames.some((f) => f.caption.includes('take away exactly what the counterclockwise parts add'))).toBe(true);
    expect(polygonTrace(parsePolygon('(1,2) (3,1) (0,0)')).area2).toBe(-5);
    expect([areaText(-5), areaText(24), areaText(0)]).toEqual(['2.5', '12', '0']);
    expect(shoelaceTerm([0, 3], [0, -2])).toBe(0);
    expect(Object.is(shoelaceTerm([0, 3], [0, -2]), -0)).toBe(false);
  });

  it('states only correct numbers and words in its captions, over thousands of random inputs', () => {
    const rand = rng(1128);
    const issues: string[] = [];
    for (let t = 0; t < 3000 && issues.length < 20; t++) {
      const polygon = randomPolygon(rand, 6);
      const points: XY[] = Array.from({ length: 1 + Math.floor(rand() * 4) }, (): XY => (rand() < 0.3 ? polygon[Math.floor(rand() * polygon.length)] : [Math.floor(rand() * 15) - 7, Math.floor(rand() * 15) - 7]));
      const run = polygonTrace({ polygon, points });
      const state = { total: 0, crossings: 0, winding: 0 };
      let current: XY | null = null;
      for (const f of run.frames) {
        const head = f.caption.match(/^Point p = \((-?\d+), (-?\d+)\)/);
        if (head) {
          current = [Number(head[1]), Number(head[2])];
          state.crossings = 0;
          state.winding = 0;
        }
        for (const issue of captionIssues(f.caption, polygon, current, state)) issues.push(`${JSON.stringify(polygon)} ${current}: ${issue}: ${f.caption}`);
      }
      expectWellFormedPlane(run.frames, POLYGON_CODE.length);
    }
    expect(issues).toEqual([]);
    for (const [kind, count] of Object.entries(checked)) expect(count, kind).toBeGreaterThan(500);
  });
});

describe('parsePolygon', () => {
  it('reads the vertices and the points', () => {
    expect(parsePolygon('(0,0) (4,0) (4,4); points (1,1) (5,5)')).toEqual({
      polygon: [
        [0, 0],
        [4, 0],
        [4, 4],
      ],
      points: [
        [1, 1],
        [5, 5],
      ],
    });
    expect(parsePolygon('polygon (0,0) (4,0) (4,4)').points).toEqual([]);
    expect(parsePolygon('(0,0) (4,0) (4,4); (2,1)').points).toEqual([[2, 1]]);
  });

  it('rejects bad input', () => {
    expect(() => parsePolygon('')).toThrow(InputError);
    expect(() => parsePolygon('; (1,1)')).toThrow(/vertices in order/);
    expect(() => parsePolygon('(0,0) (1,1); (1,1); (2,2)')).toThrow(/one semicolon/);
    expect(() => parsePolygon(Array.from({ length: 13 }, (_, i) => `(${i},0)`).join(' '))).toThrow(/At most 12 vertices/);
    expect(() => parsePolygon('(0,0) (4,0) (4,4); (1,1) (1,2) (1,3) (1,4) (1,5)')).toThrow(/At most 4 points/);
    expect(() => parsePolygon('(0,0) (4,0) (4,x)')).toThrow(InputError);
    expect(() => parsePolygon('(0,0) (1.5,0) (4,4)')).toThrow(/whole numbers/);
  });
});
