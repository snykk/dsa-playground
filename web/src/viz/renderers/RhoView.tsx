import { useEffect, type RefObject } from 'react';
import type { Frame } from '../core/types';
import type { FactorNode, FactorTreeLayout, FactorTreeState, RhoShape, RhoState } from '../algorithms/pollardsRho';
import { useScrollStop } from '../ui/hooks/useScrollStop';
import '../ui/roles.css';
import { scrollLeftToShow } from '../ui/scroll';
import { SYM } from '../ui/symbols';
import { monoW, StableStrips, stripSlots, SvgCell, SvgTable, tableHeight, tableWidth } from './numberTheoryShared';
import './RhoView.css';

/** Room for every strip of the run at its widest, so that the page keeps its height. */
export function stabilizeRho(frames: Array<Frame<RhoState>>): Array<Frame<RhoState>> {
  const strips = stripSlots(frames);
  return frames.map((f) => ({ ...f, state: { ...f.state, slots: { ...f.state.slots, strips } } }));
}

export function stabilizeFactorTree(frames: Array<Frame<FactorTreeState>>): Array<Frame<FactorTreeState>> {
  const slots = stripSlots(frames);
  const { nodes, root } = frames[frames.length - 1].state;
  const layout = layoutFactorTree(nodes, root);
  return frames.map((f) => ({ ...f, state: { ...f.state, stripSlots: slots, layout } }));
}

/** On a phone a wide picture scrolls in its own box: keep the part around `x` in view. */
function useFollow(ref: RefObject<HTMLDivElement | null>, x: number | undefined, half: number) {
  useEffect(() => {
    const box = ref.current;
    if (!box || x === undefined || box.scrollWidth <= box.clientWidth) return;
    box.scrollLeft = scrollLeftToShow({
      scrollLeft: box.scrollLeft,
      viewWidth: box.clientWidth,
      contentWidth: box.scrollWidth,
      itemLeft: x - half,
      itemWidth: 2 * half,
      margin: 24,
    });
  }, [ref, x, half]);
}

/* ---------- the rho ---------- */

const R = 13;
/** From one node to the next, centre to centre. */
const PITCH = 34;
/** Room beside the nodes for the tag "saved". */
const SIDE = 46;

interface Place {
  x: number;
  y: number;
  /** The side of the node where its tag goes if there is room, as a direction from the centre. */
  dx: number;
  dy: number;
}

/** The tail leans to the left on its way down, like the stem of a written rho, clear of the loop. */
const LEAN = { x: -Math.sin(Math.PI / 7.2), y: Math.cos(Math.PI / 7.2) };
/** Where the tail meets the loop: the lower left. */
const ENTRY = (3 * Math.PI) / 4;
const ROW = PITCH + 14;
/** A tail up to this length is drawn straight. */
const STRAIGHT = 7;

/**
 * Places for the nodes of a rho with this tail and loop. The loop is a circle, and the tail climbs
 * to its lower left, as in the letter. A tail that is longer goes on in rows under the loop.
 */
export function layoutRho(tail: number, loop: number): { places: Place[]; width: number; height: number; cx: number; cy: number; radius: number } {
  const radius = loop === 1 ? 20 : Math.max(PITCH / 2 / Math.sin(Math.PI / loop), 20);
  const [ex, ey] = [radius * Math.cos(ENTRY), radius * Math.sin(ENTRY)];
  const stem = tail <= STRAIGHT ? tail : Math.ceil((radius - ey + 2 * R + 24) / (PITCH * LEAN.y));
  const perRow = Math.max(6, Math.floor((2 * radius) / PITCH));
  // k counts from the loop outwards: k = 1 is the last value before the loop.
  const tailPlace = (k: number): Place => {
    const along = Math.min(k, stem);
    const [x, y] = [ex + along * PITCH * LEAN.x, ey + along * PITCH * LEAN.y];
    if (k <= stem) return { x, y, dx: -1, dy: 0 };
    const row = Math.floor((k - stem - 1) / perRow);
    const col = (k - stem - 1) % perRow;
    // Every second row turns back under the one above it.
    return { x: x + PITCH * (row % 2 === 0 ? col + 1 : perRow - col), y: y + row * ROW, dx: 0, dy: 1 };
  };
  const around = Array.from({ length: loop }, (_, k): Place => {
    const angle = ENTRY + (2 * Math.PI * k) / loop;
    const [dx, dy] = [Math.cos(angle), Math.sin(angle)];
    return { x: radius * dx, y: radius * dy, dx, dy };
  });
  const places = [...Array.from({ length: tail }, (_, i) => tailPlace(tail - i)), ...around];
  const left = Math.min(-radius, ...places.map((p) => p.x)) - R - SIDE;
  const top = -radius - R - 22;
  const width = Math.max(radius, ...places.map((p) => p.x)) + R + SIDE - left;
  const height = Math.max(radius, ...places.map((p) => p.y)) + R + 22 - top;
  return { places: places.map((p) => ({ ...p, x: p.x - left, y: p.y - top })), width, height, cx: -left, cy: -top, radius };
}

