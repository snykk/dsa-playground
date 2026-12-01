/**
 * Hamming code tracer, drawn with HammingGroups: the codeword as a row of bits by position, and
 * under it one row per parity group, so encoding fills each parity bit from its group, a flipped
 * bit lights the groups whose check fails, and their parity positions add up to the syndrome.
 *
 * Mirrors Algorithms/Coding_Theory/Hamming_Code/Python/hamming_code.py:
 *   positions 1..n (n = 2^r - 1); parity bits at 1, 2, 4, ..., 2^(r-1); the data bits fill the
 *   other positions in increasing order; SECDED (extended) puts the overall parity bit at 0;
 *   _scan(bits, first): one pass, the XOR of the positions holding a 1 and the parity of the ones;
 *   encode: word = [0] * length, data at data_positions, syndrome, ones = _scan(word), parity bit
 *     2^j = bit j of syndrome, and for SECDED word[0] = (ones + popcount(syndrome)) & 1;
 *   decode: syndrome, parity = _scan(word); overall = parity if extended else 0;
 *     extended and syndrome != 0 and overall == 0 -> DOUBLE_ERROR (no data);
 *     syndrome == 0 and overall == 0 -> NO_ERROR; else CORRECTED: flip the bit at position syndrome.
 * Golden fixtures (__fixtures__/greedyAndField.json, section "hamming") pin the codeword and the
 * decode result of every case.
 *
 * Input: "r=3 data=1011 flip=5", "r=3 secded data=1011 flip=2,6"; r from 2 to 4 here (the code
 * itself supports r up to 12), at most three flips.
 */
import { InputError, type Frame, type Role } from '../core/types';
import type { HammingCellView, HammingRowView, HammingState } from '../renderers/HammingGroups';

export const HAMMING_LIMITS = { minR: 2, maxR: 4, maxFlips: 3 };

export type HammingStatus = 'no error' | 'corrected' | 'double error';

export interface HammingInput {
  r: number;
  extended: boolean;
  data: number[];
  /** Positions the channel flips: 1..n for plain Hamming, 0..n for SECDED; distinct. */
  flips: number[];
}

export interface HammingResult {
  status: HammingStatus;
  /** The position flipped back, or -1 when none (no error, or a detected double error). */
  position: number;
  /** The k data bits after the correction; null for a detected double error. */
  data: number[] | null;
  syndrome: number;
  overall: number;
}

export interface HammingRun {
  frames: Array<Frame<HammingState>>;
  codeword: number[];
  received: number[];
  result: HammingResult;
}

/* ---------- the code, as in hamming_code.py ---------- */

export interface HammingParams {
  r: number;
  n: number;
  k: number;
  extended: boolean;
  length: number;
  /** The position of word[0]: 1 for plain Hamming, 0 for SECDED. */
  first: number;
  parityPositions: number[];
  dataPositions: number[];
  name: string;
}

export function hammingParams(r: number, extended: boolean): HammingParams {
  const n = (1 << r) - 1;
  const k = n - r;
  const dataPositions: number[] = [];
  for (let p = 1; p <= n; p++) if ((p & (p - 1)) !== 0) dataPositions.push(p);
  return {
    r,
    n,
    k,
    extended,
    length: extended ? n + 1 : n,
    first: extended ? 0 : 1,
    parityPositions: Array.from({ length: r }, (_, j) => 1 << j),
    dataPositions,
    name: extended ? `extended Hamming(${n + 1}, ${k})` : `Hamming(${n}, ${k})`,
  };
}

/** _scan: the XOR of the positions holding a 1 and the parity of the number of 1s. */
export function scan(bits: number[], first: number): { syndrome: number; parity: number; ones: number[] } {
  const ones: number[] = [];
  bits.forEach((b, i) => {
    if (b) ones.push(first + i);
  });
  return { syndrome: ones.reduce((a, p) => a ^ p, 0), parity: ones.length & 1, ones };
}

const popcount = (v: number) => {
  let c = 0;
  for (let x = v; x; x &= x - 1) c++;
  return c;
};

export function encode(params: HammingParams, data: number[]): number[] {
  const word = new Array<number>(params.length).fill(0);
  data.forEach((b, i) => (word[params.dataPositions[i] - params.first] = b));
  const { syndrome, parity } = scan(word, params.first);
  for (let j = 0; j < params.r; j++) word[(1 << j) - params.first] = (syndrome >> j) & 1;
  if (params.extended) word[0] = (parity + popcount(syndrome)) & 1;
  return word;
}

