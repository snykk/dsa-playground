import { useEffect } from 'react';
import type { Role } from '../core/types';
import { Cell } from '../ui/atoms/Cell';
import { NodeGlyph } from '../ui/atoms/NodeGlyph';
import { useScrollStop } from '../ui/hooks/useScrollStop';
import { CellGrid, CellRow, IndexRow } from '../ui/molecules/CellRow';
import { scrollLeftToShow } from '../ui/scroll';
import { SYM } from '../ui/symbols';
import { layoutRooted } from './RootedTreeView';
import '../ui/roles.css';
import './ChoiceTreeView.css';

/** One element of the input, in the row above the tree. */
export interface CtItem {
  text: string;
  role?: Role;
  /** The element the step is about: a thick outline. */
  turn?: boolean;
}

/** One place on the path; an empty text is a place not filled yet. */
export interface CtPathCell {
  text: string;
  role?: Role;
  /** Just popped: drawn as a ghost for one step. */
  leaving?: boolean;
}

/** One choice. */
export interface CtNode {
  id: string;
  label: string;
  /** Child ids, left to right. */
  children: string[];
  role: Role;
  /** Keeps its place in the layout but is not drawn yet. */
  hidden?: boolean;
  /** A branch that was not entered: one skipped element, or the rest of a loop that was cut off. */
  kind?: 'skip' | 'cut';
  /** The edge from its parent: on the current path, or the choice being undone. */
  edge?: 'path' | 'undo';
}

export interface CtResult {
  text: string;
  /** Not found yet: an empty slot of the final size. */
  open?: boolean;
  /** Saved in this step. */
  fresh?: boolean;
}

export interface ChoiceTreeState {
  /** What the picture shows, for screen readers. */
  label: string;
  items: CtItem[];
  /** A small word under an element ("start", "used"); one place more than there are elements, for a start past the end. */
  marks: string[];
  path: CtPathCell[];
  root: string;
  nodes: CtNode[];
  /** The node kept in view while the tree is wider than its box. */
  current: string;
  results: CtResult[];
}

const R = 15;
/** Room kept between the current node and the edge of the box: its neighbours on both sides. */
const MARGIN = 60;
/** A phone shows the tree at no less than this share of its full size, and scrolls it. */
const MIN_SCALE = 0.9;

/**
 * The results, in slots that are all there from the first step, so that the list grows without
 * moving the page: an open slot holds its result's text invisibly and shows a dashed outline.
 */
export function ResultSlots({ results, title = 'Results' }: { results: CtResult[]; title?: string }) {
  const found = results.filter((r) => !r.open).length;
  return (
    <div className="ct-results">
      <p className="ct-results-title">
        {title}: {results.length === 0 ? 'none' : `${found} of ${results.length}`}
      </p>
      {results.length > 0 && (
        <ol className="ct-slots">
          {results.map((r, i) => (
            <li key={i} className={`ct-slot role-${r.fresh ? 'good' : 'idle'}${r.open ? ' open' : ''}${r.fresh ? ' fresh' : ''}`}>
              <span className="ct-slot-text">{r.text}</span>
              {r.fresh && (
                <span className="ct-slot-glyph" aria-hidden="true">
                  {SYM.check}
                </span>
              )}
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

/**
 * Organism for a search that builds a path by choose, explore, undo: the elements and the path
 * as rows of cells, the tree of choices under them, and the results in slots. The tree takes its
 * layout from RootedTreeView, where a node that is not drawn yet keeps its place, so nothing
 * moves while it grows. The path is marked from the root by thick edges, a branch that was not
 * entered is a dashed node with a cross, and the edge of an undone choice is dashed for one step.
 * On a phone the tree scrolls in its own box, which follows the current node.
 */
export function ChoiceTreeView({ state }: { state: ChoiceTreeState }) {
  const scrollRef = useScrollStop<HTMLDivElement>();
  const { items, marks, path, nodes, root, current, results } = state;
  const layout = layoutRooted({ id: 't', root, nodes });
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const shown = nodes.filter((n) => !n.hidden);
  const currentX = layout.pos.get(current)?.x ?? 0;

  useEffect(() => {
    const box = scrollRef.current;
    if (!box || box.scrollWidth <= box.clientWidth) return;
    const scale = box.scrollWidth / layout.width;
    box.scrollLeft = scrollLeftToShow({
      scrollLeft: box.scrollLeft,
      viewWidth: box.clientWidth,
      contentWidth: box.scrollWidth,
      itemLeft: (currentX - R) * scale,
      itemWidth: 2 * R * scale,
      margin: MARGIN,
    });
  }, [scrollRef, currentX, layout.width]);

  return (
    <div className="ct-wrap">
      <CellGrid label={`Elements ${items.map((it) => it.text).join(', ')}; path ${path.filter((c) => c.text && !c.leaving).map((c) => c.text).join(', ') || 'empty'}`}>
        <IndexRow count={items.length} />
        <CellRow label="items">
          {items.map((it, i) => (
            <Cell key={i} value={it.text} role={it.role} pointer={it.turn && !it.role} />
          ))}
        </CellRow>
        <CellRow label="">
          {marks.map((mark, i) => (
            <Cell key={i} variant="index" value={mark} />
          ))}
        </CellRow>
        <CellRow label="path">
          {path.map((c, d) =>
            c.leaving ? (
              <span key={d} className="ghost role-active">
                <Cell value={c.text} />
              </span>
            ) : (
              <Cell key={d} value={c.text} role={c.role} />
            ),
          )}
        </CellRow>
      </CellGrid>
      <div className="ct-scroll" ref={scrollRef}>
        <svg
          className="ct-tree"
          viewBox={`0 0 ${layout.width} ${layout.height}`}
          style={{ width: layout.width, maxWidth: '100%', minWidth: Math.round(layout.width * MIN_SCALE) }}
          role="img"
          aria-label={state.label}
        >
          {shown.flatMap((n) =>
            n.children
              .map((id) => byId.get(id)!)
              .filter((c) => !c.hidden)
              .map((c) => {
                const a = layout.pos.get(n.id)!;
                const b = layout.pos.get(c.id)!;
                const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
                const ux = ((b.x - a.x) / len) * R;
                const uy = ((b.y - a.y) / len) * R;
                const role = c.edge === 'path' ? 'compare' : c.edge === 'undo' ? 'active' : 'idle';
                return <line key={c.id} className={`ct-edge role-${role} ${c.edge ?? c.kind ?? 'plain'}`} x1={a.x + ux} y1={a.y + uy} x2={b.x - ux} y2={b.y - uy} />;
              }),
          )}
          {shown.map((n) => {
            const p = layout.pos.get(n.id)!;
            const corner = { x: p.x + R + 1, y: p.y - R + 2, anchor: 'start' as const };
            return (
              <g key={n.id} className={n.kind ? 'ct-node out' : 'ct-node'}>
                <NodeGlyph
                  x={p.x}
                  y={p.y}
                  r={R}
                  label={n.label}
                  role={n.role}
                  outlined={n.kind !== undefined}
                  badge={n.kind && n.role !== 'bad' ? SYM.cross : undefined}
                  badgeAt={corner}
                  glyphAt={corner}
                />
              </g>
            );
          })}
        </svg>
      </div>
      <ResultSlots results={results} />
    </div>
  );
}
