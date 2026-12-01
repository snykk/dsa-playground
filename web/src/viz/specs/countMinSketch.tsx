import {
  CMS_CONSERVATIVE_CODE,
  CMS_LIMITS,
  CMS_PLAIN_CODE,
  countMinTrace,
  parseCountMin,
  type CmsInput,
  type CmsMode,
} from '../algorithms/countMinSketch';
import type { Example, VizSpec } from '../core/types';
import { CountMinGrid, type CountMinState } from '../renderers/CountMinGrid';
import { SYM } from '../ui/symbols';

const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(Math.random() * xs.length)];
const rint = (lo: number, hi: number) => lo + Math.floor(Math.random() * (hi - lo + 1));

const WORDS = ['cat', 'dog', 'owl', 'fox', 'bee', 'ant', 'emu', 'yak', 'elk', 'hen', 'cow', 'pig', 'rat', 'bat', 'eel', 'ape'];

/** A short stream with a few repeated items, then queries for some of them and for items never added. */
function randomScript(): string {
  const words = [...WORDS].sort(() => Math.random() - 0.5);
  const added = words.slice(0, rint(3, 6));
  const adds = added.map((w) => `add ${w}${Math.random() < 0.7 ? ` ${rint(1, 5)}` : ''}`);
  const asked = [pick(added), pick(added), ...words.slice(6, 6 + rint(1, 2))];
  return `w ${rint(4, 10)}, d ${rint(1, 4)}, seed ${rint(0, 99)}; ${[...adds, ...asked.map((w) => `query ${w}`)].join(', ')}`;
}

/** The plain and the conservative tab read the same script, so switching tabs compares the two updates. */
const EXAMPLES: Example[] = [
  { label: 'Overestimate', value: 'w 8, d 3; add cat 3, add ant 2, add emu, add yak, query ant, query ape, query fox' },
  { label: 'Conservative helps', value: 'w 5, d 3; add dog 4, add owl 3, add fox 2, add bee 2, add ant, query dog, query owl' },
  { label: 'Heavy hitter', value: 'w 6, d 2; add a 20, add b 5, add c 2, add d, add e, query a, query p, query x' },
  { label: 'One row (d 1)', value: 'w 4, d 1; add cat, add dog, add owl, add fox, query cat, query bee' },
  { label: 'Wide table', value: 'w 16, d 4, seed 7; add cat 5, add dog 3, add owl 3, add fox 2, add bee 2, query cat, query bat, query elk' },
];

const INPUT_HELP =
  'Start with the size: "w 8, d 3" (width 1 to 16, depth 1 to 5) and optionally "seed 7" (default 0). Then operations separated by commas: ' +
  '"add cat 3" (the count defaults to 1) and "query cat". Items are words of up to 8 letters or digits, hashed as their UTF-8 bytes. ' +
  `At most ${CMS_LIMITS.maxOps} operations, counts up to ${CMS_LIMITS.maxCount} and a total N up to ${CMS_LIMITS.maxTotal}. The two tabs run the same script.`;

function countMinSpec(mode: CmsMode): VizSpec<CmsInput, CountMinState> {
  const plain = mode === 'plain';
  return {
    id: plain ? 'count-min-sketch' : 'count-min-conservative',
    title: plain ? 'Count-Min Sketch' : 'Count-Min Sketch, conservative update',
    inputKind: 'count-min',
    inputLabel: 'Size and operations',
    inputHelp: INPUT_HELP,
    examples: EXAMPLES,
    randomInput: () => randomScript(),
    parse: parseCountMin,
    trace: (input) => countMinTrace(input, mode).frames,
    render: (state) => <CountMinGrid state={state} />,
    pseudocode: plain ? CMS_PLAIN_CODE : CMS_CONSERVATIVE_CODE,
    legend: [
      { role: 'compare', label: "the item's counter in each row" },
      { role: 'active', label: plain ? 'counter being increased' : 'counter being raised or kept' },
      { role: 'done', label: 'counter above 0' },
      { role: 'good', label: `the minimum, equal to the true count (${SYM.check})` },
      { role: 'bad', label: `the minimum, too high: other items share every counter (${SYM.cross})` },
    ],
    complexity: { time: 'O(depth) per add or query (one hash per row)', space: 'O(width * depth) counters' },
  };
}

export const countMinSketchSpec = countMinSpec('plain');
export const countMinConservativeSpec = countMinSpec('conservative');
