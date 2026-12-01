/**
 * Wavelet tree tracer, drawn with WaveletLevelsView: the levels as rows of bits.
 *
 * Mirrors Data_Structures/Non_Linear/Trees/Wavelet_Tree/Python/wavelet_tree.py:
 *
 * - alphabet = sorted(set(values)); the code of a value is its position there; height =
 *   ceil(log2(sigma)) levels (0 when sigma <= 1), and level d reads bit height - 1 - d;
 * - level 0 holds the codes in array order; the next row is _partition: in each node (a run of
 *   codes with equal bits above the current one) the codes with bit 0, in order, then those
 *   with bit 1; zeros[d][i] counts the 0 bits among positions 0..i-1 of row d;
 * - _to_child: a position p of the node [node_lo, node_hi) lands at node_lo + (zeros[p] -
 *   zeros[node_lo]) on the left, or after the left child's values, at the 1 bits before it, on
 *   the right. Every walk reads zeros[node_lo], zeros[left], zeros[right], zeros[node_hi] per
 *   level (access: zeros[node_lo], zeros[pos], zeros[node_hi] and the bit);
 * - kth_smallest, rank / count_equal (_count_code), count_range (two _count_less walks, none
 *   for code 0 or 2^height, and 0 at once when no value lies in lo..hi) and access.
 * Errors as in Python: IndexError for an index outside 0..n-1, left > right or an end outside
 * 0..n, checked first; ValueError for k outside 1..right-left+1.
 * Golden fixtures (__fixtures__/rangeQueries.json, section waveletTree) pin the alphabet, every
 * level's bits and counts, every answer or error and, per level, the counts each query read.
 *
 * Input: "[3, 1, 4, 1, 5, 9, 2, 6]; kth 2 6 3, count 1 6 2 5, rank 1 4, equal 0 7 1, access 5"
 */
import { InputError, type Frame, type Role } from '../core/types';
import type { WaveletState, WlCell, WlLink, WlNode, WlRow } from '../renderers/WaveletLevelsView';
import type { StripData, StripItem } from '../ui/molecules/Strip';
import { SYM } from '../ui/symbols';
import { opStrip, parseArrayScript } from './segmentTree';

/* ---------- input ---------- */

export type WaveletOp =
  | { kind: 'kth'; left: number; right: number; k: number }
  | { kind: 'rank'; value: number; end: number }
  | { kind: 'equal'; left: number; right: number; value: number }
  | { kind: 'count'; left: number; right: number; lo: number; hi: number }
  | { kind: 'access'; index: number };

export interface WaveletInput {
  arr: number[];
  ops: WaveletOp[];
}

export const WAVELET_LIMITS = { maxLen: 12, maxOps: 6, lo: -99, hi: 99 };

const NAMES: Record<string, WaveletOp['kind']> = {
  kth: 'kth',
  k: 'kth',
  kth_smallest: 'kth',
  rank: 'rank',
  r: 'rank',
  equal: 'equal',
  e: 'equal',
  count_equal: 'equal',
  count: 'count',
  c: 'count',
  count_range: 'count',
  access: 'access',
  a: 'access',
  get: 'access',
};

const USAGE: Record<WaveletOp['kind'], string> = {
  kth: 'kth 2 6 3 (left, right, k)',
  rank: 'rank 1 4 (value, end)',
  equal: 'equal 0 7 1 (left, right, value)',
  count: 'count 1 6 2 5 (left, right, lo, hi)',
  access: 'access 5 (index)',
};

const ARGS: Record<WaveletOp['kind'], number> = { kth: 3, rank: 2, equal: 3, count: 4, access: 1 };

export function parseWavelet(text: string): WaveletInput {
  const { values, calls } = parseArrayScript(text, { ...WAVELET_LIMITS, example: '"[3, 1, 4, 1, 5, 9, 2, 6]; kth 2 6 3, count 1 6 2 5"' });
  if (calls.length > WAVELET_LIMITS.maxOps) throw new InputError(`At most ${WAVELET_LIMITS.maxOps} queries, please (got ${calls.length}).`);
  const ops = calls.map((c): WaveletOp => {
    const kind = NAMES[c.name];
    if (!kind) throw new InputError(`Unknown query "${c.name}" in "${c.text}". Use kth, rank, equal, count or access.`);
    if (c.args.length !== ARGS[kind]) throw new InputError(`"${c.text}": write it as ${USAGE[kind]}.`);
    const a = c.args;
    if (kind === 'kth') return { kind, left: a[0], right: a[1], k: a[2] };
    if (kind === 'rank') return { kind, value: a[0], end: a[1] };
    if (kind === 'equal') return { kind, left: a[0], right: a[1], value: a[2] };
    if (kind === 'count') return { kind, left: a[0], right: a[1], lo: a[2], hi: a[3] };
    return { kind, index: a[0] };
  });
  return { arr: values, ops };
}