export function decode(params: HammingParams, word: number[]): HammingResult {
  const { syndrome, parity } = scan(word, params.first);
  const overall = params.extended ? parity : 0;
  if (params.extended && syndrome !== 0 && overall === 0) return { status: 'double error', position: -1, data: null, syndrome, overall };
  const corrected = [...word];
  let status: HammingStatus = 'no error';
  let position = -1;
  if (syndrome !== 0 || overall !== 0) {
    status = 'corrected';
    position = syndrome;
    corrected[position - params.first] ^= 1;
  }
  return { status, position, data: params.dataPositions.map((p) => corrected[p - params.first]), syndrome, overall };
}

/* ---------- input ---------- */

const bitText = (bits: number[]) => bits.join('');
const COUNT_WORDS = ['zero', 'one', 'two', 'three'];
/** How the picture marks a flipped bit. */
const SYM_CROSS_NOTE = 'red, with a cross';

/** "r=3 data=1011 flip=5", "r=3 secded data=1011 flip=2,6"; r may be left out when data fixes it. */
export function parseHamming(text: string): HammingInput {
  const fields = new Map<string, string>();
  let extended = false;
  const normal = text.trim().replace(/\s*([=:,])\s*/g, '$1');
  for (const token of normal.split(/[\s;]+/).filter(Boolean)) {
    const m = token.match(/^([a-z]+)[=:](.*)$/i);
    if (!m) {
      if (/^(secded|extended|ext)$/i.test(token)) {
        extended = true;
        continue;
      }
      if (/^(plain|hamming)$/i.test(token)) continue;
      throw new InputError(`Cannot read "${token}". Write it like "r=3 data=1011 flip=5", and add "secded" for the extended code.`);
    }
    const key = m[1].toLowerCase();
    const name = key === 'flips' || key === 'flip' || key === 'err' ? 'flip' : key === 'bits' || key === 'd' ? 'data' : key;
    if (!['r', 'data', 'flip'].includes(name)) throw new InputError(`Unknown field "${m[1]}": use r=, data= and flip=.`);
    if (fields.has(name)) throw new InputError(`${name}= is given twice.`);
    fields.set(name, m[2].trim());
  }
  const dataText = (fields.get('data') ?? '').replace(/[\s,]/g, '');
  if (!dataText) throw new InputError('Give the data bits, for example data=1011 (with r=3).');
  const data = [...dataText].map((c, i) => {
    if (c !== '0' && c !== '1') throw new InputError(`data[${i}] = ${c} is not a bit: every bit must be 0 or 1.`);
    return Number(c);
  });
  const ks = new Map([1, 4, 11].map((k, i) => [k, i + 2]));
  let r: number;
  if (fields.has('r')) {
    if (!/^\d+$/.test(fields.get('r')!)) throw new InputError(`r must be a whole number (got "${fields.get('r')}").`);
    r = Number(fields.get('r'));
    if (r < HAMMING_LIMITS.minR || r > HAMMING_LIMITS.maxR)
      throw new InputError(`The picture shows r from ${HAMMING_LIMITS.minR} to ${HAMMING_LIMITS.maxR} (codewords of up to 15 bits, 16 with SECDED); the code itself supports r up to 12.`);
  } else {
    const inferred = ks.get(data.length);
    if (inferred === undefined) throw new InputError(`${data.length} data bits fit no code shown here: r=2 takes 1 bit, r=3 takes 4, r=4 takes 11.`);
    r = inferred;
  }
  const params = hammingParams(r, extended);
  if (data.length !== params.k) throw new InputError(`data has ${data.length} bits, but ${params.name} takes ${params.k}.`);
  const flipText = fields.get('flip') ?? '';
  const flips = flipText
    .split(/[\s,]+/)
    .filter(Boolean)
    .map((s) => {
      if (!/^\d+$/.test(s)) throw new InputError(`Flip "${s}" is not a position.`);
      const p = Number(s);
      if (p < params.first || p > params.n)
        throw new InputError(`Position ${p} is not in ${params.name}: flip positions ${params.first} to ${params.n}${extended ? ' (0 is the overall parity bit)' : ''}.`);
      return p;
    });
  if (new Set(flips).size !== flips.length) throw new InputError('Name each flipped position once: flipping a bit twice puts it back.');
  if (flips.length > HAMMING_LIMITS.maxFlips) throw new InputError(`At most ${HAMMING_LIMITS.maxFlips} flips, please (got ${flips.length}).`);
  return { r, extended, data, flips: [...flips].sort((a, b) => a - b) };
}

