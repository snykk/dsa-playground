import { HLL_CODE, HLL_LIMITS, hyperLogLogTrace, parseHyperLogLog, type HllInput } from '../algorithms/hyperLogLog';
import type { Example, VizSpec } from '../core/types';
import { HyperLogLogView, type HyperLogLogState } from '../renderers/HyperLogLogView';

const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(Math.random() * xs.length)];
const rint = (lo: number, hi: number) => lo + Math.floor(Math.random() * (hi - lo + 1));

const WORDS = ['cat', 'dog', 'owl', 'fox', 'bee', 'ant', 'emu', 'yak', 'elk', 'hen', 'cow', 'pig', 'rat', 'bat', 'eel', 'ape'];

/** A few words, some of them twice, then a range of names that fills the registers. */
function randomScript(): string {
  const words = Array.from({ length: rint(3, 8) }, () => pick(WORDS));
  const prefix = pick(['x', 'u', 'k', 'id']);
  const from = rint(0, 50);
  const range = `${prefix}${from}..${prefix}${from + rint(5, 40)}`;
  return `p ${rint(HLL_LIMITS.minP, HLL_LIMITS.maxP)}, seed ${rint(0, 99)}; ${[...words, range].join(', ')}`;
}

const EXAMPLES: Example[] = [
  { label: 'Trace', value: 'p 4; cat, dog, owl, ant, emu, pig, rat, cat, eel, dog' },
  { label: 'Duplicates', value: 'p 4; ant, bee, ant, ant, bee, owl, bee, ant' },
  { label: 'Linear counting, then raw', value: 'p 4; x1..x60' },
  { label: 'More registers (p 6)', value: 'p 6; u1..u100' },
  { label: 'No register at 0', value: 'p 4, seed 326; w0..w41' },
];

const INPUT_HELP =
  'Start with the precision: "p 4" (4 to 6 here: 16 to 64 registers) and optionally "seed 7" (default 0). Then the items, separated by commas: ' +
  'words of up to 8 letters or digits, hashed as their UTF-8 bytes, or a range of names such as "x1..x40". ' +
  `At most ${HLL_LIMITS.maxItems} items. Repeat an item to see that a duplicate changes nothing.`;

export const hyperLogLogSpec: VizSpec<HllInput, HyperLogLogState> = {
  id: 'hyperloglog',
  title: 'HyperLogLog',
  inputKind: 'hyperloglog',
  inputLabel: 'Precision and items',
  inputHelp: INPUT_HELP,
  examples: EXAMPLES,
  randomInput: () => randomScript(),
  parse: parseHyperLogLog,
  trace: (input) => hyperLogLogTrace(input).frames,
  render: (state) => <HyperLogLogView state={state} />,
  pseudocode: HLL_CODE,
  legend: [
    { role: 'compare', label: 'the index bits, and the register they pick' },
    { role: 'active', label: 'leading zeros of the rest, and a register being raised' },
    { role: 'done', label: 'a register above 0' },
  ],
  complexity: { time: 'O(1) per add (one hash); O(m) per estimate', space: 'O(m) registers' },
};
