import { describe, expect, it } from 'vitest';
import { InputError, type Frame } from '../core/types';
import { placeCostLabels, type LabelBox, type MinCostFlowState } from '../renderers/MinCostFlowView';
import { minCostFlowSpec as spec } from '../specs/advancedGraph';
import { SYM } from '../ui/symbols';
import fixtures from './__fixtures__/advancedGraph.json';
import { COST_LIMITS, minCostFlowRun, parseCostNetwork, type CostHeapEvent, type CostNetwork, type MinCostRun } from './minCostFlow';

interface MinCostFixture {
  n: number;
  edges: number[][];
  source: number;
  sink: number;
  relaxed: number[][];
  /** dist: null for a vertex that the search did not reach. */
  searches: Array<{ events: CostHeapEvent[]; h: number[] | null; dist: Array<number | null>; via: number[] }>;
  result: MinCostRun['result'];
}

const cases = (fixtures as unknown as { mincost: MinCostFixture[] }).mincost;
const [WORKED, NEGATIVE, ASSIGNMENT, CYCLE] = spec.examples.map((e) => e.value);

const A = SYM.rightArrow;
const arrow = (text: string) => text.replaceAll('->', A).replaceAll(' x ', ` ${SYM.times} `);
const run = (text: string) => minCostFlowRun(parseCostNetwork(text));

/** A network over vertices 0.. built directly, so that self-loops and vertices without edges stay in. */
const direct = (c: Pick<MinCostFixture, 'n' | 'edges' | 'source' | 'sink'>): CostNetwork => ({
  nodes: Array.from({ length: c.n }, (_, i) => String(i)),
  edges: c.edges.map(([u, v, cap, cost]) => ({ from: String(u), to: String(v), cap, cost })),
  source: String(c.source),
  sink: String(c.sink),
});

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

/**
 * Random input text: 2 to 6 vertices and up to 9 edges; most networks have no negative cycle. Every
 * other one leads from 0 over the middle vertices to the last, where later paths take flow back.
 */
function randomText(rand: () => number): string {
  const int = (k: number) => Math.floor(rand() * k);
  if (rand() < 0.5) {
    const t = 3 + int(3);
    const h = Array.from({ length: t + 1 }, () => (rand() < 0.3 ? int(6) : 0));
    const middle = Array.from({ length: t - 1 }, (_, k) => k + 1);
    const arcs = [...middle.flatMap((v) => (v < 3 ? [[0, v]] : [])), ...middle.flatMap((v) => (v > t - 3 ? [[v, t]] : []))];
    while (arcs.length < 9) {
      const u = 1 + int(t - 1);
      const v = 1 + int(t - 1);
      if (u !== v && arcs.filter(([a, b]) => (a === u && b === v) || (a === v && b === u)).length < 2) arcs.push([u, v]);
      else if (rand() < 0.3) break;
    }
    return `${arcs.map(([u, v]) => `${u}->${v} ${1 + int(4)} $${h[v] - h[u] + int(9)}`).join(', ')}; source 0, sink ${t}`;
  }
  const n = 2 + int(5);
  const kind = int(6);
  const wide = rand() < 0.2;
  const p = Array.from({ length: n }, () => int(wide ? 40 : 7));
  const pairs = new Map<string, number>();
  const edges: string[] = [];
  for (let k = 1 + int(n < 4 ? 5 : 9); k > 0; k--) {
    const u = int(n);
    const v = (u + 1 + int(n - 1)) % n;
    const key = [u, v].sort().join();
    if ((pairs.get(key) ?? 0) === 2) continue;
    pairs.set(key, (pairs.get(key) ?? 0) + 1);
    const cost = kind < 3 ? p[v] - p[u] + int(wide ? 50 : 4) : kind < 5 ? int(wide ? 99 : 5) : int(8) - 3;
    edges.push(`${u}->${v} ${rand() < 0.05 ? 0 : 1 + int(wide ? 99 : 4)} $${cost}`);
  }
  return edges.join(', ');
}

