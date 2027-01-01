import { describe, expect, it } from 'vitest';
import { InputError, type Frame } from '../core/types';
import type { ChoiceTreeState } from '../renderers/ChoiceTreeView';
import { layoutRooted } from '../renderers/RootedTreeView';
import { fixtures, rng } from './backtrackingTestKit';
import {
  PERMUTATIONS_CODE,
  SEARCH_LIMITS,
  SUBSETS_CODE,
  parsePermutations,
  parseSubsets,
  searchTrace,
  type SearchEvent,
  type SearchInput,
  type SearchMode,
} from './subsetsAndPermutations';

const list = (xs: number[]) => `[${xs.join(', ')}]`;
const sorted = (xs: number[]) => [...xs].sort((a, b) => a - b);
const isUnique = (mode: SearchMode) => mode === 'uniqueSubsets' || mode === 'uniquePermutations';
const isOrdered = (mode: SearchMode) => mode === 'permutations' || mode === 'uniquePermutations';

/** Lexicographic order of index or value lists, a prefix first. */
const before = (a: number[], b: number[]) => {
  for (let i = 0; i < Math.min(a.length, b.length); i++) if (a[i] !== b[i]) return a[i] - b[i];
  return a.length - b.length;
};
const once = (lists: number[][]) => [...new Map(lists.map((l) => [list(l), l])).values()];

/** The results without a search tree: index lists from bitmasks or from every tuple, sorted. */
function bruteForce({ mode, items, k }: SearchInput): number[][] {
  const n = items.length;
  let picks: number[][] = [];
  if (isOrdered(mode)) {
    picks = [[]];
    for (let d = 0; d < n; d++) picks = picks.flatMap((p) => items.map((_, i) => i).filter((i) => !p.includes(i)).map((i) => [...p, i]));
  } else {
    for (let mask = 0; mask < 1 << n; mask++) picks.push(items.map((_, i) => i).filter((i) => (mask >> i) & 1));
    if (k !== null) picks = picks.filter((p) => p.length === k);
  }
  if (!isUnique(mode)) return picks.sort(before).map((p) => p.map((i) => items[i]));
  const values = sorted(items);
  return once(picks.map((p) => p.map((i) => values[i]))).sort(before);
}

/** A random input that the parser of its visualization accepts. */
function randomInput(random: () => number): { text: string; input: SearchInput } {
  const int = (lo: number, hi: number) => lo + Math.floor(random() * (hi - lo + 1));
  for (;;) {
    const ordered = random() < 0.4;
    const top = [1, 3, 9, 99][int(0, 3)];
    const n = int(1, SEARCH_LIMITS.maxItems);
    const items = Array.from({ length: n }, () => int(top > 9 ? -9 : 0, top)).join(' ');
    const text = ordered ? `${items}${random() < 0.7 ? '; unique' : ''}` : `${items}${['', '; unique', `; k ${int(0, n + 1)}`][int(0, 2)]}`;
    try {
      return { text, input: ordered ? parsePermutations(text) : parseSubsets(text) };
    } catch (e) {
      if (!(e instanceof InputError)) throw e;
    }
  }
}

describe('searchTrace matches subsets_and_permutations.py (golden fixtures)', () => {
  const cases = fixtures.choices as Array<SearchInput & { results: number[][]; events: SearchEvent[] }>;
  it('replays every call, choice and undo, and saves the same results in the same order', () => {
    expect(cases.length).toBe(60);
    for (const c of cases) {
      const run = searchTrace({ mode: c.mode, items: c.items, k: c.k });
      const name = `${c.mode} ${list(c.items)} ${c.k ?? ''}`;
      expect(run.results, name).toEqual(c.results);
      expect(run.events, name).toEqual(c.events);
      expect(run.calls, name).toBe(c.events.filter((e) => e[0] === 'call').length);
    }
  });
});

