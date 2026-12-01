import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { InputError, type Frame } from '../core/types';
import type { CrcState } from '../renderers/CrcDivision';
import {
  CRC32_TABLE,
  CRC_CODE,
  crc32Bitwise,
  crc32TableDriven,
  crcTrace,
  formatCrc,
  longDivision,
  makeCrc32Table,
  parseCrc,
  polynomialText,
  type CrcInput,
} from './cyclicRedundancyCheck';

const fixtures = JSON.parse(readFileSync(new URL('./__fixtures__/greedyAndField.json', import.meta.url), 'utf8'));

/** A seeded generator, so the random runs are the same every time. */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

const bits = (s: string) => [...s].map(Number);
const text = (b: number[]) => b.join('');
const fromHex = (h: string) => Array.from({ length: h.length / 2 }, (_, i) => parseInt(h.slice(2 * i, 2 * i + 2), 16));

/** Polynomials over GF(2) as bigint, bit i = the coefficient of x^i: an independent reference. */
function polyOf(b: number[]): bigint {
  return b.reduce((a, x) => (a << 1n) | BigInt(x), 0n);
}
function gf2Mul(a: bigint, b: bigint): bigint {
  let out = 0n;
  for (let i = 0n; b >> i; i++) if ((b >> i) & 1n) out ^= a << i;
  return out;
}

function randomInput(next: () => number): CrcInput {
  if (next() < 0.6) {
    const r = 1 + Math.floor(next() * 8);
    const generator = [1, ...Array.from({ length: r }, () => (next() < 0.5 ? 1 : 0))];
    const message = Array.from({ length: 1 + Math.floor(next() * 24) }, () => (next() < 0.5 ? 1 : 0));
    return { mode: 'division', message, generator };
  }
  const data = Array.from({ length: Math.floor(next() * 17) }, () => (next() < 0.5 ? 0x20 + Math.floor(next() * 95) : Math.floor(next() * 256)));
  const printable = data.every((b) => b >= 0x20 && b <= 0x7e);
  const chars = String.fromCharCode(...data);
  return { mode: 'table', data, text: printable && chars === chars.trim() ? chars : null };
}

const rowOf = (f: Frame<CrcState>, key: string) => f.state.rows.find((r) => r.key === key);
const bitsOfRow = (f: Frame<CrcState>, key: string) => rowOf(f, key)!.cells.map((c) => c?.v);
/** The register drawn as four hex bytes, high byte first; null cells read as 0. */
const registerOf = (f: Frame<CrcState>, key: string) => rowOf(f, key)!.cells.reduce<number>((a, c) => ((a << 8) | (c ? parseInt(String(c.v), 16) : 0)) >>> 0, 0);

describe('the CRC tracer matches cyclic_redundancy_check.py (golden fixtures)', () => {
  it('every long division: 600 cases, the empty message included', () => {
    const cases = fixtures.crcDivision as Array<{ message: string; generator: string; quotient: string; remainder: string }>;
    expect(cases.length).toBe(600);
    for (const c of cases) {
      const d = longDivision(bits(c.message), bits(c.generator));
      expect({ q: text(d.quotient), r: text(d.remainder) }, JSON.stringify(c)).toEqual({ q: c.quotient, r: c.remainder });
    }
  });

  it('every CRC-32, table-driven and bitwise, and the whole table', () => {
    const cases = fixtures.crc32 as Array<{ data: string; crc: number }>;
    expect(cases.length).toBe(120);
    for (const c of cases) {
      expect(crc32TableDriven(fromHex(c.data)), c.data).toBe(c.crc);
      expect(crc32Bitwise(fromHex(c.data)), c.data).toBe(c.crc);
    }
    expect(CRC32_TABLE).toEqual(fixtures.crc32Table);
    expect(makeCrc32Table()).toEqual(fixtures.crc32Table);
  });

  it('the parser rejects the generators long_division rejects, with the same message', () => {
    for (const e of fixtures.crcErrors as Array<{ message: string; generator: string; error: string }>) {
      const input = `msg=${e.message} gen=${e.generator}`;
      expect(() => parseCrc(input), input).toThrow(InputError);
      try {
        parseCrc(input);
      } catch (err) {
        expect((err as Error).message.startsWith(e.error), `${(err as Error).message} vs ${e.error}`).toBe(true);
      }
    }
  });
});

