/**
 * Count-Min Sketch tracer: depth rows of width counters, with the plain or the conservative update.
 *
 * Mirrors Data_Structures/Hashing/Count_Min_Sketch/Python/count_min_sketch.py:
 *   fnv1a64(data, s): h = 0xcbf29ce484222325 ^ s; for each byte b: h = (h ^ b) * 0x100000001b3 mod 2^64
 *   mix64(z): SplitMix64's finalizer; hash64(data, s) = mix64(fnv1a64(data, s))
 *   row_seeds(seed, depth): the first depth outputs of SplitMix64 started at seed
 *   columns(item) = [hash64(utf8(item), s) % width for s in row_seeds]
 *   add: counter += count in every row; add_conservative: counter = max(counter, min + count)
 *   estimate: the minimum of the item's counters
 * The 64-bit arithmetic runs on BigInt, so the columns are exactly Python's. Golden fixtures
 * (__fixtures__/hashing.json, section countMin) pin the hashes, the row seeds and every column,
 * counter, total and estimate of the Python sketch after each operation.
 *
 * Input: "w 8, d 3, seed 0; add cat 3, add ant 2, add emu, add yak, query ant, query ape"
 */
import { InputError, type Frame, type Role } from '../core/types';
import type { CountMinState, CounterView } from '../renderers/CountMinGrid';
import type { StripItem } from '../ui/molecules/Strip';
import { scriptSegments } from './hashTable';

const MASK64 = (1n << 64n) - 1n;
const FNV_OFFSET = 0xcbf29ce484222325n;
const FNV_PRIME = 0x100000001b3n;
const GOLDEN_GAMMA = 0x9e3779b97f4a7c15n;

/** 64-bit FNV-1a of the bytes, started at the offset basis XOR seed. */
export function fnv1a64(bytes: Uint8Array, seed: bigint): bigint {
  let h = FNV_OFFSET ^ seed;
  for (const b of bytes) h = ((h ^ BigInt(b)) * FNV_PRIME) & MASK64;
  return h;
}

/** SplitMix64's finalizer. */
export function mix64(z: bigint): bigint {
  z = ((z ^ (z >> 30n)) * 0xbf58476d1ce4e5b9n) & MASK64;
  z = ((z ^ (z >> 27n)) * 0x94d049bb133111ebn) & MASK64;
  return z ^ (z >> 31n);
}

export function hash64(bytes: Uint8Array, seed: bigint): bigint {
  return mix64(fnv1a64(bytes, seed));
}

/** The first depth outputs of SplitMix64 started at seed: one seed per row. */
export function rowSeeds(seed: bigint, depth: number): bigint[] {
  const out: bigint[] = [];
  let state = seed;
  for (let r = 0; r < depth; r++) {
    state = (state + GOLDEN_GAMMA) & MASK64;
    out.push(mix64(state));
  }
  return out;
}

const utf8 = (text: string) => new TextEncoder().encode(text);

/** columns(item): the hash of each row and the column it gives. */
export function cmsColumns(item: string, width: number, seeds: bigint[]): Array<{ hash: bigint; col: number }> {
  const bytes = utf8(item);
  return seeds.map((s) => {
    const hash = hash64(bytes, s);
    return { hash, col: Number(hash % BigInt(width)) };
  });
}

export const hex64 = (v: bigint) => `0x${v.toString(16).padStart(16, '0')}`;

export type CmsMode = 'plain' | 'conservative';
export type CmsOp = { kind: 'add'; item: string; count: number } | { kind: 'query'; item: string };

export interface CmsInput {
  width: number;
  depth: number;
  seed: bigint;
  ops: CmsOp[];
}

export const CMS_LIMITS = { maxWidth: 16, maxDepth: 5, maxOps: 20, maxCount: 99, maxTotal: 999 };

const ITEM = /^[A-Za-z0-9_-]{1,8}$/;

