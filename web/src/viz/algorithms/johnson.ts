/**
 * Johnson's algorithm tracer: all-pairs shortest paths on a directed graph with negative edges.
 *
 * Three parts of one run: Bellman-Ford finds the potentials h, every edge u -> v of weight w gets
 * the weight w + h[u] - h[v], and Dijkstra runs from every vertex on those weights, each of its
 * distances being turned back with - h[s] + h[t]. It mirrors
 * Algorithms/Graph_Algorithms/Shortest_Path/Johnsons_Algorithm/Python/johnson.py step for step:
 * the edges in input order, the early stop, the heap ordered by (distance, vertex), and the
 * negative cycle that negative_cycle returns. Vertex i is g.nodes[i]. The golden fixtures in
 * __fixtures__/shortestPaths.json (section "johnson") pin all of it to the Python code.
 *
 * Two things are shown in another order than the code does them. The code turns a row of
 * distances back after its run; here each entry is turned back when its vertex is settled, which
 * is when d' is final. And steps that change nothing are grouped: consecutive edges of a round
 * that lower no potential share a frame, and a settled vertex whose edges offer nothing shorter
 * gets no frame for them. The caption says so each time.
 */
import { InputError, type Frame, type Role } from '../core/types';
import type { JohnsonState } from '../renderers/JohnsonView';
import { SYM } from '../ui/symbols';
import { circleLayout, parseGraph, type Graph } from './graph';

const INF = Infinity;
const MAX_NODES = 5;
const MAX_EDGES = 10;
/** With five vertices and ten edges this keeps every number of a run within five characters. */
const MAX_WEIGHT = 99;

/** One heap event, as the fixture generator records it: the first entry or a push, and a pop. */
export type HeapEvent = ['push' | 'pop', number, number];

/** A graph whose edges are all directed, at most one for each ordered pair of vertices. */
export interface JohnsonGraph extends Graph {
  /** Edges listed more than once, as "A->B 3": the cheapest, which is the one that stays. */
  merged: string[];
}

export interface JohnsonRun {
  frames: Array<Frame<JohnsonState>>;
  /** h after each round of Bellman-Ford. */
  rounds: number[][];
  /** The potentials, or null when there is a negative cycle. */
  h: number[] | null;
  /** The new weight of every edge, in input order. */
  weights: number[] | null;
  /** dist[s][t], Infinity when unreachable. */
  dist: number[][] | null;
  parent: number[][] | null;
  /** The cycle that negative_cycle returns, or null. */
  cycle: number[] | null;
  /** The heap events of each run of Dijkstra. */
  events: HeapEvent[][];
}

/**
 * Reads a graph like "A->B 5, C->B -4". "A-B 3" stands for both directions, a "start" is ignored
 * (every vertex is a source here), and of parallel edges the cheapest stays, at the first one's
 * place.
 */
export function parseJohnsonGraph(text: string): JohnsonGraph {
  const g = parseGraph(text, { maxNodes: MAX_NODES, maxEdges: 2 * MAX_EDGES });
  const edges: Graph['edges'] = [];
  const merged = new Set<number>();
  for (const e of g.edges) {
    if (Math.abs(e.weight) > MAX_WEIGHT) throw new InputError(`Weights go from -${MAX_WEIGHT} to ${MAX_WEIGHT} here (got ${e.weight}).`);
    const ways = e.directed ? [[e.from, e.to]] : [[e.from, e.to], [e.to, e.from]];
    for (const [from, to] of ways) {
      const same = edges.findIndex((o) => o.from === from && o.to === to);
      if (same === -1) {
        edges.push({ ...e, from, to, directed: true });
      } else {
        merged.add(same);
        edges[same] = { ...edges[same], weight: Math.min(edges[same].weight, e.weight) };
      }
    }
  }
  if (edges.length > MAX_EDGES) {
    throw new InputError(`At most ${MAX_EDGES} directed edges, please (got ${edges.length}; "A-B" counts as two, one each way).`);
  }
  return { ...g, edges, merged: [...merged].map((i) => `${edges[i].from}->${edges[i].to} ${edges[i].weight}`) };
}

/** A number as an operand after + or -: negative ones in brackets. */
const operand = (x: number) => (x < 0 ? `(${x})` : String(x));
const show = (x: number) => (x === INF ? SYM.infinity : String(x));

