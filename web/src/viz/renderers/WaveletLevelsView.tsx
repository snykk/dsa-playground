import type { Role } from '../core/types';
import { useScrollStop } from '../ui/hooks/useScrollStop';
import { Strips, type StripData } from '../ui/molecules/Strip';
import '../ui/roles.css';
import './WaveletLevelsView.css';

/** One position of a row: the value there and, on a level, its bit. */
export interface WlCell {
  value: number;
  /** The bit this level reads (none on the bottom row, or before the level is built). */
  bit?: number;
  role?: Role;
  title?: string;
}

/** A node of a row: the positions lo..hi-1 it holds, and the values it covers. */
export interface WlNode {
  lo: number;
  hi: number;
  /** The node's value range, "1..4", or one value; drawn only where it fits. */
  label: string;
  role?: Role;
}

/** One row: a level of the tree (cells, bits, prefix counts of zeros) or the bottom row. */
export interface WlRow {
  key: string;
  /** Left of the cells, e.g. "level 0" or "leaves". */
  title: string;
  /** Left of the bits, e.g. "bit 2". */
  sub?: string;
  /** Colors the title: the level a walk is on. */
  role?: Role;
  cells: WlCell[];
  nodes: WlNode[];
  /** n + 1 prefix counts of zeros, drawn at the boundaries between cells. */
  zeros?: number[];
  /** Prefix counts a step reads, by boundary. */
  zeroRoles?: Record<number, Role>;
  /** A shaded span of positions lo..hi-1 (half-open): the range a walk follows. */
  band?: { lo: number; hi: number; role?: Role };
}

/** A value moving down one level: from position `from` of row `row` to position `to` of the next row. */
export interface WlLink {
  row: number;
  from: number;
  to: number;
  role?: Role;
}

export interface WaveletState {
  /** What the picture shows, for screen readers. */
  label: string;
  /** Positions per row: n. */
  columns: number;
  rows: WlRow[];
  links: WlLink[];
  note?: string;
  strips?: StripData[];
}

const CW = 34;
const INSET = 2;
const CELL_H = 26;
const LEFT = 64;
const TOP = 6;
const BIT_Y = 37;
const ZERO_Y = 52;
const BRACKET_Y = 62;
const LABEL_Y = 72;
const LINK_FROM = 81;
const ROW_H = 112;
const RIGHT = 16;
/** A prefix count a step reads sits in a filled pill, so its text keeps 4.5:1 on any band. */
const PILL_W = 18;
const PILL_H = 14;
/** Width of one character of a node label (10px tabular figures), for the fit test. */
const LABEL_CHAR = 6.2;

/** Pixel geometry of a picture: one row per level and the bottom row, positions in columns. */
export function wlGeometry(state: Pick<WaveletState, 'columns' | 'rows'>) {
  const columns = Math.max(state.columns, 1);
  const rows = Math.max(state.rows.length, 1);
  return {
    width: LEFT + columns * CW + RIGHT,
    height: TOP + (rows - 1) * ROW_H + LABEL_Y + 10,
    x: (col: number) => LEFT + col * CW,
    cx: (col: number) => LEFT + col * CW + CW / 2,
    top: (row: number) => TOP + row * ROW_H,
  };
}

/** Whether a node's label fits over its positions; a narrower node shows only its bracket. */
export function labelFits(node: Pick<WlNode, 'lo' | 'hi' | 'label'>): boolean {
  return node.label.length * LABEL_CHAR <= (node.hi - node.lo) * CW - 4;
}

/**
 * Organism for a wavelet tree drawn level by level: each row is a level of n positions, a cell
 * per value with its bit under it, the prefix counts of zeros at the boundaries between cells,
 * and a bracket under every node with the values it covers. Lines between rows carry each value
 * to its place one level down (the stable partition). A walk shades the range it follows on each
 * row and puts the counts it reads in filled pills. On a phone the picture scrolls sideways and takes a tab stop.
 */