describe('longDivision against polynomial arithmetic', () => {
  it('message times x^r = quotient times generator + remainder, on random inputs', () => {
    const next = rng(20261129);
    for (let t = 0; t < 2000; t++) {
      const generator = [1, ...Array.from({ length: 1 + Math.floor(next() * 16) }, () => (next() < 0.5 ? 1 : 0))];
      const message = Array.from({ length: Math.floor(next() * 40) }, () => (next() < 0.5 ? 1 : 0));
      const r = BigInt(generator.length - 1);
      const d = longDivision(message, generator);
      expect(d.remainder.length).toBe(generator.length - 1);
      expect(polyOf(message) << r).toBe(gf2Mul(polyOf(d.quotient), polyOf(generator)) ^ polyOf(d.remainder));
      // The codeword divides evenly.
      expect(longDivision([...message, ...d.remainder], generator).remainder.every((b) => b === 0)).toBe(true);
    }
  });
});

describe('crcTrace', () => {
  it('README trace: 11010011101100 by 1011 leaves 100, step by step', () => {
    const run = crcTrace(parseCrc('msg=11010011101100 gen=1011'));
    expect(text(run.division!.quotient)).toBe('11110001111100');
    expect(text(run.division!.remainder)).toBe('100');
    const captions = run.frames.map((f) => f.caption);
    expect(captions).toContain('XOR: 1101 XOR 1011 = 0110. The leading 1 cancels, and the next 1 is at position 1.');
    expect(captions.some((c) => c.startsWith('Position 4 holds a 0, so the quotient gets a 0'))).toBe(true);
    expect(captions.some((c) => c.includes('The last 3 bits, 100, are the remainder'))).toBe(true);
    const last = run.frames[run.frames.length - 1];
    expect(text(bitsOfRow(last, 'codeword') as number[])).toBe('11010011101100100');
    // The generator slides: its shift is the position it sits under.
    const shifts = run.frames.map((f) => rowOf(f, 'generator')?.shift).filter((s) => s !== undefined);
    expect(shifts[0]).toBe(0);
    expect(Math.max(...(shifts as number[]))).toBe(13);
    expect(polynomialText(bits('1011'))).toBe('x^3 + x + 1');
    expect(polynomialText(bits('100000111'))).toBe('x^8 + x^2 + x + 1');
    expect(polynomialText(bits('11'))).toBe('x + 1');
  });

  it('CRC-32 of 123456789: the register byte by byte, ending at the check value', () => {
    const run = crcTrace(parseCrc('crc32 text=123456789'));
    expect(run.crc).toBe(0xcbf43926);
    const captions = run.frames.map((f) => f.caption);
    expect(captions.some((c) => c.includes('= 0xFF XOR 0x31 = 0xCE'))).toBe(true);
    expect(captions.some((c) => c.includes('table[0xCE] = 0x00FFFFFF XOR 0x7CDCEFB7 = 0x7C231048'))).toBe(true);
    expect(captions).toContain('After 9 bytes the register is 0x340BC6D9; the final XOR gives 0x340BC6D9 XOR 0xFFFFFFFF = 0xCBF43926, the published check value of CRC-32.');
    // Two frames per byte, plus the start, the final XOR and the end.
    expect(run.frames.length).toBe(2 * 9 + 3);
  });

  it('no bytes give CRC-32 0, and a zero byte gives 0xD202EF8D', () => {
    expect(crcTrace(parseCrc('crc32 text=')).crc).toBe(0);
    expect(crcTrace(parseCrc('crc32')).crc).toBe(0);
    expect(crcTrace(parseCrc('crc32 hex=00')).crc).toBe(0xd202ef8d);
  });

  it('agrees with the code and stays well formed on random inputs', () => {
    const next = rng(31);
    for (let t = 0; t < 600; t++) {
      const input = randomInput(next);
      const run = crcTrace(input);
      expect(parseCrc(formatCrc(input))).toEqual(input);
      for (const f of run.frames) {
        expect(f.caption.length).toBeGreaterThan(15);
        if (f.line !== undefined) expect(f.line >= 0 && f.line < CRC_CODE.length).toBe(true);
      }
      if (input.mode === 'division') {
        const d = longDivision(input.message, input.generator);
        expect(run.division).toEqual(d);
        const n = input.message.length;
        const r = input.generator.length - 1;
        for (const f of run.frames) {
          for (const row of f.state.rows) {
            if (row.key === 'generator') {
              expect(row.cells.length).toBe(r + 1);
              expect(row.shift! >= 0 && row.shift! < n).toBe(true);
            } else expect(row.cells.length, row.key).toBe(n + r);
          }
        }
        const end = run.frames[run.frames.length - 2];
        expect(text((bitsOfRow(end, 'bits') as number[]).slice(n))).toBe(text(d.remainder));
        expect((bitsOfRow(end, 'bits') as number[]).slice(0, n).every((b) => b === 0)).toBe(true);
      } else {
        expect(run.crc).toBe(crc32TableDriven(input.data));
        expect(run.crc).toBe(crc32Bitwise(input.data));
        for (const f of run.frames) {
          for (const row of f.state.rows) {
            if (row.key === 'pos' || row.key === 'data') expect(row.cells.length).toBe(input.data.length);
            else expect(row.cells.length, row.key).toBe(4);
          }
        }
      }
    }
  });
});

