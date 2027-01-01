/**
 * Pollard's rho, after pollards_rho.py (Algorithms/Mathematical_Algorithms/Number_Theory):
 *
 * - rhoTrace follows pollards_rho(n) with a small batch, every step of Brent's search: the saved
 *   value, the moving value, their difference, the product of the batch and its gcd with n, and
 *   the second walk when a batch's gcd is n. Next to what the code sees, each frame carries what
 *   it cannot see: the same sequence modulo the prime p that the run finds.
 * - rhoFactorTrace follows prime_factors(n) for any n up to 2^64 - 1: small primes divided out,
 *   then Miller-Rabin and rho in turn until every part is prime.
 *
 * Both log the calls they make, and the fixtures in numberTheory.json pin those logs.
 */
import type { Frame, Role } from '../core/types';
import { InputError } from '../core/types';
import type { StripData } from '../ui/molecules/Strip';
import { SYM } from '../ui/symbols';
import { callOf, parseBig, parseNum, segments, type StripSlot } from './numberTheoryCommon';

const X = SYM.times;
const START = 2;
const BATCH = 128;
const SMALL_PRIMES = [2, 3, 5, 7, 11, 13, 17, 19, 23, 29, 31, 37];
export const RHO_MAX_N = 99999;
export const RHO_MAX_BATCH = 8;
/** Rounds up to this length are shown step by step, longer ones batch by batch. */
const STEP_BY_STEP = 4;

const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));
const gcdBig = (a: bigint, b: bigint): bigint => {
  while (b) [a, b] = [b, a % b];
  return a;
};
const count = (k: number, one: string, many = `${one}s`) => `${k} ${k === 1 ? one : many}`;
const smallestPrime = (n: number): number => {
  for (let d = 2; d * d <= n; d++) if (n % d === 0) return d;
  return n;
};

/* ---------- the two pictures of one run ---------- */

/** One row of the batch on show: the moving value, its distance from the saved one, and the last column. */
export interface RhoRow {
  step: number;
  y: number;
  difference: number;
  /** The product so far; on the second walk, the gcd of this difference alone. */
  value: number;
  role?: Role;
}

/** The sequence modulo p, which the algorithm never sees. */
export interface RhoShape {
  p: number;
  tail: number;
  loop: number;
  /** x0, x1, ... modulo p, up to the last one before the first repeat. */
  residues: number[];
  /** How many of them the run has reached. */
  reached: number;
  /** The places of the saved and the moving value on the rho. */
  saved: number;
  moving: number;
  /** The comparison in this step finds the two in the same place. */
  hit: boolean;
  text: string;
}

export interface RhoState {
  label: string;
  n: number;
  title: string;
  /** What is compared with what, above the table. */
  lines: string[];
  lastColumn: string;
  rows: RhoRow[];
  verdict: { text: string; role: Role } | null;
  shape: RhoShape | null;
  strips: StripData[];
  slots: { rows: number; shape: { tail: number; loop: number }[]; strips?: StripSlot[] };
}

export interface RhoInput {
  n: number;
  batch: number;
}

/** A call of a helper of the Python module: _step's value, _multiply's product, _gcd's result. */
export type RhoEvent = ['step' | 'mul' | 'gcd', number];

export interface RhoRun {
  frames: Array<Frame<RhoState>>;
  /** One entry per constant c: the calls made, and what rho_attempt returned. */
  attempts: Array<{ c: number; events: RhoEvent[]; result: number }>;
  result: number | 'ValueError';
}

export const RHO_CODE = [
  'pollards_rho(n):                  # ValueError if n < 2 or n is prime',
  '    if n % 2 == 0: return 2',
  '    for c in 1, 2, 3, ...:',
  '        g = rho_attempt(n, c)',
  '        if g != n: return g',
  'rho_attempt(n, c):',
  '    y = 2; product = g = length = 1',
  '    while g == 1:',
  '        saved = y',
  '        repeat length times: y = y * y + c mod n       # not compared',
  '        for each batch of the next length steps, while g == 1:',
  '            y = y * y + c mod n',
  '            product = product * |saved - y| mod n      # per step',
  '            g = gcd(product, n)                        # per batch',
  '        length = 2 * length',
  '    if g == n:                    # too much at once: walk the batch again',
  '        y = where the batch began',
  '        until g > 1: y = y * y + c mod n; g = gcd(|saved - y|, n)',
  '    return g                      # n: this c failed',
];

