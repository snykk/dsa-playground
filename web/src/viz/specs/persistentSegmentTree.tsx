import {
  KTH_CODE,
  kthTrace,
  parseKth,
  parsePersistent,
  persistentTrace,
  PST_CODE,
  type KthInput,
  type PstInput,
} from '../algorithms/persistentSegmentTree';
import type { VizSpec } from '../core/types';
import { PersistentTreeView, type PersistentTreeState } from '../renderers/PersistentTreeView';
import { SYM } from '../ui/symbols';

const rint = (lo: number, hi: number) => lo + Math.floor(Math.random() * (hi - lo + 1));

function randomPersistent(): string {
  const n = rint(3, 8);
  const arr = Array.from({ length: n }, () => (Math.random() < 0.25 ? 0 : rint(-9, 30)));
  const ops: string[] = [];
  let versions = 1;
  for (let i = rint(2, 4); i > 0; i--) {
    const v = rint(0, versions - 1);
    ops.push(Math.random() < 0.7 ? `update ${v} ${rint(0, n - 1)} ${rint(-9, 30)}` : `add ${v} ${rint(0, n - 1)} ${rint(-5, 9)}`);
    versions += 1;
  }
  for (let i = rint(1, 3); i > 0; i--) {
    const l = rint(0, n - 1);
    ops.push(Math.random() < 0.75 ? `query ${rint(0, versions - 1)} ${l} ${rint(l, n - 1)}` : `get ${rint(0, versions - 1)} ${rint(0, n - 1)}`);
  }
  return `[${arr.join(', ')}]; ${ops.join(', ')}`;
}

export const persistentSegmentTreeSpec: VizSpec<PstInput, PersistentTreeState> = {
  id: 'persistent-segment-tree',
  title: 'Persistent Segment Tree',
  inputKind: 'persistent-segment-tree',
  inputLabel: 'Array and operations',
  inputHelp:
    'Start with the array (up to 8 integers from -99 to 99), then a semicolon and operations separated by commas, each naming the version it reads: ' +
    '"update 0 2 10" (a new version: version 0 with index 2 set to 10), "add 1 3 -4", "query 1 0 3" (the sum of indices 0..3 of version 1) and "get 2 0". ' +
    'Up to 8 operations, at most 4 of them updates or adds. As in Python, a missing version, an index outside 0..n-1 or left > right raises IndexError.',
  examples: [
    { label: 'Two updates of version 0 (README)', value: '[1, 3, 5, 7]; update 0 2 10, update 0 0 4, query 1 0 3, query 2 1 2' },
    { label: 'A chain of versions', value: '[4, 8, 15, 16, 23, 42]; update 0 1 0, add 1 4 -20, update 2 0 9, query 0 0 5, query 3 0 5' },
    { label: 'Zeros share node 0', value: '[0, 5, 0, 0, 2]; update 0 4 0, query 1 0 4, get 0 3' },
    { label: 'Bad version or index (IndexError)', value: '[1, 3, 5, 7]; update 1 0 5, get 0 4, query 0 3 2, update 0 3 1, query 1 0 3' },
    { label: 'One element', value: '[5]; update 0 0 10, add 1 0 -3, get 2 0' },
  ],
  randomInput: randomPersistent,
  parse: parsePersistent,
  trace: (input) => persistentTrace(input).frames,
  render: (state) => <PersistentTreeView state={state} />,
  pseudocode: PST_CODE,
  legend: [
    { role: 'compare', label: 'the old path being copied, or a block the query splits' },
    { role: 'active', label: 'the node being made, or the current call' },
    { role: 'done', label: 'nodes this update made, or blocks added to the sum' },
    { role: 'idle', label: 'dashed: a node drawn in an earlier panel, shared; #0 is the empty node' },
  ],
  complexity: { time: 'O(n) build; O(log n) per update (height + 1 new nodes), query and get', space: 'one node per nonzero block, plus height + 1 per update' },
};

function randomKth(): string {
  const n = rint(5, 10);
  const pool = Array.from({ length: rint(2, 8) }, () => rint(-9, 30));
  const arr = Array.from({ length: n }, () => pool[rint(0, pool.length - 1)]);
  const queries = Array.from({ length: rint(1, 3) }, () => {
    const l = rint(0, n - 1);
    const r = rint(l, n - 1);
    return `kth ${l} ${r} ${rint(1, r - l + 1)}`;
  });
  return `[${arr.join(', ')}]; ${queries.join(', ')}`;
}

export const persistentKthSpec: VizSpec<KthInput, PersistentTreeState> = {
  id: 'persistent-kth-smallest',
  title: 'K-th Smallest in a Range',
  inputKind: 'persistent-kth-smallest',
  inputLabel: 'Array and queries',
  inputHelp:
    'Start with the array (up to 10 integers from -99 to 99, at most 8 of them distinct), then a semicolon and queries separated by commas: ' +
    '"kth 2 6 3" asks for the 3rd smallest of a[2..6] (k = 1 is the minimum; duplicates count). Up to 6 queries. As in Python, a bad index or left > right raises IndexError, and k outside 1..r-l+1 raises ValueError.',
  examples: [
    { label: 'The 3rd smallest of a[2..6] (README)', value: '[3, 1, 4, 1, 5, 9, 2, 6]; kth 2 6 3, kth 1 3 2' },
    { label: 'Duplicates', value: '[5, 2, 8, 2, 5, 5, 1]; kth 0 6 4, kth 1 4 2, kth 3 3 1' },
    { label: 'Minimum and maximum', value: '[7, -3, 12, 0, 9, -3]; kth 0 5 1, kth 0 5 6' },
    { label: 'Bad k or range (errors)', value: '[5, 2, 8, 2]; kth 1 3 4, kth 3 2 1, kth 0 4 1, kth 1 3 3' },
    { label: 'All equal: one rank', value: '[7, 7, 7, 7]; kth 0 3 2' },
  ],
  randomInput: randomKth,
  parse: parseKth,
  trace: (input) => kthTrace(input).frames,
  render: (state) => <PersistentTreeView state={state} />,
  pseudocode: KTH_CODE,
  legend: [
    { role: 'compare', label: 'the path being copied, or the left halves being compared' },
    { role: 'active', label: 'the new path of a prefix, or the blocks the walk is in' },
    { role: 'good', label: `the rank of the answer (${SYM.check})` },
    { role: 'idle', label: 'dashed: a node shared with the version to its left (0 in the difference: both share it); #0 is the empty node' },
  ],
  complexity: { time: 'O(n log n) build (one path per prefix); O(log n) per query', space: 'n(height + 1) nodes, plus node 0' },
};
