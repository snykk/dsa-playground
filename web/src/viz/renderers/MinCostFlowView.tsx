import { useId, useMemo } from 'react';
import type { Role } from '../core/types';
import { useScrollStop } from '../ui/hooks/useScrollStop';
import { NodeGlyph } from '../ui/atoms/NodeGlyph';
import '../ui/roles.css';
import { SYM } from '../ui/symbols';
import { ArrowMarkers, edgeShapes, type Pt } from './advancedGraphShared';
import './FlowNetworkView.css';
import './MinCostFlowView.css';

export interface CostNodeView {
  id: string;
  x: number;
  y: number;
  role: Role;
  /** The potential, "h=3". */
  badge: string;
  tag?: 'source' | 'sink';
}

export interface CostEdgeView {
  id: string;
  from: string;
  to: string;
  /** 'edge': an edge of the input, a pipe that fills with its flow; 'residual': its dashed backward entry. */
  kind: 'edge' | 'residual';
  label: string;
  /** The longest label of the run: the label keeps the place that this one needs. */
  widest: string;
  /** Filled share of the pipe, 0..1. */
  fill: number;
  role: Role;
  /** A backward entry without room: it keeps its place, so nothing moves when it appears. */
  hidden?: boolean;
  /** Bold, underlined label: an entry with the least room of the path. */
  emphasis?: boolean;
}

export interface CostNetState {
  width: number;
  height: number;
  nodes: CostNodeView[];
  edges: CostEdgeView[];
  /** The longest badge of the run. */
  widestBadge: string;
}

export interface MinCostCell {
  /** Empty for a number that is not known yet. */
  text: string;
  role?: Role;
}

export interface MinCostRow {
  path: string;
  unitCost: number;
  amount: number;
  /** The flow and the cost after the round. */
  flow: number;
  cost: number;
  /** The round that was just pushed. */
  current: boolean;
}

export interface MinCostFlowState {
  /** The network, with "flow/capacity $cost" on the edges and the potentials as badges. */
  net: CostNetState;
  names: string[];
  h: MinCostCell[];
  /** The distances of the search on screen, by the reduced costs. */
  dist: MinCostCell[];
  rounds: MinCostRow[];
  /** Rows of the table of rounds, and the characters of its longest path, from the first frame to the last. */
  places: number;
  pathWidth: number;
}

const R = 19;

/** Two edges between the same vertices are four curves with their backward entries: wider apart, so that the labels fit between them. */
const shapesOf = (net: CostNetState, pos: Map<string, Pt>) =>
  edgeShapes(net.edges, pos, R, { center: { x: net.width / 2, y: net.height / 2 }, spread: (size) => (size > 2 ? 62 : 26) });

/* ---------- where the labels go ---------- */

/** Half the height of a label, and the width of a character of 13 px. */
const HALF = 8;
const CHAR = 7.6;

export interface LabelBox extends Pt {
  /** Half the width. */
  w: number;
}

const overlap = (a: LabelBox, b: LabelBox) => Math.max(0, a.w + b.w + 2 - Math.abs(a.x - b.x)) * Math.max(0, 2 * HALF - Math.abs(a.y - b.y));

/** How much one label sits right above another: two such labels read as one text. */
const stacked = (a: LabelBox, b: LabelBox) => Math.max(0, a.w + b.w - Math.abs(a.x - b.x)) * Math.max(0, 30 - Math.abs(a.y - b.y));

/** How deep a label reaches into a vertex. */
const intoCircle = (b: LabelBox, c: Pt) => Math.max(0, R + 2 - Math.hypot(Math.max(0, Math.abs(b.x - c.x) - b.w), Math.max(0, Math.abs(b.y - c.y) - HALF)));

/** The distance from a label to the nearest point of a line; 0 when the line runs through it. */
const gapTo = (b: LabelBox, line: Pt[]) =>
  Math.min(...line.map((p) => Math.hypot(Math.max(0, Math.abs(p.x - b.x) - b.w), Math.max(0, Math.abs(p.y - b.y) - HALF))));