/** The tail and the loop of x -> x^2 + c modulo m, from START. */
export function rhoOf(m: number, c: number): { tail: number; loop: number; values: number[] } {
  const at = new Map<number, number>();
  const values: number[] = [];
  let x = START % m;
  while (!at.has(x)) {
    at.set(x, values.length);
    values.push(x);
    x = (x * x + c) % m;
  }
  const tail = at.get(x)!;
  return { tail, loop: values.length - tail, values };
}

/** rho_attempt(n, c, batch) alone: its result, and the calls it makes. */
export function rhoAttempt(n: number, c: number, batch: number): { result: number; events: RhoEvent[] } {
  const events: RhoEvent[] = [];
  const step = (x: number) => {
    const v = (x * x + c) % n;
    events.push(['step', v]);
    return v;
  };
  const gcdN = (a: number) => {
    const g = gcd(a, n);
    events.push(['gcd', g]);
    return g;
  };
  let y = START % n;
  let saved = y;
  let batchStart = y;
  let product = 1;
  let g = 1;
  for (let length = 1; g === 1; length *= 2) {
    saved = y;
    for (let i = 0; i < length; i++) y = step(y);
    for (let done = 0; done < length && g === 1; ) {
      batchStart = y;
      const size = Math.min(batch, length - done);
      for (let i = 0; i < size; i++) {
        y = step(y);
        product = (product * Math.abs(saved - y)) % n;
        events.push(['mul', product]);
      }
      g = gcdN(product);
      done += size;
    }
  }
  if (g === n) {
    y = batchStart;
    g = 1;
    while (g === 1) {
      y = step(y);
      g = gcdN(Math.abs(saved - y));
    }
  }
  return { result: g, events };
}