describe('the input of min-cost max-flow', () => {
  it('reads capacities, costs, the source and the sink', () => {
    const net = parseCostNetwork('10->2 5 $-3, 2->9 4 7; 9->10; source 2; sink 9');
    expect(net.nodes).toEqual(['2', '9', '10']);
    expect(net.edges).toEqual([
      { from: '10', to: '2', cap: 5, cost: -3 },
      { from: '2', to: '9', cap: 4, cost: 7 },
      { from: '9', to: '10', cap: 1, cost: 0 },
    ]);
    expect([net.source, net.sink]).toEqual(['2', '9']);
    const plain = parseCostNetwork('a->b 2 $1, a->b 1 $4');
    expect([plain.source, plain.sink, plain.edges.length]).toEqual(['a', 'b', 2]);
  });

  it('refuses what the picture has no room for, with a message that says what fits', () => {
    const refusals: Array<[string, RegExp]> = [
      ['', /at least one edge/],
      ['0-1 3 $2', /directed: write "0->1 3 \$2"/],
      ['0->1 x', /Cannot read "0->1 x"/],
      ['0->0 1 $-2', /self-loop.*negative cycle/],
      ['abc->1 1', /1 or 2 letters or digits/],
      ['0->1 100', /from 0 to 99 here \(got 100\)/],
      ['0->1 -1', /from 0 to 99 here \(got -1\)/],
      ['0->1 1 $-100', /from -99 to 99 here \(got -100\)/],
      ['0->1, 1->0, 0->1', /At most 2 edges between the same two vertices/],
      ['0->1, 1->2, 2->3, 3->4, 4->5, 5->6', /At most 6 vertices.*got 7/],
      ['0->1, 0->2, 0->3, 0->4, 0->5, 1->2, 1->3, 1->4, 1->5, 2->3', /At most 9 edges.*got 10/],
      ['0->1; source 5', /source 5 is not a vertex/],
      ['0->1; source 0; source 1', /source only once/],
      ['0->1; source 1, sink 1', /same vertex/],
    ];
    for (const [text, message] of refusals) {
      expect(() => parseCostNetwork(text), text).toThrow(InputError);
      expect(() => parseCostNetwork(text), text).toThrow(message);
    }
  });
});

