import { Fragment } from 'react';
import type { Role } from '../core/types';
import { useScrollStop } from '../ui/hooks/useScrollStop';
import { Cell } from '../ui/atoms/Cell';
import { CellGap, CellGrid, CellRow } from '../ui/molecules/CellRow';
import { Strips, type StripData } from '../ui/molecules/Strip';
import { SYM } from '../ui/symbols';
import './HyperLogLogView.css';

/** One bit of the current item's hash. `first` marks the 1 that ends the run of leading zeros. */
export interface HllBitView {
  v: 0 | 1;
  role?: Role;
  first?: boolean;
}

export interface RegisterView {
  value: number;
  role?: Role;
}

export interface HyperLogLogState {
  /** What the picture shows, for screen readers. */
  label: string;
  p: number;
  /** The current item's hash: the p index bits, then the rest up to its first 1 and a little past it. */
  bits?: { cells: HllBitView[]; hidden: number };
  registers: RegisterView[];
  strips?: StripData[];
}

const PER_ROW = 8;

/**
 * Organism for a HyperLogLog: the current item's 64-bit hash split into its index bits and the
 * rest, with the run of leading zeros marked and the 1 that ends it outlined, above the registers
 * in rows of eight, each under its index (the look of BloomBitArray and CountMinGrid). The hash
 * row keeps its width from frame to frame; a long run widens it, and then the box scrolls
 * sideways and takes a tab stop (useScrollStop).
 */
export function HyperLogLogView({ state }: { state: HyperLogLogState }) {
  const { label, p, bits, registers, strips } = state;
  const scrollRef = useScrollStop<HTMLDivElement>();
  const starts = Array.from({ length: Math.ceil(registers.length / PER_ROW) }, (_, r) => r * PER_ROW);
  return (
    <div className="hll-view">
      <div className="hll-scroll" ref={scrollRef}>
        <CellGrid label={label}>
          <div className="hll-hash">
            <CellRow label="hash">
              {bits ? (
                <>
                  {bits.cells.map((b, k) => (
                    <Fragment key={k}>
                      {k === p && <span className="hll-cut" aria-hidden="true" />}
                      <Cell value={b.v} role={b.role} pointer={b.first} title={k < p ? `index bit ${k + 1} of ${p}` : `bit ${k + 1} of 64`} />
                    </Fragment>
                  ))}
                  {bits.hidden > 0 && <Cell value={SYM.ellipsis} title={`${bits.hidden} more bits`} />}
                </>
              ) : (
                Array.from({ length: 13 }, (_, k) => (
                  <Fragment key={k}>
                    {k === p && <span className="hll-cut" aria-hidden="true" />}
                    <Cell variant="blank" />
                  </Fragment>
                ))
              )}
            </CellRow>
          </div>
          <CellGap />
          {starts.map((start) => {
            const chunk = registers.slice(start, start + PER_ROW);
            return (
              <Fragment key={start}>
                {start > 0 && <CellGap />}
                <CellRow label="">
                  {chunk.map((_, j) => (
                    <Cell key={j} variant="index" value={start + j} />
                  ))}
                </CellRow>
                <CellRow label={`${start}-${start + chunk.length - 1}`}>
                  {chunk.map((r, j) => (
                    <Cell key={j} value={r.value} role={r.role} title={`register ${start + j} = ${r.value}`} />
                  ))}
                </CellRow>
              </Fragment>
            );
          })}
        </CellGrid>
      </div>
      <Strips strips={strips} />
    </div>
  );
}
