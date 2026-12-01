/**
 * HyperLogLog tracer: m = 2^p registers, each the largest rank seen among the items routed to it,
 * and the running estimate beside the true number of distinct items.
 *
 * Mirrors Data_Structures/Hashing/HyperLogLog/Python/hyperloglog.py:
 *   hash64(data, seed) = mix64(fnv1a64(data, seed)), the Count-Min Sketch's hash (imported here)
 *   index = h >> (64 - p); rest = h & (2^(64 - p) - 1); rank = (64 - p) - bit_length(rest) + 1
 *   add: registers[index] = max(registers[index], rank)
 *   estimate: raw = ((alpha_m * m) * m) / sum(2^-M[j]); linear counting m * ln(m / V) when
 *   raw <= 2.5 * m and V > 0 registers are 0
 * The sum runs from register 0 up, so the raw estimate is the double Python computes. Golden
 * fixtures (__fixtures__/hashing.json, section hyperLogLog) pin the index, rank and registers of
 * every add, and the raw estimate and the estimate after it.
 *
 * Input: "p 4, seed 0; cat, dog, owl, ant" or a range of names, "x1..x40".
 */
import { InputError, type Frame, type Role } from '../core/types';
import type { HllBitView, HyperLogLogState, RegisterView } from '../renderers/HyperLogLogView';
import type { StripItem } from '../ui/molecules/Strip';
import { hash64, hex64 } from './countMinSketch';
import { scriptSegments } from './hashTable';

const MASK64 = (1n << 64n) - 1n;

export const HLL_LIMITS = { minP: 4, maxP: 6, maxItems: 100 };

export interface HllInput {
  p: number;
  seed: bigint;
  items: string[];
}

/** (index, rank) of a 64-bit hash: the top p bits, and the leading zeros of the other 64 - p bits plus 1. */
export function splitHash(h: bigint, p: number): { index: number; rank: number } {
  const restBits = 64 - p;
  const rest = h & ((1n << BigInt(restBits)) - 1n);
  const bitLength = rest === 0n ? 0 : rest.toString(2).length;
  return { index: Number(h >> BigInt(restBits)), rank: restBits - bitLength + 1 };
}

/** alpha_m: 0.673, 0.697, 0.709 for m = 16, 32, 64, then 0.7213 / (1 + 1.079 / m). */
export function alpha(m: number): number {
  if (m === 16) return 0.673;
  if (m === 32) return 0.697;
  if (m === 64) return 0.709;
  return 0.7213 / (1 + 1.079 / m);
}

/** sum(2^-M[j]) from register 0 up: the order Python, C++ and Go use. */
export function harmonicSum(registers: number[]): number {
  let total = 0;
  for (const r of registers) total += 2 ** -r;
  return total;
}

export interface HllEstimate {
  raw: number;
  zeros: number;
  linear: boolean;
  estimate: number;
}

export function hllEstimate(registers: number[]): HllEstimate {
  const m = registers.length;
  const raw = (alpha(m) * m * m) / harmonicSum(registers);
  const zeros = registers.filter((r) => r === 0).length;
  const linear = raw <= 2.5 * m && zeros > 0;
  return { raw, zeros, linear, estimate: linear ? m * Math.log(m / zeros) : raw };
}

const ITEM = /^[A-Za-z0-9_-]{1,8}$/;
const RANGE = /^([A-Za-z_-]*)(\d+)\.\.([A-Za-z_-]*)(\d+)$/;

