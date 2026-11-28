import { formatHamming, HAMMING_CODE, hammingParams, hammingTrace, parseHamming, type HammingInput } from '../algorithms/hammingCode';
import type { VizSpec } from '../core/types';
import { HammingGroups, type HammingState } from '../renderers/HammingGroups';

function randomHamming(): string {
  const r = Math.random() < 0.7 ? 3 : Math.random() < 0.5 ? 4 : 2;
  const extended = Math.random() < 0.5;
  const P = hammingParams(r, extended);
  const data = Array.from({ length: P.k }, () => (Math.random() < 0.5 ? 1 : 0));
  const count = [0, 1, 1, 1, 2, 2][Math.floor(Math.random() * 6)];
  const pool = Array.from({ length: P.length }, (_, i) => P.first + i).sort(() => Math.random() - 0.5);
  const input: HammingInput = { r, extended, data, flips: pool.slice(0, count).sort((a, b) => a - b) };
  return formatHamming(input);
}

export const hammingCode: VizSpec<HammingInput, HammingState> = {
  id: 'hamming-code',
  title: 'Hamming Code',
  inputKind: 'hamming',
  inputLabel: 'Code, data and flips',
  inputHelp:
    'r = parity bits (2, 3 or 4: Hamming(3, 1), (7, 4) or (15, 11)), data = the k data bits, flip = the positions the channel flips (at most 3), ' +
    'and "secded" for the extended code with the overall parity bit at position 0. Example: "r=3 secded data=1011 flip=2,6". r may be left out: the length of data fixes it.',
  examples: [
    { label: 'README trace', value: 'r=3 data=1011 flip=5' },
    { label: 'Two flips fool plain Hamming', value: 'r=3 data=1011 flip=2,6' },
    { label: 'SECDED catches two', value: 'r=3 secded data=1011 flip=2,6' },
    { label: 'SECDED: the overall bit flips', value: 'r=3 secded data=1011 flip=0' },
    { label: 'Hamming(15, 11)', value: 'r=4 data=10110011100 flip=11' },
  ],
  randomInput: randomHamming,
  parse: parseHamming,
  trace: (input) => hammingTrace(input).frames,
  render: (state) => <HammingGroups state={state} />,
  pseudocode: HAMMING_CODE,
  legend: [
    { role: 'compare', label: 'data placed; a 1 counted in a group' },
    { role: 'active', label: 'parity bit just set; a group whose check fails' },
    { role: 'done', label: 'a group with an even count; the data read out' },
    { role: 'bad', label: 'a wrong bit: flipped by the channel, or by a miscorrection' },
    { role: 'good', label: 'the bit the decoder put right' },
  ],
  complexity: { time: 'O(n) to encode and to decode: one pass over the word', space: 'O(n)' },
};