export function parseCountMin(text: string): CmsInput {
  let width: number | undefined;
  let depth: number | undefined;
  let seed: bigint | undefined;
  const ops: CmsOp[] = [];
  for (const segment of scriptSegments(text)) {
    // "w 8", "width 8", "d 3", "depth 3", "seed 7" (a segment may hold several: "w 8 d 3")
    const settings = [...segment.matchAll(/(?:^|\s)(w|width|d|depth|seed)\s*[:=]?\s*(-?\d+)(?=\s|$)/gi)];
    if (settings.length > 0 && settings.map((m) => m[0]).join('').replace(/\s+/g, '') === segment.replace(/\s+/g, '')) {
      for (const m of settings) {
        const name = m[1].toLowerCase();
        if (name === 'seed') {
          const value = BigInt(m[2]);
          if (value < 0n || value > MASK64) throw new InputError(`The constructor raises ValueError for seed ${m[2]}: it must be from 0 to 2^64 - 1.`);
          seed = value;
          continue;
        }
        const value = Number(m[2]);
        const full = name.startsWith('w') ? 'width' : 'depth';
        if (value < 1) throw new InputError(`The constructor raises ValueError for ${full} = ${value}: it must be at least 1.`);
        const max = full === 'width' ? CMS_LIMITS.maxWidth : CMS_LIMITS.maxDepth;
        if (value > max) throw new InputError(`The ${full} goes up to ${max} here, so every counter fits (got ${value}).`);
        if (full === 'width') width = value;
        else depth = value;
      }
      continue;
    }
    const m = segment.match(/^(add|a|query|q|estimate|est)\s*(?:\(\s*['"]?([^'"(),\s]*)['"]?\s*(?:,\s*(-?\d+)\s*)?\)|\s+['"]?([^'"\s]+?)['"]?(?:\s+(-?\d+))?)$/i);
    if (!m) throw new InputError(`Cannot read "${segment}". Write "w 8, d 3" for the size, then operations like "add cat 3" or "query cat".`);
    const item = m[2] ?? m[4];
    if (!ITEM.test(item)) throw new InputError(`Items are 1 to 8 letters, digits, "_" or "-" (got "${item}").`);
    const kind = m[1].toLowerCase();
    const countText = m[3] ?? m[5];
    if (kind === 'add' || kind === 'a') {
      const count = countText === undefined ? 1 : Number(countText);
      if (count < 0) throw new InputError(`add raises ValueError for the count ${count}: a sketch cannot take counts back.`);
      if (count > CMS_LIMITS.maxCount) throw new InputError(`Counts go up to ${CMS_LIMITS.maxCount} here (got ${count}).`);
      ops.push({ kind: 'add', item, count });
    } else {
      if (countText !== undefined) throw new InputError(`A query takes only the item: "query ${item}".`);
      ops.push({ kind: 'query', item });
    }
  }
  if (ops.length === 0) throw new InputError('Add at least one operation, for example "w 8, d 3; add cat 3, query cat".');
  if (ops.length > CMS_LIMITS.maxOps) throw new InputError(`At most ${CMS_LIMITS.maxOps} operations, please (got ${ops.length}).`);
  const total = ops.reduce((s, op) => s + (op.kind === 'add' ? op.count : 0), 0);
  if (total > CMS_LIMITS.maxTotal) throw new InputError(`The counts add up to ${total}; keep N at ${CMS_LIMITS.maxTotal} or less so every counter fits its cell.`);
  return { width: width ?? 8, depth: depth ?? 3, seed: seed ?? 0n, ops };
}

export function formatCmsOp(op: CmsOp, mode: CmsMode): string {
  if (op.kind === 'query') return `estimate('${op.item}')`;
  return `${mode === 'plain' ? 'add' : 'add_conservative'}('${op.item}', ${op.count})`;
}

export const CMS_PLAIN_CODE = [
  '__init__(width, depth, seed):',
  '  row_seeds = first depth outputs of SplitMix64(seed); table = zeros',
  'columns(item):',
  '  return [hash64(utf8(item), s) % width for s in row_seeds]',
  'add(item, count):',
  '  for row, col in enumerate(columns(item)):',
  '    table[row][col] += count',
  '  total += count',
  'estimate(item):',
  '  return min(table[row][col] for row, col in enumerate(columns(item)))',
];