/* ---------- the caption scan ---------- */

/** Every number a caption computes must be right, and agree with the picture of its frame. */
function arithmeticIssues(f: Frame<CrcState>): string[] {
  const out: string[] = [];
  const c = f.caption;
  for (const m of c.matchAll(/\b([01]+) XOR ([01]+) = ([01]+)\b/g)) {
    const want = [...m[1]].map((b, i) => Number(b) ^ Number(m[2][i])).join('');
    if (m[1].length !== m[2].length || want !== m[3]) out.push(m[0]);
  }
  for (const m of c.matchAll(/(0x[0-9A-F]+) XOR (0x[0-9A-F]+) = (0x[0-9A-F]+)/g)) {
    if (((parseInt(m[1], 16) ^ parseInt(m[2], 16)) >>> 0) !== parseInt(m[3], 16)) out.push(m[0]);
  }
  if (f.state.mode === 'table') {
    const index = c.match(/index = \(crc XOR byte\) AND 0xFF = (0x[0-9A-F]+) XOR (0x[0-9A-F]+)/);
    if (index) {
      if (parseInt(index[1], 16) !== (registerOf(f, 'crc') & 0xff)) out.push(`low byte ${index[1]} is not the register's`);
      if (parseInt(index[2], 16) !== registerOf(f, 'byte')) out.push(`byte ${index[2]} is not the one drawn`);
      const name = c.match(/^Byte (\d+) is (?:'(.)' = |a space = )?(0x[0-9A-F]{2})\./);
      if (!name) out.push('the byte is not named');
      else {
        const k = Number(name[1]);
        const data = rowOf(f, 'data')!.cells;
        if (parseInt(String(data[k]!.v), 16) !== parseInt(name[3], 16) || data[k]!.role !== 'active') out.push(`byte ${k} is not the active one`);
        if (name[2] && name[2].charCodeAt(0) !== parseInt(name[3], 16)) out.push(`'${name[2]}' is not ${name[3]}`);
      }
    }
    const lookup = c.match(/table\[(0x[0-9A-F]{2})\] = (0x[0-9A-F]{8}) XOR (0x[0-9A-F]{8})/);
    if (lookup) {
      if (parseInt(lookup[2], 16) !== registerOf(f, 'crc') >>> 8) out.push('the shifted register is wrong');
      if (parseInt(lookup[3], 16) !== CRC32_TABLE[parseInt(lookup[1], 16)]) out.push(`table[${lookup[1]}] is wrong`);
      if (registerOf(f, 'entry') !== CRC32_TABLE[parseInt(lookup[1], 16)]) out.push('the entry drawn is not the table entry');
    }
    const fin = c.match(/register is (0x[0-9A-F]{8}); the final XOR/);
    if (fin && parseInt(fin[1], 16) !== registerOf(f, 'crc')) out.push('the final register is not the one drawn');
  } else {
    const running = bitsOfRow(f, 'bits') as number[];
    const r = (rowOf(f, 'quotient')!.cells.filter((x) => x === null).length);
    const n = running.length - r;
    const holds = c.match(/^Position (\d+) holds a ([01])/);
    if (holds && running[Number(holds[1])] !== Number(holds[2])) out.push(`position ${holds[1]} does not hold ${holds[2]}`);
    const under = c.match(/under positions (\d+) to (\d+)/);
    if (under && (Number(under[2]) - Number(under[1]) !== r || rowOf(f, 'generator')?.shift !== Number(under[1]))) out.push(under[0]);
    const nextOne = c.match(/the next 1 is at position (\d+)/);
    if (nextOne && running.findIndex((b, j) => j > Number(holds?.[1] ?? -1) && j < n && b === 1) !== Number(nextOne[1])) {
      const xorAt = rowOf(f, 'generator')!.shift!;
      if (running.findIndex((b, j) => j > xorAt && j < n && b === 1) !== Number(nextOne[1])) out.push(nextOne[0]);
    }
    if (/no message position to the right holds a 1/.test(c)) {
      const xorAt = rowOf(f, 'generator')!.shift!;
      if (running.some((b, j) => j > xorAt && j < n && b === 1)) out.push('a 1 is still to the right');
    }
    for (const m of c.matchAll(/x\^(\d+)/g)) if (/multiplies it by|times x\^|divided by/.test(c) && Number(m[1]) > r) out.push(`x^${m[1]} above degree ${r}`);
    const rem = c.match(/The last (\d+) bits?, ([01]+), are the remainder/);
    if (rem && (Number(rem[1]) !== r || rem[2] !== text(running.slice(n)))) out.push(rem[0]);
    const div = c.match(/divides to ([01]+)/);
    if (div && div[1] !== '0'.repeat(r)) out.push(div[0]);
  }
  return out;
}