export function formatHamming(input: HammingInput): string {
  const flips = input.flips.length ? ` flip=${input.flips.join(',')}` : '';
  return `r=${input.r}${input.extended ? ' secded' : ''} data=${bitText(input.data)}${flips}`;
}

/* ---------- pseudocode ---------- */

export const HAMMING_CODE = [
  'encode(data):',
  '  word = [0] * length; put data[i] at data_positions[i]',
  '  syndrome, ones = _scan(word)     # XOR of the positions holding a 1',
  '  for j in 0..r-1: word[2^j] = bit j of syndrome',
  '  if extended: word[0] = (ones + popcount(syndrome)) & 1',
  'decode(word):',
  '  syndrome, parity = _scan(word); overall = parity if extended else 0',
  '  if extended and syndrome != 0 and overall == 0: return DOUBLE_ERROR',
  '  if syndrome == 0 and overall == 0: status = NO_ERROR',
  '  else: status = CORRECTED; flip the bit at position syndrome',
  '  return status, the bits at data_positions',
];

const L = { encode: 0, place: 1, scan: 2, parity: 3, overall: 4, decode: 5, check: 6, double: 7, clean: 8, correct: 9, data: 10 };

/* ---------- tracer ---------- */

/** "3 XOR 6 XOR 7 = 2", or "no position holds a 1, so it is 0". */
export function xorText(ones: number[]): string {
  if (ones.length === 0) return 'no position holds a 1, so it is 0';
  if (ones.length === 1) return `only position ${ones[0]} holds a 1, so it is ${ones[0]}`;
  return `${ones.join(' XOR ')} = ${ones.reduce((a, p) => a ^ p, 0)}`;
}

const binary = (v: number, r: number) => v.toString(2).padStart(r, '0');
const listText = (xs: number[]) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);
const plural = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;