describe('the tracer of min-cost max-flow', () => {
  it('follows the worked example: the rounds, the backward entry and the potentials', () => {
    const { frames, relaxed, searches, result } = run(WORKED);
    expect(relaxed).toEqual([]);
    expect(result).toEqual({
      flow: 5,
      cost: 25,
      edgeFlows: [3, 2, 1, 2, 3, 0],
      rounds: [
        { path: [0, 1, 2, 3], amount: 2, unitCost: 3 },
        { path: [0, 2, 3], amount: 1, unitCost: 5 },
        { path: [0, 1, 3], amount: 1, unitCost: 6 },
        { path: [0, 2, 1, 3], amount: 1, unitCost: 8 },
      ],
      potentials: [0, 3, 4, 8],
    });
    expect(searches.map((s) => s.h)).toEqual([[0, 1, 2, 3], [0, 1, 4, 5], [0, 1, 4, 6], [0, 3, 4, 8], null]);
    const captions = frames.map((f) => f.caption);
    expect(captions).toContain(
      arrow('The cheapest path is 0->2->1->3. A unit costs h[3] - h[0] = 8 - 0 = 8, the sum 4 + (-1) + 5 of its entries. 2->1 runs against 1->2: it takes flow back, at cost -1. The least room is 1, on 0->2.'),
    );
    expect(captions).toContain(arrow('Push 1: 0->2 carries 2/2, 1->2 drops to 1/2 and 1->3 carries 2/3. The flow is 4 + 1 = 5, and the cost 17 + 1 x 8 = 25.'));
    const last = frames[frames.length - 1].state;
    expect(last.net.edges.filter((e) => e.kind === 'edge').map((e) => e.label)).toEqual(['3/3 $1', '2/2 $4', '1/2 $1', '2/3 $5', '3/3 $1', '0/1 $9']);
    expect(last.net.edges.filter((e) => e.kind === 'residual' && !e.hidden).map((e) => `${e.from}${e.to} ${e.label}`)).toEqual(['10 3 $-1', '20 2 $-4', '21 1 $-1', '31 2 $-5', '32 3 $-1']);
  });

  it('starts from the potentials of Bellman-Ford when a cost is negative', () => {
    const { relaxed, result } = run(NEGATIVE);
    expect(relaxed).toEqual([[0, 0, -3, -1], [0, 0, -3, -1]]);
    expect([result!.flow, result!.cost, result!.edgeFlows, result!.potentials]).toEqual([5, 20, [2, 3, 1, 1, 4], [0, 5, 2, 6]]);
  });

  it('assigns two jobs to two workers, and moves the first worker to do it', () => {
    const { result } = run(ASSIGNMENT);
    expect([result!.flow, result!.cost, result!.rounds.map((r) => r.unitCost)]).toEqual([2, 4, [1, 3]]);
    expect(result!.edgeFlows.slice(2, 6)).toEqual([0, 1, 1, 0]);
  });

  it('refuses a negative cycle and marks it', () => {
    const { frames, searches, result } = run(CYCLE);
    expect([searches, result]).toEqual([[], null]);
    const last = frames[frames.length - 1].state;
    expect(last.net.nodes.filter((v) => v.role === 'bad').map((v) => v.id)).toEqual(['1', '2', '3']);
    expect(last.net.edges.filter((e) => e.role === 'active').map((e) => e.from + e.to)).toEqual(['12', '23', '31']);
    expect(last.rounds).toEqual([]);
  });

  it('reproduces the golden fixtures from the Python code: potentials, distances, heap events, rounds and flows', () => {
    expect(cases.length).toBeGreaterThanOrEqual(150);
    expect(cases.filter((c) => c.result === null).length).toBeGreaterThan(8);
    expect(cases.filter((c) => c.result && c.relaxed.length).length).toBeGreaterThan(40);
    for (const c of cases) {
      const { relaxed, searches, result } = minCostFlowRun(direct(c));
      const nulls = searches.map((s) => ({ ...s, dist: s.dist.map((d) => (d === Infinity ? null : d)) }));
      expect({ n: c.n, edges: c.edges, source: c.source, sink: c.sink, relaxed, searches: nulls, result }, JSON.stringify(c.edges)).toEqual(c);
    }
  });

  it('uses the same examples as the fixtures', () => {
    for (const [k, text] of [WORKED, NEGATIVE, ASSIGNMENT, CYCLE].entries()) {
      const net = parseCostNetwork(text);
      const at = (v: string) => net.nodes.indexOf(v);
      expect(net.edges.map((e) => [at(e.from), at(e.to), e.cap, e.cost])).toEqual(cases[k].edges);
      expect([at(net.source), at(net.sink)]).toEqual([cases[k].source, cases[k].sink]);
    }
  });
});

/* ---------- captions ---------- */

