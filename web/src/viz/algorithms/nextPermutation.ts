/**
 * The next permutation in place, drawn with NextPermutationView: the array as bars, where the
 * longest non-increasing tail is a staircase going down, and the orders visited in slots.
 *
 * Mirrors next_permutation in Algorithms/Advanced_Algorithms/Backtracking/
 * Subsets_and_Permutations/Python/subsets_and_permutations.py:
 * - the pivot is the last index with items[pivot] < items[pivot + 1];
 * - without one the whole list is reversed, which sorts it, and the call returns False;
 * - the partner is the last index with items[partner] > items[pivot]; the two are swapped and the
 *   tail after the pivot is reversed, and the call returns True.
 * Golden fixtures (__fixtures__/backtracking.json) pin every swap, the list after every call and
 * the value it returns.
 *
 * Input: "1 3 5 4 2" for one call, "1 2 3; cycle" for every call from the sorted order until it
 * comes back.
 */
import { InputError, parseIntList, type Frame, type Role } from '../core/types';
import type { NextPermutationState } from '../renderers/NextPermutationView';
import { commas } from './backtracking';

export interface NextInput {
  items: number[];
  /** Start from the sorted order and call until the result is False. */
  cycle: boolean;
}

export interface NextCall {
  swaps: Array<[number, number]>;
  after: number[];
  found: boolean;
}

export interface NextRun {
  frames: Array<Frame<NextPermutationState>>;
  calls: NextCall[];
}

export const NEXT_LIMITS = { maxItems: 8, lo: -9, hi: 99, maxFrames: 120 };

export const NEXT_CODE = [
  'pivot = n - 2',
  'while pivot >= 0 and items[pivot] >= items[pivot + 1]: pivot -= 1',
  'if pivot < 0: reverse items; return False',
  'partner = n - 1',
  'while items[partner] <= items[pivot]: partner -= 1',
  'swap(items[pivot], items[partner])',
  'reverse items[pivot + 1 ..]',
  'return True',
];
const L = { start: 0, scan: 1, last: 2, partner: 3, seek: 4, swap: 5, reverse: 6, done: 7 };

const list = (xs: number[]) => `[${xs.join(', ')}]`;

interface Bar {
  id: number;
  value: number;
}

interface Look {
  roles?: Record<number, Role>;
  pointers?: Record<number, string>;
  /** First index of the shaded tail. */
  tail?: number;
}

