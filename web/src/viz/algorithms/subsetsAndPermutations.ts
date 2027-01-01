/**
 * Subsets, combinations and permutations, drawn with ChoiceTreeView: the tree of choices growing
 * depth first, the elements and the path above it, the results below it.
 *
 * Mirrors Algorithms/Advanced_Algorithms/Backtracking/Subsets_and_Permutations/Python/
 * subsets_and_permutations.py, one helper per mode:
 * - subsets and unique_subsets save every node, then extend it from index `start` on; the unique
 *   version works on a sorted copy and skips an equal element at i > start;
 * - combinations saves the nodes of size k and stops a loop that leaves too few elements;
 * - permutations and unique_permutations save the full paths and extend with every unused element;
 *   the unique version skips an element whose equal neighbour on the left is unused.
 * Golden fixtures (__fixtures__/backtracking.json) pin every call, every choice, every undo and
 * every saved result. The skips and the cut, which the Python code makes silently, are steps here.
 *
 * Input: "1 2 3", "1 2 2; unique" or "1 2 3 4; k 2" for the first visualization, and "1 2 3" or
 * "1 1 2; unique" for the second.
 */
import { InputError, parseIntList, type Frame, type Role } from '../core/types';
import type { ChoiceTreeState, CtItem, CtNode, CtPathCell, CtResult } from '../renderers/ChoiceTreeView';
import { commas } from './backtracking';

export type SearchMode = 'subsets' | 'uniqueSubsets' | 'combinations' | 'permutations' | 'uniquePermutations';

export interface SearchInput {
  mode: SearchMode;
  items: number[];
  /** The size, for combinations only. */
  k: number | null;
}

/**
 * ['call', start] (permutations: ['call']), ['push', i] with the index chosen, ['pop', i], and
 * ['save', path].
 */
export type SearchEvent = ['call', number] | ['call'] | ['push', number] | ['pop', number] | ['save', number[]];

export interface SearchRun {
  frames: Array<Frame<ChoiceTreeState>>;
  results: number[][];
  events: SearchEvent[];
  /** Nodes visited: calls of the helper. */
  calls: number;
  /** Leaves of the finished picture, skipped and cut branches included: what decides its width. */
  leaves: number;
}

/**
 * A run stays short enough to watch and its tree narrow enough to read.
 */
export const SEARCH_LIMITS = { maxItems: 6, lo: -9, hi: 99, maxFrames: 120, maxLeaves: 17 };

export const SUBSETS_CODE = [
  'items = sorted(items)            # unique only',
  'search(start):',
  '    results.append(copy of path) # combinations: at size k, then return',
  '    for i = start .. n - 1:      # combinations: .. n - (k - len(path))',
  '        if i > start and items[i] == items[i - 1]: continue  # unique only',
  '        path.append(items[i])    # choose',
  '        search(i + 1)            # explore',
  '        path.pop()               # undo',
];
const S = { sort: 0, call: 1, save: 2, loop: 3, skip: 4, choose: 5, explore: 6, undo: 7 };

export const PERMUTATIONS_CODE = [
  'items = sorted(items)                              # unique only',
  'used = [False] * n',
  'search():',
  '    if len(path) == n: results.append(copy of path); return',
  '    for i = 0 .. n - 1:',
  '        if used[i]: continue',
  '        # unique only:',
  '        if i > 0 and items[i] == items[i - 1] and not used[i - 1]: continue',
  '        used[i] = True; path.append(items[i])      # choose',
  '        search()                                   # explore',
  '        path.pop(); used[i] = False                # undo',
];
const P = { sort: 0, used: 1, call: 2, save: 3, loop: 4, passed: 5, skip: 7, choose: 8, explore: 9, undo: 10 };

const FUNCTION: Record<SearchMode, string> = {
  subsets: 'subsets',
  uniqueSubsets: 'unique_subsets',
  combinations: 'combinations',
  permutations: 'permutations',
  uniquePermutations: 'unique_permutations',
};