export interface TagBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Where to write a tag beside node i: on its own side if that is free, otherwise the nearest
 * direction in which the text covers no node and no other tag and stays inside the picture.
 */
export function placeTag(layout: { places: Place[]; width: number; height: number }, i: number, text: string, others: TagBox[] = []): TagBox | null {
  const p = layout.places[i];
  const [w, h] = [text.length * 6.6 + 2, 13];
  const from = Math.atan2(p.dy, p.dx);
  for (let t = 0; t < 32; t++) {
    const angle = from + (t % 2 ? 1 : -1) * Math.ceil(t / 2) * (Math.PI / 16);
    const [ux, uy] = [Math.cos(angle), Math.sin(angle)];
    // The distance at which a box of this size leaves the circle in this direction.
    const d = R + 3 + Math.min(Math.abs(ux) > 1e-9 ? w / 2 / Math.abs(ux) : Infinity, Math.abs(uy) > 1e-9 ? h / 2 / Math.abs(uy) : Infinity);
    const box = { x: p.x + ux * d, y: p.y + uy * d, w, h };
    const inside = box.x - w / 2 >= 0 && box.x + w / 2 <= layout.width && box.y - h / 2 >= 0 && box.y + h / 2 <= layout.height;
    const free =
      inside &&
      layout.places.every((q) => Math.hypot(Math.max(0, Math.abs(q.x - box.x) - w / 2), Math.max(0, Math.abs(q.y - box.y) - h / 2)) >= R + 1) &&
      others.every((o) => Math.abs(o.x - box.x) >= (o.w + w) / 2 || Math.abs(o.y - box.y) >= (o.h + h) / 2);
    if (free) return box;
  }
  return null;
}

/** The tags of a step: what the saved value and the moving value are called, and where. */
export function tagsOf(layout: { places: Place[]; width: number; height: number }, shape: Pick<RhoShape, 'saved' | 'moving' | 'hit'>): Array<{ text: string; role: string; box: TagBox | null }> {
  if (shape.saved === shape.moving) {
    const text = shape.hit ? `both ${SYM.check}` : 'both';
    return [{ text, role: shape.hit ? 'good' : 'compare', box: placeTag(layout, shape.saved, text) }];
  }
  const saved = placeTag(layout, shape.saved, 'saved');
  return [
    { text: 'saved', role: 'compare', box: saved },
    { text: 'y', role: 'active', box: placeTag(layout, shape.moving, 'y', saved ? [saved] : []) },
  ];
}

function RhoShapeSvg({ shape, width, height }: { shape: RhoShape; width: number; height: number }) {
  const layout = layoutRho(shape.tail, shape.loop);
  const { places, cx, cy, radius } = layout;
  const total = places.length;
  const edges: Array<{ from: number; to: number }> = [];
  for (let i = 0; i + 1 < total; i++) edges.push({ from: i, to: i + 1 });
  if (shape.loop > 1) edges.push({ from: total - 1, to: shape.tail });
  const closed = shape.reached >= total;
  return (
    <svg className="nt-svg rh-rho" viewBox={`0 0 ${width} ${height}`} style={{ width, maxWidth: 'none', maxHeight: 'none' }} role="img" aria-label={`Hidden: the sequence modulo ${shape.p}, a tail of ${shape.tail} and a loop of ${shape.loop}. ${shape.text}.`}>
      {shape.loop === 1 && <circle className={`rh-edge${closed ? '' : ' ahead'}`} cx={cx} cy={cy} r={radius} />}
      {edges.map(({ from, to }) => {
        const [a, b] = [places[from], places[to]];
        const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
        const [ux, uy] = [(b.x - a.x) / len, (b.y - a.y) / len];
        // The edge back into the loop is walked once the whole rho is.
        const ahead = to === shape.tail && from === total - 1 ? !closed : to >= shape.reached;
        // Two values in a loop share one line: draw each direction beside it.
        const side = shape.loop === 2 && from >= shape.tail ? 5 : 0;
        const at = (d: number) => `${a.x + ux * d - uy * side},${a.y + uy * d + ux * side}`;
        const tip = len - R - 1;
        return (
          <g key={`${from}-${to}`}>
            <path className={`rh-edge${ahead ? ' ahead' : ''}`} d={`M${at(R)} L${at(tip - 3)}`} />
            {!ahead && <polygon className="rh-arrow" points={`0,0 -6,-3.5 -6,3.5`} transform={`translate(${at(tip)}) rotate(${(Math.atan2(uy, ux) * 180) / Math.PI})`} />}
          </g>
        );
      })}
      {places.map((p, i) => {
        const ahead = i >= shape.reached;
        const both = i === shape.saved && i === shape.moving;
        const role = both ? (shape.hit ? 'good' : 'compare') : i === shape.saved ? 'compare' : i === shape.moving ? 'active' : 'idle';
        return (
          <g key={i} className={`rh-node role-${role}${ahead ? ' ahead' : ''}`}>
            <circle cx={p.x} cy={p.y} r={R} />
            {!ahead && (
              <text x={p.x} y={p.y}>
                {shape.residues[i]}
              </text>
            )}
          </g>
        );
      })}
      {tagsOf(layout, shape).map(
        ({ text, role, box }) =>
          box && (
            <text key={text} className={`rh-tag role-${role}`} x={box.x} y={box.y}>
              {text}
            </text>
          ),
      )}
    </svg>
  );
}

