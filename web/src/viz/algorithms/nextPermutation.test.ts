import { describe, expect, it } from 'vitest';
import { InputError, type Frame } from '../core/types';
import type { NextPermutationState } from '../renderers/NextPermutationView';
import { fixtures, rng } from './backtrackingTestKit';
import { NEXT_CODE, NEXT_LIMITS, nextPermutationTrace, parseNextPermutation, type NextCall, type NextInput } from './nextPermutation';

const list = (xs: number[]) => `[${xs.join(', ')}]`;
const sorted = (xs: number[]) => [...xs].sort((a, b) => a - b);
const before = (a: number[], b: number[]) => a.map((x, i) => x - b[i]).find((d) => d !== 0) ?? 0;

/** Every different order of the elements, sorted: no pivot and no tail involved. */
function allOrders(items: number[]): number[][] {
  let prefixes: number[][] = [[]];
  for (let d = 0; d < items.length; d++) prefixes = prefixes.flatMap((p) => items.map((_, i) => i).filter((i) => !p.includes(i)).map((i) => [...p, i]));
  const orders = prefixes.map((p) => p.map((i) => items[i]));
  return [...new Map(orders.map((o) => [list(o), o])).values()].sort(before);
}

function randomInput(random: () => number): { text: string; input: NextInput } {
  const int = (lo: number, hi: number) => lo + Math.floor(random() * (hi - lo + 1));
  for (;;) {
    const cycle = random() < 0.3;
    const n = int(1, cycle ? 5 : 6);
    const top = [1, 3, 9, 99][int(0, 3)];
    const text = `${Array.from({ length: n }, () => int(top > 9 ? -9 : 0, top)).join(' ')}${cycle ? '; cycle' : ''}`;
    try {
      return { text, input: parseNextPermutation(text) };
    } catch (e) {
      if (!(e instanceof InputError)) throw e;
    }
  }
}

describe('nextPermutationTrace matches next_permutation (golden fixtures)', () => {
  const cases = fixtures.nextPermutation as Array<NextInput & { calls: NextCall[] }>;
  it('makes the same swaps in the same order, call by call', () => {
    expect(cases.length).toBe(50);
    for (const c of cases) expect(nextPermutationTrace({ items: c.items, cycle: c.cycle }).calls, list(c.items)).toEqual(c.calls);
  });
});

describe('nextPermutationTrace', () => {
  it('goes to the next order in the sorted list of all of them, and from the last to the first', () => {
    const random = rng(11);
    for (let t = 0; t < 600; t++) {
      const { text, input } = randomInput(random);
      const orders = allOrders(input.items);
      const { calls } = nextPermutationTrace(input);
      if (input.cycle) {
        expect(calls.map((c) => c.after), text).toEqual([...orders.slice(1), orders[0]]);
        expect(calls.map((c) => c.found), text).toEqual(orders.map((_, i) => i < orders.length - 1));
      } else {
        const at = orders.findIndex((o) => list(o) === list(input.items));
        expect(calls, text).toHaveLength(1);
        expect(calls[0].after, text).toEqual(orders[(at + 1) % orders.length]);
        expect(calls[0].found, text).toBe(at < orders.length - 1);
      }
    }
  }, 60_000);

  it('keeps the same bars and the same slots in every step', () => {
    const random = rng(12);
    for (let t = 0; t < 600; t++) {
      const { text, input } = randomInput(random);
      const { frames } = nextPermutationTrace(input);
      const ids = (s: NextPermutationState) => s.bars.items.map((b) => `${b.id}:${b.value}`).sort().join();
      const first = frames[0].state;
      for (const { state: s } of frames) {
        expect(ids(s), text).toBe(ids(first));
        expect(s.orders?.map((o) => o.text), text).toEqual(first.orders?.map((o) => o.text));
      }
      const open = frames.map((f) => f.state.orders?.filter((o) => o.open).length ?? 0);
      expect(open.every((x, i) => i === 0 || open[i - 1] - x === 0 || open[i - 1] - x === 1), text).toBe(true);
      expect(open[open.length - 1], text).toBe(0);
    }
  }, 60_000);
});