export function hammingTrace(input: HammingInput): HammingRun {
  const P = hammingParams(input.r, input.extended);
  const frames: Array<Frame<HammingState>> = [];
  const positions = Array.from({ length: P.length }, (_, i) => P.first + i);
  const isParity = (p: number) => p === 0 || (p & (p - 1)) === 0;
  const covered = (j: number, p: number) => (j < 0 ? true : p !== 0 && ((p >> j) & 1) === 1);
  /** Group j covers the positions with bit j set; j = -1 is the overall row of SECDED. */
  const groupKeys = [...Array.from({ length: P.r }, (_, j) => j), ...(P.extended ? [-1] : [])];
  const groupLabel = (j: number) => (j < 0 ? 'overall' : `group ${1 << j}`);
  const groupPositions = (j: number) => positions.filter((p) => covered(j, p));

  let stage = 'encode';
  let sent: Array<number | null> = new Array(P.length).fill(null);
  let sentRoles: Record<number, Role> = {};
  let received: number[] | null = null;
  let receivedRoles: Record<number, Role> = {};
  let corrected: number[] | null = null;
  let correctedRoles: Record<number, Role> = {};
  /** The word the group rows read: the codeword being built, then the received word. */
  let groupSource: Array<number | null> = sent;
  const groupState = new Map<number, { roles?: Record<number, Role>; note?: { text: string; role?: Role }; lit?: Role }>();
  let pointer = -1;
  let math: Array<{ label: string; value: string }> = [];

  const cellsOf = (values: Array<number | null>, roles: Record<number, Role>): HammingCellView[] =>
    positions.map((p, i) => ({ v: values[i] as 0 | 1 | null, role: roles[p], parity: isParity(p), pointer: p === pointer }));
  const snap = (line: number | undefined, caption: string, vars: Array<[string, string | number]> = []) => {
    const rows: HammingRowView[] = [{ key: 'sent', label: 'sent', cells: cellsOf(sent, sentRoles) }];
    if (received) rows.push({ key: 'received', label: 'received', cells: cellsOf(received, receivedRoles) });
    if (corrected) rows.push({ key: 'corrected', label: 'corrected', cells: cellsOf(corrected, correctedRoles) });
    const groups: HammingRowView[] = groupKeys.map((j) => {
      const g = groupState.get(j) ?? {};
      return {
        key: `g${j}`,
        label: groupLabel(j),
        cells: positions.map((p, i) =>
          covered(j, p) ? { v: groupSource[i] as 0 | 1 | null, role: g.roles?.[p] ?? g.lit, parity: isParity(p), pointer: p === pointer } : null,
        ),
        note: g.note,
      };
    });
    frames.push({
      line,
      caption,
      vars,
      state: { name: P.name, stage, positions, parityPositions: [...(P.extended ? [0] : []), ...P.parityPositions], rows, groups, math: math.map((m) => ({ ...m })) },
    });
  };
  const onesRoles = (values: Array<number | null>, ps: number[], role: Role) => {
    const out: Record<number, Role> = {};
    for (const p of ps) if (values[p - P.first]) out[p] = role;
    return out;
  };

  /* ----- encode ----- */
  snap(
    undefined,
    `${P.name}: ${P.r} parity bits at the powers of two ${listText(P.parityPositions)}, ` +
      (P.extended ? 'the overall parity bit at 0, ' : '') +
      `and ${plural(P.k, 'data bit')} at ${P.k === 1 ? `position ${P.dataPositions[0]}` : P.k <= 8 ? `positions ${listText(P.dataPositions)}` : 'the other positions'}. Group 2^j covers every position whose index has bit j set; each row below is one group.`,
  );

  const word = new Array<number>(P.length).fill(0);
  input.data.forEach((b, i) => (word[P.dataPositions[i] - P.first] = b));
  sent = [...word];
  sentRoles = Object.fromEntries(P.dataPositions.map((p) => [p, 'compare' as Role]));
  groupSource = sent;
  snap(L.place, `Put the data ${bitText(input.data)} at ${P.k === 1 ? 'position' : 'positions'} ${listText(P.dataPositions)}${P.k === 1 ? '' : ', in order'}; every parity bit starts at 0.`, [['data', bitText(input.data)]]);

  const first = scan(word, P.first);
  math = [
    { label: 'positions holding a 1', value: first.ones.length ? first.ones.join(', ') : 'none' },
    { label: 'syndrome', value: `${first.ones.length > 1 ? `${first.ones.join(' XOR ')} = ` : ''}${first.syndrome} = ${binary(first.syndrome, P.r)} in binary` },
  ];
  sentRoles = onesRoles(sent, positions, 'compare');
  snap(
    L.scan,
    `_scan reads the word once and XORs the positions that hold a 1: ${xorText(first.ones)} (binary ${binary(first.syndrome, P.r)}). ` +
      `Bit j of that number is the parity of the 1s in group 2^j, because a position adds to bit j exactly when its index has bit j set.`,
    [
      ['syndrome', first.syndrome],
      ['ones', first.ones.length],
    ],
  );

  for (let j = 0; j < P.r; j++) {
    const g = 1 << j;
    const bit = (first.syndrome >> j) & 1;
    const members = groupPositions(j).filter((p) => p !== g);
    const ones = members.filter((p) => word[p - P.first]);
    word[g - P.first] = bit;
    sent = [...word];
    sentRoles = { [g]: 'active' };
    for (const [key, value] of groupState) groupState.set(key, { note: value.note });
    groupState.set(j, { roles: { ...onesRoles(sent, members, 'compare'), [g]: 'active' }, note: { text: `${plural(ones.length + bit, 'one')}: even`, role: 'done' } });
    groupSource = sent;
    snap(
      L.parity,
      `Parity bit ${g} = bit ${j} of ${first.syndrome} = ${bit}. Group ${g} covers ${listText(groupPositions(j))}; its data bits hold ${plural(ones.length, 'one')}` +
        `${ones.length ? ` (at ${listText(ones)})` : ''}, ${ones.length % 2 ? 'an odd number, so the parity bit is 1 and the group' : 'already even, so the parity bit is 0 and the group'} ends with an even number of 1s.`,
      [
        ['j', j],
        [`word[${g}]`, bit],
      ],
    );
  }

  if (P.extended) {
    const parityOnes = popcount(first.syndrome);
    word[0] = (first.parity + parityOnes) & 1;
    sent = [...word];
    sentRoles = { 0: 'active' };
    for (const [key, value] of groupState) groupState.set(key, { note: value.note });
    const total = word.reduce((a, b) => a + b, 0);
    groupState.set(-1, { roles: { ...onesRoles(sent, positions, 'compare'), 0: 'active' }, note: { text: `${plural(total, 'one')}: even`, role: 'done' } });
    groupSource = sent;
    snap(
      L.overall,
      `SECDED: word[0] = (ones + popcount(syndrome)) & 1 = (${first.ones.length} + ${parityOnes}) & 1 = ${word[0]}. The data holds ${plural(first.ones.length, 'one')} and the parity bits ${parityOnes}, so the overall bit makes all ${P.length} bits hold an even number (${total}).`,
      [['word[0]', word[0]]],
    );
  }

  const codeword = [...word];
  sentRoles = {};
  math = [];
  snap(P.extended ? L.overall : L.parity, `Sent: ${bitText(codeword)} (positions ${P.first} to ${P.n}). Every group holds an even number of 1s, so the XOR of the positions holding a 1 is 0.`, [['codeword', bitText(codeword)]]);

  /* ----- the channel ----- */
  stage = 'channel';
  received = [...codeword];
  for (const p of input.flips) received[p - P.first] ^= 1;
  receivedRoles = Object.fromEntries(input.flips.map((p) => [p, 'bad' as Role]));
  sentRoles = {};
  groupState.clear();
  groupSource = received;
  snap(
    undefined,
    input.flips.length === 0
      ? `The channel leaves the word alone: received ${bitText(received)}.`
      : `The channel flips ${input.flips.length === 1 ? 'position' : 'positions'} ${listText(input.flips)} (${SYM_CROSS_NOTE}): received ${bitText(received)}.`,
    [['received', bitText(received)]],
  );

  /* ----- decode ----- */
  stage = 'decode';
  const s = scan(received, P.first);
  const overall = P.extended ? s.parity : 0;
  math = [
    { label: 'positions holding a 1', value: s.ones.length ? s.ones.join(', ') : 'none' },
    { label: 'syndrome', value: `${s.ones.length > 1 ? `${s.ones.join(' XOR ')} = ` : ''}${s.syndrome} = ${binary(s.syndrome, P.r)} in binary` },
  ];
  snap(L.check, `decode reads the received word once: ${xorText(s.ones)}. The same number, group by group, follows.`, [['syndrome', s.syndrome]]);

  const failing: number[] = [];
  for (let j = 0; j < P.r; j++) {
    const g = 1 << j;
    const members = groupPositions(j);
    const ones = members.filter((p) => received![p - P.first]);
    const fails = ones.length % 2 === 1;
    if (fails) failing.push(g);
    for (const [key, value] of groupState) groupState.set(key, { note: value.note });
    groupState.set(j, {
      roles: onesRoles(received, members, fails ? 'active' : 'compare'),
      note: { text: `${plural(ones.length, 'one')}: ${fails ? 'odd, fails' : 'even'}`, role: fails ? 'active' : 'done' },
    });
    snap(
      L.check,
      `Group ${g} (${listText(members)}) holds ${plural(ones.length, 'one')}: ${fails ? `odd, so its check fails and bit ${j} of the syndrome is 1` : `even, so its check passes and bit ${j} of the syndrome is 0`}.`,
      [
        ['j', j],
        ['check', fails ? 'fails' : 'passes'],
      ],
    );
  }
  for (const j of groupKeys) if (j >= 0) groupState.set(j, { ...groupState.get(j), roles: undefined, lit: failing.includes(1 << j) ? 'active' : undefined });
  pointer = s.syndrome !== 0 || overall !== 0 ? s.syndrome : -1;
  math = [
    ...math,
    { label: 'failing groups', value: failing.length === 0 ? 'none, so the syndrome is 0' : failing.length === 1 ? `only ${failing[0]}` : `${failing.join(' + ')} = ${s.syndrome}` },
  ];
  snap(
    L.check,
    failing.length === 0
      ? 'Every group passes: the syndrome is 0.'
      : failing.length === 1
        ? `Only group ${failing[0]} fails, so the syndrome is ${s.syndrome}. Position ${s.syndrome} is the only position in that group and in no other.`
        : `The failing groups are ${listText(failing)}: ${failing.join(' + ')} = ${s.syndrome}, the syndrome. Position ${s.syndrome} is the only position in all of those groups and in no other.`,
    [['syndrome', s.syndrome]],
  );

  if (P.extended) {
    const total = s.ones.length;
    groupState.set(-1, { roles: onesRoles(received, positions, total % 2 ? 'active' : 'compare'), note: { text: `${plural(total, 'one')}: ${total % 2 ? 'odd' : 'even'}`, role: total % 2 ? 'active' : 'done' } });
    math = [...math, { label: 'overall parity', value: `${total} ones, ${overall === 1 ? 'odd: 1' : 'even: 0'}` }];
    snap(
      L.check,
      `SECDED also counts the 1s in all ${P.length} bits: ${total}, ${overall ? 'odd, so the overall parity is 1: an odd number of bits flipped' : 'even, so the overall parity is 0: an even number of bits flipped, maybe none'}.`,
      [['overall', overall]],
    );
  }

  const result = decode(P, received);
  stage = 'result';
  const wrong = result.data !== null && bitText(result.data) !== bitText(input.data);
  if (result.status === 'double error') {
    pointer = -1;
    snap(
      L.double,
      `The syndrome ${s.syndrome} is not 0, but the overall parity is even: one flip would make it odd. So at least two bits flipped, and SECDED reports a double error. It returns no data rather than guess.`,
      [['status', 'double error']],
    );
  } else if (result.status === 'no error') {
    pointer = -1;
    snap(
      L.clean,
      input.flips.length === 0
        ? 'Syndrome 0' + (P.extended ? ' and even parity' : '') + ': no error.'
        : `Syndrome 0${P.extended ? ' and even parity' : ''}: the decoder sees no error, yet ${plural(input.flips.length, 'bit')} flipped. Positions ${listText(input.flips)} XOR to 0, so the received word is another codeword.`,
      [['status', 'no error']],
    );
  } else {
    corrected = [...received];
    corrected[result.position - P.first] ^= 1;
    // Still wrong after the correction: a cross; the bit put right: a check.
    correctedRoles = Object.fromEntries(positions.filter((p) => corrected![p - P.first] !== codeword[p - P.first]).map((p) => [p, 'bad' as Role]));
    if (!correctedRoles[result.position]) correctedRoles[result.position] = 'good';
    const where = result.position === 0 ? 'position 0, the overall parity bit itself' : `position ${result.position}`;
    const back = result.position === 0 ? `flips back ${where}` : `flips ${where} back`;
    const one = input.flips.length === 1 && input.flips[0] === result.position;
    snap(
      L.correct,
      `${P.extended ? 'The parity is odd, so one bit flipped: ' : 'The syndrome is not 0: '}the decoder ${back}.` +
        (one
          ? ' That is the bit the channel flipped.'
          : ` But the channel flipped ${listText(input.flips)}: ${input.flips.length === 2 ? `two flips at ${input.flips[0]} and ${input.flips[1]} look like one at ${input.flips[0]} XOR ${input.flips[1]} = ${result.position}` : `three flips XOR to ${result.position}`}, so the decoder flips a bit that was right.`),
      [
        ['status', 'corrected'],
        ['position', result.position],
      ],
    );
  }
  if (result.data !== null) {
    pointer = -1;
    if (corrected) correctedRoles = { ...correctedRoles, ...Object.fromEntries(P.dataPositions.map((p) => [p, correctedRoles[p] ?? ('done' as Role)])) };
    else receivedRoles = { ...receivedRoles, ...Object.fromEntries(P.dataPositions.filter((p) => !receivedRoles[p]).map((p) => [p, 'done' as Role])) };
    math = [...math, { label: 'data', value: bitText(result.data) + (wrong ? ` (sent ${bitText(input.data)})` : '') }];
    snap(
      L.data,
      `The data is the bits at ${P.k === 1 ? 'position' : 'positions'} ${listText(P.dataPositions)}: ${bitText(result.data)}` +
        (wrong
          ? `, but ${bitText(input.data)} was sent. ${P.extended ? 'SECDED' : 'Plain Hamming'} takes ${COUNT_WORDS[input.flips.length]} flips for ${result.status === 'no error' ? 'none' : 'one'}.`
          : ', the data that was sent.'),
      [['data', bitText(result.data)]],
    );
  }
  stage = 'done';
  const summary =
    result.status === 'double error'
      ? `double error detected (syndrome ${result.syndrome}, even parity), no data`
      : result.status === 'no error'
        ? `no error, data ${bitText(result.data!)}`
        : `corrected at position ${result.position}, data ${bitText(result.data!)}`;
  snap(undefined, `Done: ${summary}${wrong ? `; the sent data was ${bitText(input.data)}` : ''}.`);
  return { frames, codeword, received, result };
}
