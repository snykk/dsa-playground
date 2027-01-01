import { describe, expect, it } from 'vitest';
import { InputError, type Frame } from '../core/types';
import { placeGraphLabels } from '../renderers/GraphView';
import type { JohnsonState } from '../renderers/JohnsonView';
import { johnson as spec } from '../specs/shortestPaths';
import { SYM } from '../ui/symbols';
import fixtures from './__fixtures__/shortestPaths.json';
import type { Graph } from './graph';
import { johnsonRun, parseJohnsonGraph, type HeapEvent } from './johnson';

interface JohnsonFixture {
  n: number;
  edges: number[][];
  rounds: number[][];
  h: number[] | null;
  weights: number[] | null;
  /** null for an unreachable pair. */
  dist: Array<Array<number | null>> | null;
  parent: number[][] | null;
  cycle: number[] | null;
  events: HeapEvent[][];
}

const cases = (fixtures as unknown as { johnson: JohnsonFixture[] }).johnson;
const [WORKED, NEGATIVE, UNREACHABLE] = spec.examples.map((e) => e.value);

const letter = (i: number) => String.fromCharCode(65 + i);
const arrow = (text: string) => text.replaceAll('->', SYM.rightArrow);

/** A graph over vertices A.. built directly, so self-loops, repeats and vertices without edges stay in. */
function directGraph(n: number, edges: number[][]): Graph {
  return {
    nodes: Array.from({ length: n }, (_, i) => letter(i)),
    edges: edges.map(([u, v, w]) => ({ from: letter(u), to: letter(v), weight: w, directed: true, weighted: true })),
    start: 'A',
  };
}

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

/** Random input text: 2 to 5 vertices, up to 10 directed edges; two thirds have no negative cycle. */
function randomText(rand: () => number): string {
  const int = (k: number) => Math.floor(rand() * k);
  const n = 2 + int(4);
  const shifted = rand() < 0.67;
  const wide = rand() < 0.3;
  const p = Array.from({ length: n }, () => int(wide ? 40 : 8));
  const seen = new Set<string>();
  const edges: string[] = [];
  const m = 1 + int(10);
  for (let k = 0; k < m; k++) {
    const u = int(n);
    const v = (u + 1 + int(n - 1)) % n;
    if (seen.has(`${u} ${v}`) && rand() < 0.7) continue;
    seen.add(`${u} ${v}`);
    const w = shifted ? p[v] - p[u] + int(wide ? 50 : 4) : int(wide ? 199 : 9) - (wide ? 99 : 3);
    edges.push(`${letter(u)}->${letter(v)} ${w}`);
  }
  return edges.join(', ');
}

/** All-pairs distances by Floyd-Warshall, null on a negative cycle; the reference for every number below. */
function floyd(n: number, arcs: number[][]): number[][] | null {
  const d = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => (i === j ? 0 : Infinity)));
  for (const [u, v, w] of arcs) d[u][v] = Math.min(d[u][v], w);
  for (let k = 0; k < n; k++) for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) d[i][j] = Math.min(d[i][j], d[i][k] + d[k][j]);
  return d.some((row, i) => row[i] < 0) ? null : d;
}

