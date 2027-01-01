import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { InputError, type Frame } from '../core/types';
import { monoW } from '../renderers/numberTheoryShared';
import { layoutRho, stabilizeFactorTree, tagsOf } from '../renderers/RhoView';
import { SYM } from '../ui/symbols';
import {
  findFactorBig,
  isPrimeBig,
  parseRho,
  parseRhoFactor,
  RHO_CODE,
  RHO_FACTOR_CODE,
  RHO_MAX_N,
  rhoAttempt,
  rhoFactorTrace,
  rhoOf,
  rhoTrace,
  type FactorTreeState,
  type RhoState,
} from './pollardsRho';

const fixtures = JSON.parse(readFileSync(new URL('./__fixtures__/numberTheory.json', import.meta.url), 'utf8'));

const X = SYM.times;
const gcd = (a: bigint, b: bigint): bigint => (b === 0n ? a : gcd(b, a % b));
const isPrime = (n: number) => {
  if (n < 2) return false;
  for (let d = 2; d * d <= n; d++) if (n % d === 0) return false;
  return true;
};
const trialDivision = (n: number): number[] => {
  const out: number[] = [];
  for (let p = 2; p * p <= n; p++) for (; n % p === 0; n /= p) out.push(p);
  return n > 1 ? [...out, n] : out;
};

/** A seeded generator, so the scans are the same on every run. */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

