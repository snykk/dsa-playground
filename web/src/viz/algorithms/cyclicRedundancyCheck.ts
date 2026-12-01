/**
 * Cyclic Redundancy Check tracer, drawn with CrcDivision. Two modes:
 *
 * - division: the long division of the message times x^r by the generator, on bits: the running
 *   bits, the generator sliding under every position and XORed in where the leading bit is 1, the
 *   quotient filling in, and the r bits left at the end, the CRC;
 * - table: CRC-32 table-driven, byte by byte: the register as four bytes, the index (its low byte
 *   XOR the data byte), the table entry, the shifted register and the new register, then the
 *   final XOR.
 *
 * Mirrors Algorithms/Coding_Theory/Cyclic_Redundancy_Check/Python/cyclic_redundancy_check.py:
 *   long_division: bits = message + [0] * r; for i in 0..n-1: if bits[i]: quotient[i] = 1 and
 *     _subtract(bits, i, generator) (XOR into bits[i .. i + r]); remainder = bits[n:];
 *   make_crc32_table: table[i] = 8 clocks of _reflected_step from i (0xEDB88320, shifting right);
 *   crc32_table_driven: crc = value ^ 0xFFFFFFFF; per byte crc = (crc >> 8) ^ table[(crc ^ b) & 0xFF];
 *     return crc ^ 0xFFFFFFFF.
 * Golden fixtures (__fixtures__/greedyAndField.json, sections "crcDivision", "crc32", "crc32Table"
 * and "crcErrors") pin the quotient and remainder of every division, the CRC-32 of every input,
 * all 256 table entries and the error messages of bad generators.
 *
 * Input: "msg=11010011101100 gen=1011" (division) or "crc32 text=123456789" / "crc32 hex=31 32 33"
 * (table-driven CRC-32).
 */
import { InputError, type Frame, type Role } from '../core/types';
import type { CrcCellView, CrcRowView, CrcState } from '../renderers/CrcDivision';

export const CRC_LIMITS = { maxMessage: 24, maxGeneratorBits: 9, maxBytes: 16 };

export type CrcInput = { mode: 'division'; message: number[]; generator: number[] } | { mode: 'table'; data: number[]; text: string | null };

/* ---------- the code, as in cyclic_redundancy_check.py ---------- */

export interface Division {
  quotient: number[];
  remainder: number[];
}

export function longDivision(message: number[], generator: number[]): Division {
  const r = generator.length - 1;
  const n = message.length;
  const bits = [...message, ...new Array<number>(r).fill(0)];
  const quotient = new Array<number>(n).fill(0);
  for (let i = 0; i < n; i++) {
    if (bits[i]) {
      quotient[i] = 1;
      generator.forEach((g, j) => (bits[i + j] ^= g));
    }
  }
  return { quotient, remainder: bits.slice(n) };
}

const POLY_REFLECTED = 0xedb88320;

function reflectedStep(register: number): number {
  return register & 1 ? ((register >>> 1) ^ POLY_REFLECTED) >>> 0 : register >>> 1;
}

export function makeCrc32Table(): number[] {
  return Array.from({ length: 256 }, (_, i) => {
    let register = i;
    for (let k = 0; k < 8; k++) register = reflectedStep(register);
    return register;
  });
}

export const CRC32_TABLE = makeCrc32Table();

export function crc32TableDriven(data: number[], value = 0): number {
  let crc = (value ^ 0xffffffff) >>> 0;
  for (const b of data) crc = ((crc >>> 8) ^ CRC32_TABLE[(crc ^ b) & 0xff]) >>> 0;
  return (crc ^ 0xffffffff) >>> 0;
}