const list = (xs: number[]) => `[${xs.join(', ')}]`;
const count = (n: number, one: string, many = `${one}s`) => `${commas(n)} ${n === 1 ? one : many}`;
/** "i = 0", "i = 0 and i = 1", "i = 0, i = 1 and i = 2". */
const sequence = (xs: string[]) => (xs.length < 2 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);
export const factorial = (n: number): number => (n <= 1 ? 1 : n * factorial(n - 1));
export const binomial = (n: number, k: number): number => (k < 0 || k > n ? 0 : factorial(n) / (factorial(k) * factorial(n - k)));
const article = (x: number) => (x === 8 || x === 11 || x === 18 || (x >= 80 && x <= 89) ? 'an' : 'a');

interface TreeNode {
  id: string;
  label: string;
  children: string[];
  kind?: 'skip' | 'cut';
  /** The step that draws it first. */
  born: number;
  /** Number of results once it is saved as one. */
  savedAt: number | null;
}

interface Step {
  kind: 'start' | 'save' | 'choose' | 'undo' | 'skip' | 'cut' | 'done';
  line: number;
  caption: string;
  vars: Array<[string, string | number]>;
  /** Node ids from the root to the current node. */
  route: string[];
  path: number[];
  used: boolean[];
  start: number;
  /** The index the step is about. */
  i: number | null;
  /** The node that was just left (undo), skipped or cut. */
  target: string | null;
  saved: number;
}

