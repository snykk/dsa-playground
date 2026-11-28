/**
 * Polygon area and point in polygon tracer, drawn with PlaneView: the shoelace sum edge by
 * edge, each term as the signed triangle from the origin O to the edge, then for each query
 * point the ray to the right, every edge tested with the half-open rule, the crossings marked
 * on the ray with their signs, and the answers of the even-odd and the nonzero rule.
 *
 * Mirrors Algorithms/Computational_Geometry/Basic_Geometry/Polygon_Area_and_Point_in_Polygon/Python/polygon_area_and_point_in_polygon.py:
 * polygon_area2 (one _shoelace_term x_a * y_b - x_b * y_a per edge, v0 -> v1 first and the
 * closing edge v(n-1) -> v0 last), polygon_orientation (0 for a zero total, 1 negative, 2
 * positive), and for each point _edge_crossing over the edges in the same order:
 * a_above = a.y > p.y, b_above = b.y > p.y; when they are equal, None if point_on_segment
 * (the bounding box first, then cross_product == 0) else 0; otherwise side =
 * cross_product(a, b, p), None if it is 0, +1 for an upward edge with side > 0, -1 for a
 * downward edge with side < 0, else 0. point_in_polygon stops at the first None (BOUNDARY)
 * and otherwise returns the parity of the crossings; winding_number adds them (ValueError on
 * the boundary); point_in_polygon_nonzero says INSIDE for a sum other than 0. Every value is
 * an integer, so the arithmetic is exact. Golden fixtures (__fixtures__/geometry.json,
 * section polygon) pin every term, every edge result with the cross product it computed, and
 * every answer.
 *
 * Input: "(0,0) (4,0) (4,2) (2,2) (2,4) (0,4); points (1,2) (3,2)"
 */
import { InputError, type Frame, type Role } from '../core/types';
import type { PlanePoint, PlanePolygon, PlaneSegment, PlaneState, XY } from '../renderers/PlaneView';
import type { StripData, StripItem } from '../ui/molecules/Strip';
import { withinBox } from './lineIntersection';
import { cross, ptText, readPoints, signed } from './pointLineCircle';

export type { XY } from '../renderers/PlaneView';

export interface PolygonInput {
  polygon: XY[];
  points: XY[];
}

export const POLYGON_LIMITS = { maxVertices: 12, maxPoints: 4 };

/* ---------- input ---------- */

const POLYGON_EXAMPLE = '(0,0) (4,0) (4,2) (2,2) (2,4) (0,4); points (1,2) (3,2)';

export function parsePolygon(text: string): PolygonInput {
  const parts = text.split(';').map((t) => t.trim());
  if (parts.length > 2) throw new InputError(`Write the vertices, then one semicolon and the points, as in "${POLYGON_EXAMPLE}".`);
  const vertexText = parts[0].replace(/^polygon\b\s*:?/i, '').trim();
  const pointText = (parts[1] ?? '').replace(/^points?\b\s*:?/i, '').trim();
  if (!vertexText) throw new InputError(`Add the polygon's vertices in order, for example "${POLYGON_EXAMPLE}".`);
  const polygon = readPoints(vertexText, 'the vertices');
  const points = pointText ? readPoints(pointText, 'the points') : [];
  if (polygon.length > POLYGON_LIMITS.maxVertices) throw new InputError(`At most ${POLYGON_LIMITS.maxVertices} vertices, please (got ${polygon.length}).`);
  if (points.length > POLYGON_LIMITS.maxPoints) throw new InputError(`At most ${POLYGON_LIMITS.maxPoints} points, please (got ${points.length}).`);
  return { polygon, points };
}

/* ---------- the code's arithmetic ---------- */

/** _shoelace_term(a, b) = a.x * b.y - b.x * a.y (+ 0: Python's int 0 has no sign). */
export function shoelaceTerm(a: XY, b: XY): number {
  return a[0] * b[1] - b[0] * a[1] + 0;
}

export type EdgeResult = 1 | -1 | 0 | 'on';

/** _edge_crossing(p, a, b), with the cross product it computed (null if none). */
export function edgeCrossing(p: XY, a: XY, b: XY): { r: EdgeResult; c: number | null; straddles: boolean; inBox: boolean } {
  const aAbove = a[1] > p[1];
  const bAbove = b[1] > p[1];
  const inBox = withinBox(a, b, p);
  if (aAbove === bAbove) {
    if (!inBox) return { r: 0, c: null, straddles: false, inBox };
    const c = cross(a, b, p);
    return { r: c === 0 ? 'on' : 0, c, straddles: false, inBox };
  }
  const c = cross(a, b, p);
  if (c === 0) return { r: 'on', c, straddles: true, inBox };
  if (bAbove) return { r: c > 0 ? 1 : 0, c, straddles: true, inBox };
  return { r: c < 0 ? -1 : 0, c, straddles: true, inBox };
}

