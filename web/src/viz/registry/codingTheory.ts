/** Visualization registry: Coding theory. */
import type { AnyVizSpec } from '../core/types';
import type { VizInfo } from '../catalog';

export const entries: VizInfo[] = [
  {
    id: 'hamming-code',
    title: 'Hamming Code',
    group: 'Coding Theory',
    blurb: 'Fill each parity bit from its group, flip a bit, and watch the failing groups add up to the position of the error; SECDED tells one flip from two.',
    topics: ['Algorithms/Coding_Theory/Hamming_Code', 'Algorithms/Coding_Theory'],
  },
  {
    id: 'cyclic-redundancy-check',
    title: 'Cyclic Redundancy Check',
    group: 'Coding Theory',
    blurb: 'Slide the generator under the bits and XOR wherever the leading bit is 1: the remainder is the CRC. Then CRC-32 byte by byte, one table lookup per byte.',
    topics: ['Algorithms/Coding_Theory/Cyclic_Redundancy_Check', 'Algorithms/Coding_Theory'],
  },
  {
    id: 'reed-solomon',
    title: 'Reed-Solomon Decoding',
    group: 'Coding Theory',
    blurb: 'Encode, corrupt, then watch syndromes, Berlekamp-Massey, Chien search and Forney repair the bytes.',
    topics: ['Algorithms/Coding_Theory/Reed_Solomon', 'Algorithms/Coding_Theory'],
  },
  {
    id: 'galois-field',
    title: 'Galois Field GF(2^8)',
    group: 'Coding Theory',
    blurb: 'Bytes as bit rows: add is XOR, multiply shifts and reduces by 0x11B, and the log / exp tables turn it into walks around a ring.',
    topics: ['Algorithms/Coding_Theory/Galois_Field', 'Algorithms/Coding_Theory'],
  },
];

export const loaders: Record<string, () => Promise<AnyVizSpec>> = {
  'hamming-code': () => import('../specs/hammingCode').then((m) => m.hammingCode),
  'cyclic-redundancy-check': () => import('../specs/cyclicRedundancyCheck').then((m) => m.cyclicRedundancyCheck),
  'reed-solomon': () => import('../specs/codingTheory').then((m) => m.reedSolomon),
  'galois-field': () => import('../specs/galoisField').then((m) => m.galoisField),
};