/** Wrong plurals and leftovers of string building. */
function wordingIssues(caption: string): string[] {
  const out: string[] = [];
  if (/undefined|NaN|\bnull\b|\[object/.test(caption)) out.push('a value did not print');
  if (/(?<![\d^.] ?)\b1 (steps|gcds|products|values|differences)\b/.test(caption)) out.push('plural after 1');
  if (/\b(0|[2-9]|\d{2,}) (step|gcd|product|value|difference)\b(?![s(])/.test(caption)) out.push('singular after a count');
  if (/\s{2}|\s[.,:]|\.\./.test(caption)) out.push('stray space or point');
  if (!/[.]$/.test(caption)) out.push('no full stop');
  return out;
}

/** The value of "2^3 x 5 x 7". */
const valueOf = (product: string): bigint =>
  product.split(` ${X} `).reduce((v, part) => {
    const [p, k] = part.split('^');
    return v * BigInt(p) ** BigInt(k ?? 1);
  }, 1n);

/** Recompute everything a caption writes about numbers, with bigints. `checked` counts the statements. */
function arithmeticIssues(caption: string, checked: { n: number }): string[] {
  const out: string[] = [];
  const test = (re: RegExp, right: (...v: bigint[]) => boolean) => {
    for (const m of caption.matchAll(re)) {
      checked.n += 1;
      if (!right(...m.slice(1).map((v) => BigInt(v ?? 0)))) out.push(m[0]);
    }
  };
  test(new RegExp(`(\\d+) ${X} (\\d+) \\+ (\\d+) mod (\\d+) = (\\d+)`, 'g'), (a, b, c, n, v) => a === b && (a * b + c) % n === v);
  test(new RegExp(`(\\d+) ${X} (\\d+) mod (\\d+) = (\\d+)`, 'g'), (a, b, n, v) => (a * b) % n === v);
  test(/\|(\d+) - (\d+)\| = (\d+)/g, (a, b, d) => (a > b ? a - b : b - a) === d);
  test(/gcd\(\|(\d+) - (\d+)\|, (\d+)\) = gcd\((\d+), (\d+)\) = (\d+)/g, (a, b, n, d, n2, g) => (a > b ? a - b : b - a) === d && n === n2 && gcd(d, n) === g);
  test(/gcd\((\d+), (\d+)\) = (\d+)/g, (a, n, g) => gcd(a, n) === g);
  for (const m of caption.matchAll(new RegExp(`(\\d+) = (\\d+(?:\\^\\d+)?(?: ${X} \\d+(?:\\^\\d+)?)+)(?![\\d^]| mod| \\+)`, 'g'))) {
    checked.n += 1;
    if (BigInt(m[1]) !== valueOf(m[2])) out.push(m[0]);
  }
  return out;
}

/** What the captions of rhoTrace say about the sequence itself: x12 = 2419, "from x15 to x18", "equal to x6". */
function sequenceIssues(n: number, f: Frame<RhoState>, checked: { n: number }): string[] {
  const out: string[] = [];
  const c = Number(f.vars?.find(([k]) => k === 'c')?.[1] ?? 0);
  if (!c) return out;
  const xs = [2 % n];
  const x = (i: number) => {
    while (xs.length <= i) xs.push((xs[xs.length - 1] ** 2 + c) % n);
    return xs[i];
  };
  const say = (ok: boolean, what: string) => {
    checked.n += 1;
    if (!ok) out.push(what);
  };
  for (const m of f.caption.matchAll(/\bx(\d+) = (?:\d+ [^\s\d]+ \d+ \+ \d+ mod \d+ = )?(\d+)(?!\d| [^\s\d]+ \d+ \+)/g)) say(x(Number(m[1])) === Number(m[2]), m[0]);
  for (const m of f.caption.matchAll(/(\d+) steps?, from x(\d+) to x(\d+), and (\d+) /g)) say(Number(m[3]) - Number(m[2]) + 1 === Number(m[1]) && m[1] === m[4], m[0]);
  for (const m of f.caption.matchAll(/Modulo (\d+), x(\d+) is equal to x(\d+)/g)) say(isPrime(Number(m[1])) && n % Number(m[1]) === 0 && x(Number(m[2])) % Number(m[1]) === x(Number(m[3])) % Number(m[1]), m[0]);
  for (const m of f.caption.matchAll(/modulo (\d+), a prime factor of (\d+)/g)) say(isPrime(Number(m[1])) && n % Number(m[1]) === 0 && Number(m[2]) === n, m[0]);
  for (const m of f.caption.matchAll(/walk (\d+) steps? without comparing, to x(\d+)/g)) {
    const saved = Number(/^Save x(\d+)/.exec(f.caption)![1]);
    say(saved + Number(m[1]) === Number(m[2]) && saved === 2 * (Number(m[1]) - 1), m[0]);
  }
  for (const m of f.caption.matchAll(/Distances 1 to (\d+) .* from (\d+) to (\d+)/g)) say(Number(m[2]) === Number(m[1]) + 1 && Number(m[3]) === 2 * Number(m[1]), m[0]);
  for (const m of f.caption.matchAll(/^(\d+(?: and \d+)?) (is|are) not prime/gm)) say(m[1].split(' and ').every((v) => !isPrime(Number(v))), m[0]);
  // The picture: the values in the table, and the hidden rho.
  for (const r of f.state.rows) say(x(r.step) === r.y, `row x${r.step}`);
  const s = f.state.shape;
  if (s) {
    say(isPrime(s.p) && n % s.p === 0, `p = ${s.p}`);
    for (const m of s.text.matchAll(/x(\d+): (\d+)/g)) say(x(Number(m[1])) % s.p === Number(m[2]), m[0]);
    const moving = Number([...s.text.matchAll(/x(\d+)/g)].pop()![1]);
    say(s.residues[s.moving] === x(moving) % s.p, 'the moving node');
    say(s.reached >= Math.min(s.residues.length, moving + 1), 'reached');
    if (s.hit) say(s.saved === s.moving, 'hit');
  }
  return out;
}

describe('rhoTrace', () => {
  it('reproduces every golden fixture: each call of each attempt, and the factor', () => {
    expect(fixtures.rho.length).toBe(70);
    for (const c of fixtures.rho) {
      const run = rhoTrace({ n: c.n, batch: c.batch });
      expect(run.attempts, `n = ${c.n}, batch ${c.batch}`).toEqual(c.attempts);
      expect(run.result).toBe(c.result);
    }
  });

  it('finds a non-trivial factor of every composite, and refuses every prime', () => {
    let most = 0;
    for (let n = 2; n <= RHO_MAX_N; n += n < 20000 ? 1 : 7) {
      const { result, frames } = rhoTrace({ n, batch: 4 });
      most = Math.max(most, frames.length);
      if (isPrime(n)) expect(result, `${n}`).toBe('ValueError');
      else if (typeof result !== 'number' || result <= 1 || result >= n || n % result !== 0) expect.unreachable(`${n}: ${result}`);
    }
    expect(most).toBeLessThanOrEqual(120);
  });

  it('keeps the largest runs the parser lets in below 120 frames', () => {
    for (const n of [42319, 72049, 94249, 96721, 97969]) {
      for (let batch = 1; batch <= 8; batch++) expect(rhoTrace({ n, batch }).frames.length, `${n}, batch ${batch}`).toBeLessThanOrEqual(120);
    }
  });

  it('tells the three stories of the examples', () => {
    const [easy, walked, second] = [8051, 6683, 12533].map((n) => rhoTrace({ n, batch: 4 }));
    expect(easy.attempts.map((a) => a.result)).toEqual([97]);
    expect(easy.frames.some((f) => f.line === 16)).toBe(false);
    expect(walked.attempts.map((a) => a.result)).toEqual([163]);
    expect(walked.frames.filter((f) => f.line === 17).length).toBe(2);
    expect(second.attempts.map((a) => a.result)).toEqual([12533, 83]);
  });

  it('draws the rho of the prime that the run finds: 8051 modulo 97 has a tail of 1 and a loop of 3', () => {
    const last = rhoTrace({ n: 8051, batch: 4 }).frames.at(-1)!.state;
    expect(last.shape).toMatchObject({ p: 97, tail: 1, loop: 3, residues: [2, 5, 26, 95], hit: true });
    expect(rhoOf(83, 1)).toMatchObject({ tail: 4, loop: 5 });
    expect(rhoOf(8051, 1)).toMatchObject({ tail: 4, loop: 15 });
  });

  it('the batch can change which factor comes out, but never whether c works', () => {
    const next = rng(7);
    for (let t = 0; t < 500; t++) {
      const n = 2 * Math.floor(next() * 49000) + 9;
      const c = 1 + Math.floor(next() * 5);
      for (const batch of [1, 3, 8]) {
        const { result } = rhoAttempt(n, c, batch);
        expect(n % result).toBe(0);
        expect(result).toBeGreaterThan(1);
        expect(result === n, `n = ${n}, c = ${c}, batch ${batch}`).toBe(rhoAttempt(n, c, 1).result === n);
      }
    }
  });
});

describe('rhoFactorTrace', () => {
  it('reproduces every golden fixture: the Miller-Rabin and rho calls in order, and the factors', () => {
    expect(fixtures.rhoFactor.length).toBe(50);
    for (const c of fixtures.rhoFactor) {
      const run = rhoFactorTrace({ n: BigInt(c.n) });
      expect(run.calls, c.n).toEqual(c.calls);
      expect(run.result).toEqual(c.result);
    }
  });

  it('agrees with trial division for every n up to 5000', () => {
    for (let n = 1; n <= 5000; n++) expect(rhoFactorTrace({ n: BigInt(n) }).result).toEqual(trialDivision(n).map(String));
  });

  it('keeps every node in place from the first frame, with primes at the leaves', () => {
    for (const n of [2n ** 64n - 1n, 614889782588491410n, 360360n]) {
      const { frames } = rhoFactorTrace({ n });
      const layouts = stabilizeFactorTree(frames).map((f) => f.state.layout!);
      for (const l of layouts) expect(l).toEqual(layouts[0]);
      // No two boxes of one level touch, and none leaves the picture.
      const placed = [...layouts[0].at].map(([id, p]) => ({ ...p, half: Math.max(30, monoW(frames[0].state.nodes.find((v) => v.id === id)!.text.length) + 16) / 2 }));
      for (const a of placed) {
        expect(a.x - a.half).toBeGreaterThan(0);
        expect(a.x + a.half).toBeLessThan(layouts[0].width);
        for (const b of placed) if (a !== b && a.y === b.y) expect(Math.abs(a.x - b.x)).toBeGreaterThan(a.half + b.half);
      }
      const last = frames.at(-1)!.state.nodes;
      for (const v of last) if (!v.children.length) expect(isPrimeBig(BigInt(v.text.split('^')[0])), v.text).toBe(true);
    }
  });

  it('uses the same factor as the run with the batch of the code', () => {
    expect(findFactorBig(8051n)).toEqual({ d: 97n, c: 1, steps: 6 });
  });
});

describe('captions', () => {
  it('state right numbers and read well over a few thousand random inputs', () => {
    const next = rng(20270101);
    const issues: string[] = [];
    const checked = { n: 0 };
    for (let t = 0; t < 2500; t++) {
      const n = t < 400 ? t - 5 : 2 * Math.floor(next() * 49999) + 3;
      const batch = 1 + Math.floor(next() * 8);
      const run = rhoTrace({ n, batch });
      let [steps, products, gcds] = [0, 0, 0];
      for (const a of run.attempts) for (const [kind] of a.events) kind === 'step' ? steps++ : kind === 'mul' ? products++ : gcds++;
      for (const f of run.frames) {
        for (const issue of [...arithmeticIssues(f.caption, checked), ...wordingIssues(f.caption), ...sequenceIssues(n, f, checked)]) issues.push(`n = ${n}, batch ${batch}: ${issue}: ${f.caption}`);
        expect(f.line).toBeLessThan(RHO_CODE.length);
      }
      const last = run.frames.at(-1)!;
      if (run.attempts.length) {
        expect(last.state.strips[1].items.map((it) => Number(it.text.split(' ')[0]))).toEqual([steps, products, gcds]);
        const total = /after (\d+) steps? and (\d+) gcds?/.exec(last.caption)!;
        expect([Number(total[1]), Number(total[2])]).toEqual([steps, gcds]);
      }
    }
    expect(issues.slice(0, 5)).toEqual([]);
    expect(checked.n).toBeGreaterThan(50000);
  }, 30000);

  it('of the factorization multiply back, with every claim about primes right', () => {
    const next = rng(64);
    const issues: string[] = [];
    const checked = { n: 0 };
    for (let t = 0; t < 1500; t++) {
      const n = t < 300 ? BigInt(t - 3) : BigInt(Math.floor(next() * 10 ** (4 + Math.floor(next() * 11))) + 2);
      for (const f of rhoFactorTrace({ n }).frames as Array<Frame<FactorTreeState>>) {
        const found = [...arithmeticIssues(f.caption, checked), ...wordingIssues(f.caption)];
        const divided = /^(\d+) divides (\d+) (once|twice|(\d+) times), and (\d+) is left/.exec(f.caption);
        if (divided) {
          const k = divided[3] === 'once' ? 1 : divided[3] === 'twice' ? 2 : Number(divided[4]);
          if (BigInt(divided[1]) ** BigInt(k) * BigInt(divided[5]) !== BigInt(divided[2]) || BigInt(divided[5]) % BigInt(divided[1]) === 0n) found.push('the division');
        }
        const verdict = /^Pop (\d+)\. Miller-Rabin says (prime|composite)/.exec(f.caption);
        if (verdict && Number(verdict[1]) < 1e7 && isPrime(Number(verdict[1])) !== (verdict[2] === 'prime')) found.push('the verdict');
        for (const issue of found) issues.push(`n = ${n}: ${issue}: ${f.caption}`);
        expect(f.line).toBeLessThan(RHO_FACTOR_CODE.length);
      }
    }
    expect(issues.slice(0, 5)).toEqual([]);
    expect(checked.n).toBeGreaterThan(1000);
  }, 30000);
});

describe('layoutRho', () => {
  it('never lets two nodes touch or a tag cover one, for every rho of a prime below 317', () => {
    const seen = new Set<string>();
    for (let p = 3; p < 317; p++) {
      if (!isPrime(p)) continue;
      for (let c = 1; c <= 3; c++) {
        const { tail, loop } = rhoOf(p, c);
        if (seen.has(`${tail} ${loop}`)) continue;
        seen.add(`${tail} ${loop}`);
        const layout = layoutRho(tail, loop);
        const { places, width, height } = layout;
        expect(places.length).toBe(tail + loop);
        for (let i = 0; i < places.length; i++) {
          expect(places[i].x - 13).toBeGreaterThanOrEqual(0);
          expect(places[i].x + 13).toBeLessThanOrEqual(width);
          expect(places[i].y + 13).toBeLessThanOrEqual(height);
          for (let j = 0; j < i; j++) expect(Math.hypot(places[i].x - places[j].x, places[i].y - places[j].y), `tail ${tail}, loop ${loop}: ${j}, ${i}`).toBeGreaterThan(28);
        }
        // Each tag finds a free place beside its node, wherever the saved and the moving value are.
        for (let saved = 0; saved < places.length; saved++) {
          for (let moving = 0; moving < places.length; moving++) {
            for (const t of tagsOf(layout, { saved, moving, hit: saved === moving })) expect(t.box, `tail ${tail}, loop ${loop}: ${t.text} at ${saved}, ${moving}`).not.toBeNull();
          }
        }
      }
    }
    expect(seen.size).toBeGreaterThan(50);
  });
});

describe('parsers', () => {
  it('read n and the batch', () => {
    expect(parseRho('8051; batch 4')).toEqual({ n: 8051, batch: 4 });
    expect(parseRho('n 97')).toEqual({ n: 97, batch: 4 });
    expect(parseRho('batch 1, 25')).toEqual({ n: 25, batch: 1 });
    expect(parseRhoFactor('18446744073709551615')).toEqual({ n: 2n ** 64n - 1n });
    expect(parseRhoFactor('n 12')).toEqual({ n: 12n });
  });

  it('reject what the tracers cannot show', () => {
    for (const bad of ['', 'batch 4', '100000', '8051; batch 0', '8051; batch 9', '8051 97', '8051; 97', '8051; c 2', '8.5', '8051; batch 2; batch 3', '-100']) expect(() => parseRho(bad), bad).toThrow(InputError);
    for (const bad of ['', '18446744073709551616', '12 13', '12; 13', 'rho 12', '1e9']) expect(() => parseRhoFactor(bad), bad).toThrow(InputError);
  });
});