export type Loc = 'inside' | 'outside' | 'boundary';

export interface PointResult {
  p: XY;
  /** Every edge examined, in order, as [what _edge_crossing returned, the cross product it computed]. */
  edges: Array<[EdgeResult, number | null]>;
  evenOdd: Loc;
  winding: number | 'ValueError';
  nonzero: Loc;
}

export interface PolygonRun {
  frames: Array<Frame<PlaneState>>;
  terms: number[];
  area2: number;
  orientation: 0 | 1 | 2;
  points: PointResult[];
}

export const POLYGON_CODE = [
  'polygon_area2(polygon): total = 0',
  '  for each edge a -> b, from v0 -> v1 to the closing edge v(n-1) -> v0:',
  '    total += a.x * b.y - b.x * a.y    # twice the signed area of the triangle O, a, b',
  '  return total     # > 0 counterclockwise, < 0 clockwise; the area is abs(total) / 2',
  '_edge_crossing(p, a, b): a_above = a.y > p.y; b_above = b.y > p.y',
  '  if a_above == b_above: return None if point_on_segment(p, a, b) else 0',
  '  side = cross_product(a, b, p)          # > 0: p is left of a -> b',
  '  if side == 0: return None              # p is on the edge',
  '  if b_above: return 1 if side > 0 else 0     # up across the ray, right of p',
  '  return -1 if side < 0 else 0                # down across the ray, right of p',
  'point_in_polygon(p, polygon): inside = False',
  '  for each edge a -> b: c = _edge_crossing(p, a, b); if c is None: return BOUNDARY',
  '    if c != 0: inside = not inside',
  '  return INSIDE if inside else OUTSIDE   # winding_number adds the c; nonzero rule: sum != 0',
];

const L = { start: 0, term: 2, total: 3, skip: 5, side: 6, onLine: 7, up: 8, down: 9, point: 10, boundary: 11, result: 13 };

const ORIGIN: XY = [0, 0];
const plural = (k: number, word: string) => `${k} ${word}${k === 1 ? '' : 's'}`;

/** abs(area2) / 2 written exactly: a whole number, or a whole number and a half. */
export function areaText(area2: number): string {
  const a = Math.abs(area2);
  return `${Math.floor(a / 2)}${a % 2 ? '.5' : ''}`;
}

const LOC_NAME: Record<Loc, string> = { inside: 'INSIDE', outside: 'OUTSIDE', boundary: 'BOUNDARY' };