export function rhoTrace({ n, batch }: RhoInput): RhoRun {
  const frames: Array<Frame<RhoState>> = [];
  const attempts: RhoRun['attempts'] = [];
  const work = { steps: 0, products: 0, gcds: 0 };
  const constants: StripData['items'] = [];

  let title = `n = ${n}`;
  let lines: string[] = [];
  let lastColumn = 'product';
  let rows: RhoRow[] = [];
  let verdict: RhoState['verdict'] = null;
  let shape: RhoShape | null = null;
  const snap = (line: number, caption: string, vars: Frame<RhoState>['vars'] = []) => {
    const strips: StripData[] = [];
    if (constants.length) {
      strips.push({ label: 'Constants', items: constants.map((it) => ({ ...it })) });
      strips.push({ label: 'Work so far', items: [{ text: count(work.steps, 'step') }, { text: count(work.products, 'product') }, { text: count(work.gcds, 'gcd') }] });
    }
    const seen = rows.map((r) => `x${r.step} = ${r.y}, difference ${r.difference}, ${lastColumn} ${r.value}`).join('; ');
    frames.push({
      line,
      caption,
      vars,
      state: {
        label: [title, ...lines, seen, verdict?.text ?? '', shape ? `hidden, modulo ${shape.p}: ${shape.text}` : ''].filter(Boolean).join('. '),
        n,
        title,
        lines: [...lines],
        lastColumn,
        rows: rows.map((r) => ({ ...r })),
        verdict: verdict && { ...verdict },
        shape: shape && { ...shape },
        strips,
        slots: { rows: 1, shape: [] },
      },
    });
  };
  const finish = (result: RhoRun['result']): RhoRun => {
    const size = Math.max(1, ...frames.map((f) => f.state.rows.length));
    const shapes = new Map<string, { tail: number; loop: number }>();
    for (const f of frames) if (f.state.shape) shapes.set(`${f.state.shape.tail} ${f.state.shape.loop}`, { tail: f.state.shape.tail, loop: f.state.shape.loop });
    for (const f of frames) f.state.slots = { rows: size, shape: [...shapes.values()] };
    return { frames, attempts, result };
  };

  if (n < 2) {
    verdict = { text: 'ValueError', role: 'bad' };
    snap(0, `pollards_rho(${n}) raises ValueError: n must be at least 2. ${n === 1 ? '1 has' : n === 0 ? '0 has' : 'A negative number has'} no factorization into primes to look for.`);
    return finish('ValueError');
  }
  const least = smallestPrime(n);
  if (least === n) {
    verdict = { text: `${n} is prime: ValueError`, role: 'bad' };
    snap(0, `Miller-Rabin runs first and says that ${n} is prime, so pollards_rho raises ValueError: there is no non-trivial factor. Without this test the loop over c would never end, because for a prime n every gcd is 1 or n.`);
    return finish('ValueError');
  }
  if (n % 2 === 0) {
    verdict = { text: `2 divides ${n}`, role: 'good' };
    snap(0, `Miller-Rabin says that ${n} is composite, so there is a factor to find.`);
    snap(1, `${n} is even: 2 is a factor, and no sequence is needed. ${n} = 2 ${X} ${n / 2}.`, [['g', 2]]);
    return finish(2);
  }
  snap(0, `Miller-Rabin says that ${n} is composite, so a non-trivial factor exists, but not which one. The search starts with c = 1.`);

  for (let c = 1; ; c++) {
    // The prime to draw the hidden rho for: one that this run will find, or the smallest when it fails.
    const p = smallestPrime(rhoAttempt(n, c, batch).result);
    const events: RhoEvent[] = [];
    const hidden = rhoOf(p, c);
    const place = (step: number) => (step < hidden.tail ? step : hidden.tail + ((step - hidden.tail) % hidden.loop));
    let reached = 1;
    const draw = (savedStep: number, movingStep: number, compared: boolean) => {
      reached = Math.max(reached, Math.min(hidden.values.length, movingStep + 1));
      const [s, m] = [place(savedStep), place(movingStep)];
      shape = {
        p,
        tail: hidden.tail,
        loop: hidden.loop,
        residues: hidden.values,
        reached,
        saved: s,
        moving: m,
        hit: compared && s === m,
        text: savedStep === movingStep ? `saved = y = x${savedStep}: ${hidden.values[s]}` : `saved x${savedStep}: ${hidden.values[s]}, y = x${movingStep}: ${hidden.values[m]}`,
      };
    };

    constants.push({ text: `c = ${c}`, role: 'active' });
    title = `n = ${n}, x -> x^2 + ${c}`.replace('->', SYM.rightArrow);
    lines = ['saved = y = x0 = 2', `batch: ${count(batch, 'step')} at most`];
    lastColumn = 'product';
    rows = [];
    verdict = null;
    draw(0, 0, false);
    snap(6, `c = ${c}: the sequence starts at x0 = 2, and each value is the square of the last one plus ${c}, modulo ${n}. The code sees only the values modulo ${n}; the picture of the same values modulo ${p}, a prime factor of ${n}, is hidden from it.`, [['c', c], ['y', 2]]);

    let y = START % n;
    let product = 1;
    let g = 1;
    let at = 0;
    let saved = y;
    let savedAt = 0;
    let batchStart = y;
    let batchStartAt = 0;
    const advance = () => {
      const from = y;
      y = (y * y + c) % n;
      at += 1;
      work.steps += 1;
      events.push(['step', y]);
      return from;
    };
    for (let length = 1; g === 1; length *= 2) {
      saved = y;
      savedAt = at;
      const before = [y];
      for (let i = 0; i < length; i++) {
        advance();
        before.push(y);
      }
      rows = [];
      lines = [`saved = x${savedAt} = ${saved}`, `compare x${savedAt + length + 1}${length > 1 ? ` to x${savedAt + 2 * length}` : ''}`];
      draw(savedAt, at, false);
      snap(
        9,
        `Save x${savedAt} = ${saved} and walk ${count(length, 'step')} without comparing, to x${at} = ${y}. ${
          length === 1
            ? 'Distance 1 needs no check: a loop of 1 shows at distance 2 as well.'
            : `Distances 1 to ${length} need no check: a loop that short also shows at a distance from ${length + 1} to ${2 * length}.`
        }`,
        [['c', c], ['length', length], ['saved', saved], ['y', y]],
      );
      for (let done = 0; done < length && g === 1; ) {
        batchStart = y;
        batchStartAt = at;
        const size = Math.min(batch, length - done);
        rows = [];
        const stepByStep = length <= STEP_BY_STEP;
        for (let i = 0; i < size; i++) {
          const from = advance();
          const difference = Math.abs(saved - y);
          const last = product;
          product = (product * difference) % n;
          work.products += 1;
          events.push(['mul', product]);
          for (const r of rows) r.role = undefined;
          rows.push({ step: at, y, difference, value: product, role: 'active' });
          draw(savedAt, at, true);
          if (stepByStep) {
            snap(
              12,
              `x${at} = ${from} ${X} ${from} + ${c} mod ${n} = ${y}. Its difference from saved is |${saved} - ${y}| = ${difference}, and the product becomes ${last} ${X} ${difference} mod ${n} = ${product}.`,
              [['c', c], ['length', length], ['saved', saved], ['y', y], ['product', product]],
            );
          }
        }
        g = gcd(product, n);
        work.gcds += 1;
        events.push(['gcd', g]);
        done += size;
        for (const r of rows) r.role = undefined;
        // Which comparisons of this batch met on the hidden rho: every multiple of p.
        const hits = rows.filter((r) => r.difference % p === 0);
        if (g > 1) {
          for (const r of hits) r.role = 'compare';
          if (hits.length) draw(savedAt, hits[0].step, true);
        }
        verdict = { text: `gcd(${product}, ${n}) = ${g}`, role: g === 1 ? 'idle' : g === n ? 'bad' : 'good' };
        const walked = stepByStep ? '' : `${count(size, 'step')}, from x${batchStartAt + 1} to x${at}, and ${count(size, 'difference')} multiplied into the product. `;
        const meeting = hits.length ? ` Modulo ${p}, x${hits[0].step} is equal to x${savedAt}.` : '';
        snap(
          13,
          walked +
            (g === 1
              ? `gcd(${product}, ${n}) = 1: none of the differences so far shares a factor with ${n}.${done < length ? ' On to the next batch.' : ` This round is over; the next one compares ${2 * length} values.`}`
              : g === n
                ? `gcd(${product}, ${n}) = ${n}: the product is a multiple of n itself, so this gcd does not show a factor.${meeting}`
                : `gcd(${product}, ${n}) = ${g}: the differences of this batch share the factor ${g} with ${n}.${meeting}`),
          [['c', c], ['length', length], ['saved', saved], ['product', product], ['g', g]],
        );
      }
      if (g === 1) verdict = null;
    }

    if (g === n) {
      y = batchStart;
      at = batchStartAt;
      const size = rows.length;
      rows = [];
      verdict = null;
      lastColumn = 'gcd with n';
      lines = [`saved = x${savedAt} = ${saved}`, `walk again from x${batchStartAt}`];
      draw(savedAt, at, false);
      snap(16, `Go back to x${batchStartAt} = ${y}, where the last batch began, and walk ${size === 1 ? 'its one step' : `its ${size} steps`} again, this time with one gcd per step.`, [['c', c], ['saved', saved], ['y', y]]);
      g = 1;
      while (g === 1) {
        const from = advance();
        const difference = Math.abs(saved - y);
        g = gcd(difference, n);
        work.gcds += 1;
        events.push(['gcd', g]);
        for (const r of rows) r.role = undefined;
        rows.push({ step: at, y, difference, value: g, role: g === 1 ? 'active' : 'compare' });
        draw(savedAt, at, true);
        if (g > 1) verdict = { text: `gcd(${difference}, ${n}) = ${g}`, role: g === n ? 'bad' : 'good' };
        snap(
          17,
          `x${at} = ${from} ${X} ${from} + ${c} mod ${n} = ${y}, and gcd(|${saved} - ${y}|, ${n}) = gcd(${difference}, ${n}) = ${g}. ${
            g === 1
              ? 'Nothing shared yet: one more step.'
              : g === n
                ? 'The difference is a multiple of n itself: the sequence repeats modulo every factor in this same step, and no gcd can tell them apart.'
                : 'This one difference shows the factor that the batch had mixed with the rest of n.'
          }`,
          [['c', c], ['saved', saved], ['y', y], ['g', g]],
        );
      }
    }

    attempts.push({ c, events, result: g });
    if (g !== n) {
      constants[constants.length - 1] = { text: `c = ${c} ${SYM.check}`, role: 'done' };
      verdict = { text: `${n} = ${g} ${X} ${n / g}`, role: 'good' };
      const parts = [g, n / g].filter((v, i, all) => all.indexOf(v) === i && smallestPrime(v) !== v);
      snap(
        4,
        `pollards_rho(${n}) = ${g}, because ${n} = ${g} ${X} ${n / g}, after ${count(work.steps, 'step')} and ${count(work.gcds, 'gcd')}${c > 1 ? ' in all' : ''}.${
          parts.length === 0 ? '' : ` ${parts.join(' and ')} ${parts.length === 1 ? 'is' : 'are'} not prime: a factor is all that rho promises, and the full factorization goes on from here.`
        }`,
        [['c', c], ['g', g]],
      );
      return finish(g);
    }
    constants[constants.length - 1] = { text: `c = ${c} ${SYM.cross} failed` };
    verdict = { text: `c = ${c} fails: g = n`, role: 'bad' };
    snap(4, `rho_attempt(${n}, ${c}) returns ${n} itself: c = ${c} has failed. Another constant gives another sequence, so the search starts again with c = ${c + 1}.`, [['c', c], ['g', g]]);
  }
}

