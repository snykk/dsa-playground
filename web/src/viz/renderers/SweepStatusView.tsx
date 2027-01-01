import type { Frame, Role } from '../core/types';
import type { StripData } from '../ui/molecules/Strip';
import '../ui/roles.css';
import { StableStrips, stripsSizer } from './patternStrips';
import { PlaneView, stabilizePlane, type PlaneState } from './PlaneView';
import './SweepStatusView.css';

export interface StatusItem {
  id: string;
  role?: Role;
}

export interface SweepStatusState extends PlaneState {
  /** The status of the sweep line, from top to bottom. */
  status: StatusItem[];
  /**
   * The status before this step, from top to bottom: drawn on the left, with a line from each
   * segment to its place after the step, so a swap shows as two lines that cross.
   */
  before?: StatusItem[];
  /** The lists under the picture: the event queue, the intersections found. */
  lists: StripData[];
  /** The most segments the status holds in the run, and its largest lists; set by stabilizeSweepStatus. */
  slots?: number;
  listsSizer?: StripData[];
}

/** Give every frame the plane, the status column and the lists of the whole run, so the picture keeps its size. */
export function stabilizeSweepStatus(frames: Array<Frame<SweepStatusState>>): Array<Frame<SweepStatusState>> {
  const slots = Math.max(1, ...frames.map((f) => Math.max(f.state.status.length, f.state.before?.length ?? 0)));
  const listsSizer = stripsSizer(frames.map((f) => f.state.lists));
  return stabilizePlane(frames).map((f) => ({ ...f, state: { ...f.state, slots, listsSizer } }));
}

const ROW = 30;
const BOX_W = 42;
const BOX_H = 22;
const WIDTH = 148;
const TOP = 22; // room for "before" and "after"

function Box({ item, x, row, old }: { item: StatusItem; x: number; row: number; old?: boolean }) {
  return (
    <g className={`sweep-status-box role-${item.role ?? 'idle'}${old ? ' old' : ''}`} style={{ transform: `translate(${x}px, ${TOP + row * ROW}px)` }}>
      <rect x={0} y={(ROW - BOX_H) / 2} width={BOX_W} height={BOX_H} rx={6} />
      <text x={BOX_W / 2} y={ROW / 2}>
        {item.id}
      </text>
    </g>
  );
}

/**
 * Organism for a sweep over segments: PlaneView with the status of the line beside it as a
 * column, top to bottom as in the plane, and the event queue and the results under both. In
 * a step that changes the status, the order before it stands on the left and each segment is
 * joined to its new place, so a swap is two lines that cross.
 */
export function SweepStatusView({ state }: { state: SweepStatusState }) {
  const { status, before, lists, listsSizer } = state;
  const slots = state.slots ?? Math.max(1, status.length, before?.length ?? 0);
  const height = TOP + slots * ROW;
  const right = WIDTH - BOX_W - 2;
  const names = (items: StatusItem[]) => items.map((s) => s.id).join(', ') || 'empty';
  return (
    <div className="sweep-status">
      <div className="sweep-status-top">
        <div className="sweep-status-plane">
          <PlaneView state={state} />
        </div>
        <div className="sweep-status-column">
          <strong>Status, top to bottom</strong>
          <svg
            viewBox={`0 0 ${WIDTH} ${height}`}
            width={WIDTH}
            height={height}
            role="img"
            aria-label={`Status from top to bottom: ${before ? `before ${names(before)}; after ` : ''}${names(status)}`}
          >
            {before && (
              <>
                <text className="sweep-status-head" x={2 + BOX_W / 2} y={10}>
                  before
                </text>
                <text className="sweep-status-head" x={right + BOX_W / 2} y={10}>
                  after
                </text>
                {before.map((s, k) => {
                  const to = status.findIndex((t) => t.id === s.id);
                  if (to < 0) return null;
                  return (
                    <line
                      key={`l${s.id}`}
                      className={`sweep-status-link role-${status[to].role ?? 'idle'}`}
                      x1={2 + BOX_W}
                      y1={TOP + (k + 0.5) * ROW}
                      x2={right}
                      y2={TOP + (to + 0.5) * ROW}
                    />
                  );
                })}
                {before.map((s, k) => (
                  <Box key={`o${s.id}`} item={s} x={2} row={k} old />
                ))}
              </>
            )}
            {status.map((s, k) => (
              <Box key={s.id} item={s} x={right} row={k} />
            ))}
            {status.length === 0 && (
              <text className="sweep-status-head" x={right + BOX_W / 2} y={TOP + ROW / 2}>
                empty
              </text>
            )}
          </svg>
        </div>
      </div>
      <StableStrips strips={lists} sizer={listsSizer} />
    </div>
  );
}