/** Every call as a list of steps, without the pictures, so that a parser can measure a long cycle. */
function runNext({ items: given, cycle }: NextInput) {
  const bars: Bar[] = (cycle ? [...given].sort((a, b) => a - b) : given).map((value, id) => ({ id, value }));
  const n = bars.length;
  const first = bars.map((b) => b.value);
  const calls: NextCall[] = [];
  const visited: number[][] = [first];
  const drafts: Array<{ frame: Omit<Frame<NextPermutationState>, 'state'>; bars: Bar[]; look: Look; seen: number; fresh: boolean }> = [];
  const value = (i: number) => bars[i].value;
  const values = () => bars.map((b) => b.value);

  const step = (line: number, caption: string, look: Look, vars: Array<[string, string | number]> = [], fresh = false) => {
    drafts.push({
      frame: { line, caption, vars: [...vars, ['items', list(values())], ...(cycle ? [['call', calls.length + (fresh || line === L.start ? 0 : 1)] as [string, number]] : [])] },
      bars: [...bars],
      look,
      seen: visited.length,
      fresh,
    });
  };
  const tones = (from: number): Record<number, Role> => Object.fromEntries(Array.from({ length: n - from }, (_, d) => [from + d, 'done' as Role]));

  const swaps: Array<[number, number]> = [];
  const swap = (i: number, j: number) => {
    swaps.push([i, j]);
    [bars[i], bars[j]] = [bars[j], bars[i]];
  };

  /** Reverse the bars from `lo` on, one step per swap. */
  const reverseFrom = (lo: number, line: number, why: string) => {
    let hi = n - 1;
    let opening = why;
    const from = lo;
    while (lo < hi) {
      const [a, b] = [value(lo), value(hi)];
      swap(lo, hi);
      step(line, `${opening}Swap items[${lo}] = ${a} and items[${hi}] = ${b}.`, { tail: from, roles: { [lo]: 'compare', [hi]: 'compare' } });
      opening = '';
      lo += 1;
      hi -= 1;
    }
  };

  /** One call of next_permutation, as the Python code runs it. */
  const call = (): boolean => {
    swaps.length = 0;
    let pivot = n - 2;
    while (pivot >= 0 && value(pivot) >= value(pivot + 1)) {
      step(
        L.scan,
        `items[${pivot}] = ${value(pivot)} >= items[${pivot + 1}] = ${value(pivot + 1)}, so the tail grows to ${list(values().slice(pivot))}. It never goes up, so it is the last order of its own elements.`,
        { tail: pivot, roles: { ...tones(pivot), [pivot]: 'compare', [pivot + 1]: 'compare' } },
        [['pivot', pivot]],
      );
      pivot -= 1;
    }
    if (pivot < 0) {
      reverseFrom(0, L.last, 'There is no pivot: the whole list never goes up, so this is the last order. Reversing it gives the sorted one. ');
      calls.push({ swaps: [...swaps], after: values(), found: false });
      step(
        L.last,
        `return False: ${n === 1 ? 'one element has a single order' : `there was no later order, and the list is sorted again, ${list(values())}`}.${cycle ? ` ${cycleSummary(calls)}` : ''}`,
        {},
        [['returned', 'False']],
        cycle,
      );
      return false;
    }
    const tail = pivot + 1;
    step(
      L.scan,
      `items[${pivot}] = ${value(pivot)} < items[${tail}] = ${value(tail)}: index ${pivot} is the pivot. The tail ${list(values().slice(tail))} has no later order of its own, so the ${value(pivot)} in front of it has to grow.`,
      { tail, roles: { ...tones(tail), [pivot]: 'active' }, pointers: { [pivot]: 'pivot' } },
      [['pivot', pivot]],
    );
    let partner = n - 1;
    while (value(partner) <= value(pivot)) {
      step(
        L.seek,
        `items[${partner}] = ${value(partner)} <= ${value(pivot)}: it would not make the pivot's place larger. Look one to the left.`,
        { tail, roles: { ...tones(tail), [pivot]: 'active', [partner]: 'compare' }, pointers: { [pivot]: 'pivot' } },
        [['pivot', pivot], ['partner', partner]],
      );
      partner -= 1;
    }
    const vars: Array<[string, number]> = [['pivot', pivot], ['partner', partner]];
    step(
      L.seek,
      `items[${partner}] = ${value(partner)} > ${value(pivot)}: the partner. The tail never goes up, so the first larger element met from the right is also the smallest one.`,
      { tail, roles: { ...tones(tail), [pivot]: 'active', [partner]: 'compare' }, pointers: { [pivot]: 'pivot', [partner]: 'partner' } },
      vars,
    );
    swap(pivot, partner);
    step(
      L.swap,
      `Swap the two. The ${value(pivot)} now stands at index ${pivot}, and the tail ${list(values().slice(tail))} still never goes up.`,
      { tail, roles: { ...tones(tail), [pivot]: 'active', [partner]: 'compare' }, pointers: { [pivot]: 'pivot', [partner]: 'partner' } },
      vars,
    );
    reverseFrom(tail, L.reverse, `Reverse the tail: from its last order to its first. `);
    calls.push({ swaps: [...swaps], after: values(), found: true });
    visited.push(values());
    step(
      L.done,
      `${n - tail === 1 ? 'A tail of one element needs no reversing. ' : ''}return True: ${list(values())} is the next order${cycle ? `, number ${visited.length}` : ` after ${list(first)}`}. The tail is as small as it can be, so no order lies between the two.`,
      { tail, roles: { [pivot]: 'active' } },
      [['returned', 'True']],
      true,
    );
    return true;
  };

  step(
    L.start,
    `${cycle ? `From the sorted order ${list(first)}, call next_permutation until it returns False.` : `next_permutation(${list(first)}).`} ${
      n === 1 ? 'There is no pair to compare.' : `Look for the pivot from the right: the last place where the list goes up.`
    }`,
    {},
  );
  while (call() && cycle);
  return { n, first, cycle, visited, drafts, calls };
}

export function nextPermutationTrace(input: NextInput): NextRun {
  const { n, first, cycle, visited, drafts, calls } = runNext(input);
  const frames = drafts.map(({ frame, bars: at, look, seen, fresh }): Frame<NextPermutationState> => ({
    ...frame,
    state: {
      bars: {
        items: at,
        roles: at.map((_, i) => look.roles?.[i] ?? 'idle'),
        pointers: look.pointers,
        range: look.tail === undefined ? undefined : { lo: look.tail, hi: n - 1 },
      },
      before: list(first),
      orders: cycle ? visited.map((order, r) => ({ text: list(order), open: r >= seen, fresh: fresh && calls.length > 0 && r === seen - 1 && frame.line === L.done })) : null,
    },
  }));
  return { frames, calls };
}

/** "6 calls made 8 swaps, 1.33 per call." */
function cycleSummary(calls: NextCall[]): string {
  const swaps = calls.reduce((s, c) => s + c.swaps.length, 0);
  const many = (x: number, word: string) => `${commas(x)} ${word}${x === 1 ? '' : 's'}`;
  return `The ${many(calls.length, 'call')} made ${many(swaps, 'swap')} in all, ${(swaps / calls.length).toFixed(2)} per call.`;
}

export function parseNextPermutation(text: string): NextInput {
  const [head, ...rest] = text.split(';');
  const { maxItems, lo, hi, maxFrames } = NEXT_LIMITS;
  const items = parseIntList(head, { min: 1, max: maxItems, lo, hi, what: 'elements' });
  const options = rest.map((o) => o.trim().toLowerCase()).filter(Boolean);
  for (const option of options) {
    if (option !== 'cycle') throw new InputError(`Cannot read "${option}". After the elements write "; cycle", or nothing for one call.`);
  }
  const input = { items, cycle: options.length > 0 };
  if (input.cycle) {
    // The steps grow with the number of orders: 6 different elements have 720 of them, 8 have 40,320.
    if (items.length > 6) throw new InputError('A cycle takes at most 6 elements. Use fewer of them, or leave "; cycle" out for one call.');
    const steps = runNext(input).drafts.length;
    if (steps > maxFrames) throw new InputError(`This cycle takes ${commas(steps)} steps, more than the ${maxFrames} the player shows. Use fewer elements, or repeat some.`);
  }
  return input;
}