describe("Johnson's input", () => {
  it('reads directed edges, and "A-B 3" as both directions', () => {
    const g = parseJohnsonGraph('B->A -2, A-C 3');
    expect(g.nodes).toEqual(['A', 'B', 'C']);
    expect(g.edges.map((e) => `${e.from}${e.to}${e.weight}`)).toEqual(['BA-2', 'AC3', 'CA3']);
    expect(g.merged).toEqual([]);
  });

  it('keeps the cheapest of parallel edges, at the first one\'s place, and says so', () => {
    const g = parseJohnsonGraph('A->B 7, B->A 1, A->B 3, A->B 5; start B');
    expect(g.edges.map((e) => `${e.from}${e.to}${e.weight}`)).toEqual(['AB3', 'BA1']);
    expect(g.merged).toEqual(['A->B 3']);
    expect(johnsonRun(g).frames[0].caption).toContain(arrow('(Listed more than once, the cheapest kept: A->B 3.)'));
  });

  it('refuses what the picture has no room for, with a message that says what fits', () => {
    const refusals: Array<[string, RegExp]> = [
      ['A->B 1, B->C 1, C->D 1, D->E 1, E->F 1', /At most 5 nodes/],
      ['A->B 100', /from -99 to 99 here \(got 100\)/],
      ['A->B -100', /from -99 to 99 here \(got -100\)/],
      ['A-B, A-C, A-D, A-E, B-C, B->D', /At most 10 directed edges.*got 11.*counts as two/],
      ['A->A 1', /Self-loops/],
      ['', /at least one edge/],
      ['A->B x', /Cannot read edge/],
    ];
    for (const [text, message] of refusals) {
      expect(() => parseJohnsonGraph(text), text).toThrow(InputError);
      expect(() => parseJohnsonGraph(text), text).toThrow(message);
    }
  });
});

describe("Johnson's tracer", () => {
  it('follows the worked example: potentials, new weights, matrix and the path in the last frame', () => {
    const run = johnsonRun(parseJohnsonGraph(WORKED));
    expect(run.rounds).toEqual([[-2, -4, 0, 0, 0], [-5, -4, 0, 0, -3], [-5, -4, 0, -2, -3], [-5, -4, 0, -2, -3]]);
    expect(run.h).toEqual([-5, -4, 0, -2, -3]);
    expect(run.weights).toEqual([4, 0, 4, 0, 0, 2, 3, 0]);
    expect(run.dist).toEqual([[0, 3, 7, 3, 4], [-1, 0, 6, 2, 1], [-5, -4, 0, -2, -3], [-1, 0, 4, 0, 1], [-2, 1, 5, 1, 0]]);
    const captions = run.frames.map((f) => f.caption);
    expect(captions).toContain(arrow('Every edge u->v gets the weight w + h[u] - h[v]. A->B: 5 + h[A] - h[B] = 5 + (-5) - (-4) = 4.'));
    expect(captions).toContain("Take (2, C) from the heap: d' = 2 is final. Turned back, dist[A][C] = 2 - h[A] + h[C] = 2 - (-5) + 0 = 7.");
    expect(captions).toContain(arrow('The edges of B: B->D gives 2 + 4 = 6, not below 0; B->E gives 2 + 0 = 2 (was 3).'));
    expect(captions[captions.length - 1]).toContain(arrow('dist[A][E] = 4 is the path A->D->C->B->E: 3 + 4 + (-4) + 1.'));
    const last = run.frames[run.frames.length - 1].state;
    expect(last.dist.map((row) => row.map((c) => c.text).join(' '))).toEqual(['0 3 7 3 4', '-1 0 6 2 1', '-5 -4 0 -2 -3', '-1 0 4 0 1', '-2 1 5 1 0']);
    expect(last.graph.edges.map((e) => e.weight)).toEqual([5, 3, 6, 1, -4, 4, 2, -2]);
  });

  it('turns one weight per frame, and the later ones stay as they are until their turn', () => {
    const frames = johnsonRun(parseJohnsonGraph(WORKED)).frames.filter((f) => f.line === 5);
    expect(frames.map((f) => f.state.graph.edges.map((e) => e.weight).join(' '))).toEqual([
      '4 3 6 1 -4 4 2 -2',
      '4 0 6 1 -4 4 2 -2',
      '4 0 4 1 -4 4 2 -2',
      '4 0 4 0 -4 4 2 -2',
      '4 0 4 0 0 4 2 -2',
      '4 0 4 0 0 2 2 -2',
      '4 0 4 0 0 2 3 -2',
      '4 0 4 0 0 2 3 0',
    ]);
  });

  it('ends with the cycle marked and the matrix empty when there is a negative cycle', () => {
    const run = johnsonRun(parseJohnsonGraph(NEGATIVE));
    expect([run.cycle, run.h, run.weights, run.dist, run.parent, run.events]).toEqual([[1, 2, 3], null, null, null, null, []]);
    const last = run.frames[run.frames.length - 1];
    expect(last.caption).toBe(arrow('The negative cycle: B->C->D->B sums to -4 + 1 + 2 = -1. Every lap makes a path cheaper, so the matrix stays empty.'));
    expect(last.state.graph.nodes.filter((v) => v.role === 'bad').map((v) => v.id)).toEqual(['B', 'C', 'D']);
    expect(last.state.graph.edges.filter((e) => e.role === 'active').map((e) => e.from + e.to)).toEqual(['BC', 'CD', 'DB']);
    expect(last.state.dist.flat().every((c) => c.text === '')).toBe(true);
  });

  it('marks the unreachable pairs', () => {
    const run = johnsonRun(parseJohnsonGraph(UNREACHABLE));
    expect(run.dist).toEqual([[0, 4, 1, Infinity], [Infinity, 0, -3, Infinity], [Infinity, Infinity, 0, Infinity], [Infinity, Infinity, 1, 0]]);
    const closing = run.frames.filter((f) => f.caption.startsWith('The heap is empty.'));
    expect(closing.map((f) => f.caption.match(/does not reach (.+?), so/)![1])).toEqual(['D', 'A or D', 'A, B or D', 'A or B']);
    expect(closing[2].state.dist[2].map((c) => c.text)).toEqual([SYM.infinity, SYM.infinity, '0', SYM.infinity]);
  });

  it('reproduces the golden fixtures from the Python code: every round, weight, distance, predecessor and heap event', () => {
    expect(cases.length).toBeGreaterThanOrEqual(150);
    expect(cases.filter((c) => c.cycle).length).toBeGreaterThan(20);
    for (const c of cases) {
      const { rounds, h, weights, dist, parent, cycle, events } = johnsonRun(directGraph(c.n, c.edges));
      const nulls = dist && dist.map((row) => row.map((d) => (d === Infinity ? null : d)));
      expect({ n: c.n, edges: c.edges, rounds, h, weights, dist: nulls, parent, cycle, events }, JSON.stringify(c.edges)).toEqual(c);
    }
  });

  it('uses the same examples as the fixtures', () => {
    for (const [k, text] of [WORKED, NEGATIVE, UNREACHABLE].entries()) {
      const g = parseJohnsonGraph(text);
      expect(g.edges.map((e) => [g.nodes.indexOf(e.from), g.nodes.indexOf(e.to), e.weight])).toEqual(cases[k].edges);
    }
  });
});

