import { CRC_CODE, crcTrace, formatCrc, parseCrc, type CrcInput } from '../algorithms/cyclicRedundancyCheck';
import type { VizSpec } from '../core/types';
import { CrcDivision, type CrcState } from '../renderers/CrcDivision';

const GENERATORS = ['1011', '1101', '10011', '11001', '100101', '110101', '1000111', '100000111', '11'];
const WORDS = ['123456789', 'a', 'abc', 'CRC', 'hello', 'IEND', 'zlib'];

function randomCrc(): string {
  const pick = <T,>(xs: T[]) => xs[Math.floor(Math.random() * xs.length)];
  let input: CrcInput;
  if (Math.random() < 0.6) {
    const length = 6 + Math.floor(Math.random() * 11);
    const message = Array.from({ length }, (_, i) => (i === 0 ? 1 : Math.random() < 0.5 ? 1 : 0));
    input = { mode: 'division', message, generator: [...pick(GENERATORS)].map(Number) };
  } else if (Math.random() < 0.7) {
    const text = pick(WORDS);
    input = { mode: 'table', data: [...text].map((c) => c.charCodeAt(0)), text };
  } else {
    input = { mode: 'table', data: Array.from({ length: 1 + Math.floor(Math.random() * 5) }, () => Math.floor(Math.random() * 256)), text: null };
  }
  return formatCrc(input);
}

export const cyclicRedundancyCheck: VizSpec<CrcInput, CrcState> = {
  id: 'cyclic-redundancy-check',
  title: 'Cyclic Redundancy Check',
  inputKind: 'crc',
  inputLabel: 'Message and generator, or CRC-32 data',
  inputHelp:
    'Long division: msg = the message bits (up to 24), gen = the generator with its leading 1 (2 to 9 bits; 1011 is x^3 + x + 1). ' +
    'Table-driven CRC-32: "crc32 text=123456789" for ASCII text (up to 16 characters), or "crc32 hex=31 32 33" for any bytes.',
  examples: [
    { label: 'README trace', value: 'msg=11010011101100 gen=1011' },
    { label: 'CRC-8 of one byte', value: 'msg=10110100 gen=100000111' },
    { label: 'Parity: generator x + 1', value: 'msg=1101001 gen=11' },
    { label: 'CRC-32 of 123456789', value: 'crc32 text=123456789' },
    { label: 'CRC-32 of a zero byte', value: 'crc32 hex=00' },
  ],
  randomInput: randomCrc,
  parse: parseCrc,
  trace: (input) => crcTrace(input).frames,
  render: (state) => <CrcDivision state={state} />,
  pseudocode: CRC_CODE,
  legend: [
    { role: 'compare', label: 'the bits under the generator; a table index or entry' },
    { role: 'active', label: 'bits the XOR just changed; the current byte; the new register' },
    { role: 'done', label: 'the remainder, the CRC; bytes already read' },
  ],
  complexity: { time: 'O(n r) for the long division of n bits; O(n) lookups for n bytes with the table', space: 'O(n + r); a 256-entry table for CRC-32' },
};