export function crc32Bitwise(data: number[], value = 0): number {
  let crc = (value ^ 0xffffffff) >>> 0;
  for (const b of data) {
    crc = (crc ^ b) >>> 0;
    for (let k = 0; k < 8; k++) crc = reflectedStep(crc);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/* ---------- text ---------- */

export const hex = (v: number, digits: number) => `0x${(v >>> 0).toString(16).toUpperCase().padStart(digits, '0')}`;
const hexByte = (v: number) => (v >>> 0).toString(16).toUpperCase().padStart(2, '0');
const bitText = (bits: number[]) => bits.join('');
const plural = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;

/** "x^3 + x + 1" for the bits 1011. */
export function polynomialText(bits: number[]): string {
  const deg = bits.length - 1;
  const terms = bits.flatMap((b, i) => {
    if (!b) return [];
    const e = deg - i;
    return [e === 0 ? '1' : e === 1 ? 'x' : `x^${e}`];
  });
  return terms.length ? terms.join(' + ') : '0';
}

const isPrintable = (bytes: number[]) => bytes.every((b) => b >= 0x20 && b <= 0x7e);
const charText = (b: number) => (b === 0x20 ? 'a space' : `'${String.fromCharCode(b)}'`);

/* ---------- input ---------- */

function parseBits(text: string, what: string): number[] {
  const clean = text.replace(/[\s,]/g, '');
  return [...clean].map((c, i) => {
    if (c !== '0' && c !== '1') throw new InputError(`${what}[${i}] = ${c} is not a bit: every bit must be 0 or 1.`);
    return Number(c);
  });
}

/**
 * "msg=11010011101100 gen=1011" or "crc32 text=123456789" / "crc32 hex=31 32 33". text= takes the
 * rest of the line, trimmed (spaces inside are kept; hex=20 gives a space at either end); hex=
 * takes pairs of hex digits.
 */
export function parseCrc(input: string): CrcInput {
  const line = input.trim();
  const text = line.match(/^(?:crc-?32\s+)?text\s*[=:](.*)$/i);
  if (text) {
    const chars = text[1].trim();
    const data = [...chars].map((c) => c.charCodeAt(0));
    if (!isPrintable(data)) throw new InputError('text= takes printable ASCII characters; use hex= for other bytes.');
    if (data.length > CRC_LIMITS.maxBytes) throw new InputError(`At most ${CRC_LIMITS.maxBytes} bytes, please (got ${data.length}).`);
    return { mode: 'table', data, text: chars };
  }
  const hexMatch = line.match(/^(?:crc-?32\s+)?hex\s*[=:]\s*(.*)$/i);
  if (hexMatch) {
    const digits = hexMatch[1].replace(/0x/gi, '').replace(/[\s,]/g, '');
    if (!/^[0-9a-f]*$/i.test(digits)) throw new InputError('hex= takes hexadecimal digits, two per byte, like hex=31 32 33.');
    if (digits.length % 2) throw new InputError('hex= needs two digits per byte.');
    const data = Array.from({ length: digits.length / 2 }, (_, i) => parseInt(digits.slice(2 * i, 2 * i + 2), 16));
    if (data.length > CRC_LIMITS.maxBytes) throw new InputError(`At most ${CRC_LIMITS.maxBytes} bytes, please (got ${data.length}).`);
    return { mode: 'table', data, text: null };
  }
  if (/^crc-?32$/i.test(line)) return { mode: 'table', data: [], text: '' };
  const fields = new Map<string, string>();
  const normal = line.replace(/\s*([=:])\s*/g, '$1');
  for (const token of normal.split(/[\s;]+/).filter(Boolean)) {
    const m = token.match(/^([a-z]+)[=:](.*)$/i);
    if (!m) throw new InputError(`Cannot read "${token}". Write "msg=11010011101100 gen=1011", or "crc32 text=123456789".`);
    const key = m[1].toLowerCase();
    const name = ['msg', 'message', 'm', 'data'].includes(key) ? 'msg' : ['gen', 'generator', 'g', 'poly'].includes(key) ? 'gen' : key;
    if (name !== 'msg' && name !== 'gen') throw new InputError(`Unknown field "${m[1]}": use msg= and gen=, or crc32 text=.`);
    if (fields.has(name)) throw new InputError(`${name}= is given twice.`);
    fields.set(name, m[2]);
  }
  if (!fields.has('gen')) throw new InputError('Give a generator, for example gen=1011 (x^3 + x + 1).');
  // The generator is checked first, as in cyclic_redundancy_check.py: its bits, its length, its leading 1.
  const generator = parseBits(fields.get('gen')!, 'generator');
  if (generator.length < 2) throw new InputError(`the generator has ${generator.length} bits, but a generator needs at least 2 (degree 1 or more).`);
  if (generator[0] !== 1) throw new InputError(`the generator starts with 0, but its first bit is the x^${generator.length - 1} term and must be 1.`);
  if (generator.length > CRC_LIMITS.maxGeneratorBits) throw new InputError(`The picture shows generators of up to ${CRC_LIMITS.maxGeneratorBits} bits (degree 8); the code itself takes any degree.`);
  const message = parseBits(fields.get('msg') ?? '', 'message');
  if (message.length === 0) throw new InputError('Give the message bits, for example msg=11010011101100.');
  if (message.length > CRC_LIMITS.maxMessage) throw new InputError(`The picture shows messages of up to ${CRC_LIMITS.maxMessage} bits (got ${message.length}).`);
  return { mode: 'division', message, generator };
}

export function formatCrc(input: CrcInput): string {
  if (input.mode === 'division') return `msg=${bitText(input.message)} gen=${bitText(input.generator)}`;
  if (input.text !== null && isPrintable(input.data) && input.text === input.text.trim()) return `crc32 text=${input.text}`;
  return `crc32 hex=${input.data.map(hexByte).join(' ')}`;
}

/* ---------- pseudocode ---------- */

export const CRC_CODE = [
  'long_division(message, generator):',
  '  bits = message + [0] * r        # the message times x^r',
  '  for i in 0 .. n-1:',
  '    if bits[i] == 1: quotient[i] = 1; bits[i .. i+r] ^= generator',
  '    else: quotient[i] = 0          # XOR with zeros: nothing changes',
  '  return quotient, bits[n .. n+r-1] # the remainder is the CRC',
  'crc32_table_driven(data, value=0):',
  '  crc = value ^ 0xFFFFFFFF',
  '  for byte in data:',
  '    index = (crc ^ byte) & 0xFF',
  '    crc = (crc >> 8) ^ CRC32_TABLE[index]',
  '  return crc ^ 0xFFFFFFFF',
];

const L = { divide: 0, append: 1, loop: 2, one: 3, zero: 4, remainder: 5, table: 6, init: 7, byte: 8, index: 9, lookup: 10, final: 11 };

/* ---------- tracer: long division ---------- */

function divisionTrace(message: number[], generator: number[]): { frames: Array<Frame<CrcState>>; division: Division } {
  const frames: Array<Frame<CrcState>> = [];
  const r = generator.length - 1;
  const n = message.length;
  const width = n + r;
  const poly = polynomialText(generator);
  const heading = `generator ${bitText(generator)} = ${poly}, degree ${r}: ${plural(r, 'CRC bit')}; the appended zeros are underlined`;
  const bits = [...message, ...new Array<number>(r).fill(0)];
  const quotient: Array<number | null> = new Array(n).fill(null);
  let genAt: number | null = null;
  let genZero = false;
  let genRole: Role | undefined;
  let window: [number, number] | null = null;
  let changed = new Set<number>();
  let finished = false;
  let stage = 'divide';
  let math: Array<{ label: string; value: string }> = [];
  let codeword: number[] | null = null;

  const snap = (line: number | undefined, caption: string, vars: Array<[string, string | number]> = []) => {
    const header: CrcRowView = { key: 'power', label: 'power of x', kind: 'index', cells: Array.from({ length: width }, (_, j) => ({ v: width - 1 - j })) };
    const messageRow: CrcRowView = {
      key: 'message',
      label: 'message',
      cells: [...message, ...new Array<number>(r).fill(0)].map((v, j) => ({ v, underline: j >= n })),
    };
    const running: CrcRowView = {
      key: 'bits',
      label: 'bits',
      cells: bits.map((v, j) => {
        let role: Role | undefined;
        if (finished && j >= n) role = 'done';
        else if (changed.has(j)) role = 'active';
        else if (window && j >= window[0] && j <= window[1]) role = 'compare';
        return { v, role, underline: j >= n, pointer: genAt === j };
      }),
    };
    const rows: CrcRowView[] = [header, messageRow, running];
    if (genAt !== null) {
      rows.push({
        key: 'generator',
        label: genZero ? 'zeros' : 'generator',
        shift: genAt,
        cells: (genZero ? new Array<number>(r + 1).fill(0) : generator).map((v) => ({ v, role: genRole })),
      });
    }
    rows.push({ key: 'quotient', label: 'quotient', cells: [...quotient.map((v, j) => ({ v, role: j === genAt && !finished ? ('active' as Role) : undefined })), ...new Array(r).fill(null)] });
    if (codeword) rows.push({ key: 'codeword', label: 'codeword', gapBefore: true, cells: codeword.map((v, j) => ({ v, role: j >= n ? ('done' as Role) : undefined, underline: j >= n })) });
    frames.push({ line, caption, vars, state: { mode: 'division', heading, stage, rows, wide: false, math: math.map((m) => ({ ...m })) } });
  };

  snap(
    L.divide,
    `Divide by the generator ${bitText(generator)}, ${poly}, of degree ${r}. Over GF(2) adding and subtracting are both XOR, so the division is a run of XORs with no carries.`,
    [['r', r]],
  );
  snap(
    L.append,
    `Append ${plural(r, 'zero bit')} to the message ${bitText(message)}: that multiplies it by x^${r}, and the last ${plural(r, 'bit')} (underlined) will hold the remainder.`,
    [['bits', bitText(bits)]],
  );

  stage = 'subtract';
  for (let i = 0; i < n; i++) {
    changed = new Set();
    genAt = i;
    window = [i, i + r];
    if (bits[i]) {
      genZero = false;
      genRole = 'compare';
      quotient[i] = 1;
      const before = bits.slice(i, i + r + 1);
      snap(
        L.one,
        `Position ${i} holds a 1, so the quotient gets a 1 there and the generator goes under positions ${i} to ${i + r}.`,
        [
          ['i', i],
          ['quotient', bitText(quotient.map((q) => q ?? 0).slice(0, i + 1))],
        ],
      );
      generator.forEach((g, j) => (bits[i + j] ^= g));
      const after = bits.slice(i, i + r + 1);
      changed = new Set(generator.flatMap((g, j) => (g ? [i + j] : [])));
      genRole = 'active';
      const next = bits.findIndex((b, j) => j > i && j < n && b === 1);
      snap(
        L.one,
        `XOR: ${bitText(before)} XOR ${bitText(generator)} = ${bitText(after)}. The leading 1 cancels, ` +
          (next < 0 ? 'and no message position to the right holds a 1 any more.' : `and the next 1 is at position ${next}.`),
        [
          ['i', i],
          ['bits', bitText(bits)],
        ],
      );
    } else {
      genZero = true;
      genRole = undefined;
      quotient[i] = 0;
      snap(
        L.zero,
        `Position ${i} holds a 0, so the quotient gets a 0 and the generator is skipped: XOR with ${plural(r + 1, 'zero')} changes nothing.`,
        [
          ['i', i],
          ['quotient', bitText(quotient.map((q) => q ?? 0).slice(0, i + 1))],
        ],
      );
    }
  }

  const division = longDivision(message, generator);
  genAt = null;
  window = null;
  changed = new Set();
  finished = true;
  stage = 'remainder';
  math = [
    { label: 'quotient', value: bitText(division.quotient) },
    { label: 'remainder', value: `${bitText(division.remainder)} = ${polynomialText(division.remainder)}` },
  ];
  snap(
    L.remainder,
    `Every message position now holds 0. The last ${plural(r, 'bit')}, ${bitText(division.remainder)}, are the remainder of the message times x^${r} divided by ${poly}: that is the CRC.`,
    [
      ['quotient', bitText(division.quotient)],
      ['remainder', bitText(division.remainder)],
    ],
  );
  stage = 'done';
  codeword = [...message, ...division.remainder];
  const check = longDivision(codeword, generator).remainder;
  math = [...math, { label: 'codeword', value: `${bitText(message)} ${bitText(division.remainder)}` }];
  snap(
    undefined,
    `Send the message followed by its CRC: ${bitText(message)} ${bitText(division.remainder)}. Adding the remainder back cancels it, so the codeword is a multiple of the generator and divides to ${bitText(check)}; a receiver that finds anything else knows a bit changed.`,
    [['codeword', bitText(codeword)]],
  );
  return { frames, division };
}

/* ---------- tracer: table-driven CRC-32 ---------- */

function registerCells(value: number, role?: Role, lowOnly = false): Array<CrcCellView | null> {
  return [3, 2, 1, 0].map((k) => (lowOnly && k !== 0 ? null : { v: hexByte((value >>> (8 * k)) & 0xff), role }));
}

function tableTrace(data: number[], text: string | null): { frames: Array<Frame<CrcState>>; crc: number } {
  const frames: Array<Frame<CrcState>> = [];
  const heading = 'CRC-32: reflected polynomial 0xEDB88320, initial value and final XOR 0xFFFFFFFF';
  let stage = 'start';
  let current = -1;
  let register = 0xffffffff;
  let rows: CrcRowView[] = [];
  let math: Array<{ label: string; value: string }> = [];
  const shown = text !== null && isPrintable(data) ? `"${text}"` : data.length ? `the bytes ${data.map((b) => hexByte(b)).join(' ')}` : 'no bytes';

  const dataRows = (): CrcRowView[] =>
    data.length
      ? [
          { key: 'pos', label: 'byte', kind: 'index', wide: true, cells: data.map((_, k) => ({ v: k })) },
          {
            key: 'data',
            label: 'data',
            wide: true,
            cells: data.map((b, k) => ({ v: hexByte(b), role: k === current ? ('active' as Role) : k < current ? ('done' as Role) : undefined })),
          },
        ]
      : [];
  const registerHeader: CrcRowView = { key: 'regpos', label: 'crc byte', kind: 'index', wide: true, gapBefore: true, cells: [3, 2, 1, 0].map((k) => ({ v: k })) };
  const snap = (line: number | undefined, caption: string, vars: Array<[string, string | number]> = []) => {
    frames.push({ line, caption, vars, state: { mode: 'table', heading, stage, rows: [...dataRows(), registerHeader, ...rows], wide: true, math: math.map((m) => ({ ...m })) } });
  };

  rows = [{ key: 'crc', label: 'crc', wide: true, cells: registerCells(register, 'compare') }];
  math = [{ label: 'crc', value: hex(register, 8) }];
  snap(
    L.init,
    `crc = value XOR 0xFFFFFFFF = ${hex(register, 8)}, with value 0 for a fresh CRC. The register is drawn as 4 bytes, byte 0 (the low byte) on the right: the reflected CRC-32 takes each data byte in at that end.`,
    [['crc', hex(register, 8)]],
  );

  stage = 'bytes';
  data.forEach((b, k) => {
    current = k;
    const index = (register ^ b) & 0xff;
    const entry = CRC32_TABLE[index];
    const shifted = register >>> 8;
    const next = (shifted ^ entry) >>> 0;
    const name = text !== null && isPrintable(data) ? `${charText(b)} = ${hex(b, 2)}` : hex(b, 2);
    rows = [
      { key: 'crc', label: 'crc', wide: true, cells: registerCells(register) },
      { key: 'byte', label: 'byte', wide: true, cells: registerCells(b, 'active', true) },
      { key: 'index', label: 'index', wide: true, cells: registerCells(index, 'compare', true), note: { text: `table[${hex(index, 2)}]` } },
    ];
    math = [
      { label: 'crc', value: hex(register, 8) },
      { label: 'index', value: `${hex(register & 0xff, 2)} XOR ${hex(b, 2)} = ${hex(index, 2)}` },
    ];
    snap(
      L.index,
      `Byte ${k} is ${name}. index = (crc XOR byte) AND 0xFF = ${hex(register & 0xff, 2)} XOR ${hex(b, 2)} = ${hex(index, 2)}: only the low byte of the register meets the data byte.`,
      [
        ['byte', hex(b, 2)],
        ['index', hex(index, 2)],
      ],
    );
    rows = [
      { key: 'crc', label: 'crc', wide: true, cells: registerCells(register) },
      { key: 'index', label: 'index', wide: true, cells: registerCells(index, 'compare', true), note: { text: `table[${hex(index, 2)}]` } },
      { key: 'shift', label: 'crc >> 8', wide: true, cells: registerCells(shifted) },
      { key: 'entry', label: 'table', wide: true, cells: registerCells(entry, 'compare'), note: { text: `= table[${hex(index, 2)}]` } },
      { key: 'next', label: 'new crc', wide: true, cells: registerCells(next, 'active') },
    ];
    math = [
      { label: 'index', value: hex(index, 2) },
      { label: 'new crc', value: `${hex(shifted, 8)} XOR ${hex(entry, 8)} = ${hex(next, 8)}` },
    ];
    snap(
      L.lookup,
      `crc = (crc >> 8) XOR table[${hex(index, 2)}] = ${hex(shifted, 8)} XOR ${hex(entry, 8)} = ${hex(next, 8)}. The entry is what 8 clocks of the bitwise loop would XOR in for that low byte, so one lookup replaces 8 steps.`,
      [['crc', hex(next, 8)]],
    );
    register = next;
  });

  current = data.length;
  stage = 'final';
  const crc = (register ^ 0xffffffff) >>> 0;
  rows = [
    { key: 'crc', label: 'crc', wide: true, cells: registerCells(register) },
    { key: 'xor', label: 'XOR', wide: true, cells: registerCells(0xffffffff) },
    { key: 'result', label: 'CRC-32', wide: true, cells: registerCells(crc, 'done') },
  ];
  math = [{ label: 'CRC-32', value: `${hex(register, 8)} XOR 0xFFFFFFFF = ${hex(crc, 8)}` }];
  const isCheck = text === '123456789';
  snap(
    L.final,
    `${data.length ? `After ${plural(data.length, 'byte')} the` : 'With no bytes the'} register is ${hex(register, 8)}; the final XOR gives ${hex(register, 8)} XOR 0xFFFFFFFF = ${hex(crc, 8)}` +
      (isCheck ? ', the published check value of CRC-32.' : '.'),
    [['CRC-32', hex(crc, 8)]],
  );
  stage = 'done';
  snap(undefined, `Done: the CRC-32 of ${shown} is ${hex(crc, 8)}, as zlib.crc32 computes it.`);
  return { frames, crc };
}

export interface CrcRun {
  frames: Array<Frame<CrcState>>;
  division?: Division;
  crc?: number;
}

export function crcTrace(input: CrcInput): CrcRun {
  if (input.mode === 'division') {
    const { frames, division } = divisionTrace(input.message, input.generator);
    return { frames, division };
  }
  const { frames, crc } = tableTrace(input.data, input.text);
  return { frames, crc };
}