describe('searchTrace', () => {
  it('finds the brute-force results in the specified order, on random inputs', () => {
    const random = rng(1);
    for (let t = 0; t < 1000; t++) {
      const { text, input } = randomInput(random);
      expect(searchTrace(input).results, text).toEqual(bruteForce(input));
    }
  }, 60_000);

  it('draws a picture that keeps its size, with the path marked from the root', () => {
    const random = rng(2);
    const problems: string[] = [];
    for (let t = 0; t < 600; t++) {
      const { text, input } = randomInput(random);
      const { frames } = searchTrace(input);
      const first = frames[0].state;
      const at = JSON.stringify([...layoutRooted({ id: 't', root: first.root, nodes: first.nodes }).pos]);
      let previous = '';
      frames.forEach((f, i) => {
        const s = f.state;
        const fail = (what: string) => problems.push(`${text}, step ${i + 1}: ${what}`);
        if (JSON.stringify([...layoutRooted({ id: 't', root: s.root, nodes: s.nodes }).pos]) !== at) fail('the tree moved');
        if (s.results.map((r) => r.text).join() !== first.results.map((r) => r.text).join()) fail('the result slots changed');
        if (s.path.length !== first.path.length || s.marks.length !== s.items.length + 1) fail('a row changed its length');
        // The thick edges are exactly the route from the root to the current node.
        const parent = new Map(s.nodes.flatMap((n) => n.children.map((c) => [c, n.id] as const)));
        const route: string[] = [];
        for (let id = s.current; id !== undefined; id = parent.get(id)!) route.unshift(id);
        if (i < frames.length - 1 && s.nodes.filter((n) => n.edge === 'path').map((n) => n.id).sort().join() !== [...route].sort().join()) fail('the marked path is not the route');
        const byId = new Map(s.nodes.map((n) => [n.id, n]));
        if (route.some((id) => byId.get(id)!.hidden)) fail('a node of the path is hidden');
        const labels = route.slice(1).map((id) => byId.get(id)!.label);
        if (labels.join() !== s.path.filter((c) => c.text && !c.leaving).map((c) => c.text).join()) fail('the path row differs from the tree');
        const picture = JSON.stringify(s);
        if (picture === previous) fail('the picture did not change');
        previous = picture;
      });
    }
    expect(problems.slice(0, 20)).toEqual([]);
  }, 60_000);

  it('draws one ring per skipped element and one per cut loop', () => {
    const rings = (input: SearchInput) => searchTrace(input).frames.at(-1)!.state.nodes.filter((n) => n.kind).map((n) => `${n.id}:${n.label}`);
    expect(rings({ mode: 'subsets', items: [1, 1, 2], k: null })).toEqual([]);
    expect(rings({ mode: 'uniqueSubsets', items: [1, 2, 2], k: null })).toEqual(['r.0.s2:2', 'r.s2:2']);
    expect(rings({ mode: 'uniquePermutations', items: [1, 1, 2], k: null })).toEqual(['r.s1:1', 'r.2.s1:1']);
    expect(rings({ mode: 'combinations', items: [1, 2, 3, 4], k: 2 })).toEqual(['r.cut:cut']);
    expect(rings({ mode: 'combinations', items: [1, 2, 3, 4, 5], k: 4 })).toHaveLength(6);
    expect(rings({ mode: 'combinations', items: [1, 2], k: 3 })).toEqual(['r.cut:cut']);
  });
});

/**
 * What is wrong with the captions of one run. Every caption must match one pattern as a whole,
 * and every number and list in it is recomputed here from the input, the brute-force results and
 * the path the picture shows.
 */
