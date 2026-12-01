import type { Role } from '../core/types';
import { Cell } from '../ui/atoms/Cell';
import { Token } from '../ui/atoms/Token';
import { useScrollStop } from '../ui/hooks/useScrollStop';
import { CellGap, CellGrid, CellRow } from '../ui/molecules/CellRow';
import '../ui/molecules/Strip.css';
import './ByteRows.css';
import './CrcDivision.css';

export interface CrcCellView {
  v: string | number | null;
  role?: Role;
  /** The appended zeros and the remainder: underlined, as ByteRows underlines parity bytes. */
  underline?: boolean;
  /** The column the generator's leading bit sits under: outlined. */
  pointer?: boolean;
}

export interface CrcRowView {
  key: string;
  label: string;
  /** "index" = small column numbers (powers of x, byte numbers). */
  kind?: 'index';
  /** Hexadecimal bytes in wide cells. */
  wide?: boolean;
  /** Slide the row right by this many cells, animated: the generator moving under the bits. */
  shift?: number;
  /** A small gap above the row, between two groups of rows. */
  gapBefore?: boolean;
  /** One entry per column; null = no cell there (a blank). */
  cells: Array<CrcCellView | null>;
  /** A short label right of the row. */
  note?: { text: string; role?: Role };
}

export interface CrcState {
  mode: 'division' | 'table';
  /** The generator or the CRC, for the strip above the picture. */
  heading: string;
  stage: string;
  rows: CrcRowView[];
  wide: boolean;
  math: Array<{ label: string; value: string }>;
}

function Row({ row }: { row: CrcRowView }) {
  return (
    <CellRow label={row.label} shift={row.shift} wide={row.wide}>
      {row.cells.map((c, i) =>
        c === null ? (
          <Cell key={i} variant="blank" wide={row.wide} />
        ) : row.kind === 'index' ? (
          <Cell key={i} variant="index" value={c.v} wide={row.wide} />
        ) : (
          <Cell key={i} value={c.v} role={c.role} parity={c.underline} pointer={c.pointer} wide={row.wide} />
        ),
      )}
      {row.note && (
        <span className="crc-note">
          <Token text={row.note.text} role={row.note.role} />
        </span>
      )}
    </CellRow>
  );
}

/**
 * Organism for the cyclic redundancy check, in HammingGroups' style and from the same atoms (Cell,
 * CellRow, Token). Division: the powers of x, the message with its appended zeros underlined, the
 * running bits, the generator sliding under the current position (CellRow's animated shift) and
 * the quotient filling in; the remainder ends underlined. Table: the data bytes, then the CRC-32
 * register as four bytes with the index, the table entry and the new register under it. The rows
 * sit in a box that scrolls sideways with a tab stop (useScrollStop) when they are wider than a
 * phone.
 */
export function CrcDivision({ state }: { state: CrcState }) {
  const scrollRef = useScrollStop<HTMLDivElement>();
  const describe =
    `${state.heading}, ${state.stage}: ` +
    state.rows
      .filter((r) => r.kind !== 'index')
      .map((r) => `${r.label} ${r.cells.map((c) => (c && c.v !== null ? c.v : '-')).join(state.wide ? ' ' : '')}`)
      .join('; ');
  return (
    <div className="crc-view">
      <p className="viz-strip">
        <strong>Stage:</strong>
        <Token text={state.stage} role="compare" />
        <span>{state.heading}</span>
      </p>
      <div className="crc-scroll" ref={scrollRef}>
        <CellGrid label={describe}>
          {state.rows.map((row) => (
            <div key={row.key} className="crc-row">
              {row.gapBefore && <CellGap />}
              <Row row={row} />
            </div>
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