/* ---------- captions ---------- */

const A = SYM.rightArrow;
const num = (s: string) => (s === SYM.infinity ? Infinity : Number(s.replace(/[()]/g, '')));
const ARC = `\\w${A}\\w`;
const N = `\\(?-?\\d+\\)?`;

/** "A, B and C" as its parts. */
const parts = (text: string) => text.split(/, | and | or /);

/** The heap in the state panel. */
const heapOf = (f: Frame<JohnsonState>) => String(f.vars?.find(([key]) => key === 'heap')?.[1]);

/** Wrong grammar and values that did not print. */
function wording(caption: string): string[] {
  const out: string[] = [];
  if (/undefined|NaN|\bnull\b|\[object|Infinity/.test(caption)) out.push('a value did not print');
  if (/\b1 (rounds|edges|times|of the 1)\b/.test(caption)) out.push('plural after 1');
  if (/\b(0|[2-9]|\d{2,}) (round|edge|time)\b(?!s)/.test(caption)) out.push('singular after a count');
  if (/\s{2}|\s[.,:;]|\.\./.test(caption)) out.push('stray space or dot');
  if (/(?<![(\d\w])- -|\+ -|- -\d/.test(caption)) out.push('a negative operand without brackets');
  if (!/[.)]$/.test(caption)) out.push('no full stop');
  return out;
}

/**
 * Every number and claim of a run's captions, recomputed from the input alone: the potentials by
 * replaying the rounds, the matrix by Floyd-Warshall, the distances d' by relaxing what the
 * captions say. A caption that matches no known sentence is an issue too.
 */
function captionIssues(text: string, frames: Array<Frame<JohnsonState>>): string[] {
  const issues: string[] = [];
  const g = parseJohnsonGraph(text);
  const id = new Map(g.nodes.map((v, i) => [v, i]));
  const arcs = g.edges.map((e) => [id.get(e.from)!, id.get(e.to)!, e.weight]);
  const n = g.nodes.length;
  const arcOf = (s: string) => arcs.findIndex(([u, v]) => `${g.nodes[u]}${A}${g.nodes[v]}` === s);
  const real = floyd(n, arcs);
  /** The shortest path that ends at v, wherever it starts: what the potentials have to become. */
  const final = real && g.nodes.map((_, v) => Math.min(...real.map((row) => row[v])));
  const h: number[] = Array(n).fill(0);
  const visited: number[] = [];
  let round = 1;
  let dropped = false;
  let firstDrop = '';
  let reweighted = 0;
  let source = -1;
  let d: number[] = [];
  let settled: number[] = [];
  let rows = 0;

  frames.forEach((f, at) => {
    const c = f.caption;
    const bad = (what: string) => issues.push(`step ${at}: ${what}: ${c}`);
    const ok = (good: boolean, what: string) => good || bad(what);
    for (const w of wording(c)) bad(w);
    let m: RegExpMatchArray | null;

    if (at === 0) {
      const negative = arcs.filter(([, , w]) => w < 0).length;
      if ((m = c.match(/^(.+) (is|are) negative, so Dijkstra cannot run yet\./))) {
        const counted = m[1].match(/^(\d+) of the (\d+) edges$/);
        if (counted) ok(Number(counted[1]) === negative && Number(counted[2]) === arcs.length && negative > 3, 'the count of negative edges');
        else ok(parts(m[1]).length === negative && parts(m[1]).every((a) => arcs[arcOf(a)][2] < 0), 'the negative edges');
        ok((m[2] === 'is') === (negative === 1), 'is or are');
      } else ok(c.startsWith('No edge is negative here') && negative === 0, 'no negative edge');
      ok(c.includes('So every h starts at 0.') && f.state.h.every((x) => x.text === '0'), 'h starts at 0');
      return;
    }

    if ((m = c.match(/^Round (\d+)/)) && f.line === 2) {
      if (Number(m[1]) !== round) {
        ok(Number(m[1]) === round + 1 && visited.length === arcs.length && dropped, 'the round before is over');
        round = Number(m[1]);
        visited.length = 0;
        dropped = false;
      }
      const quiet = c.match(new RegExp(`^Round \\d+: (.+?) (change nothing, because h\\[u\\] \\+ w is not below h\\[v\\] on any of them|changes nothing, because (${N}) \\+ (${N}) is not below h\\[(\\w)\\] = (${N}))\\.( That ends the round\\.)?$`));
      const drop = c.match(new RegExp(`^Round \\d+, (${ARC}) \\(weight (${N})\\): h\\[(\\w)\\] \\+ w = (${N}) \\+ (${N}) = (${N}) is below h\\[(\\w)\\] = (${N}), so h\\[(\\w)\\] drops to (${N})\\.$`));
      if (quiet) {
        const which = parts(quiet[1]).map(arcOf);
        ok(which.length > 1 === quiet[2].startsWith('change '), 'change or changes');
        for (const i of which) {
          ok(i === visited.length, 'the edges come in order');
          visited.push(i);
          const [u, v, w] = arcs[i];
          ok(h[u] + w >= h[v], 'the edge changes nothing');
          if (quiet[3]) ok(num(quiet[3]) === h[u] && num(quiet[4]) === w && quiet[5] === g.nodes[v] && num(quiet[6]) === h[v], 'the sum');
        }
        ok(!!quiet[7] === (visited.length === arcs.length), 'the end of the round');
      } else if (drop) {
        const i = arcOf(drop[1]);
        ok(i === visited.length, 'the edges come in order');
        visited.push(i);
        const [u, v, w] = arcs[i];
        const sum = h[u] + w;
        ok(num(drop[2]) === w && drop[3] === g.nodes[u] && num(drop[4]) === h[u] && num(drop[5]) === w && num(drop[6]) === sum, 'the sum');
        ok(drop[7] === g.nodes[v] && num(drop[8]) === h[v] && sum < h[v] && drop[9] === g.nodes[v] && num(drop[10]) === sum, 'the drop');
        h[v] = sum;
        if (!dropped) firstDrop = g.nodes[v];
        dropped = true;
      } else bad('unknown sentence');
      ok(JSON.stringify(f.state.h.map((x) => num(x.text))) === JSON.stringify(h), 'the row h');
      return;
    }
    if (f.line === 3) {
      if (dropped) round++;
      ok(c === `Round ${round}: no edge lowers a potential, so no later round can. Now h[v] is at most h[u] + w for every edge, and the potentials are final.`, 'the last round');
      ok(JSON.stringify(h) === JSON.stringify(final), 'the potentials are final');
      ok(arcs.every(([u, v, w]) => h[v] <= h[u] + w), 'no edge lowers a potential');
      return;
    }
    if (f.line === 4) {
      m = c.match(/^Round (\d+) still lowered h\[(\w)\]\. Without a negative cycle (\d+) rounds? would have been enough, because a path that repeats no vertex has at most (\d+) edges?\./);
      ok(!!m && Number(m[1]) === n && round === n && m[2] === firstDrop && Number(m[3]) === n - 1 && Number(m[4]) === n - 1 && real === null, 'a round too many');
      return;
    }
    if ((m = c.match(/^negative_cycle finds it: from (\w), go back (\d+) times to the vertex that lowered h last: (.+)\. So many steps always end on a cycle, here at (\w)\.$/))) {
      const walk = m[3].split(` ${SYM.leftArrow} `);
      ok(m[1] === firstDrop && walk[0] === firstDrop && Number(m[2]) === n && walk.length === n + 1 && walk[n] === m[4], 'the walk back');
      ok(walk.slice(1).every((u, k) => arcOf(`${u}${A}${walk[k]}`) !== -1), 'the walk follows edges');
      return;
    }
    if ((m = c.match(/^The negative cycle: (.+) sums to (.+) = (-\d+)\. Every lap makes a path cheaper, so the matrix stays empty\.$/))) {
      const ring = m[1].split(A);
      const weights = ring.slice(1).map((v, k) => arcs[arcOf(`${ring[k]}${A}${v}`)][2]);
      ok(ring[0] === ring[ring.length - 1] && new Set(ring).size === ring.length - 1, 'the cycle closes');
      ok(m[2].split(' + ').map(num).join() === weights.join() && weights.reduce((a, b) => a + b, 0) === Number(m[3]) && Number(m[3]) < 0, 'the sum');
      ok(at === frames.length - 1 && real === null, 'the run ends here');
      return;
    }
    if (f.line === 5) {
      m = c.match(new RegExp(`(${ARC}): (${N}) \\+ h\\[(\\w)\\] - h\\[(\\w)\\] = (${N}) \\+ (${N}) - (${N}) = (\\d+)\\.(.*)$`));
      if (!m) return bad('unknown sentence');
      const i = arcOf(m[1]);
      const [u, v, w] = arcs[i];
      const sum = w + h[u] - h[v];
      ok(i === reweighted++ && c.startsWith('Every edge') === (i === 0), 'one edge per frame, in order');
      ok(num(m[2]) === w && m[3] === g.nodes[u] && m[4] === g.nodes[v] && num(m[5]) === w && num(m[6]) === h[u] && num(m[7]) === h[v] && num(m[8]) === sum && sum >= 0, 'the sum');
      const zero = `ecomes 0, because h[${m[4]}] is exactly h[${m[3]}] + w.`;
      ok(m[9] === (sum === 0 ? (w < 0 ? ` No longer negative: it b${zero}` : ` It b${zero}`) : w < 0 ? ' No longer negative.' : ''), 'the remark');
      ok(JSON.stringify(f.state.graph.edges.map((e) => e.weight)) === JSON.stringify(arcs.map(([a, b, x], k) => (k <= i ? x + h[a] - h[b] : x))), 'the weights in the picture');
      return;
    }
    if (c.startsWith('No weight is negative any more')) {
      ok(reweighted === arcs.length && f.state.graph.edges.every((e) => e.weight >= 0), 'every weight is turned');
      ok(c === 'No weight is negative any more, so Dijkstra can run from every vertex. Every path from s to t changed by the same h[s] - h[t], because the potentials in between cancel: the shortest path is still the shortest.', 'unknown sentence');
      return;
    }

    /** What follows the sentence about a settled vertex. */
    const tail = (rest: string, u: number) => {
      const out = arcs.filter(([a]) => a === u);
      const shorter = out.some(([, v, w]) => d[u] + w + h[u] - h[v] < d[v]);
      const open = g.nodes.some((_, v) => !settled.includes(v) && d[v] < Infinity);
      const done = settled.length === n;
      const heap = heapOf(f);
      let want = '';
      if (!out.length) want += ` No edge leaves ${g.nodes[u]}.`;
      else if (!shorter && open) want += out.length === 1 ? ' Its edge offers nothing shorter.' : ' Its edges offer nothing shorter.';
      if (done) want += `${heap === 'empty' ? '' : ' Only stale entries are left in the heap.'} Row ${g.nodes[source]} is complete.`;
      if (done) rows++;
      ok(rest === want, `the remark should be "${want}"`);
    };
    /** The heap in the state panel: sorted, and with the current distance of every open vertex. */
    const heapIssues = () => {
      const heap = heapOf(f);
      const entries = heap === 'empty' ? [] : [...heap.matchAll(/\((\d+), (\w)\)/g)].map((e) => [Number(e[1]), id.get(e[2])!]);
      for (let k = 1; k < entries.length; k++) ok(entries[k - 1][0] < entries[k][0] || (entries[k - 1][0] === entries[k][0] && entries[k - 1][1] < entries[k][1]), 'the heap is sorted');
      g.nodes.forEach((_, v) => {
        const open = !settled.includes(v) && d[v] < Infinity;
        ok(entries.some(([x, e]) => e === v && x === d[v]) === open, `the entry of ${g.nodes[v]}`);
      });
    };

    if ((m = c.match(/^Dijkstra from (\w), on the new weights: (\w) is settled at d' = 0, and dist\[(\w)\]\[(\w)\] = 0\.(.*)$/))) {
      source++;
      d = Array(n).fill(Infinity);
      d[source] = 0;
      settled = [source];
      ok(rows === source && [m[1], m[2], m[3], m[4]].every((v) => v === g.nodes[source]), 'the next source');
      tail(m[5], source);
      heapIssues();
      return;
    }
    if ((m = c.match(new RegExp(`^(?:Skip the stale entr(y|ies) (.+?)\\. )?Take \\((\\d+), (\\w)\\) from the heap(?: \\(tied with (.+?); the lower vertex goes first\\))?: d' = (\\d+) is final\\. Turned back, dist\\[(\\w)\\]\\[(\\w)\\] = (\\d+) - h\\[(\\w)\\] \\+ h\\[(\\w)\\] = (\\d+) - (${N}) \\+ (${N}) = (-?\\d+)\\.(.*)$`)))) {
      const u = id.get(m[4])!;
      const open = g.nodes.map((_, v) => v).filter((v) => !settled.includes(v) && d[v] < Infinity);
      const first = open.reduce((a, b) => (d[b] < d[a] ? b : a));
      ok(u === first, 'the smallest distance, then the lowest vertex');
      const tied = open.filter((v) => v !== u && d[v] === d[u]).map((v) => g.nodes[v]);
      ok((m[5] ? parts(m[5]) : []).join() === tied.join(), 'the ties');
      if (m[2]) {
        const skipped = [...m[2].matchAll(/\((\d+), (\w)\)/g)];
        ok((m[1] === 'y') === (skipped.length === 1), 'entry or entries');
        ok(skipped.every((e) => settled.includes(id.get(e[2])!) && Number(e[1]) > d[id.get(e[2])!]), 'the skipped entries are stale');
      }
      settled.push(u);
      const s = g.nodes[source];
      ok([m[3], m[6], m[9], m[12]].every((x) => Number(x) === d[u]), "d'");
      ok(m[7] === s && m[10] === s && m[8] === m[4] && m[11] === m[4], 'the entry of the matrix');
      ok(num(m[13]) === h[source] && num(m[14]) === h[u] && Number(m[15]) === d[u] - h[source] + h[u] && Number(m[15]) === real![source][u], 'the real distance');
      ok(f.state.dist[source][u].text === m[15], 'the cell of the matrix');
      tail(m[16], u);
      heapIssues();
      return;
    }
    if ((m = c.match(/^The edges? of (\w): (.+)\.$/))) {
      const u = id.get(m[1])!;
      const out = arcs.filter(([a]) => a === u);
      const offers = m[2].split('; ');
      ok(u === settled[settled.length - 1] && offers.length === out.length && c.startsWith('The edge of') === (out.length === 1), 'the edges of the settled vertex');
      let news = 0;
      offers.forEach((offer, k) => {
        const o = offer.match(new RegExp(`^(${ARC}) gives (\\d+) \\+ (\\d+) = (\\d+)(?: \\(was (.+)\\)|, not below (\\d+))$`));
        if (!o || arcOf(o[1]) !== arcs.indexOf(out[k])) return bad(`offer ${k}`);
        const [, v, w] = out[k];
        const moved = w + h[u] - h[v];
        ok(Number(o[2]) === d[u] && Number(o[3]) === moved && Number(o[4]) === d[u] + moved, `the sum of offer ${k}`);
        const lower = d[u] + moved < d[v];
        ok(num(o[5] ?? o[6]) === d[v] && (o[5] !== undefined) === lower, `the old distance of offer ${k}`);
        if (lower) {
          d[v] = d[u] + moved;
          news++;
        }
      });
      ok(news > 0, 'something is shorter');
      ok(f.state.shifted.every((x, v) => num(x.text) === d[v]), "the row d'");
      heapIssues();
      return;
    }
    if ((m = c.match(/^The heap is empty\. (\w) does not reach (.+), so (that entry is|those entries are) (.) \(UNREACHABLE in the code\)\. Row (\w) is complete\.$/))) {
      const missing = g.nodes.filter((_, v) => real![source][v] === Infinity);
      ok(m[1] === g.nodes[source] && m[5] === m[1] && parts(m[2]).join() === missing.join() && m[3].startsWith('that') === (missing.length === 1) && m[4] === SYM.infinity, 'the unreachable vertices');
      ok(heapOf(f) === 'empty', 'the heap');
      rows++;
      return;
    }
    if ((m = c.match(/^Every row is complete, and johnson returns this matrix, the one Floyd-Warshall gives\. The graph shows its own weights again\.(.*)$/))) {
      ok(rows === n && at === frames.length - 1, 'every row is complete');
      ok(f.state.dist.every((row, s) => row.every((x, t) => num(x.text) === real![s][t])), 'the matrix');
      const p = m[1].match(/^ For example, dist\[(\w)\]\[(\w)\] = (-?\d+) is the path (.+?)(?:: (.+))?\.$/);
      if (!p) return bad('the example path');
      const path = p[4].split(A);
      const weights = path.slice(1).map((v, k) => arcs[arcOf(`${path[k]}${A}${v}`)][2]);
      ok(path[0] === p[1] && path[path.length - 1] === p[2] && weights.reduce((a, b) => a + b, 0) === Number(p[3]) && Number(p[3]) === real![id.get(p[1])!][id.get(p[2])!], 'the length of the path');
      ok(weights.length === 1 ? p[5] === undefined : p[5].split(' + ').map(num).join() === weights.join(), 'the sum of the path');
      return;
    }
    bad('unknown sentence');
  });
  return issues;
}

describe("Johnson's captions and picture", () => {
  it('states only correct numbers and words in its captions, over thousands of random inputs', () => {
    const rand = rng(20270101);
    const issues: string[] = [];
    const seen = { cycles: 0, ties: 0, stale: 0, unreachable: 0 };
    for (let t = 0; t < 3000 && issues.length < 10; t++) {
      const text = randomText(rand);
      const run = johnsonRun(parseJohnsonGraph(text));
      for (const issue of captionIssues(text, run.frames)) issues.push(`${text}: ${issue}`);
      if (run.cycle) seen.cycles++;
      const all = run.frames.map((f) => f.caption).join(' ');
      if (all.includes('tied with')) seen.ties++;
      if (all.includes('Skip the stale entr')) seen.stale++;
      if (all.includes('does not reach')) seen.unreachable++;
    }
    expect(issues).toEqual([]);
    // The inputs reach every kind of sentence.
    for (const [kind, count] of Object.entries(seen)) expect(count, kind).toBeGreaterThan(40);
  });

  it('checks the examples the same way', () => {
    for (const { value } of spec.examples) expect(captionIssues(value, johnsonRun(parseJohnsonGraph(value)).frames)).toEqual([]);
  });

  it('keeps a run under 100 frames for the largest graphs the parser accepts', () => {
    // With 5 vertices and 10 edges: 1 + 4 rounds of 10 + 1 + 10 + 1 + 5 runs of 9 + 1 = 99 at
    // most. The first graph is the longest that a search by small changes found.
    const rand = rng(77);
    const texts = ['C->A -27, D->B 75, D->E -7, B->D 84, A->E 1, E->B 71, D->A -29, A->D 68, C->D -21, B->C -20'];
    for (let t = 0; t < 1500; t++) {
      const pairs = Array.from({ length: 20 }, (_, k) => [Math.floor(k / 4), (Math.floor(k / 4) + 1 + (k % 4)) % 5]).sort(() => rand() - 0.5);
      const p = Array.from({ length: 5 }, () => Math.floor(rand() * 40));
      texts.push(pairs.slice(0, 10).map(([u, v]) => `${letter(u)}->${letter(v)} ${p[v] - p[u] + Math.floor(rand() * 50)}`).join(', '));
    }
    const lengths = texts.map((text) => johnsonRun(parseJohnsonGraph(text)).frames.length);
    expect(lengths[0]).toBe(89);
    expect(Math.max(...lengths)).toBeLessThan(100);
  });

  it('keeps one table from the first frame to the last, and every label inside the part of the canvas that is shown', () => {
    const rand = rng(5);
    const texts = [...spec.examples.map((e) => e.value), ...Array.from({ length: 150 }, () => randomText(rand)), 'A->B -99, B->C -99, C->A -99, A->D -99, D->E -99, E->A -99, C->D 99'];
    for (const text of texts) {
      const { frames } = johnsonRun(parseJohnsonGraph(text));
      const size = (f: Frame<JohnsonState>) => [f.state.names.length, f.state.h.length, f.state.shifted.length, ...f.state.dist.map((r) => r.length)].join();
      for (const f of frames) {
        expect(size(f), text).toBe(size(frames[0]));
        for (const c of [...f.state.h, ...f.state.shifted, ...f.state.dist.flat()]) expect(c.text.length, `${text}: ${c.text}`).toBeLessThanOrEqual(5);
        const { graph } = f.state;
        const labels = placeGraphLabels(graph);
        // JohnsonView.css shows x from 80 to 520 of GraphView's 600.
        const spots = [
          ...graph.nodes.map((v) => ({ spot: labels.badges.get(v.id)!, width: v.badge!.length * 7 })),
          ...graph.edges.map((e) => ({ spot: labels.weights.get(e.id)!, width: String(e.weight).length * 7 })),
        ];
        for (const { spot, width } of spots) {
          expect(spot.anchor, text).toBe('middle');
          expect(spot.x - width / 2 - 2, text).toBeGreaterThanOrEqual(80);
          expect(spot.x + width / 2 + 2, text).toBeLessThanOrEqual(520);
        }
        for (const v of graph.nodes) expect(Math.abs(v.x - 300) + 20, text).toBeLessThanOrEqual(220);
      }
    }
  });
});