/** "8051; batch 4" */
export function parseRho(text: string): RhoInput {
  let n: number | null = null;
  let batch: number | null = null;
  for (const segment of segments(text)) {
    const call = callOf(segment);
    if (call && call.name === 'batch') {
      if (batch !== null || call.args.length !== 1) throw new InputError('Give the batch once, as one number: "batch 4".');
      batch = parseNum(call.args[0], 'The batch', 1, RHO_MAX_BATCH);
      continue;
    }
    const args = call ? (call.name === 'n' ? call.args : null) : segment.split(/\s+/);
    if (!args || args.length !== 1 || n !== null) throw new InputError('Enter one number n, then optionally the batch: "8051; batch 4".');
    n = parseNum(args[0], 'n', -99, RHO_MAX_N);
  }
  if (n === null) throw new InputError('Enter a number n to split, for example 8051.');
  return { n, batch: batch ?? 4 };
}

/* ---------- the full factorization ---------- */

export interface FactorNode {
  id: string;
  text: string;
  children: string[];
  role: Role;
  /** Keeps its place in the picture but is not drawn yet. */
  hidden?: boolean;
  /** How it was split, under the box. */
  note?: string;
}

export interface FactorTreeLayout {
  at: Map<string, { x: number; y: number }>;
  width: number;
  height: number;
}