/** One search as a list of steps, without the pictures, so that a parser can measure a long one. */
function runSearch({ mode, items: given, k }: SearchInput) {
  const unique = mode === 'uniqueSubsets' || mode === 'uniquePermutations';
  const ordered = mode === 'permutations' || mode === 'uniquePermutations';
  const items = unique ? [...given].sort((a, b) => a - b) : [...given];
  const n = items.length;
  const size = ordered ? n : k;
  const call = `${FUNCTION[mode]}(${list(given)}${k === null ? '' : `, ${k}`})`;
  const L = ordered ? P : S;

  const nodes = new Map<string, TreeNode>();
  const steps: Step[] = [];
  const results: number[][] = [];
  const events: SearchEvent[] = [];
  const route: string[] = ['r'];
  const path: number[] = [];
  const used: boolean[] = items.map(() => false);
  let calls = 0;

  const addNode = (parent: string | null, id: string, label: string, kind?: 'skip' | 'cut') => {
    nodes.set(id, { id, label, children: [], kind, born: steps.length, savedAt: null });
    if (parent !== null) nodes.get(parent)!.children.push(id);
  };

  const step = (kind: Step['kind'], line: number, caption: string, start: number, i: number | null = null, target: string | null = null) => {
    const vars: Step['vars'] = ordered ? [['used', `[${used.map((u) => (u ? 'True' : 'False')).join(', ')}]`]] : [['start', start]];
    if (i !== null) vars.push(['i', i]);
    if (mode === 'combinations') vars.push(['k - len(path)', k! - path.length]);
    vars.push(['path', list(path)], ['results', results.length], ['calls', calls]);
    steps.push({ kind, line, caption, vars, route: [...route], path: [...path], used: [...used], start, i, target, saved: results.length });
  };

  /** "It equals result 2 ..." when a plain search saves the same values again. */
  const repeated = () => {
    const text = list(path);
    const before = results.slice(0, -1).findIndex((r) => list(r) === text);
    return before < 0 ? '' : ` It looks the same as result ${before + 1}: equal elements at different positions count as different here.`;
  };

  const save = (why: string, start: number, after: string) => {
    results.push([...path]);
    events.push(['save', [...path]]);
    nodes.get(route[route.length - 1])!.savedAt = results.length;
    step('save', L.save, `${why}, so a copy of the path is saved: result ${results.length}, ${list(path)}.${repeated()}${after}`, start);
  };

  const choose = (i: number, start: number, before: string, after: string) => {
    const parent = route[route.length - 1];
    const id = `${parent}.${i}`;
    path.push(items[i]);
    events.push(['push', i]);
    addNode(parent, id, String(items[i]));
    route.push(id);
    step('choose', L.choose, `${before}Choose items[${i}] = ${items[i]}: the path becomes ${list(path)}${after}`, start, i);
  };

  const undo = (i: number, start: number, marks: string, after: string) => {
    const left = route.pop()!;
    path.pop();
    events.push(['pop', i]);
    step('undo', L.undo, `Undo: the search below ${items[i]} has returned, so ${marks} The path is ${list(path)} again, as it was before the choice.${after}`, start, i, left);
  };

  /** subsets, unique_subsets and combinations: extend the path with elements from `start` on. */
  const searchFrom = (start: number) => {
    calls += 1;
    events.push(['call', start]);
    const here = route[route.length - 1];
    if (k === null) {
      const rest = items.slice(start);
      const open =
        rest.length === 0
          ? ' No element is left to the right of it, so this node has no children.'
          : ` From start = ${start} on, ${list(rest)} can still be added.`;
      save(route.length === 1 ? 'The empty set is a subset too' : 'Every node is a subset', start, n === 0 ? '' : open);
    } else if (path.length === k) {
      save(k === 0 ? 'The empty path has size 0 already' : `The path has size ${k}`, start, ' This branch ends here.');
      return;
    }
    const missing = k === null ? 1 : k - path.length;
    const end = n - missing; // the last index the loop may start from
    for (let i = start; i <= end; i++) {
      if (unique && i > start && items[i] === items[i - 1]) {
        const id = `${here}.s${i}`;
        addNode(here, id, String(items[i]), 'skip');
        step(
          'skip',
          S.skip,
          `Skip items[${i}] = ${items[i]}: this node has already tried ${article(items[i])} ${items[i]} (i = ${i} > start = ${start}, and items[${i - 1}] is equal), and that branch holds every subset this one would give.`,
          start,
          i,
          id,
        );
        continue;
      }
      choose(i, start, '', `, and the search goes on from start = ${i + 1}.`);
      searchFrom(i + 1);
      const more = i < end ? ` Next is i = ${i + 1}.` : missing > 1 ? '' : route.length === 2 ? ' Nothing is left to try at the root.' : ' Nothing is left to try at this node.';
      undo(i, start, `${items[i]} is popped.`, more);
    }
    if (missing > 1) {
      const first = Math.max(start, end + 1);
      const rest = items.slice(first);
      const id = `${here}.cut`;
      addNode(here, id, 'cut', 'cut');
      step(
        'cut',
        S.loop,
        k! > n
          ? `The loop does not run once: k = ${k} is more than the ${count(n, 'element')} there ${n === 1 ? 'is' : 'are'}, so no branch can reach size ${k}.`
          : `The loop ends before i = ${first}: the path still needs ${missing} elements, and from there on only ${rest.length} ${rest.length === 1 ? 'is' : 'are'} left, ${list(rest)}. No branch there can reach size ${k}, so none is entered.`,
        start,
        null,
        id,
      );
    }
  };

  /** permutations and unique_permutations: extend the path with every unused element. */
  const searchUnused = () => {
    calls += 1;
    events.push(['call']);
    const here = route[route.length - 1];
    if (path.length === n) {
      save(n === 1 ? 'The path has the one element' : `The path has all ${n} elements`, 0, '');
      return;
    }
    let passed: string[] = [];
    const passing = () => {
      const text = passed.length === 0 ? '' : `${sequence(passed)} ${passed.length === 1 ? 'is' : 'are'} used, so the loop passes ${passed.length === 1 ? 'it' : 'them'}. `;
      passed = [];
      return text;
    };
    for (let i = 0; i < n; i++) {
      if (used[i]) {
        passed.push(`i = ${i}`);
        continue;
      }
      if (unique && i > 0 && items[i] === items[i - 1] && !used[i - 1]) {
        const id = `${here}.s${i}`;
        addNode(here, id, String(items[i]), 'skip');
        step(
          'skip',
          P.skip,
          `${passing()}Skip items[${i}] = ${items[i]}: the equal items[${i - 1}] just before it is unused, so this node has already tried ${article(items[i])} ${items[i]}. Equal elements enter the path from left to right only.`,
          0,
          i,
          id,
        );
        continue;
      }
      const before = passing();
      used[i] = true;
      choose(i, 0, before, `, and used[${i}] is set.`);
      searchUnused();
      used[i] = false;
      const next = used.findIndex((u, j) => j > i && !u);
      const more = next > 0 ? ` Next is i = ${next}.` : route.length === 2 ? ' Nothing is left to try at the root.' : ' Nothing is left to try at this node.';
      undo(i, 0, `${items[i]} is popped and used[${i}] is cleared.`, more);
    }
  };

  addNode(null, 'r', '[]');
  const sorted = unique
    ? `${call} ${list(given) === list(items) ? 'works on a sorted copy' : `sorts a copy first, ${list(items)}`}, so that equal elements stand next to each other. `
    : `${call}. `;
  const rule = ordered
    ? `The root is the empty path. Each node tries every element that is still unused, by position, and ${unique ? 'takes equal elements from left to right only' : `a path with ${n === 1 ? 'the one element' : `all ${n} elements`} is a result`}.`
    : mode === 'combinations'
      ? `The root is the empty path. Each node adds only elements to the right of its last one, and a path of size ${k} is a result.`
      : `The root is the empty path. Each node adds only elements to the right of its last one, and every node is a result.`;
  step('start', unique ? L.sort : ordered ? P.used : S.call, sorted + rule, 0);
  if (ordered) searchUnused();
  else searchFrom(0);
  step('done', L.call, `${closing(mode, items, k, results.length, calls)} The path is empty again, because every choice was undone.`, 0);

  const finished = [...nodes.values()];
  return { call, items, ordered, slots: size ?? n, steps, results, events, calls, nodes: finished, leaves: finished.filter((v) => v.children.length === 0).length };
}

