import { parseWavelet, WAVELET_CODE, waveletTrace, type WaveletInput } from '../algorithms/waveletTree';
import type { VizSpec } from '../core/types';
import { WaveletLevelsView, type WaveletState } from '../renderers/WaveletLevelsView';

const rint = (lo: number, hi: number) => lo + Math.floor(Math.random() * (hi - lo + 1));

function randomWavelet(): string {
  const n = rint(5, 10);
  const pool = Array.from({ length: rint(2, 8) }, () => rint(-9, 40));
  const arr = Array.from({ length: n }, () => pool[rint(0, pool.length - 1)]);
  const range = () => {
    const l = rint(0, n - 2);
    return [l, rint(l + 1, n - 1)];
  };
  const ops: string[] = [];
  for (let i = rint(2, 4); i > 0; i--) {
    const [l, r] = range();
    const pick = rint(0, 4);
    if (pick <= 1) ops.push(`kth ${l} ${r} ${rint(1, r - l + 1)}`);
    else if (pick === 2) {
      const lo = arr[rint(0, n - 1)];
      ops.push(`count ${l} ${r} ${lo} ${lo + rint(0, 20)}`);
    } else if (pick === 3) ops.push(`rank ${arr[rint(0, n - 1)]} ${rint(1, n)}`);
    else ops.push(`equal ${l} ${r} ${arr[rint(0, n - 1)]}`);
  }
  return `[${arr.join(', ')}]; ${ops.join(', ')}`;
}

export const waveletTreeSpec: VizSpec<WaveletInput, WaveletState> = {
  id: 'wavelet-tree',
  title: 'Wavelet Tree',
  inputKind: 'wavelet-tree',
  inputLabel: 'Array and queries',
  inputHelp:
    'Start with the array (up to 12 integers from -99 to 99), then a semicolon and queries separated by commas: ' +
    '"kth 2 6 3" (the 3rd smallest of a[2..6]), "count 1 6 2 5" (how many of a[1..6] lie in 2..5), "rank 1 4" (how often 1 occurs in a[0..3]), ' +
    '"equal 0 7 1" (how often 1 occurs in a[0..7]) and "access 5". Up to 6 queries. As in Python, a bad index, left > right or an end outside 0..n raises IndexError, ' +
    'and k outside 1..right-left+1 raises ValueError; count with lo > hi is 0.',
  examples: [
    { label: 'The k-th smallest and a count (README)', value: '[3, 1, 4, 1, 5, 9, 2, 6]; kth 2 6 3, count 1 6 2 5' },
    { label: 'Rank, count and access', value: '[3, 1, 4, 1, 5, 9, 2, 6]; rank 1 4, equal 0 7 1, access 5' },
    { label: 'Duplicates, 8 distinct values', value: '[40, 10, 70, 30, 10, 80, 50, 20, 60, 70, 30, 40]; kth 2 9 4, count 3 8 25 55' },
    { label: 'Empty value ranges', value: '[10, 20, 30, 20, 10]; count 0 4 11 19, count 0 4 25 15, count 0 4 10 30' },
    { label: 'Errors (IndexError, ValueError)', value: '[5, 2, 8, 2]; kth 1 3 4, kth 3 2 1, rank 2 5, kth 1 3 3' },
    { label: 'All equal: no level', value: '[7, 7, 7, 7]; kth 0 3 2, rank 7 3' },
  ],
  randomInput: randomWavelet,
  parse: parseWavelet,
  trace: (input) => waveletTrace(input).frames,
  render: (state) => <WaveletLevelsView state={state} />,
  pseudocode: WAVELET_CODE,
  legend: [
    { role: 'active', label: 'the level being built or walked, its node and the counts at its ends, and the values that follow the walk' },
    { role: 'compare', label: "the counts at the range's ends; in a k-th query, the values of the range with bit 0" },
    { role: 'done', label: 'values counted below the bound, or the answer' },
    { role: 'idle', label: 'zeros: the 0 bits before each boundary; brackets: the nodes and their values' },
  ],
  complexity: { time: 'O(n log sigma) build after a sort; O(log sigma) per query, 4 counts per level', space: 'ceil(log2 sigma) levels of n bits and n + 1 counts' },
};