export interface FactorTreeState {
  label: string;
  root: string;
  nodes: FactorNode[];
  /** The node to keep in view: the one the caption is about, or the next one after a split. */
  current: string;
  strips: StripData[];
  stripSlots?: StripSlot[];
  /** Where every node stands, the same in every frame of the run. */
  layout?: FactorTreeLayout;
}

export interface FactorTreeRun {
  frames: Array<Frame<FactorTreeState>>;
  /** Every is_prime call as [m, verdict] and every _find_factor call as [m, d], in order. */
  calls: Array<[string, boolean | string]>;
  result: string[] | 'ValueError';
}

export const RHO_FACTOR_CODE = [
  'prime_factors(n):                 # ValueError for n < 1',
  '    for p in 2, 3, 5, ..., 37:',
  '        while p divides n: factors.append(p); n = n / p',
  '    pending = [n] if n > 1 else []',
  '    while pending is not empty:',
  '        m = pending.pop()',
  '        if is_prime(m): factors.append(m)        # Miller-Rabin',
  '        else:',
  '            d = a factor of m from rho',
  '            pending += [d, m / d]',
  '    return sorted(factors)',
];

function powModBig(base: bigint, exp: bigint, m: bigint): bigint {
  let result = 1n % m;
  for (base %= m; exp > 0n; exp >>= 1n) {
    if (exp & 1n) result = (result * base) % m;
    base = (base * base) % m;
  }
  return result;
}