/* ---------- one run ---------- */

const COLUMNS = ['', 'y', '|saved - y|'];
const COL_W = [46, 56, 88, 88];
const ROW_H = 22;

/**
 * Organism for pollards_rho(n). On the left what the code has: the values modulo n of the batch
 * on show, their differences from the saved value, the product and its gcd with n. On the right,
 * in a dashed frame, what it does not have: the same sequence modulo a prime p of n, drawn as
 * the rho that gives the method its name. Both keep one size for the whole run.
 */
export function RhoView({ state }: { state: RhoState }) {
  const scrollRef = useScrollStop<HTMLDivElement>();
  const { shape, rows, verdict, slots } = state;
  const table = rows.map((r) => [{ text: `x${r.step}` }, { text: `${r.y}`, role: r.role }, { text: `${r.difference}`, role: r.role }, { text: `${r.value}`, role: r.role === 'compare' ? undefined : r.role }]);
  while (table.length < slots.rows) table.push(COL_W.map(() => ({ text: '', role: undefined })));
  const width = tableWidth(COL_W) + 2;
  const height = tableHeight(slots.rows, ROW_H) + 2;
  const sizes = slots.shape.map((s) => layoutRho(s.tail, s.loop));
  useFollow(scrollRef, shape ? layoutRho(shape.tail, shape.loop).places[shape.moving]?.x : undefined, R + 20);
  const shapeW = Math.max(150, ...sizes.map((s) => s.width));
  const shapeH = Math.max(0, ...sizes.map((s) => s.height));
  const glyph = verdict?.role === 'good' ? `${SYM.check} ` : verdict?.role === 'bad' ? `${SYM.cross} ` : '';
  const hasRun = slots.shape.length > 0;
  return (
    <div className="rh-wrap">
      <div className="rh-panels">
        <div className="rh-panel">
          <p className="rh-title">What the code sees</p>
          <p className="rh-sub">{state.title}</p>
          {hasRun && (
            <>
              <p className="rh-sub rh-two">
                {state.lines[0]}
                <br />
                {state.lines[1]}
              </p>
              <svg className="nt-svg" viewBox={`0 0 ${width} ${height}`} style={{ width, maxWidth: '100%', maxHeight: 'none' }} role="img" aria-label={state.label}>
                <SvgTable x={1} y={0} columns={[...COLUMNS, state.lastColumn]} colW={COL_W} rows={table} rowH={ROW_H} />
              </svg>
            </>
          )}
          <p className={`rh-verdict role-${verdict?.role ?? 'idle'}`}>{verdict ? `${glyph}${verdict.text}` : ''}</p>
        </div>
        {hasRun && (
          <div className="rh-panel rh-hidden">
            <p className="rh-title">Hidden from the code</p>
            <p className="rh-sub rh-two">
              {shape ? `the same values modulo p = ${shape.p}` : 'the values modulo a prime of n'}
              <br />
              {shape?.text}
            </p>
            <div className="rh-scroll" ref={scrollRef}>
              {shape ? <RhoShapeSvg shape={shape} width={shapeW} height={shapeH} /> : <div style={{ width: shapeW, height: shapeH }} />}
            </div>
          </div>
        )}
      </div>
      <StableStrips strips={state.strips} slots={slots.strips} />
    </div>
  );
}