export function parseHyperLogLog(text: string): HllInput {
  let p: number | undefined;
  let seed: bigint | undefined;
  const items: string[] = [];
  for (const segment of scriptSegments(text)) {
    const settings = [...segment.matchAll(/(?:^|\s)(p|seed)\s*[:=]?\s*(-?\d+)(?=\s|$)/gi)];
    if (settings.length > 0 && settings.map((m) => m[0]).join('').replace(/\s+/g, '') === segment.replace(/\s+/g, '')) {
      for (const m of settings) {
        if (m[1].toLowerCase() === 'seed') {
          const value = BigInt(m[2]);
          if (value < 0n || value > MASK64) throw new InputError(`The constructor raises ValueError for seed ${m[2]}: it must be from 0 to 2^64 - 1.`);
          seed = value;
          continue;
        }
        const value = Number(m[2]);
        if (value < 4 || value > 16) throw new InputError(`The constructor raises ValueError for p = ${value}: it must be from 4 to 16.`);
        if (value > HLL_LIMITS.maxP) throw new InputError(`p goes up to ${HLL_LIMITS.maxP} here (${2 ** HLL_LIMITS.maxP} registers), so every register fits (got ${value}).`);
        p = value;
      }
      continue;
    }
    for (const raw of segment.split(/\s+/).filter(Boolean)) {
      if (/^add$/i.test(raw)) continue;
      const token = raw.replace(/^add\(\s*['"]?|['"]?\s*\)$/gi, '').replace(/^['"]|['"]$/g, '');
      const range = token.match(RANGE);
      if (range) {
        if (range[3] && range[3] !== range[1]) throw new InputError(`A range keeps one prefix: "${range[1]}${range[2]}..${range[4]}" (got "${token}").`);
        const from = Number(range[2]);
        const to = Number(range[4]);
        if (to < from) throw new InputError(`The range "${token}" runs backwards.`);
        if (to - from + 1 > HLL_LIMITS.maxItems) throw new InputError(`At most ${HLL_LIMITS.maxItems} items, please ("${token}" has ${to - from + 1}).`);
        for (let i = from; i <= to; i++) {
          const name = `${range[1]}${i}`;
          if (!ITEM.test(name)) throw new InputError(`Items are 1 to 8 letters, digits, "_" or "-" (got "${name}").`);
          items.push(name);
        }
        continue;
      }
      if (!ITEM.test(token)) throw new InputError(`Items are 1 to 8 letters, digits, "_" or "-" (got "${token}"). Write "p 4" for the precision, then items like "cat, dog" or a range like "x1..x40".`);
      items.push(token);
    }
  }
  if (items.length === 0) throw new InputError('Add at least one item, for example "p 4; cat, dog, owl".');
  if (items.length > HLL_LIMITS.maxItems) throw new InputError(`At most ${HLL_LIMITS.maxItems} items, please (got ${items.length}).`);
  return { p: p ?? 4, seed: seed ?? 0n, items };
}

export const HLL_CODE = [
  '__init__(p, seed):',
  '  m = 2^p; registers = [0] * m',
  'add(item):',
  '  h = hash64(utf8(item), seed)',
  '  index, rest = h >> (64 - p), h & (2^(64 - p) - 1)',
  '  rank = (64 - p) - bit_length(rest) + 1',
  '  if rank > registers[index]: registers[index] = rank',
  'estimate():',
  '  raw = alpha_m * m * m / sum(2^-r for r in registers)',
  '  V = registers.count(0)',
  '  if raw <= 2.5 * m and V > 0: return m * ln(m / V)',
  '  return raw',
];

const LINE = { init: 1, split: 5, update: 6, linear: 10, raw: 11 };

export interface HllStep {
  item: string;
  hash: bigint;
  index: number;
  rank: number;
  rose: boolean;
  registers: number[];
  estimate: HllEstimate;
  distinct: number;
}

export interface HllRun {
  frames: Array<Frame<HyperLogLogState>>;
  steps: HllStep[];
}

/** The estimate to 2 decimals. */
export const est2 = (x: number) => x.toFixed(2);
/** Z, a sum of powers of two, to 4 decimals. */
export const z4 = (x: number) => x.toFixed(4);
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** The rest bits shown: at least 12 - p (so p + rest is 12 cells), and always the first 1. */
function bitCells(h: bigint, p: number, rank: number): { cells: HllBitView[]; hidden: number } {
  const bits = h.toString(2).padStart(64, '0');
  const restBits = 64 - p;
  const shown = Math.min(restBits, Math.max(12 - p, rank));
  const cells: HllBitView[] = [];
  for (let k = 0; k < p; k++) cells.push({ v: bits[k] === '1' ? 1 : 0, role: 'compare' });
  for (let k = 0; k < shown; k++) {
    const v = bits[p + k] === '1' ? 1 : 0;
    cells.push({ v, role: k < rank - 1 ? 'active' : undefined, first: k === rank - 1 });
  }
  return { cells, hidden: restBits - shown };
}

export function hyperLogLogTrace({ p, seed, items }: HllInput): HllRun {
  const m = 2 ** p;
  const registers = new Array<number>(m).fill(0);
  const seen = new Set<string>();
  const frames: Array<Frame<HyperLogLogState>> = [];
  const steps: HllStep[] = [];
  let current = -1;
  let est = hllEstimate(registers);

  const streamStrip = () => {
    const lo = Math.max(0, current - 5);
    const hi = Math.min(items.length, Math.max(current, 0) + 6);
    const out: StripItem[] = [];
    if (lo > 0) out.push({ text: `${lo} earlier` });
    for (let i = lo; i < hi; i++) out.push({ text: items[i], role: i === current ? 'active' : undefined });
    if (hi < items.length) out.push({ text: `${items.length - hi} more` });
    return { label: 'Stream', items: out };
  };
  const countStrip = () => ({
    label: 'Distinct items',
    items: [
      { text: `estimate ${est2(est.estimate)}`, role: 'active' as Role },
      { text: `true ${seen.size}` },
      { text: est.linear ? 'linear counting' : 'raw estimate' },
    ],
  });

  const snap = (
    line: number | undefined,
    caption: string,
    o: { roles?: Map<number, Role>; bits?: { cells: HllBitView[]; hidden: number }; hashStrip?: StripItem[]; vars?: Array<[string, string | number]> } = {},
  ) => {
    const view: RegisterView[] = registers.map((value, j) => ({ value, role: o.roles?.get(j) ?? (value > 0 ? 'done' : undefined) }));
    frames.push({
      line,
      caption,
      vars: [...(o.vars ?? []), ['estimate', est2(est.estimate)], ['distinct so far', seen.size], ['V (registers at 0)', est.zeros]],
      state: {
        label: `HyperLogLog with ${m} registers: ${registers.join(' ')}. Estimate ${est2(est.estimate)}, ${plural(seen.size, 'distinct item', 'distinct items')} so far.`,
        p,
        bits: o.bits,
        registers: view,
        strips: [...(o.hashStrip ? [{ label: 'Hash', items: o.hashStrip }] : []), countStrip(), streamStrip()],
      },
    });
  };

  snap(
    LINE.init,
    `HyperLogLog(${p}, seed ${seed}): m = 2^${p} = ${m} registers, all 0. The top ${p} bits of an item's hash pick its register, ` +
      `and the register keeps the largest rank it sees. The standard error is about 1.04 / sqrt(${m}) = ${Math.round(104 / Math.sqrt(m))}%.`,
  );

  const bytes = (text: string) => new TextEncoder().encode(text);

  items.forEach((item, n) => {
    current = n;
    const h = hash64(bytes(item), seed);
    const { index, rank } = splitHash(h, p);
    const bits = h.toString(2).padStart(64, '0');
    const restBits = 64 - p;
    const zeros = rank - 1;
    const call = `add('${item}')`;
    const duplicate = seen.has(item);
    const runText =
      rank === restBits + 1
        ? `The other ${restBits} bits are all 0, so the rank is ${rank}, the largest a register holds.`
        : `The other ${restBits} bits start ${bits.slice(p, p + rank)}: ${plural(zeros, 'leading zero', 'leading zeros')} before the first 1, so the rank is ${rank}.`;
    const hashStrip: StripItem[] = [{ text: hex64(h) }, { text: `index ${bits.slice(0, p)} = ${index}`, role: 'compare' }, { text: `rank ${rank}`, role: 'active' }];
    const cells = bitCells(h, p, rank);
    snap(LINE.split, `${call}: hash64 = ${hex64(h)}. Its top ${p} bits, ${bits.slice(0, p)}, pick register ${index}. ${runText}`, {
      roles: new Map([[index, 'compare' as Role]]),
      bits: cells,
      hashStrip,
      vars: [['item', item], ['index', index], ['rank', rank]],
    });

    const before = registers[index];
    const rose = rank > before;
    seen.add(item);
    if (rose) registers[index] = rank;
    const previous = est;
    est = hllEstimate(registers);
    let update: string;
    if (rose) {
      update = `Register ${index} held ${before}, less than the rank ${rank}, so it becomes ${rank}.`;
    } else if (duplicate) {
      update = `'${item}' was added before: the same hash gives the same register and rank, so register ${index} stays ${before} and nothing changes.`;
    } else {
      update = `Register ${index} holds ${before}, not less than the rank ${rank}, so it stays ${before}: '${item}' is a new item, but it leaves no trace.`;
    }
    snap(LINE.update, rose ? update : `${update} The estimate stays ${est2(est.estimate)}; the true distinct count is ${seen.size}.`, {
      roles: new Map([[index, (rose ? 'active' : 'compare') as Role]]),
      bits: cells,
      hashStrip,
      vars: [['item', item], ['index', index], ['rank', rank], ['register', registers[index]]],
    });
    if (rose) {
      const z = harmonicSum(registers);
      const rawText = `Z = sum of 2^-M[j] = ${z4(z)}, so raw = ${alpha(m)} * ${m} * ${m} / ${z4(z)} = ${est2(est.raw)}.`;
      const branch = est.linear
        ? ` That is at most 2.5 * ${m} = ${2.5 * m} and ${plural(est.zeros, 'register is', 'registers are')} 0, so the estimate is linear counting: ${m} * ln(${m} / ${est.zeros}) = ${est2(est.estimate)}.`
        : est.raw <= 2.5 * m
          ? ` That is at most 2.5 * ${m} = ${2.5 * m}, but no register is 0, so the estimate is the raw one: ${est2(est.estimate)}.`
          : ` That is more than 2.5 * ${m} = ${2.5 * m}, so the estimate is the raw one: ${est2(est.estimate)}.`;
      const switched = previous.linear && !est.linear ? ' Linear counting is over: from here on the raw estimate is used.' : '';
      snap(est.linear ? LINE.linear : LINE.raw, `${rawText}${branch} The true distinct count is ${seen.size}.${switched}`, {
        roles: new Map([[index, 'active' as Role]]),
        bits: cells,
        hashStrip,
        vars: [['Z', z4(z)], ['raw', est2(est.raw)]],
      });
    }
    steps.push({ item, hash: h, index, rank, rose, registers: [...registers], estimate: est, distinct: seen.size });
  });

  current = items.length;
  const error = (est.estimate / seen.size - 1) * 100;
  const off = Math.abs(error) < 0.05 ? 'within 0.1% of the true count' : `${Math.abs(error).toFixed(1)}% ${error < 0 ? 'below' : 'above'} the true count`;
  snap(
    undefined,
    `Done: ${plural(items.length, 'add', 'adds')}, ${plural(seen.size, 'distinct item', 'distinct items')}, estimated at ${est2(est.estimate)} ` +
      `(${est.linear ? 'linear counting' : 'the raw estimate'}), ${off}. ` +
      `With ${m} registers the standard error is about ${Math.round(104 / Math.sqrt(m))}%.`,
  );
  return { frames, steps };
}