/** Every caption must match a pattern as a whole; its numbers are recomputed from the bars shown. */
function captionProblems(text: string, input: NextInput, frames: Array<Frame<NextPermutationState>>): string[] {
  const out: string[] = [];
  const orders = allOrders(input.items);
  const n = input.items.length;
  const L = '(\\[[^\\]]*\\])';
  const N = '(-?\\d+)';
  const start = input.cycle ? sorted(input.items) : input.items;
  let at = [...start]; // the list when the call began
  let swaps = 0;
  let calls = 0;
  const shown = frames.map((f) => f.state.bars.items.map((b) => b.value));
  frames.forEach((f, t) => {
    const c = f.caption;
    const now = shown[t];
    const was = shown[Math.max(0, t - 1)];
    const is = (what: string, a: unknown, b: unknown) => {
      if (String(a) !== String(b)) out.push(`${text}, step ${t + 1}, ${what}: says ${a}, want ${b}: "${c}"`);
    };
    const match = (pattern: string) => new RegExp(`^${pattern}$`).exec(c)?.slice(1);
    if (/undefined|NaN|null|Infinity| {2}|\.\.(?! )/.test(c)) out.push(`${text}, step ${t + 1}, wording: "${c}"`);
    if (/\b1 (calls|swaps|elements)\b|\b([02-9]|\d\d+) (call|swap|element)\b/.test(c.replace(/\.\d+/g, ''))) out.push(`${text}, step ${t + 1}, plural: "${c}"`);
    is('the list shown beside the code', new Map(f.vars).get('items'), list(now));

    // The pivot of this call, by its definition.
    const pivot = at.reduce((p, x, i) => (i < n - 1 && x < at[i + 1] ? i : p), -1);
    let m: string[] | undefined;
    if (t === 0) {
      is('the start', c.startsWith(input.cycle ? `From the sorted order ${list(start)}, call` : `next_permutation(${list(start)}).`), true);
      is('whether there is a pair', /There is no pair/.test(c), n === 1);
    } else if ((m = match(`items\\[(\\d+)\\] = ${N} >= items\\[(\\d+)\\] = ${N}, so the tail grows to ${L}\\. It never goes up, so it is the last order of its own elements\\.`))) {
      const i = Number(m[0]);
      is('the pair', m.join('|'), [i, now[i], i + 1, now[i + 1], list(now.slice(i))].join('|'));
      is('a tail right of the pivot', i > pivot && now[i] >= now[i + 1], true);
    } else if ((m = match(`items\\[(\\d+)\\] = ${N} < items\\[(\\d+)\\] = ${N}: index (\\d+) is the pivot\\. The tail ${L} has no later order of its own, so the ${N} in front of it has to grow\\.`))) {
      is('the pivot', m.join('|'), [pivot, now[pivot], pivot + 1, now[pivot + 1], pivot, list(now.slice(pivot + 1)), now[pivot]].join('|'));
    } else if ((m = match(`items\\[(\\d+)\\] = ${N} <= ${N}: it would not make the pivot's place larger\\. Look one to the left\\.`))) {
      const j = Number(m[0]);
      is('the candidate', m.slice(1).join('|'), [now[j], now[pivot]].join('|'));
      is('that it is not larger', now[j] <= now[pivot], true);
    } else if ((m = match(`items\\[(\\d+)\\] = ${N} > ${N}: the partner\\. The tail never goes up, so the first larger element met from the right is also the smallest one\\.`))) {
      const j = Number(m[0]);
      const larger = now.slice(pivot + 1).filter((x) => x > now[pivot]);
      is('the partner', m.slice(1).join('|'), [Math.min(...larger), now[pivot]].join('|'));
      is('the last of them', j, now.lastIndexOf(Math.min(...larger)));
    } else if ((m = match(`Swap the two\\. The ${N} now stands at index (\\d+), and the tail ${L} still never goes up\\.`))) {
      swaps += 1;
      is('the swap', m.join('|'), [now[pivot], pivot, list(now.slice(pivot + 1))].join('|'));
      is('that the place grew', now[pivot] > at[pivot], true);
      is('that the tail never goes up', now.slice(pivot + 1).every((x, i, tail) => i === 0 || tail[i - 1] >= x), true);
    } else if ((m = match(`(Reverse the tail: from its last order to its first\\. |There is no pivot: the whole list never goes up, so this is the last order\\. Reversing it gives the sorted one\\. )?Swap items\\[(\\d+)\\] = ${N} and items\\[(\\d+)\\] = ${N}\\.`))) {
      swaps += 1;
      const [i, j] = [Number(m[1]), Number(m[3])];
      is('the two values', [m[2], m[4]].join('|'), [was[i], was[j]].join('|'));
      is('mirror images in the tail', i + j, pivot + 1 + n - 1);
      is('the opening', m[0] === undefined ? 'none' : m[0].startsWith('There is no pivot'), i === pivot + 1 ? pivot < 0 : 'none');
    } else if ((m = match(`(A tail of one element needs no reversing\\. )?return True: ${L} is the next order(?:, number (\\d+)| after ${L})\\. The tail is as small as it can be, so no order lies between the two\\.`))) {
      calls += 1;
      const rank = orders.findIndex((o) => list(o) === list(at));
      is('the next order', m[1], list(orders[rank + 1]));
      is('the list shown', m[1], list(now));
      is('a tail of one element', m[0] !== undefined, pivot === n - 2);
      if (input.cycle) is('its number', m[2], rank + 2);
      else is('the order before', m[3], list(start));
      at = [...now];
    } else if ((m = match(`return False: (?:one element has a single order|there was no later order, and the list is sorted again, ${L})\\.(?: The ([\\d,]+) calls? made ([\\d,]+) swaps? in all, (\\d+\\.\\d\\d) per call\\.)?`))) {
      calls += 1;
      is('the sorted list', m[0] ?? list(now), list(orders[0]));
      is('one element', m[0] === undefined, n === 1);
      if (input.cycle) is('the summary', m.slice(1).join('|'), [orders.length, swaps, (swaps / orders.length).toFixed(2)].join('|'));
      else is('no summary', m[1], undefined);
      at = [...now];
    } else {
      out.push(`${text}, step ${t + 1}: no pattern for "${c}"`);
    }
  });
  if (calls !== (input.cycle ? orders.length : 1)) out.push(`${text}: ${calls} calls`);
  return out;
}