/** is_prime(n): Miller-Rabin with the first twelve primes, exact below 2^64. */
export function isPrimeBig(n: bigint): boolean {
  if (n < 2n) return false;
  for (const p of SMALL_PRIMES) if (n % BigInt(p) === 0n) return n === BigInt(p);
  let d = n - 1n;
  let r = 0;
  while (d % 2n === 0n) {
    d /= 2n;
    r += 1;
  }
  return SMALL_PRIMES.every((a) => {
    let x = powModBig(BigInt(a), d, n);
    if (x === 1n || x === n - 1n) return true;
    for (let i = 0; i < r - 1; i++) {
      x = (x * x) % n;
      if (x === n - 1n) return true;
    }
    return false;
  });
}

/** _find_factor(n) for an odd composite n: the factor, the c that gave it, and the steps of every c together. */
export function findFactorBig(n: bigint): { d: bigint; c: number; steps: number } {
  let steps = 0;
  for (let c = 1n; ; c++) {
    const step = (x: bigint) => {
      steps += 1;
      return (x * x + c) % n;
    };
    const diff = (a: bigint, b: bigint) => (a > b ? a - b : b - a);
    let y = BigInt(START) % n;
    let saved = y;
    let batchStart = y;
    let product = 1n;
    let g = 1n;
    for (let length = 1; g === 1n; length *= 2) {
      saved = y;
      for (let i = 0; i < length; i++) y = step(y);
      for (let done = 0; done < length && g === 1n; ) {
        batchStart = y;
        const size = Math.min(BATCH, length - done);
        for (let i = 0; i < size; i++) {
          y = step(y);
          product = (product * diff(saved, y)) % n;
        }
        g = gcdBig(product, n);
        done += size;
      }
    }
    if (g === n) {
      y = batchStart;
      do {
        y = step(y);
        g = gcdBig(diff(saved, y), n);
      } while (g === 1n);
    }
    if (g !== n) return { d: g, c: Number(c), steps };
  }
}

const powText = (p: bigint | number, k: number) => (k === 1 ? `${p}` : `${p}^${k}`);

/** The factors with their exponents, each prime where it first appears. */
function grouped(factors: bigint[]): Array<[bigint, number]> {
  const counts = new Map<bigint, number>();
  for (const f of factors) counts.set(f, (counts.get(f) ?? 0) + 1);
  return [...counts];
}

