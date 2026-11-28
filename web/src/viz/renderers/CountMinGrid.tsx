import type { Role } from '../core/types';
import { useScrollStop } from '../ui/hooks/useScrollStop';
import { Cell } from '../ui/atoms/Cell';
import { CellGrid, CellRow, IndexRow } from '../ui/molecules/CellRow';
import { Strips, type StripData } from '../ui/molecules/Strip';
import './CountMinGrid.css';

export interface CounterView {
  value: number;
  role?: Role;
}

export interface CountMinState {
  /** What the picture shows, for screen readers. */
  label: string;
  /** depth rows of width counters. */
  rows: CounterView[][];
  strips?: StripData[];
}

/**
 * Organism for a Count-Min Sketch: the depth x width table of counters, one labelled row per
 * hash row under a row of column numbers, in the cells and strips of BloomBitArray. The tracer's
 * roles mark the counters an operation reads or writes and the minimum a query returns. A wide
 * table scrolls sideways and then takes a tab stop (useScrollStop), so a keyboard can scroll it.
 */
export function CountMinGrid({ state }: { state: CountMinState }) {
  const { label, rows, strips } = state;
  const width = rows[0]?.length ?? 0;
  const scrollRef = useScrollStop<HTMLDivElement>();
  return (
    <div className="cms-grid">
      <div className="cms-scroll" ref={scrollRef}>
        <CellGrid label={label}>
          <IndexRow count={width} label="col" />
          {rows.map((row, r) => (
            <CellRow key={r} label={`row ${r}`}>
              {row.map((c, j) => (
                <Cell key={j} value={c.value} role={c.role} title={`row ${r}, column ${j}: ${c.value}`} />
              ))}
            </CellRow>
          ))}
        </CellGrid>
      </div>
      <Strips strips={strips} />
    </div>
  );
}