export function searchTrace(input: SearchInput): SearchRun {
  const { call, items, ordered, slots, steps, results, events, calls, nodes, leaves } = runSearch(input);
  const texts = results.map(list);
  const frames = steps.map((s, t): Frame<ChoiceTreeState> => {
    const current = s.route[s.route.length - 1];
    const onRoute = new Set(s.route);
    const drawn = nodes.map((v): CtNode => {
      const role = roleOf(v, s, current, onRoute);
      return {
        id: v.id,
        label: v.label,
        children: v.children,
        role,
        hidden: v.born > t,
        kind: v.kind,
        edge: s.kind === 'undo' && v.id === s.target ? 'undo' : onRoute.has(v.id) ? 'path' : undefined,
      };
    });
    const resultCells = texts.map((text, r): CtResult => ({ text, open: r >= s.saved, fresh: s.kind === 'save' && r === s.saved - 1 }));
    return {
      line: s.line,
      caption: s.caption,
      vars: s.vars,
      state: {
        label: `Tree of choices for ${call}: the path is ${list(s.path)}, ${s.saved} of ${count(results.length, 'result')} found`,
        items: items.map((v, i) => itemCell(v, i, s, ordered)),
        marks: Array.from({ length: items.length + 1 }, (_, i) => (ordered ? (s.used[i] ? 'used' : '') : s.kind !== 'done' && i === s.start ? 'start' : '')),
        path: pathCells(s, slots, items),
        root: 'r',
        nodes: drawn,
        current,
        results: resultCells,
      },
    };
  });
  return { frames, results, events, calls, leaves };
}

function roleOf(v: TreeNode, s: Step, current: string, onRoute: Set<string>): Role {
  if (v.kind) return v.id === s.target ? 'bad' : 'muted';
  if (v.id === current && s.kind !== 'done') return s.kind === 'save' ? 'good' : 'active';
  if (onRoute.has(v.id) && s.kind !== 'done') return 'compare';
  return v.savedAt !== null && v.savedAt <= s.saved ? 'done' : 'idle';
}

/** An element in the row above the tree: on the path, out of reach (left of start), or free. */
function itemCell(value: number, i: number, s: Step, ordered: boolean): CtItem {
  const text = String(value);
  if (s.kind === 'done') return { text };
  if (i === s.i) return { text, role: s.kind === 'skip' ? 'bad' : s.kind === 'undo' ? undefined : 'active', turn: true };
  // The node's own route names the indexes on the path: "r.0.2" holds items[0] and items[2].
  const onPath = s.route[s.route.length - 1].split('.').slice(1).map(Number).includes(i);
  if (onPath) return { text, role: 'compare' };
  return !ordered && i < s.start ? { text, role: 'muted' } : { text };
}

function pathCells(s: Step, slots: number, items: number[]): CtPathCell[] {
  return Array.from({ length: Math.max(slots, s.path.length) }, (_, d): CtPathCell => {
    if (d < s.path.length) return { text: String(s.path[d]), role: s.kind === 'choose' && d === s.path.length - 1 ? 'active' : 'compare' };
    if (s.kind === 'undo' && d === s.path.length) return { text: String(items[s.i!]), leaving: true };
    return { text: '' };
  });
}

