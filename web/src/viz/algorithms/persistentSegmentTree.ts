/**
 * Persistent segment tree tracers, drawn with PersistentTreeView: the versions side by side.
 *
 * Mirrors Data_Structures/Non_Linear/Trees/Persistent_Segment_Tree/Python/persistent_segment_tree.py,
 * with the same node layout: the parallel lists left, right and total, node 0 the shared empty
 * node (its children are itself, its total 0), roots[v] the root of version v, and the nodes
 * numbered in the order they are made, children before their parent. size is the smallest power
 * of two >= n (1 for an empty array) and height = log2(size).
 *
 * - _build(lo, hi): padding (lo >= n) and a zero leaf are node 0, a block whose two children are
 *   node 0 is node 0, and any other block gets a node, children first.
 * - update(version, index, value): _copy_path makes the leaf (0, 0, value), then one node per
 *   level on the way back up, each keeping the old child that is off the path: height + 1 nodes.
 *   add(version, index, delta) is update(version, index, get(version, index) + delta).
 * - query(version, left, right): _range_sum gives 0 for node 0 or a block outside the range, the
 *   total of a block inside it, and otherwise asks both children, left first.
 * - RangeKthSmallest: values = the sorted distinct values, version 0 = root 0 and version i + 1 =
 *   add(i, rank(a[i]), 1); kth_smallest walks roots[right + 1] and roots[left] down together,
 *   reading total[left[newer]] and total[left[older]] on each level.
 * Errors as in Python: IndexError for a bad version, a bad index or left > right, checked before
 * anything is made; ValueError for k outside 1..right-left+1.
 * Golden fixtures (__fixtures__/rangeQueries.json, sections persistentSegmentTree and
 * persistentKth) pin every node, root, result, error, query call and k-th read.
 *
 * Inputs: "[1, 3, 5, 7]; update 0 2 10, update 0 0 4, query 1 0 3"
 *         "[3, 1, 4, 1, 5, 9, 2, 6]; kth 2 6 3, kth 1 3 2"
 */
import { InputError, type Frame, type Role } from '../core/types';
import type { PersistentTreeState, PstBlock, PstPanel } from '../renderers/PersistentTreeView';
import type { StripData, StripItem } from '../ui/molecules/Strip';
import { SYM } from '../ui/symbols';
import { floorDiv, opStrip, parseArrayScript } from './segmentTree';

/* ---------- the node store: the same layout as the Python code ---------- */

export class PstNodes {
  left: number[] = [0];
  right: number[] = [0];
  total: number[] = [0];
  roots: number[] = [];
  size = 1;
  height = 0;

  constructor(readonly n: number) {
    while (this.size < n) {
      this.size *= 2;
      this.height += 1;
    }
  }

  get count(): number {
    return this.total.length;
  }

  newNode(left: number, right: number, total: number): number {
    this.left.push(left);
    this.right.push(right);
    this.total.push(total);
    return this.total.length - 1;
  }

  /** The nodes from `start` on, as (left, right, total). */
  triples(start: number): number[][] {
    const out: number[][] = [];
    for (let i = start; i < this.count; i++) out.push([this.left[i], this.right[i], this.total[i]]);
    return out;
  }
}

const midOf = (lo: number, hi: number) => floorDiv(lo + hi, 2);
const slotKey = (row: number, lo: number) => `${row}:${lo}`;
const plural = (count: number, word: string) => `${count} ${count === 1 ? word : word.endsWith('y') ? `${word.slice(0, -1)}ies` : `${word}s`}`;

interface PanelSpec {
  key: string;
  title: string;
  sub?: string;
  role?: Role;
  /** The node drawn at the top, and its slot (the whole tree when omitted); null draws nothing. */
  root: number | null;
  at?: { row: number; lo: number; hi: number };
  roles?: Record<string, Role>;
  band?: PstPanel['band'];
}

/**
 * Panels left to right. A node is drawn in full in the first panel that reaches it; a later panel
 * draws it dashed with its badge only, and nothing below it. Node 0 is always a dashed "#0".
 */
function drawPanels(t: PstNodes, specs: PanelSpec[], unit: string): PstPanel[] {
  const drawn = new Set<number>();
  return specs.map((spec) => {
    const blocks: PstBlock[] = [];
    const visit = (node: number, row: number, lo: number, hi: number) => {
      const key = slotKey(row, lo);
      const role = spec.roles?.[key];
      if (node === 0) {
        blocks.push({ key, row, lo, hi, badge: '#0', dashed: true, role, title: `node 0, the shared empty node: ${unit} ${lo}..${hi} are all 0` });
        return;
      }
      if (drawn.has(node)) {
        blocks.push({ key, row, lo, hi, badge: `#${node}`, dashed: true, role, title: `node ${node}, shared: drawn in full in an earlier panel` });
        return;
      }
      drawn.add(node);
      blocks.push({
        key,
        row,
        lo,
        hi,
        value: t.total[node],
        badge: `#${node}`,
        role,
        title: `node ${node}: left ${t.left[node]}, right ${t.right[node]}, total ${t.total[node]} over ${unit} ${lo}..${hi}`,
      });
      if (lo < hi) {
        const mid = midOf(lo, hi);
        visit(t.left[node], row + 1, lo, mid);
        visit(t.right[node], row + 1, mid + 1, hi);
      }
    };
    if (spec.root !== null) {
      const at = spec.at ?? { row: 0, lo: 0, hi: t.size - 1 };
      visit(spec.root, at.row, at.lo, at.hi);
    }
    return { key: spec.key, title: spec.title, sub: spec.sub, role: spec.role, blocks, band: spec.band };
  });
}