export function formatWaveletOp(op: WaveletOp): string {
  switch (op.kind) {
    case 'kth':
      return `kth_smallest(${op.left}, ${op.right}, ${op.k})`;
    case 'rank':
      return `rank(${op.value}, ${op.end})`;
    case 'equal':
      return `count_equal(${op.left}, ${op.right}, ${op.value})`;
    case 'count':
      return `count_range(${op.left}, ${op.right}, ${op.lo}, ${op.hi})`;
    default:
      return `access(${op.index})`;
  }
}

/* ---------- pseudocode ---------- */

export const WAVELET_CODE = [
  'WaveletTree(values): alphabet = sorted(set(values)); code = position in alphabet; height = ceil(log2(sigma))',
  '  for each level d: bits[d] = bit height - 1 - d of each code; zeros[d][i] = 0 bits before position i',
  '    next row = in each node, the codes with bit 0, in order, then those with bit 1, in order',
  '_to_child(p): z = zeros[p] - zeros[node_lo]; mid = node_lo + zeros[node_hi] - zeros[node_lo]',
  '  bit 0: p -> node_lo + z, node -> [node_lo, mid);  bit 1: p -> mid + (p - node_lo - z), node -> [mid, node_hi)',
  'kth_smallest(left, right, k): IndexError for a bad range, ValueError unless 1 <= k <= right - left + 1',
  '  each level: c = zeros[hi] - zeros[lo]; if k <= c: go left; else: k -= c, go right, set the bit of code',
  '  return alphabet[code]',
  'rank(value, end), count_equal(left, right, value): 0 if value is not in alphabet; follow its bits',
  '  return hi - lo at the bottom',
  'count_range(left, right, lo, hi): code_lo = first code >= lo, code_hi = one past the last <= hi; 0 if code_lo >= code_hi',
  '  _count_less(c): each level, if c has bit 1: count += zeros[hi] - zeros[lo]; follow the bit of c',
  '  return _count_less(code_hi) - _count_less(code_lo)',
  'access(index): each level, follow bits[d][pos]; return alphabet[code]',
];

/* ---------- the levels: the same layout as the Python code ---------- */

export interface WaveletLevels {
  n: number;
  alphabet: number[];
  height: number;
  /** codes of each row, row 0 = the array, row height = the bottom row */
  rows: number[][];
  /** the array index of the value at each position of each row */
  origin: number[][];
  bits: number[][];
  zeros: number[][];
}

/** ceil(log2(sigma)): the bits a code needs; 0 when sigma <= 1. */
export function levelsFor(sigma: number): number {
  let levels = 0;
  while (2 ** levels < sigma) levels++;
  return levels;
}