/* ---------- the factor tree ---------- */

const BOX_H = 26;
const LEVEL = 74;
const BOX_GAP = 10;
const boxW = (v: FactorNode) => Math.max(30, monoW(v.text.length) + 16);
const noteW = (v: FactorNode) => (v.note ? v.note.length * 6 + 8 : 0);

/** Room around the tree, for the check mark on the corner of a box. */
const TREE_PAD = 9;

/**
 * Each parent stands centred over its children, and the branches are pushed together until two
 * boxes (or the notes under them) on some level are BOX_GAP apart.
 */
export function layoutFactorTree(nodes: FactorNode[], root: string): FactorTreeLayout {
  const byId = new Map(nodes.map((v) => [v.id, v]));
  /** A branch around x = 0 of its top box: the places below it, and the left and right end of each level. */
  const branch = (id: string): { at: Array<[string, number, number]>; ends: Array<[number, number]> } => {
    const v = byId.get(id)!;
    const half = Math.max(boxW(v), noteW(v)) / 2;
    const at: Array<[string, number, number]> = [];
    const ends: Array<[number, number]> = [];
    const tops: number[] = [];
    for (const child of v.children) {
      const b = branch(child);
      const shift = b.ends.reduce((x, [l], level) => (ends[level] ? Math.max(x, ends[level][1] + BOX_GAP - l) : x), tops.length ? -Infinity : 0);
      tops.push(shift);
      for (const [name, x, level] of b.at) at.push([name, x + shift, level]);
      b.ends.forEach(([l, r], level) => {
        ends[level] = [Math.min(ends[level]?.[0] ?? Infinity, l + shift), Math.max(ends[level]?.[1] ?? -Infinity, r + shift)];
      });
    }
    const mid = tops.length ? (tops[0] + tops[tops.length - 1]) / 2 : 0;
    return {
      at: [[id, 0, 0], ...at.map(([name, x, level]): [string, number, number] => [name, x - mid, level + 1])],
      ends: [[-half, half], ...ends.map(([l, r]): [number, number] => [l - mid, r - mid])],
    };
  };
  const { at, ends } = branch(root);
  const left = Math.min(...ends.map(([l]) => l));
  const right = Math.max(...ends.map(([, r]) => r));
  return {
    at: new Map(at.map(([id, x, level]) => [id, { x: x - left + TREE_PAD, y: TREE_PAD + BOX_H / 2 + level * LEVEL }])),
    width: right - left + 2 * TREE_PAD,
    height: 2 * TREE_PAD + (ends.length - 1) * LEVEL + BOX_H,
  };
}

/**
 * Organism for prime_factors(n): the tree of splits. Under n stand the small primes that trial
 * division took out and what was left; every composite below is split in two by rho, with the
 * constant and the steps it took, and every leaf is prime at the end.
 */
export function FactorTreeView({ state }: { state: FactorTreeState }) {
  const scrollRef = useScrollStop<HTMLDivElement>();
  const { at, width, height } = state.layout ?? layoutFactorTree(state.nodes, state.root);
  const byId = new Map(state.nodes.map((v) => [v.id, v]));
  const current = byId.get(state.current)!;
  useFollow(scrollRef, at.get(state.current)?.x, Math.max(boxW(current), noteW(current)) / 2);
  const shown = state.nodes.filter((v) => !v.hidden);
  return (
    <div className="rh-wrap">
      <div className="rh-scroll" ref={scrollRef}>
        <svg className="nt-svg rh-tree" viewBox={`0 0 ${width} ${height}`} style={{ width, maxWidth: 'none', maxHeight: 'none' }} role="img" aria-label={state.label}>
          {shown.flatMap((v) =>
            v.children
              .filter((c) => !byId.get(c)!.hidden)
              .map((c) => {
                const [a, b] = [at.get(v.id)!, at.get(c)!];
                return <line key={`${v.id}-${c}`} className="rh-tree-edge" x1={a.x} y1={a.y + BOX_H / 2} x2={b.x} y2={b.y - BOX_H / 2} />;
              }),
          )}
          {shown.map((v) => {
            const p = at.get(v.id)!;
            const w = boxW(v);
            return (
              <g key={v.id}>
                <SvgCell x={p.x - w / 2} y={p.y - BOX_H / 2} w={w} h={BOX_H} text={v.text} role={v.role} />
                {v.note && (
                  <text className="rh-note" x={p.x} y={p.y + BOX_H / 2 + 12}>
                    {v.note}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      </div>
      <StableStrips strips={state.strips} slots={state.stripSlots} />
    </div>
  );
}