/** The slots of the path from the root to the leaf of `index`, top first. */
function pathSlots(t: PstNodes, index: number): Array<{ row: number; lo: number; hi: number }> {
  const out: Array<{ row: number; lo: number; hi: number }> = [];
  let lo = 0;
  let hi = t.size - 1;
  for (let row = 0; ; row++) {
    out.push({ row, lo, hi });
    if (lo === hi) return out;
    const mid = midOf(lo, hi);
    if (index <= mid) hi = mid;
    else lo = mid + 1;
  }
}

/** The nodes on the path from `root` to the leaf of `index`, top first. */
function pathNodes(t: PstNodes, root: number, index: number): number[] {
  const out = [root];
  let node = root;
  let lo = 0;
  let hi = t.size - 1;
  while (lo < hi) {
    const mid = midOf(lo, hi);
    if (index <= mid) {
      node = t.left[node];
      hi = mid;
    } else {
      node = t.right[node];
      lo = mid + 1;
    }
    out.push(node);
  }
  return out;
}

const rolesOf = (slots: Array<{ row: number; lo: number }>, role: Role): Record<string, Role> =>
  Object.fromEntries(slots.map((s) => [slotKey(s.row, s.lo), role]));

/* ---------- the persistent tree of sums: input ---------- */

export type PstOp =
  | { kind: 'update'; version: number; index: number; value: number }
  | { kind: 'add'; version: number; index: number; value: number }
  | { kind: 'query'; version: number; left: number; right: number }
  | { kind: 'get'; version: number; index: number };

export interface PstInput {
  arr: number[];
  ops: PstOp[];
}

export const PST_LIMITS = { maxLen: 8, maxOps: 8, maxUpdates: 4, lo: -99, hi: 99 };

const PST_NAMES: Record<string, PstOp['kind']> = { update: 'update', u: 'update', set: 'update', add: 'add', a: 'add', query: 'query', q: 'query', sum: 'query', get: 'get', g: 'get' };

export function parsePersistent(text: string): PstInput {
  const { values, calls } = parseArrayScript(text, { ...PST_LIMITS, example: '"[1, 3, 5, 7]; update 0 2 10, update 0 0 4, query 1 0 3"' });
  if (calls.length > PST_LIMITS.maxOps) throw new InputError(`At most ${PST_LIMITS.maxOps} operations, please (got ${calls.length}).`);
  const ops = calls.map((c): PstOp => {
    const kind = PST_NAMES[c.name];
    if (!kind) throw new InputError(`Unknown operation "${c.name}" in "${c.text}". Use update v i value, add v i delta, query v l r or get v i.`);
    const want = kind === 'get' ? 2 : 3;
    if (c.args.length !== want) {
      const usage = { update: 'update 0 2 10 (version, index, value)', add: 'add 0 2 5 (version, index, delta)', query: 'query 1 0 3 (version, left, right)', get: 'get 1 2 (version, index)' }[kind];
      throw new InputError(`"${c.text}": write it as ${usage}.`);
    }
    const [version, a, b] = c.args;
    if (kind === 'update' || kind === 'add') return { kind, version, index: a, value: b };
    return kind === 'query' ? { kind, version, left: a, right: b } : { kind, version, index: a };
  });
  const updates = ops.filter((o) => o.kind === 'update' || o.kind === 'add').length;
  if (updates > PST_LIMITS.maxUpdates) throw new InputError(`At most ${PST_LIMITS.maxUpdates} updates and adds, so every version fits side by side (got ${updates}).`);
  return { arr: values, ops };
}

export function formatPstOp(op: PstOp): string {
  if (op.kind === 'query') return `query(${op.version}, ${op.left}, ${op.right})`;
  if (op.kind === 'get') return `get(${op.version}, ${op.index})`;
  return `${op.kind}(${op.version}, ${op.index}, ${op.value})`;
}

/* ---------- the persistent tree of sums: pseudocode ---------- */

export const PST_CODE = [
  'PersistentSegmentTree(values): left = right = total = [0]   # node 0: the empty node',
  '  roots = [_build(values, 0, size - 1)]                     # version 0',
  '_build(lo, hi): padding (lo >= n) or a zero leaf -> 0; leaf -> _new_node(0, 0, values[lo])',
  '  l = _build(lo, mid); r = _build(mid + 1, hi); if l == r == 0: return 0',
  '  return _new_node(l, r, total[l] + total[r])',
  'update(version, index, value): check version and index (IndexError)',
  '  roots.append(_copy_path(roots[version], 0, size - 1, index, value)); return len(roots) - 1',
  '_copy_path(node, lo, hi): if lo == hi: return _new_node(0, 0, value)',
  '  if index <= mid: child = _copy_path(left[node], lo, mid); kept = right[node]',
  '  else: child = _copy_path(right[node], mid + 1, hi); kept = left[node]',
  '  return _new_node(child and kept in their order, total[child] + total[kept])',
  'add(version, index, delta): return update(version, index, get(version, index) + delta)',
  'query(version, left, right): checks (IndexError); return _range_sum(roots[version], 0, size - 1)',
  '_range_sum(node, lo, hi): if node == 0 or the block is outside left..right: return 0',
  '  if left <= lo and hi <= right: return total[node]',
  '  return _range_sum(left[node], lo, mid) + _range_sum(right[node], mid + 1, hi)',
  'get(version, index): walk down from roots[version] to the leaf; return total[node]',
];