export const CMS_CONSERVATIVE_CODE = [
  '__init__(width, depth, seed):',
  '  row_seeds = first depth outputs of SplitMix64(seed); table = zeros',
  'columns(item):',
  '  return [hash64(utf8(item), s) % width for s in row_seeds]',
  'add_conservative(item, count):',
  '  cols = columns(item)',
  '  target = min(table[row][col] for row, col in enumerate(cols)) + count',
  '  for row, col in enumerate(cols):',
  '    if table[row][col] < target: table[row][col] = target',
  '  total += count',
  'estimate(item):',
  '  return min(table[row][col] for row, col in enumerate(columns(item)))',
];

const LINES = {
  plain: { init: 1, columns: 3, write: 6, total: 7, estimate: 9 },
  conservative: { init: 1, columns: 3, target: 6, write: 8, total: 9, estimate: 11 },
};

export interface CmsStep {
  op: CmsOp;
  columns: number[];
  /** query: the estimate; add: null. */
  estimate: number | null;
  /** The counters after the operation, one array per row. */
  table: number[][];
  total: number;
}

export interface CmsRun {
  frames: Array<Frame<CountMinState>>;
  steps: CmsStep[];
  seeds: bigint[];
}

const quote = (s: string) => `'${s}'`;

/** "'a'", "'a' and 'b'", "'a', 'b' and 'c'". */
function listItems(items: string[]): string {
  const q = items.map(quote);
  return q.length <= 1 ? q.join('') : `${q.slice(0, -1).join(', ')} and ${q[q.length - 1]}`;
}

/** epsilon = e / width to 2 decimals, and the bound epsilon * N to 2 decimals. */
export const epsilonText = (width: number) => (Math.E / width).toFixed(2);
/** e / width * N never is a whole number, but it comes within 7e-5 of one (width 16, N 465), so
 * a bound that would print as a whole number gets more digits: "79.0001", never "79.00". */
export function boundText(width: number, total: number): string {
  const bound = (Math.E / width) * total;
  let digits = 2;
  while (total > 0 && digits < 8 && Number.isInteger(Number(bound.toFixed(digits)))) digits++;
  return bound.toFixed(digits);
}
export const deltaText = (depth: number) => Math.exp(-depth).toFixed(3);