/** "v0 -> v1, v1 -> v2 and v2 -> v3". */
function edgeList(names: string[]): string {
  return names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/** Every vertex on one line (or all of them equal). */
export function allCollinear(pts: XY[]): boolean {
  const w = pts.find((v) => v[0] !== pts[0][0] || v[1] !== pts[0][1]);
  return !w || pts.every((v) => cross(pts[0], w, v) === 0);
}

/* ---------- tracer ---------- */

export function polygonTrace(input: PolygonInput): PolygonRun {
  const { polygon, points } = input;
  const n = polygon.length;
  const frames: Array<Frame<PlaneState>> = [];
  const next = (i: number) => (i + 1) % n;
  const edgeName = (i: number) => `v${i} -> v${next(i)}`;

  const vertices = (): PlanePoint[] => polygon.map((v, i) => ({ id: `v${i}`, at: v, label: `v${i}` }));
  const edges = (roles: Record<number, Role> = {}, current = -1): PlaneSegment[] =>
    polygon.map((v, i) => ({ id: `e${i}`, a: v, b: polygon[next(i)], role: roles[i] ?? 'idle', arrow: true, thin: i !== current }));

  interface Pic {
    points: PlanePoint[];
    segments?: PlaneSegment[];
    polygons?: PlanePolygon[];
  }
  const snap = (line: number | undefined, caption: string, label: string, pic: Pic, vars: Array<[string, string | number]>, strips: StripData[]) => {
    frames.push({ line, caption, vars, state: { label, ...pic, strips } });
  };

  /* ----- the shoelace sum ----- */

  const terms: number[] = [];
  // Each term in the colour of its sign, as its triangle is drawn.
  const termStrip = (): StripData => ({
    label: 'Shoelace terms',
    items: terms.map((t): StripItem => ({ text: signed(t), role: t > 0 ? 'compare' : t < 0 ? 'active' : undefined })),
  });
  const origin: PlanePoint = { id: 'O', at: ORIGIN, label: 'O', role: 'idle' };

  snap(
    L.start,
    (n === 1
      ? '1 vertex, so 1 edge, from v0 back to itself. '
      : n === 2
        ? '2 vertices, so 2 edges: v0 -> v1 and back again, v1 -> v0. '
        : `${n} vertices, so ${n} edges: v0 -> v1, and so on, and v${n - 1} -> v0 closes the polygon. `) +
      'The shoelace sum adds one term per edge: twice the signed area of the triangle from the origin O to the edge.',
    'the polygon and the origin O',
    { points: [origin, ...vertices()], segments: edges() },
    [['total', 0]],
    [termStrip()],
  );

  let total = 0;
  for (let i = 0; i < n; i++) {
    const a = polygon[i];
    const b = polygon[next(i)];
    const t = shoelaceTerm(a, b);
    total += t;
    terms.push(t);
    const j = next(i);
    const why =
      t > 0
        ? 'positive: seen from O the edge runs counterclockwise, so its triangle is added'
        : t < 0
          ? 'negative: seen from O the edge runs clockwise, so its triangle is taken away'
          : 'zero: O and the edge lie on one line, or the edge has no length, so the triangle is flat';
    const role: Role = t > 0 ? 'compare' : t < 0 ? 'active' : 'idle';
    snap(
      L.term,
      `Edge ${edgeName(i)}: x${i} * y${j} - x${j} * y${i} = ${a[0]} * ${b[1]} - ${b[0]} * ${a[1]} = ${t}, ${why}. Total so far: ${total}.`,
      `shoelace term of edge ${edgeName(i)}`,
      {
        points: [origin, ...vertices()],
        segments: edges({ [i]: role }, i),
        polygons: [{ id: 'tri', pts: [ORIGIN, a, b], role, label: signed(t) }],
      },
      [
        ['term', t],
        ['total', total],
      ],
      [termStrip()],
    );
  }
  const area2 = total;
  const orientation: 0 | 1 | 2 = area2 === 0 ? 0 : area2 > 0 ? 2 : 1;
  const zeroWhy =
    n < 3
      ? 'Fewer than three vertices enclose no area.'
      : allCollinear(polygon)
        ? 'All the vertices lie on one line, so the path encloses nothing.'
        : 'The parts that run clockwise take away exactly what the counterclockwise parts add.';
  const areaRole: Role = area2 > 0 ? 'compare' : area2 < 0 ? 'active' : 'idle';
  snap(
    L.total,
    `Twice the signed area is ${area2}. ` +
      (area2 > 0
        ? `Positive, so the vertices run counterclockwise: polygon_orientation gives 2. The area is ${area2} / 2 = ${areaText(area2)}.`
        : area2 < 0
          ? `Negative, so the vertices run clockwise: polygon_orientation gives 1. The area is ${-area2} / 2 = ${areaText(area2)}.`
          : `It is 0, so polygon_orientation gives 0. ${zeroWhy}`),
    `the polygon, twice its signed area ${area2}`,
    { points: vertices(), segments: edges(), polygons: n >= 3 ? [{ id: 'poly', pts: polygon, role: areaRole }] : [] },
    [
      ['area2', area2],
      ['orientation', orientation],
    ],
    [termStrip()],
  );

  /* ----- the points ----- */

  const results: PointResult[] = [];
  const xs = [...polygon, ...points].map((v) => v[0]);
  const rayEnd = Math.max(...xs) + 1;
  const pointStrip = (current: number): StripData => ({
    label: 'Points',
    items: points.map((q, k): StripItem => {
      const r = results[k];
      const text = r ? `${ptText(q)} ${r.evenOdd === r.nonzero ? r.evenOdd : `${r.evenOdd} / ${r.nonzero}`}` : ptText(q);
      return { text, role: k === current ? 'done' : undefined };
    }),
  });

  points.forEach((p, k) => {
    const label = `point p = ${ptText(p)}`;
    const ray: PlaneSegment = { id: 'ray', a: p, b: [rayEnd, p[1]], role: 'idle', dashed: true, arrow: true };
    const marks: PlanePoint[] = [];
    const pt = (role: Role, text = `p ${ptText(p)}`): PlanePoint => ({ id: 'p', at: p, label: text, role, labelDir: 'nw' });
    const crossingItems: StripItem[] = [];
    // A copy per frame: the list grows as the edges are tested, and a frame must keep its own.
    const crossStrip = (): StripData => ({ label: 'Crossings', items: [...crossingItems] });
    const edgeLog: Array<[EdgeResult, number | null]> = [];
    let crossings = 0;
    let winding = 0;
    const vars = (): Array<[string, string | number]> => [
      ['crossings', crossings],
      ['winding', winding],
      ['inside', crossings % 2 ? 'True' : 'False'],
    ];
    const roles: Record<number, Role> = {};

    snap(
      L.point,
      `Point p = ${ptText(p)}: a ray to the right, along y = ${p[1]}. An edge counts only when exactly one of its ends is strictly above y = ${p[1]} (the half-open rule), so a vertex on the ray is never counted twice.`,
      label,
      { points: [...vertices(), pt('done')], segments: [...edges(), ray] },
      vars(),
      [pointStrip(k), crossStrip()],
    );

    let boundaryEdge = -1;
    let skipped: number[] = [];
    const flushSkipped = () => {
      if (skipped.length === 0) return;
      const names = skipped.map(edgeName);
      const many = skipped.length > 1;
      snap(
        L.skip,
        `${many ? 'Edges' : 'Edge'} ${edgeList(names)} ${many ? 'do' : 'does'} not straddle the line y = ${p[1]} (both ends above it, or both on or below it), and p is outside ${many ? 'their boxes' : 'its box'}: 0${many ? ' for each' : ''}, decided by comparisons alone, without a cross product.`,
        label,
        { points: [...vertices(), ...marks, pt('done')], segments: [...edges(roles), ray] },
        vars(),
        [pointStrip(k), crossStrip()],
      );
      skipped = [];
    };

    for (let i = 0; i < n; i++) {
      const a = polygon[i];
      const b = polygon[next(i)];
      const e = edgeCrossing(p, a, b);
      edgeLog.push([e.r, e.c]);
      if (e.c === null) {
        roles[i] = 'muted';
        skipped.push(i);
        continue;
      }
      flushSkipped();
      const j = next(i);
      const head = `Edge ${edgeName(i)}`;
      if (!e.straddles) {
        if (e.r === 'on') {
          roles[i] = 'done';
          boundaryEdge = i;
          snap(
            L.skip,
            `${head} does not straddle the line y = ${p[1]}, but p is in its box and cross_product(v${i}, v${j}, p) = 0: p lies on the edge.`,
            label,
            { points: [...vertices(), ...marks, pt('done')], segments: [...edges(roles, i), ray] },
            vars(),
            [pointStrip(k), crossStrip()],
          );
          break;
        }
        roles[i] = 'idle';
        snap(
          L.skip,
          `${head} does not straddle the line y = ${p[1]}, so it cannot cross the ray. p is in its box, but cross_product(v${i}, v${j}, p) = ${e.c} is not 0: p is not on the edge either. 0.`,
          label,
          { points: [...vertices(), ...marks, pt('done')], segments: [...edges({ ...roles, [i]: 'done' }, i), ray] },
          vars(),
          [pointStrip(k), crossStrip()],
        );
        continue;
      }
      const up = b[1] > p[1];
      const direction = up ? `goes up across y = ${p[1]} (v${j} is above it, v${i} is not)` : `goes down across y = ${p[1]} (v${i} is above it, v${j} is not)`;
      if (e.r === 'on') {
        roles[i] = 'done';
        boundaryEdge = i;
        snap(
          L.onLine,
          `${head} ${direction}, and cross_product(v${i}, v${j}, p) = 0: p lies on the edge.`,
          label,
          { points: [...vertices(), ...marks, pt('done')], segments: [...edges(roles, i), ray] },
          vars(),
          [pointStrip(k), crossStrip()],
        );
        break;
      }
      const xCross = a[0] + ((p[1] - a[1]) * (b[0] - a[0])) / (b[1] - a[1]);
      const c = e.c;
      if (e.r !== 0) {
        crossings += 1;
        winding += e.r;
        roles[i] = e.r > 0 ? 'compare' : 'active';
        crossingItems.push({ text: `${signed(e.r)} ${edgeName(i)}`, role: e.r > 0 ? 'compare' : 'active' });
        marks.push({ id: `x${i}`, at: [xCross, p[1]], label: signed(e.r), role: e.r > 0 ? 'compare' : 'active', labelDir: 'n' });
        snap(
          up ? L.up : L.down,
          `${head} ${direction}. cross_product(v${i}, v${j}, p) = ${c}: p is ${c > 0 ? 'left' : 'right'} of it, so it crosses the ray right of p: ${signed(e.r)}. ` +
            `Crossings ${crossings}, winding ${winding}.`,
          label,
          { points: [...vertices(), ...marks, pt('done')], segments: [...edges(roles, i), ray] },
          vars(),
          [pointStrip(k), crossStrip()],
        );
      } else {
        roles[i] = 'idle';
        snap(
          up ? L.up : L.down,
          `${head} ${direction}. cross_product(v${i}, v${j}, p) = ${c}: p is ${c > 0 ? 'left' : 'right'} of it, so it crosses the line y = ${p[1]} left of p, not the ray: 0.`,
          label,
          { points: [...vertices(), ...marks, { id: `x${i}`, at: [xCross, p[1]], ghost: true }, pt('done')], segments: [...edges({ ...roles, [i]: 'done' }, i), ray] },
          vars(),
          [pointStrip(k), crossStrip()],
        );
      }
    }
    flushSkipped();

    let result: PointResult;
    if (boundaryEdge >= 0) {
      result = { p, edges: edgeLog, evenOdd: 'boundary', winding: 'ValueError', nonzero: 'boundary' };
      results.push(result);
      snap(
        L.boundary,
        `p lies on edge ${edgeName(boundaryEdge)}: point_in_polygon and point_in_polygon_nonzero return BOUNDARY at once, and winding_number raises ValueError, because the winding number is undefined on the boundary.`,
        label,
        { points: [...vertices(), ...marks, pt('done', `p ${ptText(p)} boundary`)], segments: [...edges(roles), ray] },
        vars(),
        [pointStrip(-1), crossStrip()],
      );
      return;
    }
    const evenOdd: Loc = crossings % 2 ? 'inside' : 'outside';
    const nonzero: Loc = winding !== 0 ? 'inside' : 'outside';
    result = { p, edges: edgeLog, evenOdd, winding, nonzero };
    results.push(result);
    const agree = evenOdd === nonzero;
    snap(
      L.result,
      `${plural(crossings, 'crossing')}, an ${crossings % 2 ? 'odd' : 'even'} number, so point_in_polygon returns ${LOC_NAME[evenOdd]}. ` +
        `The winding number is ${winding}, ${winding !== 0 ? 'not 0' : '0'}, so point_in_polygon_nonzero returns ${LOC_NAME[nonzero]}.` +
        (agree ? '' : ` The rules disagree: the boundary goes around p ${Math.abs(winding)} times in the same direction, which is an even number of crossings but not a winding of 0.`),
      label,
      {
        points: [...vertices(), ...marks, pt(agree ? (evenOdd === 'inside' ? 'good' : 'bad') : 'active', agree ? `p ${ptText(p)} ${evenOdd}` : `p ${ptText(p)} ${evenOdd} / ${nonzero}`)],
        segments: [...edges(roles), ray],
      },
      vars(),
      [pointStrip(-1), crossStrip()],
    );
  });

  if (points.length > 0) {
    const summary = results.map((r) => `${ptText(r.p)} ${r.evenOdd === r.nonzero ? r.evenOdd : `${r.evenOdd} by the even-odd rule, ${r.nonzero} by the nonzero rule`}`);
    snap(
      undefined,
      `Done. Twice the signed area is ${area2}, and ${plural(points.length, 'point')}: ${edgeList(summary)}.`,
      'the polygon and every point',
      {
        points: [
          ...vertices(),
          ...results.map((r, k): PlanePoint => {
            const role: Role = r.evenOdd === 'boundary' ? 'done' : r.evenOdd !== r.nonzero ? 'active' : r.evenOdd === 'inside' ? 'good' : 'bad';
            return { id: k === results.length - 1 ? 'p' : `q${k}`, at: r.p, label: ptText(r.p), role };
          }),
        ],
        segments: edges(),
        polygons: n >= 3 ? [{ id: 'poly', pts: polygon, role: areaRole }] : [],
      },
      [
        ['area2', area2],
        ['points', points.length],
      ],
      [pointStrip(-1)],
    );
  }

  return { frames, terms, area2, orientation, points: results };
}