/** The last caption: the count, where it comes from, and the calls it took. */
function closing(mode: SearchMode, items: number[], k: number | null, found: number, calls: number): string {
  const n = items.length;
  const occurrences = [...new Set(items)].map((v) => items.filter((x) => x === v).length);
  const repeats = occurrences.filter((c) => c > 1);
  const made = `${FUNCTION[mode]} returns ${count(found, 'result')}`;
  switch (mode) {
    case 'subsets':
      return `${made}, 2^${n}, after ${count(calls, 'call')}: one call per subset.`;
    case 'uniqueSubsets':
      return `${made} after ${count(calls, 'call')}, one call per result.${repeats.length ? ` The plain search would give 2^${n} = ${2 ** n}, some of them more than once.` : ' No element occurs twice, so nothing was skipped.'}`;
    case 'combinations': {
      const uncut = Array.from({ length: Math.min(k!, n) + 1 }, (_, j) => binomial(n, j)).reduce((a, b) => a + b, 0);
      return `${made}, C(${n}, ${k}), after ${count(calls, 'call')}.${uncut > calls ? ` Without the cut it would take ${commas(uncut)}.` : ''}`;
    }
    case 'permutations':
      return `${made}, ${n}!, after ${count(calls, 'call')}: one call for each prefix of a permutation, the empty one included.`;
    case 'uniquePermutations':
      return `${made}${repeats.length ? `, ${n}! / ${repeats.length > 1 ? `(${repeats.map((c) => `${c}!`).join(' * ')})` : `${repeats[0]}!`}` : `, ${n}!`}, after ${count(calls, 'call')}.${
        repeats.length ? ` The plain search would give ${commas(factorial(n))}.` : ' No element occurs twice, so nothing was skipped.'
      }`;
  }
}

/** Split "1 2 2; unique" into the elements and the options after the semicolons. */
function readInput(text: string): { items: number[]; options: string[] } {
  const [head, ...rest] = text.split(';');
  const items = parseIntList(head, { min: 1, max: SEARCH_LIMITS.maxItems, lo: SEARCH_LIMITS.lo, hi: SEARCH_LIMITS.hi, what: 'elements' });
  return { items, options: rest.map((o) => o.trim().toLowerCase()).filter(Boolean) };
}

/** Refuse a run that is too long to watch or a tree that is too wide to read. */
function checked(input: SearchInput, hint: string): SearchInput {
  const { steps, leaves } = runSearch(input);
  const { maxFrames, maxLeaves } = SEARCH_LIMITS;
  if (steps.length > maxFrames) throw new InputError(`This search takes ${commas(steps.length)} steps, more than the ${maxFrames} the player shows. ${hint}`);
  if (leaves > maxLeaves) throw new InputError(`This tree has ${leaves} leaves, more than the ${maxLeaves} that stay readable. ${hint}`);
  return input;
}

export function parseSubsets(text: string): SearchInput {
  const { items, options } = readInput(text);
  let unique = false;
  let k: number | null = null;
  for (const option of options) {
    const size = /^k\s*=?\s*(-?\d{1,3})$/.exec(option);
    if (option === 'unique') unique = true;
    else if (size && k === null) k = Number(size[1]);
    else throw new InputError(size ? 'Give k only once.' : `Cannot read "${option}". After the elements write "; unique" or "; k 2".`);
  }
  if (k !== null && k < 0) throw new InputError(`k = ${k} is negative: combinations raises ValueError for it. Use 0 or more.`);
  if (k !== null && k > 9) throw new InputError('Use a k from 0 to 9.');
  if (k !== null && unique) throw new InputError('combinations has no unique version here. Use "; unique" or "; k 2", not both.');
  const mode = k !== null ? 'combinations' : unique ? 'uniqueSubsets' : 'subsets';
  return checked({ mode, items, k }, 'Use fewer elements, or add "; k 2" for the combinations of one size.');
}

export function parsePermutations(text: string): SearchInput {
  const { items, options } = readInput(text);
  for (const option of options) {
    if (option !== 'unique') throw new InputError(`Cannot read "${option}". After the elements write "; unique", or nothing.`);
  }
  const unique = options.length > 0;
  return checked({ mode: unique ? 'uniquePermutations' : 'permutations', items, k: null }, 'Use fewer elements, or repeat some and add "; unique".');
}