function lowerBound(sorted: number[], x: number): number {
  let lo = 0;
  let hi = sorted.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (sorted[mid] < x) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

function upperBound(sorted: number[], x: number): number {
  let lo = 0;
  let hi = sorted.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (sorted[mid] <= x) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

export function buildLevels(arr: number[]): WaveletLevels {
  const alphabet = [...new Set(arr)].sort((a, b) => a - b);
  const height = levelsFor(alphabet.length);
  const rows = [arr.map((x) => lowerBound(alphabet, x))];
  const origin = [arr.map((_, i) => i)];
  const bits: number[][] = [];
  const zeros: number[][] = [];
  for (let d = 0; d < height; d++) {
    const shift = height - 1 - d;
    const row = rows[d];
    const b = row.map((c) => (c >> shift) & 1);
    const z = [0];
    b.forEach((bit) => z.push(z[z.length - 1] + 1 - bit));
    bits.push(b);
    zeros.push(z);
    // Stable partition of every node: a node is a run of codes with equal bits above `shift`.
    const nextRow: number[] = [];
    const nextOrigin: number[] = [];
    let start = 0;
    while (start < row.length) {
      const node = row[start] >> (shift + 1);
      let end = start;
      while (end < row.length && row[end] >> (shift + 1) === node) end++;
      for (const want of [0, 1]) {
        for (let i = start; i < end; i++) {
          if (b[i] === want) {
            nextRow.push(row[i]);
            nextOrigin.push(origin[d][i]);
          }
        }
      }
      start = end;
    }
    rows.push(nextRow);
    origin.push(nextOrigin);
  }
  return { n: arr.length, alphabet, height, rows, origin, bits, zeros };
}

/* ---------- tracer ---------- */

export interface WaveletStep {
  result?: number;
  error?: 'IndexError' | 'ValueError';
  /** Per level, the indices of zeros read, in order. */
  reads?: number[][];
}

export interface WaveletRun {
  frames: Array<Frame<WaveletState>>;
  levels: WaveletLevels;
  steps: WaveletStep[];
}

const plural = (count: number, word: string) => `${count} ${count === 1 ? word : word.endsWith('y') ? `${word.slice(0, -1)}ies` : `${word}s`}`;

/** 1st, 2nd, 3rd, 4th, ..., 11th, 12th, 13th, 21st. */
export function ordinal(k: number): string {
  const tens = k % 100;
  const suffix = tens >= 11 && tens <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[k % 10] ?? 'th';
  return `${k}${suffix}`;
}

/** The binary form of a code with `width` digits ("011"); "0" for width 0. */
export function binary(code: number, width: number): string {
  return width === 0 ? '0' : code.toString(2).padStart(width, '0');
}

/** A walk's place on one level: the node [nodeLo, nodeHi) and up to two positions in it. */
interface Place {
  level: number;
  nodeLo: number;
  nodeHi: number;
  lo: number;
  hi: number;
}

export function waveletTrace(input: WaveletInput): WaveletRun {
  const { arr, ops } = input;
  const L = buildLevels(arr);
  const { n, alphabet, height } = L;
  const sigma = alphabet.length;
  const frames: Array<Frame<WaveletState>> = [];
  const steps: WaveletStep[] = [];
  const names = ops.map(formatWaveletOp);
  let current = -1;
  /** How many levels are built so far: rows 0..built are drawn, levels below `built` have bits. */
  let built = 0;

  const valueRange = (level: number, prefix: number): string => {
    const span = height - level;
    const first = prefix << span;
    const last = Math.min(((prefix + 1) << span) - 1, sigma - 1);
    return first === last ? String(alphabet[first]) : `${alphabet[first]}..${alphabet[last]}`;
  };
  /** The nodes of row d: runs of equal top-d bits (the whole row at d = 0). */
  const nodesOf = (d: number): Array<{ lo: number; hi: number; prefix: number }> => {
    const out: Array<{ lo: number; hi: number; prefix: number }> = [];
    const span = height - d;
    L.rows[d].forEach((c, i) => {
      const prefix = d === 0 ? 0 : c >> span;
      if (out.length && out[out.length - 1].prefix === prefix) out[out.length - 1].hi = i + 1;
      else out.push({ lo: i, hi: i + 1, prefix });
    });
    return out;
  };
  const nodeText = (d: number) =>
    nodesOf(d)
      .map((nd) => L.rows[d].slice(nd.lo, nd.hi).map((c) => alphabet[c]).join(', '))
      .join(' | ');

  interface Look {
    cellRoles?: Record<string, Role>;
    nodeRoles?: Record<string, Role>;
    zeroRoles?: Record<number, Record<number, Role>>;
    bands?: Record<number, { lo: number; hi: number; role?: Role }>;
    rowRoles?: Record<number, Role>;
    linkRoles?: Record<string, Role>;
    /** A level whose bits and counts are shown before the next row exists. */
    bitsOf?: number;
  }
  const picture = (look: Look = {}): Pick<WaveletState, 'rows' | 'links' | 'label'> => {
    const rows: WlRow[] = [];
    const links: WlLink[] = [];
    for (let d = 0; d <= built && d <= height; d++) {
      const hasBits = d < built || d === look.bitsOf;
      const bottom = d === height && height > 0;
      const cells: WlCell[] = L.rows[d].map((c, i) => ({
        value: alphabet[c],
        bit: hasBits ? L.bits[d][i] : undefined,
        role: look.cellRoles?.[`${d}:${i}`],
        title: `a[${L.origin[d][i]}] = ${alphabet[c]}, code ${binary(c, height)}${hasBits ? `, bit ${L.bits[d][i]} on level ${d}` : ''}`,
      }));
      const nodes: WlNode[] = nodesOf(d).map((nd) => ({ lo: nd.lo, hi: nd.hi, label: valueRange(d, nd.prefix), role: look.nodeRoles?.[`${d}:${nd.lo}`] }));
      rows.push({
        key: `r${d}`,
        title: bottom ? 'bottom' : `level ${d}`,
        sub: hasBits ? `bit ${height - 1 - d}` : undefined,
        role: look.rowRoles?.[d],
        cells,
        nodes,
        zeros: hasBits ? L.zeros[d] : undefined,
        zeroRoles: look.zeroRoles?.[d],
        band: look.bands?.[d],
      });
      if (d < built) {
        L.origin[d + 1].forEach((orig, j) => {
          const from = L.origin[d].indexOf(orig);
          links.push({ row: d, from, to: j, role: look.linkRoles?.[`${d}:${from}`] });
        });
      }
    }
    const label =
      n === 0
        ? 'Wavelet tree of an empty array: no level.'
        : `Wavelet tree of ${plural(n, 'value')}, ${plural(height, 'level')}. ` +
          rows.map((r) => `${r.title}: ${r.cells.map((c) => (c.bit === undefined ? c.value : `${c.value} bit ${c.bit}`)).join(', ')}`).join('. ');
    return { rows, links, label };
  };

  const alphabetStrip = (role?: (code: number) => Role | undefined): StripData => ({
    label: 'alphabet',
    items: sigma ? alphabet.map((v, c): StripItem => ({ text: `${binary(c, height)}: ${v}`, role: role?.(c) })) : [{ text: 'empty' }],
  });

  const snap = (line: number | undefined, caption: string, look: Look = {}, o: { vars?: Array<[string, string | number]>; note?: string; extra?: StripData[] } = {}) => {
    const strips: StripData[] = [];
    if (names.length) strips.push(opStrip(names, current));
    strips.push(alphabetStrip());
    strips.push(...(o.extra ?? []));
    const pic = picture(look);
    frames.push({
      line,
      caption,
      vars: [...(o.vars ?? []), ['n', n], ['sigma', sigma], ['height', height]],
      state: { label: pic.label, columns: n, rows: pic.rows, links: pic.links, note: o.note, strips },
    });
  };

  // ---- build
  snap(
    0,
    n === 0
      ? 'alphabet = sorted(set(values)) = []: the array is empty, so there is no code and no level.'
      : sigma === 1
        ? `alphabet = sorted(set(values)) = [${alphabet[0]}]: one distinct value, so its code 0 needs no bit and the tree has no level. Every query reads the alphabet only.`
        : `alphabet = sorted(set(values)) = [${alphabet.join(', ')}]: sigma = ${sigma} distinct values, so height = ceil(log2 ${sigma}) = ${height} and a code 0..${sigma - 1} takes ${plural(height, 'bit')}. ` +
          `Level 0 reads the top bit and each level the next one down: 0 sends a value to the smaller half of its node, 1 to the larger.`,
  );
  for (let d = 0; d < height; d++) {
    built = d;
    const shift = height - 1 - d;
    const z = L.zeros[d];
    const nodes = nodesOf(d);
    snap(
      1,
      `Level ${d} reads bit ${shift} of every code${nodes.length > 1 ? ` in each of its ${plural(nodes.length, 'node')}` : ''}: ${z[n]} of the ${plural(n, 'value')} have bit 0 and go left, ${n - z[n]} go right. ` +
        `zeros[i] counts the 0 bits before position i: [${z.join(', ')}].`,
      { bitsOf: d, rowRoles: { [d]: 'active' }, nodeRoles: Object.fromEntries(nodes.map((nd) => [`${d}:${nd.lo}`, 'active' as Role])) },
      { vars: [['level', d], ['bit', shift]] },
    );
    built = d + 1;
    const last = d + 1 === height;
    snap(
      2,
      `_partition: each node of level ${d} keeps its values with bit 0 first, then those with bit 1, each group in its order. ` +
        (last
          ? `The bottom row is the array sorted, equal values in their order in the array: ${nodeText(d + 1)}. The tree is built: ${plural(height, 'level')} of ${plural(n, 'bit')} and ${n + 1} counts each.`
          : `Level ${d + 1}: ${nodeText(d + 1)}.`),
      { rowRoles: { [d + 1]: 'active' }, linkRoles: Object.fromEntries(L.bits[d].map((_, i) => [`${d}:${i}`, 'active' as Role])) },
      { vars: [['level', d + 1]] },
    );
  }
  built = height;

  // ---- queries
  const step = (p: Place, bit: number): { place: Place; zl: number; zh: number; zn: number; zEnd: number; mid: number } => {
    const z = L.zeros[p.level];
    const zn = z[p.nodeLo];
    const zl = z[p.lo];
    const zh = z[p.hi];
    const zEnd = z[p.nodeHi];
    const mid = p.nodeLo + (zEnd - zn);
    const to = (pos: number, zp: number) => (bit === 0 ? p.nodeLo + (zp - zn) : mid + (pos - p.nodeLo - (zp - zn)));
    const place: Place = bit === 0 ? { level: p.level + 1, nodeLo: p.nodeLo, nodeHi: mid, lo: to(p.lo, zl), hi: to(p.hi, zh) } : { level: p.level + 1, nodeLo: mid, nodeHi: p.nodeHi, lo: to(p.lo, zl), hi: to(p.hi, zh) };
    return { place, zl, zh, zn, zEnd, mid };
  };
  const lands = (p: Place, s: ReturnType<typeof step>, bit: number) =>
    bit === 0
      ? `The range lands at [${p.nodeLo} + ${s.zl - s.zn}, ${p.nodeLo} + ${s.zh - s.zn}) = [${s.place.lo}, ${s.place.hi}) of the left child [${s.place.nodeLo}, ${s.place.nodeHi}).`
      : `The range lands at [${s.mid} + ${p.lo - p.nodeLo - (s.zl - s.zn)}, ${s.mid} + ${p.hi - p.nodeLo - (s.zh - s.zn)}) = [${s.place.lo}, ${s.place.hi}) of the right child [${s.place.nodeLo}, ${s.place.nodeHi}).`;
  /** The look of a walk at place p: earlier bands kept, this level's node, range and reads marked. */
  const walkLook = (trail: Place[], p: Place, cellRole: (i: number) => Role | undefined, extra: Look = {}): Look => {
    const bands: Look['bands'] = {};
    trail.forEach((t) => (bands[t.level] = { lo: t.lo, hi: t.hi, role: 'compare' }));
    bands[p.level] = { lo: p.lo, hi: p.hi, role: 'active' };
    const cellRoles: Record<string, Role> = { ...(extra.cellRoles ?? {}) };
    for (let i = p.lo; i < p.hi; i++) {
      const r = cellRole(i);
      if (r) cellRoles[`${p.level}:${i}`] = r;
    }
    const zeroRoles: Look['zeroRoles'] =
      p.level < height ? { [p.level]: { [p.nodeLo]: 'active', [p.nodeHi]: 'active', [p.lo]: 'compare', [p.hi]: 'compare' } } : {};
    return {
      bands,
      cellRoles,
      zeroRoles,
      rowRoles: { [p.level]: 'active' },
      nodeRoles: { [`${p.level}:${p.nodeLo}`]: 'active' },
      linkRoles: extra.linkRoles,
    };
  };
  const followLinks = (p: Place, bit: number): Record<string, Role> => {
    const out: Record<string, Role> = {};
    for (let i = p.lo; i < p.hi; i++) if (L.bits[p.level][i] === bit) out[`${p.level}:${i}`] = 'active';
    return out;
  };

  ops.forEach((op, qi) => {
    current = qi;
    const name = names[qi];
    const reads: number[][] = Array.from({ length: height }, () => []);
    const opVars: Array<[string, string | number]> = [['op', name]];
    const fail = (line: number, error: 'IndexError' | 'ValueError', why: string) => {
      snap(line, `${name} raises ${error}: ${why}`, {}, { vars: opVars, note: `${SYM.cross} ${error}: ${why}` });
      steps.push({ error });
    };
    const badIndex = (i: number) => (i >= 0 && i < n ? null : `index ${i} out of range for size ${n}.`);
    const badRange = (left: number, right: number) => badIndex(left) ?? badIndex(right) ?? (left > right ? `left ${left} is greater than right ${right}.` : null);
    const record = (p: Place) => reads[p.level].push(p.nodeLo, p.lo, p.hi, p.nodeHi);

    if (op.kind === 'access') {
      const err = badIndex(op.index);
      if (err) return fail(13, 'IndexError', err);
      let node = { lo: 0, hi: n };
      let pos = op.index;
      let code = 0;
      const trail: Place[] = [];
      for (let d = 0; d < height; d++) {
        const z = L.zeros[d];
        const bit = L.bits[d][pos];
        reads[d].push(node.lo, pos, node.hi);
        const zn = z[node.lo];
        const zp = z[pos];
        const mid = node.lo + (z[node.hi] - zn);
        const next = bit === 0 ? node.lo + (zp - zn) : mid + (pos - node.lo - (zp - zn));
        const p: Place = { level: d, nodeLo: node.lo, nodeHi: node.hi, lo: pos, hi: pos + 1 };
        const look = walkLook(trail, p, () => 'active', { linkRoles: { [`${d}:${pos}`]: 'active' } });
        look.zeroRoles = { [d]: { [node.lo]: 'active', [node.hi]: 'active', [pos]: 'compare' } };
        snap(
          13,
          `Level ${d}, node [${node.lo}, ${node.hi}): bits[${d}][${pos}] = ${bit}, so go ${bit ? 'right' : 'left'}. ` +
            (bit === 0
              ? `zeros[${pos}] - zeros[${node.lo}] = ${zp} - ${zn}: ${plural(zp - zn, 'zero')} before position ${pos} in the node, so it lands at ${node.lo} + ${zp - zn} = ${next}.`
              : `${pos} - ${node.lo} - (${zp} - ${zn}) leaves ${plural(pos - node.lo - (zp - zn), 'one')} before position ${pos} in the node, so it lands at ${mid} + ${pos - node.lo - (zp - zn)} = ${next}, in the right child from ${mid}.`),
          look,
          { vars: [...opVars, ['level', d], ['pos', pos]] },
        );
        trail.push(p);
        if (bit) {
          code |= 1 << (height - 1 - d);
          node = { lo: mid, hi: node.hi };
        } else node = { lo: node.lo, hi: mid };
        pos = next;
      }
      const end: Place = { level: height, nodeLo: node.lo, nodeHi: node.hi, lo: pos, hi: pos + 1 };
      const look = walkLook(trail, end, () => 'done');
      snap(
        13,
        height === 0
          ? `There is no level: every value is ${alphabet[0]}, so access(${op.index}) returns ${alphabet[0]}.`
          : `The code is ${binary(code, height)} = ${code}: access(${op.index}) returns alphabet[${code}] = ${alphabet[code]}, which is a[${op.index}].`,
        look,
        { vars: [...opVars, ['result', alphabet[code]]] },
      );
      steps.push({ result: alphabet[code], reads });
      return;
    }

    if (op.kind === 'rank') {
      if (!(op.end >= 0 && op.end <= n)) return fail(8, 'IndexError', `end ${op.end} out of range 0..${n}.`);
    } else {
      const err = badRange(op.left, op.right);
      if (err) return fail(op.kind === 'kth' ? 5 : op.kind === 'count' ? 10 : 8, 'IndexError', err);
    }
    const lo0 = op.kind === 'rank' ? 0 : op.left;
    const hi0 = op.kind === 'rank' ? op.end : op.right + 1;
    const rangeText = op.kind === 'rank' ? (op.end === 0 ? 'the empty prefix' : `a[0..${op.end - 1}]`) : `a[${op.left}..${op.right}]`;

    if (op.kind === 'kth') {
      const len = op.right - op.left + 1;
      if (!(op.k >= 1 && op.k <= len)) return fail(5, 'ValueError', `k = ${op.k}: a[${op.left}..${op.right}] has ${plural(len, 'value')}.`);
      const sorted = arr.slice(op.left, op.right + 1).sort((a, b) => a - b);
      const sortedStrip = (answer: boolean): StripData => ({
        label: `${rangeText} sorted`,
        items: sorted.map((v, j): StripItem => ({ text: String(v), role: answer && j === op.k - 1 ? 'done' : undefined })),
      });
      let p: Place = { level: 0, nodeLo: 0, nodeHi: n, lo: lo0, hi: hi0 };
      let k = op.k;
      let code = 0;
      const trail: Place[] = [];
      snap(
        5,
        `${name}: ${rangeText} is positions [${lo0}, ${hi0}) of level 0, inside the root [0, ${n}). ` +
          (height === 0 ? `There is no level: every value is ${alphabet[0]}.` : `Find the ${ordinal(k)} smallest of its ${plural(len, 'value')} by walking down ${plural(height, 'level')}.`),
        walkLook(trail, p, () => undefined),
        { vars: [...opVars, ['k', k]], extra: [sortedStrip(false)] },
      );
      for (let d = 0; d < height; d++) {
        const z = L.zeros[d];
        const c = z[p.hi] - z[p.lo];
        const bit = k <= c ? 0 : 1;
        const s = step(p, bit);
        record(p);
        const look = walkLook(trail, p, (i) => (L.bits[d][i] === 0 ? 'compare' : undefined), { linkRoles: followLinks(p, bit) });
        const shift = height - 1 - d;
        snap(
          6,
          `Level ${d}, node [${p.nodeLo}, ${p.nodeHi}): zeros[${p.hi}] - zeros[${p.lo}] = ${s.zh} - ${s.zl} = ${c} of the range ${c === 1 ? 'has' : 'have'} bit 0. ` +
            (bit === 0
              ? `k = ${k} <= ${c}, so the answer is in the smaller half: go left. `
              : `k = ${k} > ${c}, so skip them: k = ${k} - ${c} = ${k - c}, go right, and bit ${shift} of the answer's code is 1. `) +
            lands(p, s, bit),
          look,
          { vars: [...opVars, ['level', d], ['k', k], ['zeros in range', c]], extra: [sortedStrip(false)] },
        );
        trail.push(p);
        if (bit) {
          k -= c;
          code |= 1 << shift;
        }
        p = s.place;
      }
      const answer = alphabet[code];
      const look = walkLook(trail, p, (i) => (i === p.lo + k - 1 ? 'done' : undefined));
      snap(
        7,
        (height === 0 ? '' : `After ${plural(height, 'level')} the code is ${binary(code, height)} = ${code}: `) +
          `kth_smallest returns alphabet[${code}] = ${answer}. Sorted, ${rangeText} is [${sorted.join(', ')}], and its ${ordinal(op.k)} value is ${sorted[op.k - 1]}.`,
        look,
        { vars: [...opVars, ['result', answer]], extra: [sortedStrip(true)] },
      );
      steps.push({ result: answer, reads });
      return;
    }

    if (op.kind === 'rank' || op.kind === 'equal') {
      const value = op.value;
      const code = lowerBound(alphabet, value);
      if (code === sigma || alphabet[code] !== value) {
        snap(
          8,
          `${name}: ${value} is not in the array (the alphabet has no such value), so the answer is 0 without a walk.`,
          {},
          { vars: [...opVars, ['result', 0]] },
        );
        steps.push({ result: 0, reads });
        return;
      }
      let p: Place = { level: 0, nodeLo: 0, nodeHi: n, lo: lo0, hi: hi0 };
      const trail: Place[] = [];
      snap(
        8,
        `${name}: ${value} has code ${binary(code, height)} = ${code}. Follow its bits down from ${rangeText}, positions [${lo0}, ${hi0}) of level 0; the range keeps only the values that share them.`,
        walkLook(trail, p, () => undefined),
        { vars: [...opVars, ['code', code]] },
      );
      for (let d = 0; d < height; d++) {
        const shift = height - 1 - d;
        const bit = (code >> shift) & 1;
        const s = step(p, bit);
        record(p);
        const look = walkLook(trail, p, (i) => (L.bits[d][i] === bit ? 'active' : undefined), { linkRoles: followLinks(p, bit) });
        snap(
          8,
          `Level ${d}, node [${p.nodeLo}, ${p.nodeHi}): bit ${shift} of code ${code} is ${bit}, so follow the ${bit ? 'right' : 'left'} child. ` +
            `zeros[${p.lo}] = ${s.zl} and zeros[${p.hi}] = ${s.zh}, from zeros[${p.nodeLo}] = ${s.zn}. ` +
            lands(p, s, bit),
          look,
          { vars: [...opVars, ['level', d], ['code', code]] },
        );
        trail.push(p);
        p = s.place;
      }
      const count = p.hi - p.lo;
      snap(
        9,
        `At the bottom every position left in [${p.lo}, ${p.hi}) holds ${value}: ${name} returns ${p.hi} - ${p.lo} = ${count}.`,
        walkLook(trail, p, () => 'done'),
        { vars: [...opVars, ['result', count]] },
      );
      steps.push({ result: count, reads });
      return;
    }

    // count_range
    const { lo, hi } = op;
    const codeLo = lowerBound(alphabet, lo);
    const codeHi = upperBound(alphabet, hi);
    if (codeLo >= codeHi) {
      snap(
        10,
        `${name}: no value of the alphabet lies in ${lo}..${hi}${lo > hi ? ' (lo > hi, an empty value range)' : ''}: code_lo = ${codeLo} >= code_hi = ${codeHi}, so the answer is 0 without a walk.`,
        {},
        { vars: [...opVars, ['result', 0]] },
      );
      steps.push({ result: 0, reads });
      return;
    }
    const sumItems: StripItem[] = [];
    snap(
      10,
      `${name}: the values ${lo}..${hi} are the codes ${codeLo}..${codeHi - 1}, so the answer is _count_less(${codeHi}) - _count_less(${codeLo}) on [${lo0}, ${hi0}): the codes below ${codeHi} minus those below ${codeLo}.`,
      { bands: { 0: { lo: lo0, hi: hi0, role: 'active' } }, rowRoles: { 0: 'active' } },
      { vars: [...opVars, ['code_lo', codeLo], ['code_hi', codeHi]] },
    );
    const countLess = (c: number): number => {
      const label = `_count_less(${c})`;
      if (c <= 0) {
        snap(11, `${label} = 0: no code is below 0.`, {}, { vars: [...opVars, ['c', c]] });
        return 0;
      }
      if (c >= 2 ** height) {
        snap(11, `${label} = ${hi0 - lo0}: every code is below 2^${height} = ${2 ** height}, so the whole range counts without a walk.`, { bands: { 0: { lo: lo0, hi: hi0, role: 'done' } } }, { vars: [...opVars, ['c', c]] });
        return hi0 - lo0;
      }
      let p: Place = { level: 0, nodeLo: 0, nodeHi: n, lo: lo0, hi: hi0 };
      let count = 0;
      const trail: Place[] = [];
      for (let d = 0; d < height; d++) {
        const shift = height - 1 - d;
        const bit = (c >> shift) & 1;
        const s = step(p, bit);
        record(p);
        const zerosHere = s.zh - s.zl;
        const look = walkLook(trail, p, (i) => (bit === 1 && L.bits[d][i] === 0 ? 'done' : L.bits[d][i] === bit ? 'active' : undefined), { linkRoles: followLinks(p, bit) });
        const before = count;
        if (bit) count += zerosHere;
        snap(
          11,
          `${label}, level ${d}: bit ${shift} of ${c} = ${binary(c, height)} is ${bit}. ` +
            (bit
              ? `The ${plural(zerosHere, 'value')} of the range with bit 0 (zeros[${p.hi}] - zeros[${p.lo}] = ${s.zh} - ${s.zl}) ${zerosHere === 1 ? 'has a smaller code' : 'have smaller codes'}: count = ${before} + ${zerosHere} = ${count}. Go right. `
              : `Values with bit 1 here are larger, and those with bit 0 are not decided yet: nothing counts. Go left. `) +
            lands(p, s, bit),
          look,
          { vars: [...opVars, ['c', c], ['level', d], ['count', count]] },
        );
        trail.push(p);
        p = s.place;
      }
      snap(11, `${label} = ${count}.`, walkLook(trail, p, () => undefined), { vars: [...opVars, ['c', c], ['count', count]] });
      return count;
    };
    const above = countLess(codeHi);
    sumItems.push({ text: `below ${codeHi}: ${above}`, role: 'done' });
    const below = countLess(codeLo);
    sumItems.push({ text: `below ${codeLo}: ${below}`, role: 'done' });
    const result = above - below;
    const inRange = arr.slice(op.left, op.right + 1).filter((v) => lo <= v && v <= hi);
    const countedCells: Record<string, Role> = {};
    for (let i = op.left; i <= op.right; i++) if (lo <= arr[i] && arr[i] <= hi) countedCells[`0:${i}`] = 'done';
    snap(
      12,
      `${name} returns ${above} - ${below} = ${result}` + (result ? `: the values ${inRange.join(', ')} of ${rangeText}.` : '.'),
      { bands: { 0: { lo: lo0, hi: hi0, role: 'done' } }, cellRoles: countedCells },
      { vars: [...opVars, ['result', result]], extra: [{ label: 'Counts', items: sumItems }] },
    );
    steps.push({ result, reads });
  });

  current = ops.length;
  snap(
    undefined,
    n === 0
      ? `Done: ${plural(ops.length, 'query')} on an empty array.`
      : `Done: ${plural(ops.length, 'query')} on ${plural(height, 'level')}. A walk reads at most 4 prefix counts per level, whatever n is.`,
  );
  return { frames, levels: L, steps };
}