/** Points along the quadratic curve that edgeShapes drew. */
function along(d: string): Pt[] {
  const [a, ...rest] = [...d.matchAll(/(-?[\d.]+),(-?[\d.]+)/g)].map((m) => ({ x: Number(m[1]), y: Number(m[2]) }));
  const b = rest[rest.length - 1];
  const c = rest.length === 2 ? rest[0] : { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  return Array.from({ length: 21 }, (_, k) => {
    const t = k / 20;
    const s = 1 - t;
    return { x: s * s * a.x + 2 * s * t * c.x + t * t * b.x, y: s * s * a.y + 2 * s * t * c.y + t * t * b.y };
  });
}

/**
 * A place for every label, badge and tag. Each has a list of spots, the usual one first, and takes
 * the one that covers least; six rounds let the early ones move out of the way of the later ones.
 * It depends on nothing that changes during a run, so the labels never move.
 */
export function placeCostLabels(net: CostNetState): Map<string, LabelBox> {
  const pos = new Map(net.nodes.map((n) => [n.id, { x: n.x, y: n.y }]));
  const shapes = shapesOf(net, pos);
  const lines = new Map(net.edges.map((e) => [e.id, along(shapes.get(e.id)!.d)]));
  const points = [...lines.values()].flat();
  const spots = new Map<string, Array<LabelBox & { dear: number }>>();

  for (const e of net.edges) {
    const w = (e.widest.length * CHAR) / 2;
    const line = lines.get(e.id)!;
    const list: Array<LabelBox & { dear: number }> = [];
    for (const k of [10, 9, 11, 8, 12, 7, 13, 6, 14, 5, 15, 4, 16, 3, 17]) {
      const [p, q, at] = [line[k - 1], line[k + 1], line[k]];
      const len = Math.hypot(q.x - p.x, q.y - p.y) || 1;
      const normal = { x: -(q.y - p.y) / len, y: (q.x - p.x) / len };
      const reach = Math.min(w / Math.max(0.01, Math.abs(normal.x)), HALF / Math.max(0.01, Math.abs(normal.y)));
      for (const off of [reach + 7, -reach - 7, 0]) {
        list.push({ x: at.x + normal.x * off, y: at.y + normal.y * off, w, dear: Math.abs(k - 10) * 1.5 + (off === 0 ? 70 : 0) });
      }
    }
    spots.set(e.id, list);
  }
  for (const n of net.nodes) {
    const around = (text: string, first: number) => {
      const w = (text.length * CHAR) / 2;
      return Array.from({ length: 24 }, (_, k) => {
        const turn = (k % 2 ? 1 : -1) * Math.ceil(k / 2) * (Math.PI / 12);
        const [x, y] = [Math.cos(first + turn), Math.sin(first + turn)];
        const reach = Math.min((w + 2) / Math.max(0.01, Math.abs(x)), (HALF + 1) / Math.max(0.01, Math.abs(y)));
        return { x: n.x + x * (R + 3 + reach), y: n.y + y * (R + 3 + reach), w, dear: Math.abs(turn) * 6 };
      });
    };
    spots.set(`h ${n.id}`, around(net.widestBadge, -Math.PI / 2));
    if (n.tag) spots.set(`tag ${n.id}`, around(n.tag, Math.PI / 2));
  }

  /** What a spot costs wherever the other labels go. */
  const price = (id: string, s: LabelBox) => {
    let sum = 0;
    // A vertex, and the corner where NodeGlyph puts the cross of a vertex on a negative cycle.
    for (const n of net.nodes) sum += intoCircle(s, n) * 40 + overlap(s, { x: n.x - R - 9, y: n.y - R - 2, w: 6 }) * 0.2;
    for (const p of points) if (Math.abs(p.x - s.x) < s.w + 3 && Math.abs(p.y - s.y) < HALF + 1) sum += 5;
    // A label that is not clearly nearer to its own line would be read as another one's.
    const own = lines.get(id);
    if (own) sum += Math.max(0, gapTo(s, own) + 6 - Math.min(...[...lines].map(([other, line]) => (other === id ? Infinity : gapTo(s, line))))) * 8;
    return sum + 40 * (Math.max(0, s.w + 1 - s.x) + Math.max(0, s.x + s.w + 1 - net.width) + Math.max(0, HALF + 1 - s.y) + Math.max(0, s.y + HALF + 1 - net.height));
  };
  for (const [id, list] of spots) for (const s of list) s.dear += price(id, s);

  const chosen = new Map<string, LabelBox>();
  for (let round = 0; round < 6; round++) {
    for (const [id, list] of spots) {
      const others = [...chosen].filter(([other]) => other !== id).map(([, box]) => box);
      const sums = list.map((s) => others.reduce((sum, box) => sum + overlap(s, box) * 10 + stacked(s, box) * 0.1, s.dear));
      const { x, y, w } = list[sums.indexOf(Math.min(...sums))];
      chosen.set(id, { x, y, w });
    }
  }
  return chosen;
}

/* ---------- drawing ---------- */

/** The network: pipes that fill with flow, as in FlowNetworkView, with a cost on every label. */
function CostNetwork({ net }: { net: CostNetState }) {
  const uid = `mcf-${useId().replace(/:/g, '')}`;
  const spots = useMemo(() => placeCostLabels(net), [net]);
  const pos = new Map(net.nodes.map((n) => [n.id, { x: n.x, y: n.y }]));
  const shapes = shapesOf(net, pos);
  return (
    <svg className="flow-svg mcf-svg" viewBox={`0 0 ${net.width} ${net.height}`} style={{ width: net.width }} role="img" aria-label="Flow network with costs">
      <ArrowMarkers prefix={uid} />
      {net.edges.map((e) =>
        e.kind === 'residual' ? null : (
          <g key={`pipe-${e.id}`} className="flow-pipe">
            <path className="flow-track" d={shapes.get(e.id)!.d} />
            <path className="flow-fill" d={shapes.get(e.id)!.d} pathLength={100} style={{ strokeDasharray: `${(e.fill * 100).toFixed(2)} 100` }} />
          </g>
        ),
      )}
      {net.edges.map((e) => (
        <g key={e.id} className={`flow-edge ${e.kind} role-${e.role}${e.hidden ? ' is-hidden' : ''}`}>
          <path className="flow-line" d={shapes.get(e.id)!.d} markerEnd={`url(#${uid}-${e.role})`} />
        </g>
      ))}
      {net.nodes.map((n) => (
        <NodeGlyph key={n.id} x={n.x} y={n.y} r={R} label={n.id} role={n.role} badge={n.badge} badgeAt={{ x: spots.get(`h ${n.id}`)!.x, y: spots.get(`h ${n.id}`)!.y + 4 }} />
      ))}
      {net.nodes.map(
        (n) =>
          n.tag && (
            <text key={`tag-${n.id}`} className="flow-tag mcf-tag" x={spots.get(`tag ${n.id}`)!.x.toFixed(1)} y={spots.get(`tag ${n.id}`)!.y.toFixed(1)}>
              {n.tag}
            </text>
          ),
      )}
      {net.edges.map((e) => (
        <text
          key={`label-${e.id}`}
          className={`flow-label ${e.kind}${e.emphasis ? ' em' : ''}${e.hidden ? ' is-hidden' : ''}`}
          x={spots.get(e.id)!.x.toFixed(1)}
          y={spots.get(e.id)!.y.toFixed(1)}
        >
          {e.label}
        </text>
      ))}
    </svg>
  );
}

const COLUMNS = ['Round', 'Path', 'Per unit', 'Amount', 'Flow', 'Cost'];

function Cells({ head, cells }: { head: string; cells: MinCostCell[] }) {
  return (
    <tr>
      <th scope="row">{head}</th>
      {cells.map((c, i) => (
        <td key={i} className={`${c.role ? `role-${c.role}` : ''}${c.text === '' ? ' mcf-unknown' : ''}`}>
          {c.text === '' ? SYM.middot : c.text}
        </td>
      ))}
    </tr>
  );
}

/**
 * Organism: min-cost max-flow. The network, and under it (beside it, when there is room) two
 * tables: one column per vertex with the potential h above the distance d' of the current search,
 * and one row per round. Both have all their rows from the first frame on, so the picture keeps
 * one size.
 */
export function MinCostFlowView({ state }: { state: MinCostFlowState }) {
  const vertexRef = useScrollStop<HTMLDivElement>();
  const roundRef = useScrollStop<HTMLDivElement>();
  return (
    <div className="mcf-view">
      <div className="mcf-net">
        <CostNetwork net={state.net} />
      </div>
      <div className="mcf-side">
        <div className="mcf-scroll" ref={vertexRef}>
          <table className="mcf-table mcf-vertices" aria-label="Potentials and distances">
            <thead>
              <tr>
                <td className="mcf-blank" />
                {state.names.map((id) => (
                  <th key={id} scope="col">
                    {id}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              <Cells head="h" cells={state.h} />
              <Cells head="d'" cells={state.dist} />
            </tbody>
          </table>
        </div>
        <div className="mcf-scroll" ref={roundRef}>
          <table className="mcf-table mcf-rounds" aria-label="Rounds so far">
            <thead>
              <tr>
                {COLUMNS.map((c) => (
                  <th key={c} scope="col">
                    {c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {Array.from({ length: state.places }, (_, k) => {
                const r = state.rounds[k];
                const cells = r ? [r.path, r.unitCost, r.amount, r.flow, r.cost] : COLUMNS.slice(1).map(() => SYM.middot);
                return (
                  <tr key={k} className={r ? (r.current ? 'role-active' : undefined) : 'mcf-unknown'}>
                    <th scope="row">{k + 1}</th>
                    {cells.map((c, i) => (
                      <td key={i} style={i === 0 ? { minWidth: `calc(${state.pathWidth}ch + 15px)` } : undefined}>
                        {c}
                      </td>
                    ))}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