/** "A", "A and B", "A, B and C". */
function list(items: string[], word = 'and'): string {
  return items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} ${word} ${items[items.length - 1]}`;
}

export function johnsonRun(g: Graph & { merged?: string[] }): JohnsonRun {
  const n = g.nodes.length;
  const idx = new Map(g.nodes.map((id, i) => [id, i]));
  const pos = circleLayout(g.nodes);
  const arcs = g.edges.map((e) => ({ u: idx.get(e.from)!, v: idx.get(e.to)!, w: e.weight }));
  const name = (i: number) => g.nodes[i];
  const arc = (i: number) => `${name(arcs[i].u)}${SYM.rightArrow}${name(arcs[i].v)}`;

  const frames: JohnsonRun['frames'] = [];
  const events: HeapEvent[][] = [];
  const h: number[] = Array(n).fill(0);
  const weight = arcs.map((a) => a.w);
  /** The distances of the run of Dijkstra on screen, by the new weights; null outside the runs. */
  let shifted: number[] | null = null;
  const dist: Array<Array<number | null>> = Array.from({ length: n }, () => Array(n).fill(null));

  interface Look {
    nodes?: Record<number, Role>;
    edges?: Record<number, Role>;
    h?: Record<number, Role>;
    shifted?: Record<number, Role>;
    /** Roles of the matrix entries, by "row,column". */
    dist?: Record<string, Role>;
    source?: number;
  }
  const snap = (line: number | undefined, caption: string, vars: Frame<JohnsonState>['vars'], look: Look = {}) => {
    const cells = (values: string[], roles: Record<number, Role> = {}) => values.map((text, i) => ({ text, role: roles[i] }));
    frames.push({
      line,
      caption,
      vars,
      state: {
        graph: {
          nodes: g.nodes.map((id, i) => ({
            id,
            ...pos.get(id)!,
            role: look.nodes?.[i] ?? 'idle',
            badge: shifted ? `d'=${show(shifted[i])}` : `h=${h[i]}`,
          })),
          edges: g.edges.map((e, i) => ({ id: i, from: e.from, to: e.to, directed: true, weight: weight[i], role: look.edges?.[i] ?? 'idle' })),
          showWeights: true,
        },
        names: [...g.nodes],
        h: cells(h.map(String), look.h),
        shifted: cells(shifted ? shifted.map(show) : g.nodes.map(() => ''), look.shifted),
        dist: dist.map((row, s) => row.map((d, t) => ({ text: d === null ? '' : show(d), role: look.dist?.[`${s},${t}`] }))),
        source: look.source,
      },
    });
  };
  const all = (role: Role): Record<number, Role> => Object.fromEntries(arcs.map((_, i) => [i, role]));

  /* ---------- 1. the potentials ---------- */

  const negative = arcs.map((_, i) => i).filter((i) => arcs[i].w < 0);
  const why = !negative.length
    ? 'No edge is negative here, so Dijkstra could run at once; one round of Bellman-Ford will show that.'
    : negative.length > 3
      ? `${negative.length} of the ${arcs.length} edges are negative, so Dijkstra cannot run yet.`
      : `${list(negative.map(arc))} ${negative.length === 1 ? 'is' : 'are'} negative, so Dijkstra cannot run yet.`;
  const merged = g.merged?.length
    ? ` (Listed more than once, the cheapest kept: ${list(g.merged.map((m) => m.replace('->', SYM.rightArrow)))}.)`
    : '';
  snap(
    0,
    `${why} First every vertex gets a potential h: its distance from an added source with an edge of weight 0 to every vertex. So every h starts at 0.${merged}`,
    [['vertices', n], ['edges', arcs.length]],
  );

  const pred: number[] = Array(n).fill(-1);
  const predEdge: number[] = Array(n).fill(-1);
  const rounds: number[][] = [];
  let improved = -1;
  for (let round = 1; round <= n; round++) {
    improved = -1;
    let quiet: number[] = [];
    const flush = (over: boolean) => {
      if (!quiet.length) return;
      const many = quiet.length > 1;
      snap(
        2,
        `Round ${round}: ${list(quiet.map(arc))} ${many ? 'change nothing, because h[u] + w is not below h[v] on any of them' : `changes nothing, because ${h[arcs[quiet[0]].u]} + ${operand(arcs[quiet[0]].w)} is not below h[${name(arcs[quiet[0]].v)}] = ${h[arcs[quiet[0]].v]}`}.${over ? ' That ends the round.' : ''}`,
        [['round', round]],
        { edges: Object.fromEntries(quiet.map((i) => [i, 'muted' as Role])) },
      );
      quiet = [];
    };
    arcs.forEach(({ u, v, w }, i) => {
      if (h[u] + w >= h[v]) {
        quiet.push(i);
        return;
      }
      flush(false);
      const old = h[v];
      const before = h[u];
      h[v] = before + w;
      pred[v] = u;
      predEdge[v] = i;
      if (improved === -1) improved = v;
      snap(
        2,
        `Round ${round}, ${arc(i)} (weight ${w}): h[${name(u)}] + w = ${before} + ${operand(w)} = ${h[v]} is below h[${name(v)}] = ${old}, so h[${name(v)}] drops to ${h[v]}.`,
        [['round', round], ['edge', arc(i)], [`h[${name(v)}]`, h[v]]],
        { nodes: { [u]: 'compare', [v]: 'active' }, edges: { [i]: 'active' }, h: { [u]: 'compare', [v]: 'active' } },
      );
    });
    rounds.push([...h]);
    if (improved === -1) {
      snap(
        3,
        `Round ${round}: no edge lowers a potential, so no later round can. Now h[v] is at most h[u] + w for every edge, and the potentials are final.`,
        [['round', round]],
        { edges: all('muted'), h: Object.fromEntries(h.map((_, i) => [i, 'done' as Role])) },
      );
      break;
    }
    flush(true);
  }

  if (improved !== -1) {
    snap(
      4,
      `Round ${n} still lowered h[${name(improved)}]. Without a negative cycle ${n - 1} round${n === 2 ? '' : 's'} would have been enough, because a path that repeats no vertex has at most ${n - 1} edge${n === 2 ? '' : 's'}. So there is a negative cycle, no shortest paths exist, and johnson returns None.`,
      [['negative cycle', 'yes']],
      { nodes: { [improved]: 'active' }, h: { [improved]: 'active' } },
    );
    const walk = [improved];
    for (let step = 0; step < n; step++) walk.push(pred[walk[walk.length - 1]]);
    const on = walk[n];
    snap(
      undefined,
      `negative_cycle finds it: from ${name(improved)}, go back ${n} times to the vertex that lowered h last: ${walk.map(name).join(` ${SYM.leftArrow} `)}. So many steps always end on a cycle, here at ${name(on)}.`,
      [['from', name(improved)], ['steps back', n], ['on the cycle', name(on)]],
      { nodes: { [improved]: 'active', [on]: 'bad' }, edges: Object.fromEntries(walk.slice(0, n).map((v) => [predEdge[v], 'compare' as Role])) },
    );
    const back = [on];
    while (pred[back[back.length - 1]] !== on) back.push(pred[back[back.length - 1]]);
    back.reverse();
    const lowest = back.indexOf(Math.min(...back));
    const cycle = [...back.slice(lowest), ...back.slice(0, lowest)];
    const ring = cycle.map((v, k) => predEdge[cycle[(k + 1) % cycle.length]]);
    const sum = ring.reduce((s, i) => s + arcs[i].w, 0);
    snap(
      undefined,
      `The negative cycle: ${[...cycle, cycle[0]].map(name).join(SYM.rightArrow)} sums to ${ring.map((i, k) => (k ? operand(arcs[i].w) : arcs[i].w)).join(' + ')} = ${sum}. Every lap makes a path cheaper, so the matrix stays empty.`,
      [['cycle', cycle.map(name).join(', ')], ['sum', sum]],
      { nodes: Object.fromEntries(cycle.map((v) => [v, 'bad' as Role])), edges: Object.fromEntries(ring.map((i) => [i, 'active' as Role])) },
    );
    return { frames, rounds, h: null, weights: null, dist: null, parent: null, cycle, events };
  }

  /* ---------- 2. the new weights ---------- */

  arcs.forEach(({ u, v, w }, i) => {
    weight[i] = w + h[u] - h[v];
    const note =
      weight[i] === 0
        ? ` ${w < 0 ? 'No longer negative: it' : 'It'} becomes 0, because h[${name(v)}] is exactly h[${name(u)}] + w.`
        : w < 0
          ? ' No longer negative.'
          : '';
    snap(
      5,
      `${i === 0 ? `Every edge u${SYM.rightArrow}v gets the weight w + h[u] - h[v]. ` : ''}${arc(i)}: ${w} + h[${name(u)}] - h[${name(v)}] = ${w} + ${operand(h[u])} - ${operand(h[v])} = ${weight[i]}.${note}`,
      [['edge', arc(i)], ['w', w], ['new w', weight[i]]],
      {
        nodes: { [u]: 'compare', [v]: 'compare' },
        edges: Object.fromEntries(arcs.slice(0, i + 1).map((_, k) => [k, k === i ? 'active' : 'done'])),
        h: { [u]: 'compare', [v]: 'compare' },
      },
    );
  });
  snap(
    6,
    `No weight is negative any more, so Dijkstra can run from every vertex. Every path from s to t changed by the same h[s] - h[t], because the potentials in between cancel: the shortest path is still the shortest.`,
    [['runs', n]],
    { edges: all('done') },
  );

  /* ---------- 3. Dijkstra from every vertex ---------- */

  const out: number[][] = g.nodes.map(() => []);
  arcs.forEach(({ u }, i) => out[u].push(i));
  const parent: number[][] = [];
  /** For each source, the edge that gave every vertex its distance. */
  const trees: number[][] = [];
  const entry = ([d, v]: [number, number]) => `(${d}, ${name(v)})`;
  for (let s = 0; s < n; s++) {
    const d: number[] = Array(n).fill(INF);
    const before: number[] = Array(n).fill(-1);
    const tree: number[] = Array(n).fill(-1);
    const settled: number[] = [];
    const log: HeapEvent[] = [['push', 0, s]];
    const heap: Array<[number, number]> = [[0, s]];
    d[s] = 0;
    shifted = d;

    const look = (extra: Look = {}): Look => ({
      source: s,
      ...extra,
      nodes: { ...Object.fromEntries(d.map((x, v) => [v, settled.includes(v) ? 'done' : x === INF ? 'idle' : 'compare'])), ...extra.nodes } as Record<number, Role>,
      edges: { ...Object.fromEntries(tree.flatMap((e, v) => (e === -1 ? [] : [[e, settled.includes(v) ? 'done' : 'compare']]))), ...extra.edges } as Record<number, Role>,
      dist: { ...Object.fromEntries(settled.map((t) => [`${s},${t}`, 'done'])), ...extra.dist } as Record<string, Role>,
    });
    const vars = (): Frame<JohnsonState>['vars'] => [
      ['source', name(s)],
      ['heap', heap.length ? [...heap].sort((a, b) => a[0] - b[0] || a[1] - b[1]).map(entry).join(' ') : 'empty'],
    ];

    while (heap.length) {
      const skipped: Array<[number, number]> = [];
      let top: [number, number] | null = null;
      while (heap.length && !top) {
        let k = 0;
        heap.forEach((e, i) => {
          if (e[0] < heap[k][0] || (e[0] === heap[k][0] && e[1] < heap[k][1])) k = i;
        });
        const [e] = heap.splice(k, 1);
        log.push(['pop', ...e]);
        if (e[0] > d[e[1]]) skipped.push(e);
        else top = e;
      }
      // What is left after the last settled vertex is stale entries only; its caption said so.
      if (!top) break;

      const u = top[1];
      const tied = d.map((x, v) => v).filter((v) => v !== u && !settled.includes(v) && d[v] === d[u]);
      settled.push(u);
      const real = d[u] - h[s] + h[u];
      dist[s][u] = real;
      const after = [...d];
      const offers = out[u].map((i) => {
        const { v } = arcs[i];
        const sum = d[u] + weight[i];
        const old = after[v];
        after[v] = Math.min(old, sum);
        return { i, v, sum, old, lower: sum < old };
      });
      const news = offers.filter((o) => o.lower);
      const fresh = d.filter((x, v) => x !== INF && !settled.includes(v)).length + news.filter((o) => o.old === INF).length;
      const last = fresh === 0;
      const rest: string[] = [];
      if (!news.length) {
        if (!offers.length) rest.push(`No edge leaves ${name(u)}.`);
        else if (!last) rest.push(offers.length === 1 ? 'Its edge offers nothing shorter.' : 'Its edges offer nothing shorter.');
      }
      const missing = d.map((_, v) => v).filter((v) => d[v] === INF);
      if (last && !missing.length) rest.push(`${heap.length ? 'Only stale entries are left in the heap. ' : ''}Row ${name(s)} is complete.`);
      const tail = rest.length ? ` ${rest.join(' ')}` : '';
      if (u === s) {
        snap(
          6,
          `Dijkstra from ${name(s)}, on the new weights: ${name(s)} is settled at d' = 0, and dist[${name(s)}][${name(s)}] = 0.${tail}`,
          vars(),
          look({ nodes: { [u]: 'active' }, shifted: { [u]: 'active' }, dist: { [`${s},${u}`]: 'active' } }),
        );
      } else {
        const skip = skipped.length ? `Skip the stale entr${skipped.length === 1 ? 'y' : 'ies'} ${list(skipped.map(entry))}. ` : '';
        const tie = tied.length ? ` (tied with ${list(tied.map(name))}; the lower vertex goes first)` : '';
        snap(
          8,
          `${skip}Take ${entry(top)} from the heap${tie}: d' = ${d[u]} is final. Turned back, dist[${name(s)}][${name(u)}] = ${d[u]} - h[${name(s)}] + h[${name(u)}] = ${d[u]} - ${operand(h[s])} + ${operand(h[u])} = ${real}.${tail}`,
          vars(),
          look({
            nodes: { [u]: 'active' },
            shifted: { [u]: 'compare' },
            h: { [s]: 'compare', [u]: 'compare' },
            dist: { [`${s},${u}`]: 'active' },
          }),
        );
      }
      if (news.length) {
        const from = d[u];
        for (const { i, v, sum } of news) {
          d[v] = sum;
          before[v] = u;
          tree[v] = i;
          heap.push([sum, v]);
          log.push(['push', sum, v]);
        }
        const parts = offers.map(({ i, sum, old, lower }) =>
          `${arc(i)} gives ${from} + ${weight[i]} = ${sum}${lower ? ` (was ${show(old)})` : `, not below ${show(old)}`}`,
        );
        snap(
          10,
          `${offers.length === 1 ? `The edge of ${name(u)}` : `The edges of ${name(u)}`}: ${parts.join('; ')}.`,
          vars(),
          look({
            nodes: { [u]: 'active' },
            edges: Object.fromEntries(offers.map((o) => [o.i, o.lower ? 'active' : 'muted'])),
            shifted: Object.fromEntries(news.map((o) => [o.v, 'active'])),
          }),
        );
      }
    }

    const missing = d.map((_, v) => v).filter((v) => d[v] === INF);
    if (missing.length) {
      for (const t of missing) dist[s][t] = INF;
      snap(
        7,
        `The heap is empty. ${name(s)} does not reach ${list(missing.map(name), 'or')}, so ${missing.length === 1 ? 'that entry is' : 'those entries are'} ${SYM.infinity} (UNREACHABLE in the code). Row ${name(s)} is complete.`,
        vars(),
        look({ dist: Object.fromEntries(missing.map((t) => [`${s},${t}`, 'compare'])) }),
      );
    }
    parent.push(before);
    trees.push(tree);
    events.push(log);
  }

  /* ---------- the result ---------- */

  shifted = null;
  arcs.forEach((a, i) => (weight[i] = a.w));
  // The path with the most edges, the first one on a tie, as a check by hand.
  let best: number[] = [];
  for (let s = 0; s < n; s++) {
    for (let t = 0; t < n; t++) {
      if (dist[s][t] === INF) continue;
      const path = [t];
      while (path[0] !== s) path.unshift(parent[s][path[0]]);
      if (path.length > best.length) best = path;
    }
  }
  const s = best[0];
  const t = best[best.length - 1];
  const used = best.slice(1).map((v) => trees[s][v]);
  const sums = used.map((i, k) => (k ? operand(arcs[i].w) : String(arcs[i].w))).join(' + ');
  const check = used.length
    ? ` For example, dist[${name(s)}][${name(t)}] = ${dist[s][t]} is the path ${best.map(name).join(SYM.rightArrow)}${used.length > 1 ? `: ${sums}` : ''}.`
    : '';
  snap(
    undefined,
    `Every row is complete, and johnson returns this matrix, the one Floyd-Warshall gives. The graph shows its own weights again.${check}`,
    [['rounds', rounds.length], ['runs of Dijkstra', n]],
    used.length
      ? {
          nodes: Object.fromEntries(best.map((v) => [v, 'done' as Role])),
          edges: Object.fromEntries(used.map((i) => [i, 'done' as Role])),
          dist: { [`${s},${t}`]: 'done' },
        }
      : {},
  );
  return {
    frames,
    rounds,
    h,
    weights: arcs.map(({ u, v, w }) => w + h[u] - h[v]),
    dist: dist as number[][],
    parent,
    cycle: null,
    events,
  };
}

export const johnson = (g: JohnsonGraph) => johnsonRun(g).frames;