function captionProblems(text: string, input: SearchInput, frames: Array<Frame<ChoiceTreeState>>): string[] {
  const { mode, items: given, k } = input;
  const items = isUnique(mode) ? sorted(given) : given;
  const n = items.length;
  const want = bruteForce(input);
  const out: string[] = [];
  const name = { subsets: 'subsets', uniqueSubsets: 'unique_subsets', combinations: 'combinations', permutations: 'permutations', uniquePermutations: 'unique_permutations' }[mode];
  const L = '\\[[^\\]]*\\]';
  let found = 0;
  // The call at the root is counted where it saves the empty path, or here if it saves nothing.
  let calls = mode === 'subsets' || mode === 'uniqueSubsets' || k === 0 ? 0 : 1;
  frames.forEach((f, i) => {
    const c = f.caption;
    const s = f.state;
    const is = (what: string, a: unknown, b: unknown) => {
      if (String(a) !== String(b)) out.push(`${text}, step ${i + 1}, ${what}: says ${a}, want ${b}: "${c}"`);
    };
    const match = (pattern: string) => new RegExp(`^${pattern}$`).exec(c);
    const route = s.current.split('.').slice(1).map(Number);
    const path = list(route.map((x) => items[x]));
    const vars = new Map(f.vars);
    if (/undefined|NaN|null|Infinity| {2}|\.\.(?! )|: [^.]*: [^.]*: /.test(c)) out.push(`${text}, step ${i + 1}, wording: "${c}"`);
    if (/\b1 (elements|results|calls)\b|\b([02-9]|\d\d+) (element|result|call)\b/.test(c.replace(/\bresult \d+/g, ''))) out.push(`${text}, step ${i + 1}, plural: "${c}"`);
    if (/\ba (8|11|18|8\d)\b|\ban (?!8|11|18|order|element|unused)/.test(c)) out.push(`${text}, step ${i + 1}, article: "${c}"`);

    let m: RegExpExecArray | null;
    if (i === 0) {
      is('the call', c.startsWith(`${name}(${list(given)}${k === null ? '' : `, ${k}`})`), true);
      const copy = new RegExp(`sorts a copy first, (${L}),`).exec(c);
      if (isUnique(mode)) is('the sorted copy', copy ? copy[1] : list(given), list(items));
      const size = /a path of size (\d+)/.exec(c);
      if (mode === 'combinations') is('the size', size?.[1], k);
      const all = /a path with (?:all (\d+) elements|the one element)/.exec(c);
      if (mode === 'permutations') is('n', all?.[1] ?? 1, n);
    } else if (i === frames.length - 1) {
      m = match(`${name} returns ([\\d,]+) results?(.*?) after ([\\d,]+) calls?(.*) The path is empty again, because every choice was undone\\.`);
      is('the closing pattern', m !== null, true);
      if (!m) return;
      const number = (x: string) => Number(x.replace(/,/g, ''));
      is('the count', number(m[1]), want.length);
      is('the calls', number(m[3]), calls);
      const fact = (x: number): number => (x < 2 ? 1 : x * fact(x - 1));
      const rest = `${m[2]}${m[4]}`;
      const groups = [...new Set(items)].map((v) => items.filter((x) => x === v).length).filter((g) => g > 1);
      if (mode === 'subsets') is('2^n', /2\^(\d+)/.exec(rest)?.[1], n);
      if (mode === 'uniqueSubsets' && groups.length) is('the plain count', /2\^(\d+) = (\d+)/.exec(rest)?.slice(1).join(), `${n},${2 ** n}`);
      if (mode === 'combinations') {
        is('C(n, k)', /C\((\d+), (\d+)\)/.exec(rest)?.slice(1).join(), `${n},${k}`);
        const uncut = Array.from({ length: 1 << n }, (_, mask) => items.filter((_x, j) => (mask >> j) & 1).length).filter((size) => size <= k!).length;
        is('the calls without the cut', /Without the cut it would take ([\d,]+)/.exec(rest)?.[1] ?? calls, uncut);
      }
      if (mode === 'permutations') is('n!', /(\d+)!/.exec(rest)?.[1], n);
      if (mode === 'uniquePermutations') {
        const numbers = [...rest.matchAll(/(\d+)!/g)].map((x) => Number(x[1]));
        is('the formula', numbers.slice(1).reduce((q, g) => q / fact(g), fact(numbers[0])), want.length);
        if (groups.length) is('the plain count', number(/plain search would give ([\d,]+)/.exec(rest)?.[1] ?? '0'), fact(n));
      }
      if (isUnique(mode)) is('whether a value repeats', /No element occurs twice/.test(rest), groups.length === 0);
    } else if (c.includes('a copy of the path is saved')) {
      calls += 1;
      m = match(`(.*), so a copy of the path is saved: result (\\d+), (${L})\\.(?: It looks the same as result (\\d+): equal elements at different positions count as different here\\.)?(.*)`);
      is('the save pattern', m !== null, true);
      if (!m) return;
      found += 1;
      is('the result number', m[2], found);
      is('the result', m[3], list(want[found - 1]));
      is('the path', m[3], path);
      const same = want.slice(0, found - 1).findIndex((r) => list(r) === list(want[found - 1]));
      is('the repeated result', m[4] ?? 'none', same < 0 ? 'none' : same + 1);
      const size = /size (\d+)|all (\d+) elements/.exec(m[1]);
      if (size) is('the size', size[1] ?? size[2], route.length);
      const open = new RegExp(`From start = (\\d+) on, (${L}) can still be added`).exec(m[5]);
      const start = route.length ? route[route.length - 1] + 1 : 0;
      if (open) is('what is open', open.slice(1).join(), [start, list(items.slice(start))].join());
      if (k === null && !isOrdered(mode)) is('whether anything is open', open !== null, start < n);
    } else if ((m = match(`(?:(.*?) (?:is|are) used, so the loop passes (?:it|them)\\. )?(Choose|Skip) items\\[(\\d+)\\] = (-?\\d+): (.*)`))) {
      const x = Number(m[3]);
      const here = m[2] === 'Choose' ? route.slice(0, -1) : route;
      is('the element', m[4], items[x]);
      is('i', vars.get('i'), x);
      if (m[1]) {
        const passed = [...m[1].matchAll(/i = (\d+)/g)].map((p) => Number(p[1]));
        is('the used elements passed', passed.every((p) => here.includes(p) && p < x) && passed.join() === passed.map((_, d) => passed[0] + d).join() && passed.at(-1) === x - 1, true);
      }
      if (isOrdered(mode)) is('whether used ones were passed', m[1] !== undefined, here.includes(x - 1));
      if (m[2] === 'Choose') {
        is('the chosen index', route.at(-1), x);
        const made = new RegExp(`the path becomes (${L}), and (?:the search goes on from start = (\\d+)|used\\[(\\d+)\\] is set)\\.`).exec(m[5]);
        is('the new path', made?.[1], path);
        is('the next start', made?.[2] ?? Number(made?.[3]) + 1, x + 1);
        if (isOrdered(mode) || (k !== null && route.length < k)) calls += isOrdered(mode) ? (route.length < n ? 1 : 0) : 1;
      } else {
        is('that the element repeats', items[x - 1], items[x]);
        const tried = new RegExp('already tried an? (-?\\d+)').exec(m[5]);
        is('the value tried', tried?.[1], items[x]);
        const why = /i = (\d+) > start = (\d+), and items\[(\d+)\] is equal/.exec(m[5]);
        const left = /the equal items\[(\d+)\] just before it is unused/.exec(m[5]);
        if (isOrdered(mode)) is('the unused neighbour', left?.[1] === String(x - 1) && !route.includes(x - 1), true);
        else is('i > start', why?.slice(1).join(), [x, route.length ? route.at(-1)! + 1 : 0, x - 1].join());
      }
    } else if ((m = match(`Undo: the search below (-?\\d+) has returned, so (-?\\d+) is popped(?: and used\\[(\\d+)\\] is cleared)?\\. The path is (${L}) again, as it was before the choice\\.(?: Next is i = (\\d+)\\.| Nothing is left to try at (the root|this node)\\.)?`))) {
      const x = Number(vars.get('i'));
      is('the popped element', [m[1], m[2]].join(), [items[x], items[x]].join());
      if (isOrdered(mode)) is('the cleared mark', m[3], x);
      is('the path after the undo', m[4], path);
      const end = k === null ? n - 1 : n - (k - route.length);
      const next = isOrdered(mode) ? items.findIndex((_, j) => j > x && !route.includes(j)) : x < end ? x + 1 : -1;
      is('the next index', m[5] ?? -1, next);
      if (m[6]) is('where nothing is left', m[6], route.length ? 'this node' : 'the root');
    } else if ((m = match(`The loop ends before i = (\\d+): the path still needs (\\d+) elements, and from there on only (\\d+) (is|are) left, (${L})\\. No branch there can reach size (\\d+), so none is entered\\.`))) {
      const missing = k! - route.length;
      const from = Number(m[1]);
      is('the elements missing', m[2], missing);
      is('the elements left', m[5], list(items.slice(from)));
      is('how many are left', [m[3], m[4]].join(), [n - from, n - from === 1 ? 'is' : 'are'].join());
      is('the first index cut', n - from, missing - 1);
      is('the size', m[6], k);
    } else if ((m = match('The loop does not run once: k = (\\d+) is more than the (\\d+) elements? there (is|are), so no branch can reach size (\\d+)\\.'))) {
      is('k and n', m.slice(1).join(), [k, n, n === 1 ? 'is' : 'are', k].join());
      is('k > n', k! > n, true);
    } else {
      out.push(`${text}, step ${i + 1}: no pattern for "${c}"`);
    }
    if (i < frames.length - 1) {
      is('the path variable', vars.get('path'), path);
      is('the results variable', vars.get('results'), found);
    }
  });
  if (found !== want.length) out.push(`${text}: ${found} results saved, want ${want.length}`);
  return out;
}

