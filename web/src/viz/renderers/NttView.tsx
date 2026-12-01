import type { FftState } from '../algorithms/fft';
import { FftView } from './FftView';
import './NttView.css';

export type { FftState as NttState };

/**
 * The Number Theoretic Transform drawn by FftView, which is left unchanged: the same rows of
 * stages, butterflies and circle of roots, in the same sideways-scrolling box with its tab stop.
 * A thin wrapper adds two things for residues modulo 998244353: the cells' numbers are set
 * smaller, so nine digits fit a cell; and the circle's "clockwise" title is hidden, since the
 * powers of w modulo p have an order but no direction (the circle's own captions name w and t).
 */
export function NttView({ state }: { state: FftState }) {
  return (
    <div className="ntt-view">
      <FftView state={state} />
    </div>
  );
}