/* ---------- the persistent tree of sums: tracer ---------- */

export interface PstStep {
  result?: number;
  error?: 'IndexError';
  /** The nodes the operation made, as (left, right, total), in order. */
  made: number[][];
  /** query: every _range_sum call as (node, lo, hi), in order. */
  calls?: number[][];
}

export interface PstRun {
  frames: Array<Frame<PersistentTreeState>>;
  nodes: PstNodes;
  build: { nodes: number[][]; root: number };
  steps: PstStep[];
}

export function persistentTrace(input: PstInput): PstRun {
  const { arr, ops } = input;
  const t = new PstNodes(arr.length);
  const n = t.n;
  const frames: Array<Frame<PersistentTreeState>> = [];
  const steps: PstStep[] = [];
  const names = ops.map(formatPstOp);
  let current = -1;
  const colLabels = Array.from({ length: t.size }, (_, i) => (i < n ? String(i) : '-'));

  const versionsStrip = (active: number[] = []): StripData => ({
    label: 'Versions',
    items: t.roots.length ? t.roots.map((r, v): StripItem => ({ text: `v${v}: root #${r}`, role: active.includes(v) ? 'active' : undefined })) : [{ text: 'none yet' }],
  });

  const snap = (
    line: number | undefined,
    caption: string,
    panels: PstPanel[],
    o: { vars?: Array<[string, string | number]>; note?: string; active?: number[]; sum?: StripItem[] } = {},
  ) => {
    const strips: StripData[] = [opStrip(names, current), versionsStrip(o.active)];
    if (o.sum) strips.push({ label: 'Sum', items: o.sum.length ? o.sum : [{ text: 'nothing added yet' }] });
    const shown = panels.map((p) => `${p.title}${p.sub ? ` (${p.sub})` : ''}: ${p.blocks.map((b) => (b.value === undefined ? `${b.badge} shared` : `${b.badge} = ${b.value}`)).join(', ')}`);
    frames.push({
      line,
      caption,
      vars: [...(o.vars ?? []), ['n', n], ['size', t.size], ['height', t.height], ['nodes', t.count], ['versions', t.roots.length]],
      state: {
        label: `Persistent segment tree over ${plural(n, 'position')}. ${shown.join('. ')}`,
        columns: t.size,
        rows: t.height + 1,
        colLabels,
        colTitle: 'index',
        panels,
        note: o.note,
        strips,
      },
    });
  };

  const versionPanel = (v: number, extra: Partial<PanelSpec> = {}): PanelSpec => ({ key: `v${v}`, title: `version ${v}`, sub: `root #${t.roots[v]}`, root: t.roots[v], ...extra });

  // ---- build, children first
  const placed = new Map<string, { node: number; row: number; lo: number; hi: number }>();
  const buildPanel = (roles: Record<string, Role>): PstPanel[] => {
    const blocks: PstBlock[] = [...placed.values()].map(({ node, row, lo, hi }) => {
      const key = slotKey(row, lo);
      return node === 0
        ? { key, row, lo, hi, badge: '#0', dashed: true, role: roles[key], title: `node 0: positions ${lo}..${hi} are all 0` }
        : { key, row, lo, hi, value: t.total[node], badge: `#${node}`, role: roles[key], title: `node ${node}: total ${t.total[node]} over positions ${lo}..${hi}` };
    });
    return [{ key: 'v0', title: 'version 0', sub: 'being built', role: 'active', blocks }];
  };
  snap(
    0,
    `PersistentSegmentTree(values): n = ${n}, so size = ${t.size}${n === 0 ? ' (1 for an empty array)' : ''} and height = ${t.height}. The three lists start with node 0, the shared empty node: its children are itself and its total is 0, so it stands for a block of zeros of any length.`,
    [],
  );
  const build = (lo: number, hi: number, row: number): number => {
    const key = slotKey(row, lo);
    const drop = () => {
      for (const [k, p] of placed) if (p.row > row && p.lo >= lo && p.hi <= hi) placed.delete(k);
    };
    if (lo >= n) {
      placed.set(key, { node: 0, row, lo, hi });
      const why = n === 0 ? 'the array is empty, so the one position is padding' : `every position from ${lo} on is past the last index ${n - 1}, so the block is padding`;
      snap(2, `_build(${lo}, ${hi}): ${why}, all zeros. It is node 0; no node is made.`, buildPanel({ [key]: 'active' }), { vars: [['lo', lo], ['hi', hi]] });
      return 0;
    }
    if (lo === hi) {
      const value = arr[lo];
      const node = value !== 0 ? t.newNode(0, 0, value) : 0;
      placed.set(key, { node, row, lo, hi });
      snap(
        2,
        node === 0 ? `_build(${lo}, ${lo}): values[${lo}] = 0, so the leaf is node 0; no node is made.` : `_build(${lo}, ${lo}): values[${lo}] = ${value}, so make leaf node #${node} = (0, 0, ${value}).`,
        buildPanel({ [key]: 'active' }),
        { vars: [['lo', lo], ['hi', hi]] },
      );
      return node;
    }
    const mid = midOf(lo, hi);
    const l = build(lo, mid, row + 1);
    const r = build(mid + 1, hi, row + 1);
    const roles = { [key]: 'active' as Role, [slotKey(row + 1, lo)]: 'compare' as Role, [slotKey(row + 1, mid + 1)]: 'compare' as Role };
    if (l === 0 && r === 0) {
      drop();
      placed.set(key, { node: 0, row, lo, hi });
      snap(3, `_build(${lo}, ${hi}): both halves came back as node 0, so positions ${lo}..${hi} are all zeros: the block is node 0 too, and no node is made.`, buildPanel({ [key]: 'active' }), { vars: [['lo', lo], ['hi', hi]] });
      return 0;
    }
    const node = t.newNode(l, r, t.total[l] + t.total[r]);
    placed.set(key, { node, row, lo, hi });
    snap(4, `_build(${lo}, ${hi}): its children are #${l} and #${r}, made first. Make node #${node} = (${l}, ${r}, ${t.total[l]} + ${t.total[r]} = ${t.total[node]}), the sum of positions ${lo}..${hi}.`, buildPanel(roles), {
      vars: [['lo', lo], ['hi', hi]],
    });
    return node;
  };
  const root0 = build(0, t.size - 1, 0);
  t.roots.push(root0);
  const buildNodes = t.count - 1;
  const buildResult = { nodes: t.triples(1), root: root0 };
  snap(
    1,
    root0 === 0
      ? `Version 0 is root 0: ${n === 0 ? 'the array is empty' : 'every value is 0'}, so the build made no node at all. roots = [0].`
      : `Version 0 is root #${root0}. The build made ${plural(buildNodes, 'node')}, one per block that holds a nonzero value, so there are 1 + ${buildNodes} = ${t.count} with node 0. roots = [${root0}].`,
    drawPanels(t, [versionPanel(0)], 'positions'),
    { active: [0] },
  );

  // ---- operations
  let updates = 0;
  ops.forEach((op, k) => {
    current = k;
    const name = names[k];
    const opVars: Array<[string, string | number]> = [['op', name]];
    const first = t.count;
    const fail = (line: number, why: string) => {
      snap(line, `${name} raises IndexError: ${why} Nothing is made and every version stays as it was.`, drawPanels(t, t.roots.length ? [versionPanel(t.roots.length - 1)] : [], 'positions'), {
        vars: opVars,
        note: `${SYM.cross} IndexError: ${why}`,
      });
      steps.push({ error: 'IndexError', made: [] });
    };
    const badVersion = (v: number) => (v >= 0 && v < t.roots.length ? null : `version ${v} does not exist (versions 0..${t.roots.length - 1}).`);
    const badIndex = (i: number) => (i >= 0 && i < n ? null : `index ${i} out of range for size ${n}.${n === 0 ? ' The array is empty, so no index is valid.' : ` Valid indices are 0..${n - 1}.`}`);
    const checkLine = op.kind === 'query' ? 12 : op.kind === 'get' ? 16 : op.kind === 'add' ? 11 : 5;
    const vErr = badVersion(op.version);
    if (vErr) return fail(checkLine, vErr);

    if (op.kind === 'get') {
      const iErr = badIndex(op.index);
      if (iErr) return fail(16, iErr);
      const path = pathNodes(t, t.roots[op.version], op.index);
      const leaf = path[path.length - 1];
      const slots = pathSlots(t, op.index);
      const roles = { ...rolesOf(slots, 'compare'), [slotKey(t.height, slots[slots.length - 1].lo)]: 'done' as Role };
      snap(
        16,
        `${name}: walk ${plural(t.height, 'step')} down from root #${t.roots[op.version]} to the leaf of index ${op.index}` +
          (leaf === 0 ? `, which is node 0: the value is 0.` : `, node #${leaf}: the value is ${t.total[leaf]}.`) +
          ' A plain segment tree reads the leaf in O(1); here the leaf has no fixed position, so the walk costs O(log n).',
        drawPanels(t, [versionPanel(op.version, { roles, role: 'active' })], 'positions'),
        { vars: opVars, active: [op.version] },
      );
      steps.push({ result: t.total[leaf], made: [] });
      return;
    }

    if (op.kind === 'query') {
      const { left: ql, right: qr, version } = op;
      const lErr = badIndex(ql) ?? badIndex(qr);
      if (lErr) return fail(12, lErr);
      if (ql > qr) return fail(12, `left ${ql} is greater than right ${qr}.`);
      const calls: number[][] = [];
      const added: Array<[number, number]> = [];
      const done: Record<string, Role> = {};
      const stack: Record<string, Role> = {};
      const band = { lo: ql, hi: qr, role: 'compare' as Role };
      const sumItems = () => added.map(([node, v]): StripItem => ({ text: `#${node} = ${v}`, role: 'done' }));
      const panel = (activeKey: string) => drawPanels(t, [versionPanel(version, { roles: { ...stack, ...done, [activeKey]: 'active' }, band, role: 'active', sub: `root #${t.roots[version]}, sum of ${ql}..${qr}` })], 'positions');
      const qVars = (extra: Array<[string, string | number]> = []) => [...opVars, ...extra];
      const rangeSum = (node: number, row: number, lo: number, hi: number): number => {
        calls.push([node, lo, hi]);
        const key = slotKey(row, lo);
        if (node === 0 || qr < lo || hi < ql) {
          const why = node === 0 && !(qr < lo || hi < ql) ? `it is node 0, all zeros` : `positions ${lo}..${hi} lie outside ${ql}..${qr}`;
          snap(13, `_range_sum(#${node}, ${lo}, ${hi}): ${why}, so it adds 0.`, panel(key), { vars: qVars([['lo', lo], ['hi', hi]]), sum: sumItems(), active: [version] });
          return 0;
        }
        if (ql <= lo && hi <= qr) {
          added.push([node, t.total[node]]);
          snap(14, `_range_sum(#${node}, ${lo}, ${hi}): positions ${lo}..${hi} lie inside ${ql}..${qr}, so the whole block counts: add total[${node}] = ${t.total[node]}.`, panel(key), {
            vars: qVars([['lo', lo], ['hi', hi]]),
            sum: sumItems(),
            active: [version],
          });
          done[key] = 'done';
          return t.total[node];
        }
        const mid = midOf(lo, hi);
        snap(15, `_range_sum(#${node}, ${lo}, ${hi}): the block sticks out of ${ql}..${qr}, so ask both children, #${t.left[node]} (${lo}..${mid}) and #${t.right[node]} (${mid + 1}..${hi}).`, panel(key), {
          vars: qVars([['lo', lo], ['hi', hi]]),
          sum: sumItems(),
          active: [version],
        });
        stack[key] = 'compare';
        const a = rangeSum(t.left[node], row + 1, lo, mid);
        const b = rangeSum(t.right[node], row + 1, mid + 1, hi);
        delete stack[key];
        return a + b;
      };
      const result = rangeSum(t.roots[version], 0, 0, t.size - 1);
      const sumText = added.length > 1 ? `${added.map(([, v]) => v).join(' + ')} = ${result}` : String(result);
      snap(
        12,
        `${name} returns ${sumText}: ${plural(calls.length, 'call')}, ${plural(added.length, 'block')} added. ` +
          (t.height === 0 ? 'With height 0 the root is the only call.' : `A query makes at most 4h - 1 = ${4 * t.height - 1} calls here, whatever the version.`),
        drawPanels(t, [versionPanel(version, { roles: done, band, role: 'active', sub: `root #${t.roots[version]}, sum of ${ql}..${qr}` })], 'positions'),
        { vars: qVars([['result', result]]), sum: sumItems(), active: [version] },
      );
      steps.push({ result, made: [], calls });
      return;
    }

    // update or add
    const iErr = badIndex(op.index);
    if (iErr) return fail(checkLine, iErr);
    const source = op.version;
    let value = op.value;
    if (op.kind === 'add') {
      const leaf = pathNodes(t, t.roots[source], op.index).pop()!;
      value = t.total[leaf] + op.value;
      snap(
        11,
        `${name}: get(${source}, ${op.index}) walks to the leaf and reads ${t.total[leaf]}, so this is update(${source}, ${op.index}, ${t.total[leaf]} + ${op.value} = ${value}).`,
        drawPanels(t, [versionPanel(source, { roles: rolesOf(pathSlots(t, op.index), 'compare'), role: 'active' })], 'positions'),
        { vars: opVars, active: [source] },
      );
    }
    const slots = pathSlots(t, op.index);
    const oldPath = pathNodes(t, t.roots[source], op.index);
    const newVersion = t.roots.length;
    const sourceSpec = (roles: Record<string, Role>) => versionPanel(source, { roles });
    snap(
      6,
      `${name}: the path from root #${t.roots[source]} to the leaf of index ${op.index} is ${oldPath.map((p) => `#${p}`).join(', ')}. ` +
        `_copy_path recurses down it and makes the copies on the way back up, ${plural(t.height + 1, 'node')}, one per level. Nothing that exists is written.`,
      drawPanels(t, [sourceSpec(rolesOf(slots, 'compare'))], 'positions'),
      { vars: [...opVars, ['index', op.index], ['value', value]], active: [source] },
    );
    const made: number[] = [];
    const copyPath = (node: number, row: number, lo: number, hi: number): number => {
      if (lo === hi) {
        const leaf = t.newNode(0, 0, value);
        made.push(leaf);
        snap(7, `At the leaf (position ${lo}): make node #${leaf} = (0, 0, ${value}). The old leaf #${node} stays as it is.`, newPanels(leaf, row, lo, hi), { vars: opVars, active: [source] });
        return leaf;
      }
      const mid = midOf(lo, hi);
      const goLeft = op.index <= mid;
      const child = goLeft ? copyPath(t.left[node], row + 1, lo, mid) : copyPath(t.right[node], row + 1, mid + 1, hi);
      const kept = goLeft ? t.right[node] : t.left[node];
      const [l, r] = goLeft ? [child, kept] : [kept, child];
      const fresh = t.newNode(l, r, t.total[l] + t.total[r]);
      made.push(fresh);
      snap(
        goLeft ? 8 : 9,
        `Block ${lo}..${hi} (old node #${node}): index ${op.index} ${goLeft ? '<=' : '>'} mid ${mid}, so the copy #${child} is its ${goLeft ? 'left' : 'right'} child and the old ${goLeft ? 'right' : 'left'} child #${kept} is kept, shared. ` +
          `Make node #${fresh} = (${l}, ${r}, ${t.total[l]} + ${t.total[r]} = ${t.total[fresh]}).`,
        newPanels(fresh, row, lo, hi),
        { vars: opVars, active: [source] },
      );
      return fresh;
    };
    // The source version, and the copy made so far: the new node at its slot, with what it points to.
    const newPanels = (top: number, row: number, lo: number, hi: number) => {
      // made[j] sits j levels above the leaf: the copies are made bottom-up.
      const roles: Record<string, Role> = {};
      made.forEach((node, j) => {
        const s = slots[slots.length - 1 - j];
        roles[slotKey(s.row, s.lo)] = node === top ? 'active' : 'done';
      });
      return drawPanels(
        t,
        [sourceSpec(rolesOf(slots, 'compare')), { key: `v${newVersion}`, title: `version ${newVersion}`, sub: 'being made', role: 'active', root: top, at: { row, lo, hi }, roles }],
        'positions',
      );
    };
    const newRoot = copyPath(t.roots[source], 0, 0, t.size - 1);
    t.roots.push(newRoot);
    updates += 1;
    const doneRoles = rolesOf(slots, 'done');
    snap(
      6,
      `roots.append(#${newRoot}): version ${newVersion} is ${name}, made of ${plural(made.length, 'new node')} (#${made[0]} to #${made[made.length - 1]}) and every other node of version ${source}, shared. ` +
        `Version ${source} still has root #${t.roots[source]} and answers as before.`,
      drawPanels(t, [sourceSpec({}), { ...versionPanel(newVersion, { roles: doneRoles, role: 'active' }), sub: `root #${newRoot}, ${name}` }], 'positions'),
      { vars: [...opVars, ['result', newVersion]], active: [source, newVersion] },
    );
    steps.push({ result: newVersion, made: t.triples(first) });
  });

  current = ops.length;
  const shown = t.roots.map((_, v) => versionPanel(v));
  snap(
    undefined,
    `Done: ${plural(t.roots.length, 'version')}, each one a root. Each node is drawn once, in the first version that has it; a dashed block is shared. ` +
      `${plural(t.count, 'node')} = 1 + ${buildNodes} (build) + ${updates} ${SYM.times} ${t.height + 1} (one path per update).`,
    drawPanels(t, shown, 'positions'),
    { active: t.roots.map((_, v) => v) },
  );
  return { frames, nodes: t, build: buildResult, steps };
}