export function WaveletLevelsView({ state }: { state: WaveletState }) {
  const g = wlGeometry(state);
  const scrollRef = useScrollStop<HTMLDivElement>();
  return (
    <div className="wl-wrap">
      <div className="wl-scroll" ref={scrollRef}>
        <svg
          className="wl-view"
          viewBox={`0 0 ${g.width} ${g.height}`}
          style={{ width: g.width, maxWidth: '100%', minWidth: Math.min(g.width, 520) }}
          role="img"
          aria-label={state.label}
        >
          <g className="wl-links">
            {state.links.map((l) => (
              <line
                key={`${l.row}:${l.from}`}
                className={`wl-link role-${l.role ?? 'idle'}${l.role ? ' strong' : ''}`}
                x1={g.cx(l.from)}
                y1={g.top(l.row) + LINK_FROM}
                x2={g.cx(l.to)}
                y2={g.top(l.row + 1) - 3}
              />
            ))}
          </g>
          {state.rows.map((row, r) => {
            const y0 = g.top(r);
            return (
              <g key={row.key} className="wl-row">
                <g className={`wl-head role-${row.role ?? 'idle'}${row.role ? ' strong' : ''}`}>
                  <text className="wl-title" x={LEFT - 8} y={y0 + CELL_H / 2}>
                    {row.title}
                  </text>
                  {row.sub && (
                    <text className="wl-sub" x={LEFT - 8} y={y0 + BIT_Y}>
                      {row.sub}
                    </text>
                  )}
                </g>
                {row.zeros && (
                  <text className="wl-sub" x={LEFT - 13} y={y0 + ZERO_Y}>
                    zeros
                  </text>
                )}
                {row.band && (
                  <g className={`wl-band role-${row.band.role ?? 'compare'}`}>
                    <rect
                      x={g.x(row.band.lo) + (row.band.hi > row.band.lo ? 0 : -2)}
                      y={y0 - 4}
                      width={row.band.hi > row.band.lo ? (row.band.hi - row.band.lo) * CW : 4}
                      height={(row.zeros ? ZERO_Y + 8 : CELL_H + 8)}
                      rx={6}
                    />
                  </g>
                )}
                {row.cells.map((cell, i) => {
                  const role = cell.role ?? 'idle';
                  return (
                    <g key={`c${i}`} className={`wl-cell role-${role}`}>
                      {cell.title && <title>{cell.title}</title>}
                      <rect x={g.x(i) + INSET} y={y0} width={CW - 2 * INSET} height={CELL_H} rx={6} />
                      <text className="wl-value" x={g.cx(i)} y={y0 + CELL_H / 2}>
                        {cell.value}
                      </text>
                      {cell.bit !== undefined && (
                        <text className="wl-bit" x={g.cx(i)} y={y0 + BIT_Y}>
                          {cell.bit}
                        </text>
                      )}
                    </g>
                  );
                })}
                {row.zeros?.map((z, i) => {
                  const role = row.zeroRoles?.[i];
                  return (
                    <g key={`z${i}`} className={`wl-zero${role ? ` role-${role} strong` : ''}`}>
                      {role && <rect x={g.x(i) - PILL_W / 2} y={y0 + ZERO_Y - PILL_H / 2} width={PILL_W} height={PILL_H} rx={4} />}
                      <text x={g.x(i)} y={y0 + ZERO_Y}>
                        {z}
                      </text>
                    </g>
                  );
                })}
                {row.nodes.map((node) => {
                  const x1 = g.x(node.lo) + 4;
                  const x2 = g.x(node.hi) - 4;
                  return (
                    <g key={`n${node.lo}`} className={`wl-node role-${node.role ?? 'idle'}${node.role ? ' strong' : ''}`}>
                      <path d={`M ${x1} ${y0 + BRACKET_Y - 5} V ${y0 + BRACKET_Y} H ${x2} V ${y0 + BRACKET_Y - 5}`} />
                      {labelFits(node) && (
                        <text x={(x1 + x2) / 2} y={y0 + LABEL_Y}>
                          {node.label}
                        </text>
                      )}
                    </g>
                  );
                })}
              </g>
            );
          })}
        </svg>
      </div>
      {state.note && <p className="wl-note">{state.note}</p>}
      <Strips strips={state.strips} />
    </div>
  );
}