/** Wrong plurals and leftovers of string building. */
function wordingIssues(caption: string): string[] {
  const out: string[] = [];
  if (/undefined|NaN|\bnull\b|\[object/.test(caption)) out.push('a value did not print');
  if (/\b1 (bits|zeros|bytes|zero bits|CRC bits)\b/.test(caption)) out.push('plural after 1');
  if (/\b(0|[2-9]|\d{2,}) (zero bit|CRC bit|bit|byte|zero(?! bit))\b(?![s-])/.test(caption)) out.push('singular after a count');
  if (/\s{2}|\s[.,:]|\.\.(?!\.)/.test(caption)) out.push('stray space or dot');
  return out;
}

describe('captions', () => {
  it('have right arithmetic, agree with the picture and read well over a few thousand random inputs', () => {
    const next = rng(20261130);
    const issues: string[] = [];
    let frames = 0;
    for (let t = 0; t < 3000; t++) {
      const input = randomInput(next);
      for (const f of crcTrace(input).frames) {
        frames++;
        for (const issue of [...arithmeticIssues(f), ...wordingIssues(f.caption)]) issues.push(`${formatCrc(input)}: ${issue}: ${f.caption}`);
      }
    }
    expect(frames).toBeGreaterThan(30000);
    expect(issues.slice(0, 5)).toEqual([]);
  });

  it('the checks above catch wrong captions', () => {
    const run = crcTrace(parseCrc('crc32 text=123456789'));
    const lookup = run.frames.find((f) => f.line === 10)!;
    expect(arithmeticIssues({ ...lookup, caption: lookup.caption.replace('0x7C231048', '0x7C231049') })).toHaveLength(1);
    expect(arithmeticIssues({ ...lookup, caption: lookup.caption.replace('0x7CDCEFB7 =', '0x7CDCEFB6 =').replace('0x7C231048', '0x7C231049') })).not.toHaveLength(0);
    const index = run.frames.find((f) => f.line === 9)!;
    expect(arithmeticIssues({ ...index, caption: index.caption.replace('0xFF XOR 0x31', '0xFE XOR 0x31').replace('= 0xCE', '= 0xCF') })).not.toHaveLength(0);
    const div = crcTrace(parseCrc('msg=11010011101100 gen=1011'));
    const xor = div.frames.find((f) => f.caption.startsWith('XOR: 1101'))!;
    expect(arithmeticIssues({ ...xor, caption: 'XOR: 1101 XOR 1011 = 0111.' })).toHaveLength(1);
    const pos = div.frames.find((f) => f.caption.startsWith('Position 4 holds a 0'))!;
    expect(arithmeticIssues({ ...pos, caption: pos.caption.replace('Position 4 holds a 0', 'Position 4 holds a 1') })).toHaveLength(1);
    expect(wordingIssues('append 1 zero bits')).toHaveLength(1);
    expect(wordingIssues('the last 3 bit')).toHaveLength(1);
    expect(wordingIssues('after 2 byte')).toHaveLength(1);
  });
});

describe('parseCrc', () => {
  it('reads both modes', () => {
    expect(parseCrc('msg=1101 gen=1011')).toEqual({ mode: 'division', message: [1, 1, 0, 1], generator: [1, 0, 1, 1] });
    expect(parseCrc('message = 1,1,0,1; generator = 11')).toEqual({ mode: 'division', message: [1, 1, 0, 1], generator: [1, 1] });
    expect(parseCrc('crc32 text=hello world')).toEqual({ mode: 'table', data: [...'hello world'].map((c) => c.charCodeAt(0)), text: 'hello world' });
    expect(parseCrc('CRC32 hex=31 32 0x33')).toEqual({ mode: 'table', data: [0x31, 0x32, 0x33], text: null });
    expect(formatCrc(parseCrc('crc32 hex=00 ff'))).toBe('crc32 hex=00 FF');
  });

  it('gives friendly errors', () => {
    expect(() => parseCrc('msg=1101')).toThrow(/Give a generator/);
    expect(() => parseCrc('gen=1011')).toThrow(/Give the message bits/);
    expect(() => parseCrc('msg=1121 gen=1011')).toThrow(/message\[2\] = 2 is not a bit/);
    expect(() => parseCrc('msg=1 gen=1000000001')).toThrow(/up to 9 bits/);
    expect(() => parseCrc(`msg=${'1'.repeat(25)} gen=11`)).toThrow(/up to 24 bits/);
    expect(() => parseCrc('msg=1 gen=11 foo=1')).toThrow(/Unknown field/);
    expect(() => parseCrc('msg=1 msg=0 gen=11')).toThrow(/twice/);
    expect(() => parseCrc('banana')).toThrow(/Cannot read/);
    expect(() => parseCrc('crc32 hex=3')).toThrow(/two digits/);
    expect(() => parseCrc('crc32 hex=zz')).toThrow(/hexadecimal/);
    expect(() => parseCrc(`crc32 text=${'a'.repeat(17)}`)).toThrow(/At most 16 bytes/);
  });
});