/* ---------- the k-th smallest: input ---------- */

export interface KthQuery {
  left: number;
  right: number;
  k: number;
}

export interface KthInput {
  arr: number[];
  queries: KthQuery[];
}

export const KTH_LIMITS = { maxLen: 10, maxDistinct: 8, maxQueries: 6, lo: -99, hi: 99 };

export function parseKth(text: string): KthInput {
  const { values, calls } = parseArrayScript(text, { maxLen: KTH_LIMITS.maxLen, lo: KTH_LIMITS.lo, hi: KTH_LIMITS.hi, example: '"[3, 1, 4, 1, 5, 9, 2, 6]; kth 2 6 3, kth 1 3 2"' });
  const distinct = new Set(values).size;
  if (distinct > KTH_LIMITS.maxDistinct) throw new InputError(`At most ${KTH_LIMITS.maxDistinct} distinct values, so the ranks fit in the picture (got ${distinct}).`);
  if (calls.length > KTH_LIMITS.maxQueries) throw new InputError(`At most ${KTH_LIMITS.maxQueries} queries, please (got ${calls.length}).`);
  const queries = calls.map((c): KthQuery => {
    if (!['kth', 'k', 'kth_smallest'].includes(c.name)) throw new InputError(`Unknown operation "${c.name}" in "${c.text}". Use kth left right k, as in "kth 2 6 3".`);
    if (c.args.length !== 3) throw new InputError(`"${c.text}": kth takes left, right and k, as in "kth 2 6 3".`);
    return { left: c.args[0], right: c.args[1], k: c.args[2] };
  });
  return { arr: values, queries };
}