describe('the captions', () => {
  it('state only numbers that the list confirms, on random inputs', () => {
    const random = rng(13);
    const problems: string[] = [];
    for (let t = 0; t < 3000; t++) {
      const { text, input } = randomInput(random);
      problems.push(...captionProblems(text, input, nextPermutationTrace(input).frames));
    }
    expect(problems.slice(0, 20)).toEqual([]);
  }, 120_000);

  it('point at the line of pseudocode that runs', () => {
    const { frames } = nextPermutationTrace({ items: [1, 3, 5, 4, 2], cycle: false });
    const lineOf = (text: string) => NEXT_CODE[frames.find((f) => f.caption.includes(text))!.line!];
    expect(lineOf('the tail grows')).toContain('pivot -= 1');
    expect(lineOf('the partner.')).toContain('partner -= 1');
    expect(lineOf('Swap the two')).toContain('swap(');
    expect(lineOf('Reverse the tail')).toContain('reverse items[pivot + 1');
    expect(lineOf('return True')).toBe('return True');
    const last = nextPermutationTrace({ items: [3, 2, 1], cycle: false }).frames.at(-1)!;
    expect(NEXT_CODE[last.line!]).toContain('return False');
  });
});

describe('parseNextPermutation', () => {
  it('reads a list and the cycle option', () => {
    expect(parseNextPermutation('1 3 5 4 2')).toEqual({ items: [1, 3, 5, 4, 2], cycle: false });
    expect(parseNextPermutation('3, 1, 2; Cycle')).toEqual({ items: [3, 1, 2], cycle: true });
  });

  it('accepts a cycle exactly when it fits the player', () => {
    const shapes = (n: number): number[][] => (n === 1 ? [[1]] : shapes(n - 1).flatMap((s) => [[...s, s[n - 2]], [...s, s[n - 2] + 1]]));
    for (let n = 1; n <= 5; n++) {
      for (const items of shapes(n)) {
        const fits = nextPermutationTrace({ items, cycle: true }).frames.length <= NEXT_LIMITS.maxFrames;
        const read = () => parseNextPermutation(`${items.join(' ')}; cycle`);
        if (fits) expect(read(), list(items)).toEqual({ items, cycle: true });
        else expect(read, list(items)).toThrow(/takes [\d,]+ steps, more than the 120/);
      }
    }
  });

  it('gives friendly errors', () => {
    expect(() => parseNextPermutation('')).toThrow(/between 1 and 8 elements/);
    expect(() => parseNextPermutation('1 2 3 4 5 6 7 8 9')).toThrow(/between 1 and 8 elements/);
    expect(() => parseNextPermutation('1 2; all')).toThrow(/Cannot read "all"/);
    expect(() => parseNextPermutation('1 2 3 4 5 6 7; cycle')).toThrow(/at most 6 elements/);
    expect(() => parseNextPermutation('1 2 3 4 5 6; cycle')).toThrow(/takes [\d,]+ steps/);
  });
});
