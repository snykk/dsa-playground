import { Strips } from '../ui/molecules/Strip';
import { ArrayBars, type ArrayState } from './ArrayBars';
import { ResultSlots, type CtResult } from './ChoiceTreeView';
import './NextPermutationView.css';

export interface NextPermutationState {
  bars: ArrayState;
  /** The list the run started with. */
  before: string;
  /** Every order of a full cycle, those not reached yet as open slots; null for a single call. */
  orders: CtResult[] | null;
}

/**
 * Organism for the next permutation: the array as bars (ArrayBars), where the tail that never
 * goes up reads as a staircase, over the order the call started from or, for a full cycle, the
 * slots of every order.
 */
export function NextPermutationView({ state }: { state: NextPermutationState }) {
  return (
    <div className="np-wrap">
      <ArrayBars state={state.bars} />
      {state.orders ? <ResultSlots results={state.orders} title="Orders visited" /> : <Strips strips={[{ label: 'Called with', items: [{ text: state.before }] }]} />}
    </div>
  );
}