/* ---------- the k-th smallest: pseudocode ---------- */

export const KTH_CODE = [
  'RangeKthSmallest(arr): values = sorted(set(arr))         # rank r stands for values[r]',
  '  tree = PersistentSegmentTree([0] * len(values))        # all zeros: version 0 is root 0',
  '  for i, x in enumerate(arr): tree.add(i, rank(x), 1)     # version i + 1 counts a[0..i]',
  'kth_smallest(left, right, k): 0 <= left <= right < n, else IndexError',
  '  1 <= k <= right - left + 1, else ValueError',
  '  newer, older = roots[right + 1], roots[left]; lo, hi = 0, size - 1',
  '  while lo < hi: count = total[left[newer]] - total[left[older]]',
  '    if k <= count: newer, older = left[newer], left[older]; hi = mid',
  '    else: k -= count; newer, older = right[newer], right[older]; lo = mid + 1',
  '  return values[lo]',
];

/* ---------- the k-th smallest: tracer ---------- */

export interface KthStep {
  result?: number;
  error?: 'IndexError' | 'ValueError';
  /** The indices of total read, in order: two per level. */
  reads?: number[];
}

export interface KthRun {
  frames: Array<Frame<PersistentTreeState>>;
  values: number[];
  nodes: PstNodes;
  steps: KthStep[];
}