export function countMinTrace({ width, depth, seed, ops }: CmsInput, mode: CmsMode): CmsRun {
  const L = LINES[mode];
  const seeds = rowSeeds(seed, depth);
  const table = Array.from({ length: depth }, () => new Array<number>(width).fill(0));
  /** The plain sketch of the same stream, so the conservative tab can compare. */
  const plain = Array.from({ length: depth }, () => new Array<number>(width).fill(0));
  const truth = new Map<string, number>();
  /** Which items with a positive count landed on each counter (in the order they came). */
  const holders: string[][][] = Array.from({ length: depth }, () => Array.from({ length: width }, () => []));
  let total = 0;
  let current = -1;
  const frames: Array<Frame<CountMinState>> = [];
  const steps: CmsStep[] = [];

  const opStrip = () => ({
    label: 'Operations',
    items: ops.map((op, i): StripItem => ({ text: formatCmsOp(op, mode), role: i === current ? 'active' : undefined })),
  });
  const truthStrip = () => ({
    label: 'True counts',
    items: truth.size ? [...truth].map(([item, n]) => ({ text: `${item} ${n}` })) : [{ text: 'nothing added yet' }],
  });

  const snap = (
    line: number | undefined,
    caption: string,
    o: { roles?: Map<string, Role>; columns?: StripItem[]; vars?: Array<[string, string | number]> } = {},
  ) => {
    const rows: CounterView[][] = table.map((row, r) => row.map((value, c) => ({ value, role: o.roles?.get(`${r},${c}`) ?? (value > 0 ? 'done' : undefined) })));
    frames.push({
      line,
      caption,
      vars: [...(o.vars ?? []), ['N (total)', total], ['width x depth', `${width} x ${depth}`]],
      state: {
        label: `Count-Min Sketch, ${depth} row${depth === 1 ? '' : 's'} of ${width} counter${width === 1 ? '' : 's'}, N = ${total}: ${table.map((row, r) => `row ${r}: ${row.join(' ')}`).join('; ')}`,
        rows,
        strips: [...(o.columns ? [{ label: 'Columns', items: o.columns }] : []), truthStrip(), opStrip()],
      },
    });
  };

  snap(
    L.init,
    `CountMinSketch(${width}, ${depth}, seed ${seed}): ${depth} row${depth === 1 ? '' : 's'} of ${width} counter${width === 1 ? '' : 's'}, all 0. ` +
      (depth === 1 ? `The row hashes with the first output of SplitMix64 started at ${seed}. ` : `Each row hashes with its own seed, the next output of SplitMix64 started at ${seed}. `) +
      `epsilon = e / ${width} = ${epsilonText(width)} and delta = e^-${depth} = ${deltaText(depth)}: ` +
      `an estimate is at most epsilon * N too high with probability at least ${(1 - Math.exp(-depth)).toFixed(3)}.`,
  );

  ops.forEach((op, n) => {
    current = n;
    const name = formatCmsOp(op, mode);
    const hs = cmsColumns(op.item, width, seeds);
    const cols = hs.map((h) => h.col);
    const key = (r: number) => `${r},${cols[r]}`;
    const tokens = (role: (r: number) => Role | undefined): StripItem[] => cols.map((c, r) => ({ text: `row ${r}: ${c}`, role: role(r) }));
    const reading = (r: number) => `row ${r} [${cols[r]}] = ${table[r][cols[r]]}`;
    const first = `Row 0: hash64 = ${hex64(hs[0].hash)}, and ${hex64(hs[0].hash)} % ${width} = ${cols[0]}`;
    const allRoles = (role: Role) => new Map(cols.map((_, r) => [key(r), role]));
    const truthOf = truth.get(op.item) ?? 0;

    if (op.kind === 'add') {
      snap(
        L.columns,
        `${name}: hash the UTF-8 bytes of '${op.item}' once per row, each row with its own seed. ${first}. ` +
          `Columns: ${cols.join(', ')}.`,
        { roles: allRoles('compare'), columns: tokens(() => 'compare'), vars: [['op', name], ['columns', cols.join(', ')]] },
      );
      truth.set(op.item, truthOf + op.count);
      cols.forEach((c, r) => {
        plain[r][c] += op.count;
        if (op.count > 0 && !holders[r][c].includes(op.item)) holders[r][c].push(op.item);
      });

      if (mode === 'plain') {
        cols.forEach((c, r) => {
          const before = table[r][c];
          table[r][c] += op.count;
          const roles = allRoles('compare');
          for (let j = 0; j < r; j++) roles.set(key(j), 'done');
          roles.set(key(r), 'active');
          const others = holders[r][c].filter((x) => x !== op.item);
          const last = r === depth - 1;
          if (last) total += op.count;
          snap(
            last ? L.total : L.write,
            `Row ${r}, column ${c}: ${before} + ${op.count} = ${table[r][c]}.` +
              (others.length ? ` This counter also holds ${listItems(others)}, so it is more than '${op.item}' alone.` : '') +
              (last ? ` '${op.item}' is counted in ${depth === 1 ? 'its one row' : `all ${depth} rows`}, and N = ${total}.` : ''),
            { roles, columns: tokens((j) => (j < r ? 'done' : j === r ? 'active' : 'compare')), vars: [['op', name], ['row', r], ['column', c]] },
          );
        });
      } else {
        const values = cols.map((c, r) => table[r][c]);
        const m = Math.min(...values);
        const target = m + op.count;
        snap(
          LINES.conservative.target,
          `The smallest of its counters is min(${values.join(', ')}) = ${m}, so '${op.item}' is estimated at ${m} before this update, ` +
            `and target = ${m} + ${op.count} = ${target}. Only counters below ${target} change.`,
          { roles: allRoles('compare'), columns: tokens(() => 'compare'), vars: [['op', name], ['min', m], ['target', target]] },
        );
        cols.forEach((c, r) => {
          const before = table[r][c];
          const raise = before < target;
          if (raise) table[r][c] = target;
          const roles = allRoles('compare');
          for (let j = 0; j < r; j++) roles.set(key(j), 'done');
          roles.set(key(r), 'active');
          const last = r === depth - 1;
          if (last) total += op.count;
          const others = holders[r][c].filter((x) => x !== op.item);
          snap(
            last ? L.total : L.write,
            (raise
              ? `Row ${r}, column ${c}: ${before} < ${target}, so it becomes ${target}.`
              : `Row ${r}, column ${c}: ${before} is not below ${target}, so it stays ${before}` +
                (others.length ? `; it already holds counts of ${listItems(others)}.` : '.')) +
              (last ? ` Done: the estimate of '${op.item}' rose by exactly ${op.count}, and N = ${total}.` : ''),
            { roles, columns: tokens((j) => (j < r ? 'done' : j === r ? 'active' : 'compare')), vars: [['op', name], ['row', r], ['column', c], ['target', target]] },
          );
        });
      }
      steps.push({ op, columns: cols, estimate: null, table: table.map((row) => [...row]), total });
      return;
    }

    // estimate(item)
    const values = cols.map((c, r) => table[r][c]);
    const est = Math.min(...values);
    const minRow = values.indexOf(est);
    snap(
      L.columns,
      `${name}: hash '${op.item}' once per row, as add does. ${first}. Its counters: ${cols.map((_, r) => reading(r)).join(', ')}.`,
      { roles: allRoles('compare'), columns: tokens(() => 'compare'), vars: [['op', name], ['columns', cols.join(', ')]] },
    );
    const over = est - truthOf;
    const roles = allRoles('compare');
    roles.set(key(minRow), over > 0 ? 'bad' : 'good');
    const added =
      truthOf > 0
        ? `The true count of '${op.item}' is ${truthOf}`
        : truth.has(op.item)
          ? `'${op.item}' was added with a count of 0, so its true count is 0`
          : `'${op.item}' was never added, so its true count is 0`;
    let why = '';
    if (over === 0) {
      why = truthOf > 0 ? ` The estimate is exact.` : ' The estimate is exact: some row has nothing in its counter.';
    } else if (mode === 'plain') {
      const perRow = cols.map((c, r) => `row ${r}: ${listItems(holders[r][c].filter((x) => x !== op.item))}`);
      why = ` The estimate is ${over} too high: every row's counter also holds other items (${perRow.join('; ')}).`;
    } else {
      why = ` The estimate is ${over} too high: other items raised every one of its counters.`;
    }
    const plainEst = Math.min(...cols.map((c, r) => plain[r][c]));
    const compare = mode === 'conservative' ? ` The plain update gives ${plainEst} on this stream.` : '';
    const bound = boundText(width, total);
    const boundNote =
      over === 0
        ? ''
        : over <= (Math.E / width) * total
          ? ` That is within epsilon * N = e / ${width} * ${total} = ${bound}.`
          : ` That is more than epsilon * N = e / ${width} * ${total} = ${bound}, a miss the bound allows with probability at most delta = ${deltaText(depth)}.`;
    snap(L.estimate, `estimate = min(${values.join(', ')}) = ${est}. ${added}.${why}${boundNote}${compare}`, {
      roles,
      columns: cols.map((c, r) => ({ text: `row ${r}: ${c}${r === minRow ? ', the minimum' : ''}`, role: 'compare' as Role })),
      vars: [['op', name], ['estimate', est], ['true count', truthOf]],
    });
    steps.push({ op, columns: cols, estimate: est, table: table.map((row) => [...row]), total });
  });

  current = ops.length;
  snap(
    undefined,
    `Done: N = ${total} in ${width * depth} counter${width * depth === 1 ? '' : 's'}. Every estimate is at least the true count, ` +
      `and at most epsilon * N = ${boundText(width, total)} too high with probability at least ${(1 - Math.exp(-depth)).toFixed(3)}.`,
  );
  return { frames, steps, seeds };
}