const N = `\\(?-?\\d+\\)?`;
const num = (s: string) => (s === SYM.infinity ? Infinity : Number(s.replace(/[()]/g, '')));
/** "a, b and c" as its parts. */
const parts = (text: string) => text.split(/, | and /);
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Wrong grammar and values that did not print. */
function wording(caption: string): string[] {
  const out: string[] = [];
  if (/undefined|NaN|\bnull\b|\[object|Infinity/.test(caption)) out.push('a value did not print');
  if (/\b1 (units|rounds)\b/.test(caption)) out.push('plural after 1');
  if (/\b(0|[2-9]|\d{2,}) (unit|round)\b(?!s)/.test(caption)) out.push('singular after a count');
  if (/\s{2}|\s[.,:;]|\.\./.test(caption)) out.push('stray space or dot');
  if (/\+ -|- -\d/.test(caption)) out.push('a negative operand without brackets');
  if (/(?<![\d)(])-0\b/.test(caption)) out.push('a negative zero');
  if (!/\.$/.test(caption)) out.push('no full stop');
  return out;
}

/** The cheapest flow of the largest amount, by cancelling negative cycles; null on a negative cycle at the start. */
function reference(n: number, arcs: number[][], source: number, sink: number): { flow: number; cost: number } | null {
  const head: number[] = [];
  const room: number[] = [];
  const cost: number[] = [];
  for (const [u, v, cap, c] of arcs) {
    head.push(v, u);
    room.push(cap, 0);
    cost.push(c, -c);
  }
  /** Entries of some negative cycle, or null. */
  const cycle = () => {
    const d: number[] = Array(n).fill(0);
    const via: number[] = Array(n).fill(-1);
    let last = -1;
    for (let k = 0; k < n; k++) {
      last = -1;
      head.forEach((v, e) => {
        const u = head[e ^ 1];
        if (room[e] && d[u] + cost[e] < d[v]) [d[v], via[v], last] = [d[u] + cost[e], e, v];
      });
    }
    if (last === -1) return null;
    for (let k = 0; k < n; k++) last = head[via[last] ^ 1];
    const ring: number[] = [];
    for (let v = last; !ring.length || v !== last; v = head[via[v] ^ 1]) ring.push(via[v]);
    return ring;
  };
  const push = (path: number[]) => {
    const amount = Math.min(...path.map((e) => room[e]));
    for (const e of path) {
      room[e] -= amount;
      room[e ^ 1] += amount;
    }
    return amount;
  };
  if (cycle()) return null;
  let flow = 0;
  for (;;) {
    const via: number[] = Array(n).fill(-1);
    const queue = [source];
    for (const u of queue) head.forEach((v, e) => room[e] && head[e ^ 1] === u && v !== source && via[v] === -1 && ((via[v] = e), queue.push(v)));
    if (via[sink] === -1) break;
    const path: number[] = [];
    for (let v = sink; v !== source; v = head[via[v] ^ 1]) path.push(via[v]);
    flow += push(path);
  }
  for (let ring = cycle(); ring; ring = cycle()) push(ring);
  return { flow, cost: arcs.reduce((sum, a, i) => sum + a[3] * room[2 * i + 1], 0) };
}

/**
 * Every number and claim of a run's captions, recomputed from the input alone by replaying what the
 * captions say. A caption that matches no known sentence is an issue too.
 */
function captionIssues(text: string, frames: Array<Frame<MinCostFlowState>>): string[] {
  const issues: string[] = [];
  const net = parseCostNetwork(text);
  const n = net.nodes.length;
  const id = new Map(net.nodes.map((v, i) => [v, i]));
  const name = (v: number) => net.nodes[v];
  const arcs = net.edges.map((e) => [id.get(e.from)!, id.get(e.to)!, e.cap, e.cost]);
  const source = id.get(net.source)!;
  const sink = id.get(net.sink)!;
  const best = reference(n, arcs, source, sink);
  const room = arcs.flatMap((a) => [a[2], 0]);
  const cost = arcs.flatMap((a) => [a[3], a[3] === 0 ? 0 : -a[3]]);
  const ends = arcs.flatMap(([u, v]) => [[u, v], [v, u]]);
  const between = (u: number, v: number) => arcs.filter(([a, b]) => (a === u && b === v) || (a === v && b === u)).length;
  const nameOf = (e: number) => `${name(ends[e][0])}${A}${name(ends[e][1])}${between(ends[e][0], ends[e][1]) > 1 ? ` ($${cost[e]})` : ''}`;
  const h: number[] = Array(n).fill(0);
  let d: number[] = [];
  let via: number[] = [];
  let settled: number[] = [];
  let round = 0;
  let relaxing = 0;
  let quiet = false;
  let first = -1;
  let flow = 0;
  let total = 0;
  let path: number[] = [];
  let amount = 0;
  let over = false;
  const prices: number[] = [];

  frames.forEach((f, at) => {
    const c = f.caption;
    const bad = (what: string) => issues.push(`step ${at}: ${what}: ${c}`);
    const ok = (good: boolean, what: string) => good || bad(what);
    for (const w of wording(c)) bad(w);
    let m: RegExpMatchArray | null;

    /** The distances and the heap in the panel, after the sentence has been replayed. */
    const panel = () => {
      ok(f.state.dist.every((x, v) => num(x.text) === d[v]), "the row d'");
      const heap = String(f.vars!.find(([k]) => k === 'heap')![1]);
      const entries = heap === 'empty' ? [] : [...heap.matchAll(/\((\d+), (\w+)\)/g)].map((e) => [Number(e[1]), id.get(e[2])!]);
      ok(entries.every((e, k) => !k || entries[k - 1][0] < e[0] || (entries[k - 1][0] === e[0] && entries[k - 1][1] <= e[1])), 'the heap is sorted');
      d.forEach((x, v) => ok(entries.some(([y, w]) => w === v && y === x) === (x < Infinity && !settled.includes(v)), `the heap entry of ${name(v)}`));
    };
    /** "Take (3, 2) from the heap...": the rule of the heap, with its ties and stale entries. */
    const take = (sentence: string): string | null => {
      const t = sentence.match(/^(?:Skip the stale entr(y|ies) (.+?)\. )?Take \((\d+), (\w+)\) from the heap(?: \(tied with (.+?); the lower vertex goes first\))?: d'\[(\w+)\] = (\d+) is final\.(.*)$/);
      if (!t) return null;
      const u = id.get(t[4])!;
      const open = d.map((_, v) => v).filter((v) => !settled.includes(v) && d[v] < Infinity);
      ok(u === open.reduce((a, b) => (d[b] < d[a] ? b : a)) && Number(t[3]) === d[u] && t[6] === t[4] && Number(t[7]) === d[u], 'the smallest distance, then the lowest vertex');
      ok(same(t[5] ? parts(t[5]) : [], open.filter((v) => v !== u && d[v] === d[u]).map(name)), 'the ties');
      if (t[2]) {
        const stale = [...t[2].matchAll(/\((\d+), (\w+)\)/g)];
        ok((t[1] === 'y') === (stale.length === 1) && stale.every((e) => Number(e[1]) > d[id.get(e[2])!]), 'the stale entries');
      }
      settled.push(u);
      return t[8];
    };
    /** The entries of the vertex settled last: what they lower, and what they do not. */
    const offers = (rest: string) => {
      const u = settled[settled.length - 1];
      const lower: string[] = [];
      const useless: string[] = [];
      ends.forEach(([a, v], e) => {
        if (a !== u || !room[e]) return;
        const reduced = cost[e] + h[u] - h[v];
        ok(reduced >= 0, `the reduced cost of ${nameOf(e)} is 0 or more`);
        if (d[u] + reduced < d[v]) {
          const b = (x: number) => (x < 0 ? `(${x})` : `${x}`);
          lower.push(`${nameOf(e)} costs ${cost[e]} + ${b(h[u])} - ${b(h[v])} = ${reduced}, so d'[${name(v)}] = ${d[u]} + ${reduced} = ${d[u] + reduced} (was ${d[v] === Infinity ? SYM.infinity : d[v]})`);
          [d[v], via[v]] = [d[u] + reduced, e];
        } else if (!settled.includes(v)) useless.push(nameOf(e));
      });
      const at2 = useless.length > 1 ? `${useless.slice(0, -1).join(', ')} and ${useless[useless.length - 1]}` : useless[0];
      const want = `${lower.length ? ` ${lower.join('; ')}.` : ''}${useless.length ? ` Nothing shorter by ${at2}.` : ''}${!lower.length && !useless.length ? ` No entry with room leads from ${name(u)} to an open vertex.` : ''}`;
      ok(rest === want, `the entries should read "${want}"`);
    };

    ok(same(f.state.net.edges.filter((e) => e.kind === 'edge').map((e) => e.label), arcs.map((a, i) => `${room[2 * i + 1]}/${a[2]} $${a[3]}`)) || f.line === 9, 'the labels');

    if (at === 0) {
      const negative = arcs.flatMap((a, i) => (a[2] && a[3] < 0 ? [`${name(a[0])}${A}${name(a[1])}`] : ((void i), [])));
      if ((m = c.match(/nothing flows yet\. (.+) (has|have) a negative cost, and Dijkstra/))) ok(same(parts(m[1]), negative) && (m[2] === 'has') === (negative.length === 1), 'the negative edges');
      else ok(c.includes('No edge with capacity has a negative cost') && !negative.length, 'no negative edge');
      quiet = !negative.length;
      return;
    }
    if ((m = c.match(/^Round (\d+) of Bellman-Ford(: | lowers nothing)(.*)\.$/))) {
      ok(!quiet && Number(m[1]) === ++relaxing && relaxing <= n, 'the next round');
      const want: string[] = [];
      first = -1;
      for (const [u, v, cap, x] of arcs) {
        if (!cap || h[u] + x >= h[v]) continue;
        want.push(`h[${name(v)}] drops to ${h[u]} + ${x < 0 ? `(${x})` : x} = ${h[u] + x} by ${name(u)}${A}${name(v)}`);
        h[v] = h[u] + x;
        if (first === -1) first = v;
      }
      if (m[2] === ': ') ok(m[3] === want.join('; ') && want.length > 0, 'the drops');
      else ok(!want.length && arcs.every(([u, v, cap, x]) => !cap || h[v] <= h[u] + x), 'nothing drops');
      quiet = !want.length;
      ok(same(f.state.h.map((x) => num(x.text)), h), 'the row h');
      return;
    }
    if ((m = c.match(/^Round (\d+) still lowered h\[(\w+)\], which takes a negative cycle: (\S+) costs (.+) = (-\d+)\. Every lap would make a path cheaper, so there is no cheapest path to push along\.$/))) {
      ok(best === null && Number(m[1]) === n && relaxing === n && m[2] === name(first), 'a round too many');
      const ring = m[3].split(A).map((v) => id.get(v)!);
      const costs = m[4].split(' + ').map(num);
      ok(ring[0] === ring[ring.length - 1] && new Set(ring).size === ring.length - 1 && costs.length === ring.length - 1, 'the cycle closes');
      ok(costs.every((x, k) => arcs.some(([u, v, cap, y]) => u === ring[k] && v === ring[k + 1] && cap > 0 && y === x)), 'the cycle follows edges');
      ok(costs.reduce((a, b) => a + b, 0) === Number(m[5]), 'the sum');
      return;
    }
    if (c.startsWith('The network is refused with NegativeCycleError. ')) {
      ok(best === null && at === frames.length - 1, 'the run ends here');
      over = true;
      return;
    }
    if ((m = c.match(/^Round (\d+): Dijkstra from (\w+) by the reduced costs c' = c \+ h\[u\] - h\[v\], over the entries with room\.(.*)$/))) {
      ok(quiet && Number(m[1]) === ++round && m[2] === name(source), 'the next round');
      d = Array(n).fill(Infinity);
      via = Array(n).fill(-1);
      d[source] = 0;
      settled = [source];
      offers(m[3]);
      panel();
      return;
    }
    if (f.line === 5) {
      const rest = take(c);
      if (rest === null) return bad('unknown sentence');
      offers(rest);
      panel();
      return;
    }
    if (f.line === 7) {
      const rest = take(c);
      if (rest === null) return bad('unknown sentence');
      const reach = d[sink];
      const open = d.map((_, v) => v).filter((v) => !settled.includes(v));
      const rise = d.map((x) => Math.min(x, reach));
      const which = rise.flatMap((x, v) => (x ? [`h[${name(v)}] by ${x}`] : []));
      let want = ' That is the sink, so the search stops. ';
      if (!reach) want += "Every h rises by min(d'[v], 0) = 0, so the potentials stay.";
      else {
        want += `Every h[v] rises by min(d'[v], ${reach}): ${which.length > 1 ? `${which.slice(0, -1).join(', ')} and ` : ''}${which[which.length - 1]}.`;
        const others = open.map(name);
        if (open.length === 1) want += ` ${others[0]} was not settled, and rises by the sink's ${reach}.`;
        else if (open.length) want += ` ${others.slice(0, -1).join(', ')} and ${others[others.length - 1]} were not settled, and rise by the sink's ${reach}.`;
      }
      ok(settled[settled.length - 1] === sink && rest === want, `the remark should be "${want}"`);
      ok(open.every((v) => rise[v] === reach), "an open vertex rises by the sink's distance");
      panel();
      rise.forEach((x, v) => (h[v] += x));
      ok(same(f.state.h.map((x) => num(x.text)), h), 'the row h');
      return;
    }
    if ((m = c.match(new RegExp(`^The cheapest path is (\\S+)\\. A unit costs h\\[(\\w+)\\] - h\\[(\\w+)\\] = (${N}) - (${N}) = (-?\\d+)(?:, the sum (.+) of its entries)?\\.(.*?) The least room is (\\d+), on (.+)\\.$`)))) {
      path = [];
      for (let v = sink; v !== source; v = ends[via[v]][0]) path.unshift(via[v]);
      amount = Math.min(...path.map((e) => room[e]));
      const sum = path.reduce((x, e) => x + cost[e], 0);
      ok(m[1] === [source, ...path.map((e) => ends[e][1])].map(name).join(A), 'the path');
      ok(m[2] === name(sink) && m[3] === name(source) && num(m[4]) === h[sink] && num(m[5]) === h[source] && Number(m[6]) === h[sink] - h[source] && Number(m[6]) === sum, 'the cost of a unit');
      ok(m[7] === undefined ? path.length === 1 : same(m[7].split(' + ').map(num), path.map((e) => cost[e])), 'the sum');
      const back = path.filter((e) => e % 2).map((e) => ` ${name(ends[e][0])}${A}${name(ends[e][1])} runs against ${name(ends[e][1])}${A}${name(ends[e][0])}: it takes flow back, at cost ${cost[e]}.`);
      ok(m[8] === back.join(''), 'the backward entries');
      ok(Number(m[9]) === amount && same(parts(m[10]), path.filter((e) => room[e] === amount).map(nameOf)), 'the least room');
      prices.push(sum);
      return;
    }
    if ((m = c.match(new RegExp(`^Push (\\d+): (.+)\\. The flow is (\\d+) \\+ (\\d+) = (\\d+), and the cost (-?\\d+) \\+ (\\d+) ${SYM.times} (${N}) = (-?\\d+)\\.$`)))) {
      const price = prices[prices.length - 1];
      for (const e of path) {
        room[e] -= amount;
        room[e ^ 1] += amount;
      }
      const now = path.map((e) => `${nameOf(e & ~1)} ${e % 2 ? 'drops to' : 'carries'} ${room[e | 1]}/${arcs[e >> 1][2]}`);
      ok(same(parts(m[2]), now), 'the flows on the path');
      ok(same([m[1], m[3], m[4], m[5]].map(Number), [amount, flow, amount, flow + amount]), 'the flow');
      ok(same([m[6], m[7], m[8], m[9]].map(num), [total, amount, price, total + amount * price]), 'the cost');
      flow += amount;
      total += amount * price;
      const row = f.state.rounds[f.state.rounds.length - 1];
      ok(f.state.rounds.length === round && same([row.unitCost, row.amount, row.flow, row.cost, row.current], [price, amount, flow, total, true]), 'the row of the table');
      ok(same(f.state.net.edges.filter((e) => e.kind === 'edge').map((e) => e.label), arcs.map((a, i) => `${room[2 * i + 1]}/${a[2]} $${a[3]}`)), 'the labels');
      return;
    }
    if ((m = c.match(/^Round (\d+): the search settles (.+), and no entry with room leads on from there\. The sink (\w+) is out of reach, so (\d+) is the largest flow\.$/))) {
      const reached = [source];
      for (const u of reached) ends.forEach(([a, v], e) => a === u && room[e] && !reached.includes(v) && reached.push(v));
      ok(Number(m[1]) === ++round && same([...parts(m[2])].sort(), reached.map(name).sort()) && m[3] === name(sink) && !reached.includes(sink), 'the last search');
      ok(Number(m[4]) === flow && flow === best?.flow, 'the largest flow');
      return;
    }
    if ((m = c.match(/^Done: (\d+) units? at cost (-?\d+)\. Under the last potentials every entry with room has c' of 0 or more, so no cycle of entries sums below 0 and nothing can make this flow cheaper\.(?: The cost per unit never fell from one round to the next: (.+)\.)?$/))) {
      ok(Number(m[1]) === best!.flow && Number(m[2]) === best!.cost && flow > 0, 'the answer');
      ok(ends.every(([u, v], e) => !room[e] || cost[e] + h[u] - h[v] >= 0), 'the proof');
      ok(m[3] === undefined ? prices.length === 1 : same(m[3].split(', ').map(Number), prices) && prices.every((p, k) => !k || prices[k - 1] <= p), 'the costs per unit');
      over = true;
      return;
    }
    if (c === 'Done: the sink cannot be reached at all, so the flow is 0 and it costs 0.') {
      ok(best!.flow === 0 && best!.cost === 0, 'the answer');
      over = true;
      return;
    }
    bad('unknown sentence');
  });
  if (!over) issues.push('the run has no last sentence');
  return issues;
}

describe('the captions and the picture of min-cost max-flow', () => {
  it('states only correct numbers and words in its captions, over thousands of random inputs', () => {
    const rand = rng(20270101);
    const issues: string[] = [];
    const seen = { cycles: 0, ties: 0, stale: 0, backward: 0, unreachable: 0, open: 0, negative: 0 };
    for (let t = 0; t < 3000 && issues.length < 10; t++) {
      const text = randomText(rand);
      const { frames, result } = run(text);
      for (const issue of captionIssues(text, frames)) issues.push(`${text}: ${issue}`);
      const all = frames.map((f) => f.caption).join(' ');
      if (!result) seen.cycles++;
      if (all.includes('tied with')) seen.ties++;
      if (all.includes('Skip the stale entr')) seen.stale++;
      if (all.includes('runs against')) seen.backward++;
      if (all.includes('cannot be reached at all')) seen.unreachable++;
      if (all.includes('not settled')) seen.open++;
      if (result && result.cost < 0) seen.negative++;
    }
    expect(issues).toEqual([]);
    // The inputs reach every kind of sentence.
    for (const [kind, count] of Object.entries(seen)) expect(count, kind).toBeGreaterThan(20);
  });

  it('checks the examples the same way', () => {
    for (const { value } of spec.examples) expect(captionIssues(value, spec.trace(spec.parse(value)))).toEqual([]);
  });

  it('keeps one table, one set of labels and one size from the first frame to the last', () => {
    const rand = rng(5);
    for (const text of [...spec.examples.map((e) => e.value), ...Array.from({ length: 100 }, () => randomText(rand))]) {
      const { frames } = run(text);
      const size = (f: Frame<MinCostFlowState>) => {
        const { net, h, dist, places, pathWidth } = f.state;
        return JSON.stringify([h.length, dist.length, places, pathWidth, net.width, net.height, net.widestBadge, net.nodes.map((v) => [v.x, v.y]), net.edges.map((e) => [e.id, e.widest])]);
      };
      for (const f of frames) {
        expect(size(f), text).toBe(size(frames[0]));
        expect(f.state.rounds.length).toBeLessThanOrEqual(f.state.places);
        for (const r of f.state.rounds) expect(r.path.length).toBeLessThanOrEqual(f.state.pathWidth);
        for (const e of f.state.net.edges) expect(e.label.length, `${text}: ${e.label}`).toBeLessThanOrEqual(e.widest.length);
        for (const v of f.state.net.nodes) expect(v.badge.length).toBeLessThanOrEqual(f.state.net.widestBadge.length);
      }
    }
  });

  it('keeps the labels off each other, off the vertices and inside the picture', () => {
    const issuesOf = (text: string) => {
      const { net } = run(text).frames[0].state;
      const boxes = [...placeCostLabels(net)];
      const out: string[] = [];
      const gap = (a: LabelBox, b: LabelBox) => Math.max(Math.abs(a.x - b.x) - a.w - b.w, Math.abs(a.y - b.y) - 13);
      boxes.forEach(([a, x], i) => {
        if (x.x - x.w < 0 || x.x + x.w > net.width || x.y < 7 || x.y > net.height - 7) out.push(`${a} leaves the picture`);
        for (const v of net.nodes) if (Math.hypot(Math.max(0, Math.abs(x.x - v.x) - x.w), Math.max(0, Math.abs(x.y - v.y) - 6)) < 18) out.push(`${a} covers ${v.id}`);
        for (const [b, y] of boxes.slice(i + 1)) if (gap(x, y) < 0) out.push(`${a} covers ${b}`);
      });
      return out;
    };
    for (const { value } of spec.examples) expect(issuesOf(value), value).toEqual([]);
    const rand = rng(9);
    const texts = Array.from({ length: 120 }, () => randomText(rand));
    // Nine edges with two-digit numbers can be too many: 2 of 400 such networks had a collision.
    expect(texts.filter((text) => issuesOf(text).length).length).toBeLessThanOrEqual(2);
  });

  it('keeps a run under the frame limit for the longest networks found', () => {
    // The first is the longest that a search by small changes found over 160,000 networks.
    const rand = rng(77);
    const texts = ['4->5 75 $-59, 2->5 77 $71, 3->4 41 $-55, 2->1 33 $-21, 2->3 78 $-86, 1->4 94 $40, 0->4 60 $76, 0->2 98 $-29, 1->3 28 $-91; source 0, sink 5'];
    for (let t = 0; t < 1500; t++) texts.push(randomText(rand));
    const lengths = texts.map((text) => run(text).frames.length);
    expect(lengths[0]).toBe(88);
    expect(Math.max(...lengths)).toBeLessThanOrEqual(COST_LIMITS.maxFrames);
  });
});
