import type { Role } from '../core/types';
import { Cell } from '../ui/atoms/Cell';
import { Token } from '../ui/atoms/Token';
import { useScrollStop } from '../ui/hooks/useScrollStop';
import { CellGap, CellGrid, CellRow } from '../ui/molecules/CellRow';
import '../ui/molecules/Strip.css';
import './ByteRows.css';
import './HammingGroups.css';

export interface HammingCellView {
  v: 0 | 1 | null;
  role?: Role;
  /** A parity position (a power of two, or 0 for the overall bit): underlined. */
  parity: boolean;
  /** The column the syndrome names: outlined. */
  pointer?: boolean;
}

export interface HammingRowView {
  key: string;
  label: string;
  /** One entry per position; null = the position is not in this group (a blank cell). */
  cells: Array<HammingCellView | null>;
  /** The group's count of 1s and its verdict, right of the row. */
  note?: { text: string; role?: Role };
}

export interface HammingState {
  name: string;
  stage: string;
  /** The column headings: 1..n, or 0..n for SECDED. */
  positions: number[];
  parityPositions: number[];
  /** The codeword rows: sent, then received and corrected once they exist. */
  rows: HammingRowView[];
  /** One row per parity group (and "overall" for SECDED), aligned with the codeword. */
  groups: HammingRowView[];
  math: Array<{ label: string; value: string }>;
}

function BitRow({ row }: { row: HammingRowView }) {
  return (
    <CellRow label={row.label}>
      {row.cells.map((c, i) =>
        c ? (
          <Cell key={i} value={c.v} role={c.role} parity={c.parity} pointer={c.pointer} />
        ) : (
          <Cell key={i} variant="blank" />
        ),
      )}
      {row.note && (
        <span className="hg-note">
          <Token text={row.note.text} role={row.note.role} />
        </span>
      )}
    </CellRow>
  );
}

/**
 * Organism for the Hamming code: the codeword by position (parity positions underlined, as
 * ByteRows underlines parity bytes), then one row per parity group holding only the positions it
 * covers, so a failing group lights up and the column the syndrome names is outlined in every
 * row. Built from the Cell, CellRow and Token atoms that ByteRows uses, in a box that scrolls
 * sideways with a tab stop (useScrollStop) when a 16-bit word is wider than a phone.
 */
export function HammingGroups({ state }: { state: HammingState }) {
  const scrollRef = useScrollStop<HTMLDivElement>();
  const describe =
    `${state.name}, ${state.stage}: ` +
    state.rows.map((r) => `${r.label} ${r.cells.map((c) => (c && c.v !== null ? c.v : '-')).join('')}`).join('; ') +
    (state.groups.some((g) => g.note) ? `; ${state.groups.filter((g) => g.note).map((g) => `${g.label}: ${g.note!.text}`).join('; ')}` : '');
  return (
    <div className="hg-view">
      <p className="viz-strip">
        <strong>Stage:</strong>
        <Token text={state.stage} role="compare" />
        <span>
          {state.name}: parity bits at {state.parityPositions.join(', ')} (underlined)
        </span>
      </p>
      <div className="hg-scroll" ref={scrollRef}>
        <CellGrid label={describe}>
          <CellRow label="position">
            {state.positions.map((p) => (
              <Cell key={p} variant="index" value={p} />
            ))}
          </CellRow>
          {state.rows.map((row) => (
            <BitRow key={row.key} row={row} />
          ))}
          <CellGap />
          {state.groups.map((row) => (
            <BitRow key={row.key} row={row} />
          ))}
        </CellGrid>
      </div>
      {state.math.map((m) => (
        <p key={m.label} className="viz-math">
          <span className="label">{m.label} =</span>
          {m.value}
        </p>
      ))}
    </div>
  );
}