describe('the captions', () => {
  it('state only numbers that the input confirms, on random inputs', () => {
    const random = rng(3);
    const problems: string[] = [];
    for (let t = 0; t < 2500; t++) {
      const { text, input } = randomInput(random);
      problems.push(...captionProblems(text, input, searchTrace(input).frames));
    }
    expect(problems.slice(0, 20)).toEqual([]);
  }, 120_000);

  it('count the calls of the articles examples', () => {
    const last = (input: SearchInput) => searchTrace(input).frames.at(-1)!.caption;
    expect(last({ mode: 'subsets', items: [1, 2, 3], k: null })).toContain('returns 8 results, 2^3, after 8 calls');
    expect(last({ mode: 'combinations', items: [1, 2, 3, 4], k: 2 })).toContain('returns 6 results, C(4, 2), after 10 calls. Without the cut it would take 11.');
    expect(last({ mode: 'permutations', items: [1, 2, 3], k: null })).toContain('returns 6 results, 3!, after 16 calls');
    expect(last({ mode: 'uniquePermutations', items: [1, 1, 2], k: null })).toContain('returns 3 results, 3! / 2!, after 9 calls');
  });

  it('point at the line of pseudocode that runs', () => {
    const lineOf = (input: SearchInput, start: string) => searchTrace(input).frames.find((f) => f.caption.includes(start))!.line!;
    const some = (mode: SearchMode, items: number[], k: number | null = null) => ({ mode, items, k });
    expect(SUBSETS_CODE[lineOf(some('uniqueSubsets', [1, 1]), 'Skip')]).toContain('i > start');
    expect(SUBSETS_CODE[lineOf(some('subsets', [1]), 'Choose')]).toContain('# choose');
    expect(SUBSETS_CODE[lineOf(some('subsets', [1]), 'Undo')]).toContain('# undo');
    expect(SUBSETS_CODE[lineOf(some('combinations', [1, 2, 3], 2), 'The loop ends')]).toContain('n - (k - len(path))');
    expect(PERMUTATIONS_CODE[lineOf(some('uniquePermutations', [1, 1]), 'Skip')]).toContain('not used[i - 1]');
    expect(PERMUTATIONS_CODE[lineOf(some('permutations', [1]), 'Choose')]).toContain('# choose');
    expect(PERMUTATIONS_CODE[lineOf(some('permutations', [1]), 'Undo')]).toContain('# undo');
    expect(PERMUTATIONS_CODE[lineOf(some('permutations', [1]), 'saved')]).toContain('results.append');
  });
});