export function rhoFactorTrace({ n }: { n: bigint }): FactorTreeRun {
  const frames: FactorTreeRun['frames'] = [];
  const calls: FactorTreeRun['calls'] = [];
  const nodes: FactorNode[] = [{ id: 'n', text: `${n}`, children: [], role: 'active' }];
  const byId = new Map(nodes.map((v) => [v.id, v]));
  let pending: Array<{ id: string; m: bigint }> = [];
  let factors: bigint[] = [];
  let current = 'n';
  const add = (parent: string, id: string, text: string, role: Role) => {
    const node: FactorNode = { id, text, children: [], role };
    nodes.push(node);
    byId.set(id, node);
    byId.get(parent)!.children.push(id);
    return node;
  };
  const snap = (line: number, caption: string, vars: Frame<FactorTreeState>['vars'] = [], done = false) => {
    const strips: StripData[] = [
      { label: 'pending', items: pending.length ? pending.map((e, i) => ({ text: `${e.m}`, role: i === pending.length - 1 ? 'compare' : undefined })) : [{ text: 'empty' }] },
      { label: 'factors', items: factors.length ? grouped(factors).map(([p, k]) => ({ text: powText(p, k), role: done ? 'done' : undefined })) : [{ text: 'none yet' }] },
    ];
    frames.push({
      line,
      caption,
      vars,
      state: {
        label: `Factor tree of ${n}: ${nodes.map((v) => `${v.text}${v.children.length ? ` = ${v.children.map((id) => byId.get(id)!.text).join(` ${X} `)}` : ''}`).join('; ')}`,
        root: 'n',
        nodes: nodes.map((v) => ({ ...v, children: [...v.children] })),
        current,
        strips,
      },
    });
  };
  // Every frame holds the whole final tree, later nodes hidden, so that nothing moves as it grows.
  const finish = (result: FactorTreeRun['result']): FactorTreeRun => {
    for (const f of frames) {
      const shown = new Map(f.state.nodes.map((v) => [v.id, v]));
      f.state.nodes = nodes.map((v) => {
        const now = shown.get(v.id);
        return now ? { ...now, children: [...v.children] } : { ...v, children: [...v.children], role: 'idle' as const, hidden: true };
      });
    }
    return { frames, calls, result };
  };

  if (n < 1n) {
    nodes[0].role = 'bad';
    snap(0, `prime_factors(${n}) raises ValueError: n must be at least 1.`);
    return finish('ValueError');
  }
  snap(0, `prime_factors(${n}): first the twelve primes up to 37 by trial division, then Miller-Rabin and rho on what is left.`);

  let left = n;
  for (const p of SMALL_PRIMES) {
    const P = BigInt(p);
    const before = left;
    let k = 0;
    while (left % P === 0n) {
      left /= P;
      factors.push(P);
      k += 1;
    }
    if (k) {
      current = add('n', `s${p}`, powText(p, k), 'done').id;
      snap(2, `${p} divides ${before} ${k === 1 ? 'once' : k === 2 ? 'twice' : `${k} times`}, and ${left} is left.`, [['p', p], ['n', `${left}`]]);
    }
  }
  nodes[0].role = 'idle';
  const none = factors.length === 0;
  if (left === 1n) {
    nodes[0].role = n === 1n ? 'good' : 'idle';
    snap(3, n === 1n ? '1 has no prime factor: the answer is the empty list, and nothing is pending.' : `1 is left: ${n} has no prime factor above 37, and rho has nothing to do.`);
  } else {
    let id = 'n';
    if (!none) add('n', (id = 'm'), `${left}`, 'idle');
    pending = [{ id, m: left }];
    byId.get(id)!.role = 'compare';
    current = id;
    snap(3, none ? `None of the twelve primes divides ${n}, so n itself goes on the stack.` : `${left} is left. It has no prime factor up to 37, and it goes on the stack.`, [['n', `${left}`]]);
  }

  let made = 0;
  while (pending.length) {
    const { id, m } = pending.pop()!;
    const node = byId.get(id)!;
    node.role = 'active';
    current = id;
    const prime = isPrimeBig(m);
    calls.push([`${m}`, prime]);
    if (prime) {
      factors.push(m);
      node.role = 'done';
      snap(6, `Pop ${m}. Miller-Rabin says prime: it is a factor, and this branch ends.`, [['m', `${m}`]]);
      continue;
    }
    snap(6, `Pop ${m}. Miller-Rabin says composite, so rho can look for a factor; for a prime it would search forever.`, [['m', `${m}`]]);
    const { d, c, steps } = findFactorBig(m);
    calls.push([`${m}`, `${d}`]);
    const e = m / d;
    node.role = 'idle';
    node.note = `c = ${c}, ${count(steps, 'step')}`;
    const [a, b] = [`r${made++}`, `r${made++}`];
    add(id, a, `${d}`, 'compare');
    add(id, b, `${e}`, 'compare');
    pending.push({ id: a, m: d }, { id: b, m: e });
    current = b;
    snap(
      9,
      `rho splits ${m} = ${d} ${X} ${e} with c = ${c}${c > 1 ? `, after c = ${c === 2 ? '1' : `1 to ${c - 1}`} failed` : ''}, ${count(steps, 'step')} in all. Both parts go on the stack, because neither is known to be prime yet.`,
      [['m', `${m}`], ['d', `${d}`]],
    );
  }

  factors = [...factors].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  if (n > 1n) {
    const answer = grouped(factors)
      .map(([p, k]) => powText(p, k))
      .join(` ${X} `);
    for (const v of nodes) if (v.role === 'done') v.role = 'good';
    snap(10, `The stack is empty, and every leaf is prime. Sorted: ${n} = ${answer}.`, [], true);
  }
  return finish(factors.map(String));
}

/** "360360" or "n 18446744073709551615" */
export function parseRhoFactor(text: string): { n: bigint } {
  const parts = segments(text);
  const call = parts.length === 1 ? callOf(parts[0]) : null;
  const args = parts.length !== 1 ? [] : call ? (call.name === 'n' ? call.args : []) : parts[0].split(/\s+/);
  if (args.length !== 1) throw new InputError('Enter one number n, for example 360360.');
  return { n: parseBig(args[0], 'n', -99n, 2n ** 64n - 1n, 'between -99 and 2^64 - 1') };
}
