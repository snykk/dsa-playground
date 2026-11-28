import type { Role } from '../core/types';
import { useScrollStop } from '../ui/hooks/useScrollStop';
import { Strips, type StripData } from '../ui/molecules/Strip';
import { SYM } from '../ui/symbols';
import '../ui/roles.css';
import './SegmentTreeView.css';
import './PersistentTreeView.css';

/** One block of a panel: a node drawn over the columns (array positions or ranks) it covers. */
export interface PstBlock {
  /** Stable key within its panel, e.g. "3:2" for row 3, first column 2. */
  key: string;
  row: number;
  lo: number;
  hi: number;
  /** Text inside the block (a total or a count); none for a shared node drawn elsewhere. */
  value?: string | number;
  /** Small text above the block: the node's number, "#7". */
  badge?: string;
  /** A node drawn in full in an earlier panel, or node 0: a dashed outline instead of a fill. */
  dashed?: boolean;
  role?: Role;
  title?: string;
}

/** One tree: a version of the persistent tree, or the difference of two versions. */
export interface PstPanel {
  key: string;
  title: string;
  /** Second line under the title, e.g. "root #10" or "update(0, 2, 10)". */
  sub?: string;
  /** Colors the title (the version being made, the versions being walked). */
  role?: Role;
  blocks: PstBlock[];
  /** A shaded span of columns behind the rows: the query range. */
  band?: { lo: number; hi: number; role?: Role };
}

export interface PersistentTreeState {
  /** What the picture shows, for screen readers. */
  label: string;
  /** Columns of every panel (the padded size) and rows (height + 1). */
  columns: number;
  rows: number;
  /** Label under each column, shared by every panel: an index, or the value of a rank. */
  colLabels: string[];
  /** Word left of the column labels of the first panel ("index", "value"). */
  colTitle: string;
  panels: PstPanel[];
  note?: string;
  strips?: StripData[];
}

const CW = 32;
const INSET = 2;
const LEFT = 44;
const PANEL_GAP = 30;
const TITLE_H = 40;
const BADGE = 13;
const BH = 28;
const GAP = 7;
const RH = BADGE + BH + GAP;
const LABELS_H = 26;
const BAND_GAP = 14;
/** Panels wrap onto a new band beyond this width, so the picture keeps its size in the article column. */
const MAX_WIDTH = 640;

/** Pixel geometry of a picture: panels side by side, wrapping onto bands, each with its rows and column labels. */
export function pstGeometry(state: Pick<PersistentTreeState, 'columns' | 'rows' | 'panels'>) {
  const panelW = Math.max(state.columns, 1) * CW;
  const count = Math.max(state.panels.length, 1);
  const perBand = Math.max(1, Math.min(count, Math.floor((MAX_WIDTH - LEFT - 12 + PANEL_GAP) / (panelW + PANEL_GAP))));
  const bands = Math.ceil(count / perBand);
  const treeH = TITLE_H + state.rows * RH;
  const bandH = treeH + LABELS_H;
  const top = (panel: number) => Math.floor(panel / perBand) * (bandH + BAND_GAP);
  return {
    panelW,
    perBand,
    width: LEFT + perBand * panelW + (perBand - 1) * PANEL_GAP + 12,
    height: bands * bandH + (bands - 1) * BAND_GAP,
    top,
    treeBottom: (panel: number) => top(panel) + treeH,
    labelsY: (panel: number) => top(panel) + treeH + 10,
    x: (panel: number, col: number) => LEFT + (panel % perBand) * (panelW + PANEL_GAP) + col * CW,
    rowTop: (panel: number, row: number) => top(panel) + TITLE_H + row * RH + BADGE,
  };
}

/**
 * Organism for a persistent segment tree: its versions side by side, each drawn like
 * SegmentTreeView (one row per level, a block over the columns it covers, the node number as a
 * badge). A node is drawn in full once, in the first panel that holds it; a later panel that
 * shares it draws a dashed outline with only its badge, and nothing below it. Node 0, the shared
 * empty node, is always a dashed "#0". Panels wrap onto a new band past MAX_WIDTH, so the
 * picture is not shrunk in the article column; on a phone it scrolls sideways and takes a tab stop.
 */
export function PersistentTreeView({ state }: { state: PersistentTreeState }) {
  const g = pstGeometry(state);
  const scrollRef = useScrollStop<HTMLDivElement>();
  return (
    <div className="pst-wrap">
      <div className="pst-scroll" ref={scrollRef}>
        <svg
          className="seg-view pst-view"
          viewBox={`0 0 ${g.width} ${g.height}`}
          style={{ width: g.width, maxWidth: '100%', minWidth: Math.min(g.width, 560) }}
          role="img"
          aria-label={state.label}
        >
          {state.panels.map((panel, p) => {
            const x0 = g.x(p, 0);
            const y0 = g.top(p);
            return (
              <g key={panel.key} className="pst-panel">
                <g className={`pst-head role-${panel.role ?? 'idle'}${panel.role ? ' strong' : ''}`}>
                  <text className="pst-title" x={x0 + g.panelW / 2} y={y0 + 12}>
                    {panel.title}
                  </text>
                  {panel.sub && (
                    <text className="pst-sub" x={x0 + g.panelW / 2} y={y0 + 27}>
                      {panel.sub}
                    </text>
                  )}
                </g>
                {panel.band && (
                  <g className={`seg-band role-${panel.band.role ?? 'compare'}`}>
                    <rect
                      x={g.x(p, panel.band.lo)}
                      y={y0 + TITLE_H + 2}
                      width={(panel.band.hi - panel.band.lo + 1) * CW}
                      height={g.treeBottom(p) - y0 - TITLE_H - 4}
                      rx={6}
                    />
                  </g>
                )}
                {panel.blocks.map((b) => {
                  const x = g.x(p, b.lo) + INSET;
                  const y = g.rowTop(p, b.row);
                  const w = (b.hi - b.lo + 1) * CW - 2 * INSET;
                  const role = b.role ?? 'idle';
                  const glyph = role === 'good' ? SYM.check : role === 'bad' ? SYM.cross : null;
                  return (
                    <g key={b.key} className={`seg-block role-${role}${b.dashed ? ' pst-dashed' : ''}`}>
                      {b.title && <title>{b.title}</title>}
                      <rect x={x} y={y} width={w} height={BH} rx={6} />
                      {b.value !== undefined && (
                        <text className="seg-value" x={x + w / 2} y={y + BH / 2}>
                          {b.value}
                        </text>
                      )}
                      {b.badge !== undefined && (
                        <text className="seg-badge" x={x + 1} y={y - 6}>
                          {b.badge}
                        </text>
                      )}
                      {glyph && (
                        <text className="seg-glyph" x={x + w - 1} y={y - 6}>
                          {glyph}
                        </text>
                      )}
                    </g>
                  );
                })}
                {p % g.perBand === 0 && (
                  <text className="seg-rowlabel" x={LEFT - 6} y={g.labelsY(p)}>
                    {state.colTitle}
                  </text>
                )}
                {state.colLabels.map((text, c) => (
                  <text key={`c${c}`} className="seg-colnum" x={g.x(p, c) + CW / 2} y={g.labelsY(p)}>
                    {text}
                  </text>
                ))}
              </g>
            );
          })}
        </svg>
      </div>
      {state.note && <p className="seg-note">{state.note}</p>}
      <Strips strips={state.strips} />
    </div>
  );
}