describe('the parsers', () => {
  it('read the elements and the mode', () => {
    expect(parseSubsets('1 2 3')).toEqual({ mode: 'subsets', items: [1, 2, 3], k: null });
    expect(parseSubsets('2, 1, 2 ; Unique')).toEqual({ mode: 'uniqueSubsets', items: [2, 1, 2], k: null });
    expect(parseSubsets('1 2 3 4; k 2')).toEqual({ mode: 'combinations', items: [1, 2, 3, 4], k: 2 });
    expect(parseSubsets('1 2; k=0')).toEqual({ mode: 'combinations', items: [1, 2], k: 0 });
    expect(parsePermutations('3 1 2')).toEqual({ mode: 'permutations', items: [3, 1, 2], k: null });
    expect(parsePermutations('1 1 2; unique')).toEqual({ mode: 'uniquePermutations', items: [1, 1, 2], k: null });
  });

  it('accept exactly the runs that are short and narrow enough', () => {
    const accepted = (read: () => unknown) => {
      try {
        read();
        return true;
      } catch (e) {
        expect(e).toBeInstanceOf(InputError);
        return false;
      }
    };
    const fits = (input: SearchInput) => {
      const { frames, leaves } = searchTrace(input);
      return frames.length <= SEARCH_LIMITS.maxFrames && leaves <= SEARCH_LIMITS.maxLeaves;
    };
    /** Sorted lists over 1, 2, 3, ... without a gap: one of each shape of repeats. */
    const shapes = (n: number): number[][] => (n === 1 ? [[1]] : shapes(n - 1).flatMap((s) => [[...s, s[n - 2]], [...s, s[n - 2] + 1]]));
    let widest = 0;
    let longest = 0;
    const check = (input: SearchInput, read: () => unknown) => {
      expect(accepted(read), `${input.mode} ${list(input.items)} ${input.k}`).toBe(fits(input));
      if (!fits(input)) return;
      const run = searchTrace(input);
      widest = Math.max(widest, run.leaves);
      longest = Math.max(longest, run.frames.length);
    };
    for (let n = 1; n <= 6; n++) {
      for (const items of shapes(n)) {
        const text = items.join(' ');
        check({ mode: 'uniqueSubsets', items, k: null }, () => parseSubsets(`${text}; unique`));
        if (n <= 5) check({ mode: 'uniquePermutations', items, k: null }, () => parsePermutations(`${text}; unique`));
      }
      const items = Array.from({ length: n }, (_, i) => i + 1);
      check({ mode: 'subsets', items, k: null }, () => parseSubsets(items.join(' ')));
      if (n <= 5) check({ mode: 'permutations', items, k: null }, () => parsePermutations(items.join(' ')));
      for (let k = 0; k <= 9; k++) check({ mode: 'combinations', items, k }, () => parseSubsets(`${items.join(' ')}; k ${k}`));
    }
    expect([widest, longest]).toEqual([17, 96]);
    expect(() => parseSubsets('1 2 3 4 5 6')).toThrow(/takes 192 steps, more than the 120/);
    expect(() => parseSubsets('1 2 3 4 5 6; k 3')).toThrow(/has 25 leaves, more than the 17/);
    expect(() => parsePermutations('1 2 3 4')).toThrow(/takes 154 steps/);
  }, 60_000);

  it('give friendly errors', () => {
    expect(() => parseSubsets('')).toThrow(/between 1 and 6 elements/);
    expect(() => parseSubsets('1 2 3 4 5 6 7')).toThrow(/between 1 and 6 elements/);
    expect(() => parseSubsets('1 x')).toThrow(/not a whole number/);
    expect(() => parseSubsets('1 100')).toThrow(/outside the supported range/);
    expect(() => parseSubsets('1 2; k -1')).toThrow(/raises ValueError/);
    expect(() => parseSubsets('1 2; k 12')).toThrow(/k from 0 to 9/);
    expect(() => parseSubsets('1 2; k 1; k 2')).toThrow(/only once/);
    expect(() => parseSubsets('1 2; k 1; unique')).toThrow(/not both/);
    expect(() => parseSubsets('1 2; all')).toThrow(/Cannot read "all"/);
    expect(() => parsePermutations('1 2; k 1')).toThrow(/Cannot read "k 1"/);
  });
});