export function kthTrace(input: KthInput): KthRun {
  const { arr, queries } = input;
  const n = arr.length;
  const values = [...new Set(arr)].sort((a, b) => a - b);
  const m = values.length;
  const t = new PstNodes(m);
  const frames: Array<Frame<PersistentTreeState>> = [];
  const steps: KthStep[] = [];
  const names = queries.map((q) => `kth_smallest(${q.left}, ${q.right}, ${q.k})`);
  let current = -1;
  const colLabels = Array.from({ length: t.size }, (_, r) => (r < m ? String(values[r]) : '-'));
  const rankOf = (x: number) => values.indexOf(x);

  const arrayStrip = (roles: Record<number, Role>): StripData => ({
    label: 'a',
    items: arr.length ? arr.map((x, i): StripItem => ({ text: `${i}: ${x}`, role: roles[i] })) : [{ text: 'empty' }],
  });

  const snap = (
    line: number | undefined,
    caption: string,
    panels: PstPanel[],
    o: { vars?: Array<[string, string | number]>; note?: string; arrRoles?: Record<number, Role>; extra?: StripData } = {},
  ) => {
    const strips: StripData[] = [];
    if (names.length) strips.push(opStrip(names, current));
    strips.push(arrayStrip(o.arrRoles ?? {}));
    if (o.extra) strips.push(o.extra);
    const shown = panels.map((p) => `${p.title}${p.sub ? ` (${p.sub})` : ''}: ${p.blocks.map((b) => `${b.badge ?? 'block'} ${b.value === undefined ? 'shared' : `= ${b.value}`}`).join(', ')}`);
    frames.push({
      line,
      caption,
      vars: [...(o.vars ?? []), ['n', n], ['distinct', m], ['size', t.size], ['height', t.height], ['nodes', t.count]],
      state: {
        label: `Prefix versions over the ranks of ${plural(m, 'distinct value')}. ${shown.join('. ')}`,
        columns: t.size,
        rows: t.height + 1,
        colLabels,
        colTitle: 'value',
        panels,
        note: o.note,
        strips,
      },
    });
  };
  const versionPanel = (v: number, extra: Partial<PanelSpec> = {}): PanelSpec => ({
    key: `v${v}`,
    title: `version ${v}`,
    sub: v === 0 ? 'empty, root #0' : v === 1 ? `a[0], root #${t.roots[v]}` : `a[0..${v - 1}], root #${t.roots[v]}`,
    root: t.roots[v],
    ...extra,
  });

  // ---- compression and version 0
  snap(
    0,
    m === 0
      ? 'values = sorted(set(arr)) = []: the array is empty, so there is no rank, size = 1 and height = 0.'
      : `values = sorted(set(arr)) = [${values.join(', ')}]: ${plural(m, 'distinct value')}, so the ranks are 0..${m - 1}, size = ${t.size} and height = ${t.height}. Rank r stands for values[r]; the columns show the values.`,
    [],
  );
  t.roots.push(0);
  snap(
    1,
    `PersistentSegmentTree([0] * ${m}): every block is all zeros, so the build makes no node and version 0, the empty prefix, is root 0, the shared empty node.`,
    drawPanels(t, [versionPanel(0, { role: 'active' })], 'ranks'),
  );

  // ---- one version per prefix
  arr.forEach((x, i) => {
    const r = rankOf(x);
    const slots = pathSlots(t, r);
    const before = t.count;
    // add(i, r, 1) is update(i, r, get(i, r) + 1): copy the path to leaf r with the count + 1.
    const leafOld = pathNodes(t, t.roots[i], r).pop()!;
    const value = t.total[leafOld] + 1;
    const copy = (node: number, lo: number, hi: number): number => {
      if (lo === hi) return t.newNode(0, 0, value);
      const mid = midOf(lo, hi);
      if (r <= mid) {
        const child = copy(t.left[node], lo, mid);
        const kept = t.right[node];
        return t.newNode(child, kept, t.total[child] + t.total[kept]);
      }
      const child = copy(t.right[node], mid + 1, hi);
      const kept = t.left[node];
      return t.newNode(kept, child, t.total[kept] + t.total[child]);
    };
    const root = copy(t.roots[i], 0, t.size - 1);
    t.roots.push(root);
    snap(
      2,
      `a[${i}] = ${x} has rank ${r}. add(${i}, ${r}, 1) copies the path to leaf ${r}: ${plural(t.count - before, 'new node')}, #${before} to #${t.count - 1}, and leaf ${r} now counts ${value}. ` +
        `Version ${i + 1} counts a[0..${i}] and shares everything else with version ${i}.`,
      drawPanels(t, [versionPanel(i, { roles: rolesOf(slots, 'compare') }), versionPanel(i + 1, { roles: rolesOf(slots, 'active'), role: 'active' })], 'ranks'),
      { vars: [['i', i], ['x', x], ['rank', r]], arrRoles: { [i]: 'active' } },
    );
  });
  if (n > 0) {
    snap(
      2,
      `Built: ${plural(n + 1, 'version')}, version i counting the first i values. ${plural(t.count, 'node')} = 1 + ${n} ${SYM.times} ${t.height + 1}: every prefix added one path of height + 1 = ${plural(t.height + 1, 'node')}.`,
      drawPanels(t, [versionPanel(n, { role: 'active' })], 'ranks'),
    );
  }

  // ---- queries
  queries.forEach((q, qi) => {
    current = qi;
    const name = names[qi];
    const { left, right, k } = q;
    const opVars: Array<[string, string | number]> = [['op', name]];
    const fail = (line: number, error: 'IndexError' | 'ValueError', why: string) => {
      snap(line, `${name} raises ${error}: ${why}`, [], { vars: opVars, note: `${SYM.cross} ${error}: ${why}` });
      steps.push({ error });
    };
    for (const index of [left, right]) {
      if (!(index >= 0 && index < n)) return fail(3, 'IndexError', `index ${index} out of range for size ${n}.`);
    }
    if (left > right) return fail(3, 'IndexError', `left ${left} is greater than right ${right}.`);
    const len = right - left + 1;
    if (!(k >= 1 && k <= len)) return fail(4, 'ValueError', `k = ${k}: a[${left}..${right}] has ${plural(len, 'value')}, so k must be 1..${len}.`);
    const sorted = arr.slice(left, right + 1).sort((a, b) => a - b);
    const inRange: Record<number, Role> = Object.fromEntries(Array.from({ length: len }, (_, j) => [left + j, 'compare' as Role]));
    let newer = t.roots[right + 1];
    let older = t.roots[left];
    let lo = 0;
    let hi = t.size - 1;
    let row = 0;
    let kk = k;
    const reads: number[] = [];
    const panels = (roles: Record<string, Role>) => {
      const ps = drawPanels(
        t,
        [versionPanel(left, { roles, role: 'active' }), versionPanel(right + 1, { roles, role: 'active' })],
        'ranks',
      );
      // The difference: the counts of a[left..right]; a block where both versions share the node holds none of them.
      const blocks: PstBlock[] = [];
      const visit = (a: number, b: number, r: number, l0: number, h0: number) => {
        const key = slotKey(r, l0);
        if (a === b) {
          blocks.push({ key, row: r, lo: l0, hi: h0, value: 0, dashed: true, role: roles[key], title: `both versions share node ${a}: no value of a[${left}..${right}] has a rank in ${l0}..${h0}` });
          return;
        }
        blocks.push({ key, row: r, lo: l0, hi: h0, value: t.total[a] - t.total[b], role: roles[key], title: `${t.total[a]} - ${t.total[b]} values of a[${left}..${right}] have a rank in ${l0}..${h0}` });
        if (l0 < h0) {
          const mid = midOf(l0, h0);
          visit(t.left[a], t.left[b], r + 1, l0, mid);
          visit(t.right[a], t.right[b], r + 1, mid + 1, h0);
        }
      };
      visit(t.roots[right + 1], t.roots[left], 0, 0, t.size - 1);
      ps.push({ key: 'diff', title: 'difference', sub: `counts of a[${left}..${right}]`, role: 'active', blocks });
      return ps;
    };
    const sortedStrip = (answer?: number): StripData => ({
      label: `a[${left}..${right}] sorted`,
      items: sorted.map((v, j): StripItem => ({ text: String(v), role: answer !== undefined && j === k - 1 ? 'done' : undefined })),
    });
    snap(
      5,
      `${name}: version ${right + 1} counts a[0..${right}] and version ${left} counts ${left === 0 ? 'nothing' : left === 1 ? 'a[0]' : `a[0..${left - 1}]`}, so their difference counts a[${left}..${right}], ${plural(len, 'value')}. ` +
        `Walk roots #${newer} and #${older} down together; a block both versions share holds none of those values.`,
      panels({ [slotKey(0, 0)]: 'active' }),
      { vars: [...opVars, ['k', kk]], arrRoles: inRange, extra: sortedStrip() },
    );
    while (lo < hi) {
      const mid = midOf(lo, hi);
      const ln = t.left[newer];
      const lold = t.left[older];
      reads.push(ln, lold);
      const count = t.total[ln] - t.total[lold];
      const here = slotKey(row, lo);
      const leftKey = slotKey(row + 1, lo);
      const top = Math.min(mid, m - 1);
      const leftVals = lo >= m ? 'padding only' : lo === top ? `value ${values[lo]}` : `values ${values[lo]} to ${values[top]}`;
      if (kk <= count) {
        snap(
          7,
          `Ranks ${lo}..${hi}: the left half, ranks ${lo}..${mid} (${leftVals}), holds total[${ln}] - total[${lold}] = ${t.total[ln]} - ${t.total[lold]} = ${count} of the values. k = ${kk} <= ${count}, so the answer is there: go left.`,
          panels({ [here]: 'active', [leftKey]: 'compare' }),
          { vars: [...opVars, ['k', kk], ['count', count]], arrRoles: inRange, extra: sortedStrip() },
        );
        newer = ln;
        older = lold;
        hi = mid;
      } else {
        snap(
          8,
          `Ranks ${lo}..${hi}: the left half, ranks ${lo}..${mid} (${leftVals}), holds total[${ln}] - total[${lold}] = ${t.total[ln]} - ${t.total[lold]} = ${count} of the values. k = ${kk} > ${count}, so skip them: k = ${kk} - ${count} = ${kk - count}, go right.`,
          panels({ [here]: 'active', [leftKey]: 'compare' }),
          { vars: [...opVars, ['k', kk], ['count', count]], arrRoles: inRange, extra: sortedStrip() },
        );
        kk -= count;
        newer = t.right[newer];
        older = t.right[older];
        lo = mid + 1;
      }
      row += 1;
    }
    const answer = values[lo];
    snap(
      9,
      `Rank ${lo} reached after ${plural(t.height, 'level')} and ${reads.length} totals read: kth_smallest returns values[${lo}] = ${answer}. Sorted, a[${left}..${right}] is [${sorted.join(', ')}], and its ${ordinal(k)} value is ${sorted[k - 1]}.`,
      panels({ [slotKey(row, lo)]: 'good' }),
      { vars: [...opVars, ['result', answer]], arrRoles: inRange, extra: sortedStrip(answer) },
    );
    steps.push({ result: answer, reads });
  });

  current = queries.length;
  snap(undefined, `Done: ${plural(queries.length, 'query')} on ${plural(n + 1, 'version')} and ${plural(t.count, 'node')}; no query made a node.`, n > 0 ? drawPanels(t, [versionPanel(n)], 'ranks') : drawPanels(t, [versionPanel(0)], 'ranks'));
  return { frames, values, nodes: t, steps };
}

/** 1st, 2nd, 3rd, 4th, ..., 11th, 12th, 13th, 21st. */
export function ordinal(k: number): string {
  const tens = k % 100;
  const suffix = tens >= 11 && tens <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[k % 10] ?? 'th';
  return `${k}${suffix}`;
}
