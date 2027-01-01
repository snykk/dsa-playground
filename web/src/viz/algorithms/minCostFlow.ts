/**
 * Min-cost max-flow tracer: successive shortest paths with potentials, drawn with MinCostFlowView.
 *
 * It mirrors Algorithms/Graph_Algorithms/Advanced_Graph/Network_Flow/Min_Cost_Max_Flow/Python/
 * min_cost_max_flow.py step for step: the residual entries 2i and 2i + 1 of edge i, the first
 * potentials (all 0, or Bellman-Ford over the edges with capacity), Dijkstra by the reduced costs
 * with a heap ordered by (distance, vertex) that stops at the sink, the rise of every potential by
 * min(d'[v], d'[sink]), and the push. Vertex i is the i-th name in vertexOrder (numbers by value,
 * otherwise by character code). The golden fixtures in __fixtures__/advancedGraph.json (section
 * "mincost") pin all of it to the Python code.
 *
 * Shown more briefly than the code does it: a settled vertex and the distances its entries lower
 * share a frame, as do all the drops of one round of Bellman-Ford and the whole last search, which
 * misses the sink. On a negative cycle the code only raises the error; the cycle that is marked is
 * the one johnson.py's negative_cycle returns for the edges with capacity.
 */
import { InputError, type Frame, type Role } from '../core/types';
import type { CostEdgeView, MinCostFlowState, MinCostRow } from '../renderers/MinCostFlowView';
import { SYM } from '../ui/symbols';
import { vertexOrder } from './dinic';
import { ARROW, flowLayout, names as list } from './flowNetwork';

export interface CostEdge {
  from: string;
  to: string;
  cap: number;
  cost: number;
}

export interface CostNetwork {
  /** The vertices in the order of their numbers in the code. */
  nodes: string[];
  /** The edges in the order written: the order in which the code reads the entries. */
  edges: CostEdge[];
  source: string;
  sink: string;
}

export const COST_LIMITS = { maxNodes: 6, maxEdges: 9, max: 99, maxFrames: 120 };

export const MIN_COST_FLOW_CODE = [
  'h[*] = 0; edge (u, v): entry u -> v at cost c, entry v -> u at cost -c',
  'if an edge with capacity has c < 0: repeat n times   // Bellman-Ford',
  '  for each edge with capacity: lower h[v] to h[u] + c; stop if none drops',
  '  if round n still lowered an h: raise NegativeCycleError',
  'repeat:',
  "  d' = Dijkstra by c' = c + h[u] - h[v], entries with room, to the sink",
  '  if the sink was not reached: return flow, cost',
  "  for each vertex v: h[v] += min(d'[v], d'[sink])",
  '  amount = least room on the path; unit_cost = h[sink] - h[source]',
  '  push amount along it; flow += amount; cost += amount * unit_cost',
];

/** One heap event, as the fixture generator records it: the first entry or a push, and a pop. */
export type CostHeapEvent = ['push' | 'pop', number, number];

export interface CostSearch {
  /** d' of every vertex, Infinity when the search did not reach it. */
  dist: number[];
  via: number[];
  events: CostHeapEvent[];
  /** The potentials after the search; null for the last one, which misses the sink. */
  h: number[] | null;
}

export interface CostRound {
  path: number[];
  amount: number;
  unitCost: number;
}

export interface MinCostRun {
  frames: Array<Frame<MinCostFlowState>>;
  /** h after each round of Bellman-Ford; empty when it did not run. */
  relaxed: number[][];
  searches: CostSearch[];
  /** null when the network has a negative cycle. */
  result: { flow: number; cost: number; edgeFlows: number[]; rounds: CostRound[]; potentials: number[] } | null;
}

/**
 * Parse "0->1 3 $1, 0->2 2 $4; source 0, sink 2": the capacity, then the cost per unit (the $ may be
 * left out). Without "source" / "sink" the first and the last vertex are used.
 */
export function parseCostNetwork(text: string): CostNetwork {
  const edges: CostEdge[] = [];
  const seen = new Set<string>();
  const ends: { source?: string; sink?: string } = {};
  for (const raw of text.split(/[,;\n]+/).map((t) => t.trim()).filter(Boolean)) {
    const option = raw.match(/^(source|sink)\s*[:= ]\s*([A-Za-z0-9]+)$/i);
    if (option) {
      const key = option[1].toLowerCase() as 'source' | 'sink';
      if (ends[key] !== undefined) throw new InputError(`Give the ${key} only once.`);
      ends[key] = option[2];
      continue;
    }
    if (/^[A-Za-z0-9]+\s*-\s*[A-Za-z0-9]+(\s|$)/.test(raw)) {
      throw new InputError(`A flow network is directed: write "${raw.replace(/\s*-\s*/, '->')}" instead of "${raw}".`);
    }
    const m = raw.match(/^([A-Za-z0-9]+)\s*->\s*([A-Za-z0-9]+)(?:\s+(-?\d+)(?:\s+(?:\$\s*)?(-?\d+))?)?$/);
    if (!m) throw new InputError(`Cannot read "${raw}". Write edges like "0->1 3 $2" (capacity 3, cost 2 per unit), and "source 0, sink 5".`);
    const [, from, to, c, w] = m;
    for (const n of [from, to]) if (n.length > 2) throw new InputError(`Vertex names are 1 or 2 letters or digits ("${n}" is too long).`);
    if (from === to) throw new InputError(`"${raw}" is a self-loop. It never carries flow, and with a negative cost it is a negative cycle, so leave it out.`);
    const cap = c === undefined ? 1 : Number(c);
    const cost = w === undefined ? 0 : Number(w);
    if (cap < 0 || cap > COST_LIMITS.max) throw new InputError(`Capacities go from 0 to ${COST_LIMITS.max} here (got ${c}).`);
    if (Math.abs(cost) > COST_LIMITS.max) throw new InputError(`Costs go from -${COST_LIMITS.max} to ${COST_LIMITS.max} here (got ${w}).`);
    edges.push({ from, to, cap, cost });
    seen.add(from).add(to);
  }
  if (!edges.length) throw new InputError('Enter at least one edge, e.g. "0->1 5 $2, 1->2 3 $1; source 0, sink 2".');
  if (edges.length > COST_LIMITS.maxEdges) throw new InputError(`At most ${COST_LIMITS.maxEdges} edges, please (got ${edges.length}).`);
  if (seen.size > COST_LIMITS.maxNodes) throw new InputError(`At most ${COST_LIMITS.maxNodes} vertices, please (got ${seen.size}).`);
  const pairs = new Map<string, number>();
  for (const e of edges) {
    const key = [e.from, e.to].sort().join(' ');
    pairs.set(key, (pairs.get(key) ?? 0) + 1);
    if (pairs.get(key)! > 2) throw new InputError(`At most 2 edges between the same two vertices fit in the picture (${e.from} and ${e.to} have more).`);
  }
  const nodes = [...seen].sort(vertexOrder([...seen]));
  for (const key of ['source', 'sink'] as const) {
    const v = ends[key];
    if (v !== undefined && !seen.has(v)) throw new InputError(`The ${key} ${v} is not a vertex of any edge.`);
  }
  const input = { nodes, edges, source: ends.source ?? nodes[0], sink: ends.sink ?? nodes[nodes.length - 1] };
  if (input.source === input.sink) throw new InputError('The source and the sink are the same vertex, so there is nothing to send. Choose two.');
  const run = minCostFlowRun(input);
  if (run.frames.length > COST_LIMITS.maxFrames) {
    throw new InputError(
      `This network takes ${run.result!.rounds.length} rounds and ${run.frames.length} steps; the player shows at most ${COST_LIMITS.maxFrames}. Remove an edge or two.`,
    );
  }
  return input;
}

/** flowLayout's columns, with more room between columns and rows: a label here holds a cost as well. */
function costLayout(input: CostNetwork) {
  const { pos } = flowLayout(input);
  const columns = [...new Set([...pos.values()].map((p) => p.x))].sort((a, b) => a - b);
  const rows = columns.map((x) => [...pos].filter(([, p]) => p.x === x).sort((a, b) => a[1].y - b[1].y));
  const tallest = Math.max(...rows.map((r) => r.length));
  const step = Math.min(170, 480 / (columns.length - 1));
  const gap = tallest > 3 ? 105 : 150;
  const height = Math.max(190, 110 + (tallest - 1) * gap);
  const spots = new Map<string, { x: number; y: number }>();
  rows.forEach((r, c) => r.forEach(([id], i) => spots.set(id, { x: Math.round(50 + c * step), y: Math.round(height / 2 + (i - (r.length - 1) / 2) * gap) })));
  return { pos: spots, width: Math.round(100 + (columns.length - 1) * step), height };
}

/** A number as an operand after + or -: negative ones in brackets. */
const operand = (x: number) => (x < 0 ? `(${x})` : String(x));
const sumText = (xs: number[]) => xs.map((x, k) => (k ? operand(x) : String(x))).join(' + ');
const show = (x: number) => (x === Infinity ? SYM.infinity : String(x));

export function minCostFlowRun(input: CostNetwork): MinCostRun {
  const n = input.nodes.length;
  const index = new Map(input.nodes.map((v, i) => [v, i]));
  const name = (v: number) => input.nodes[v];
  const source = index.get(input.source)!;
  const sink = index.get(input.sink)!;
  const edges = input.edges.map((e) => ({ u: index.get(e.from)!, v: index.get(e.to)!, cap: e.cap, cost: e.cost }));
  const layout = costLayout(input);

  const head: number[] = [];
  const room: number[] = [];
  const cost: number[] = [];
  const out: number[][] = input.nodes.map(() => []);
  edges.forEach((e, i) => {
    out[e.u].push(2 * i);
    out[e.v].push(2 * i + 1);
    head.push(e.v, e.u);
    room.push(e.cap, 0);
    cost.push(e.cost, -e.cost);
  });
  const tail = (e: number) => head[e ^ 1];
  const flowOn = (i: number) => room[2 * i + 1];
  const steps = (path: number[]) => path.map(name).join(ARROW);

  const h: number[] = Array(n).fill(0);
  /** d' of the search on screen, or null outside a search. */
  let shown: number[] | null = null;
  const rows: MinCostRow[] = [];
  const frames: MinCostRun['frames'] = [];
  const relaxed: number[][] = [];
  const searches: CostSearch[] = [];
  let flow = 0;
  let total = 0;

  interface Look {
    nodes?: Record<number, Role>;
    /** Roles of the residual entries. */
    entries?: Record<number, Role>;
    h?: Record<number, Role>;
    dist?: Record<number, Role>;
    emphasis?: number[];
    /** The newest row of the table of rounds is the one being talked about. */
    row?: boolean;
  }
  const snap = (line: number, caption: string, vars: Frame<MinCostFlowState>['vars'], look: Look = {}) => {
    const views: CostEdgeView[] = [];
    edges.forEach((e, i) => {
      const f = flowOn(i);
      const roleOf = (entry: number) => look.entries?.[entry] ?? 'idle';
      const emphasis = (entry: number) => look.emphasis?.includes(entry) ?? false;
      views.push({
        id: `e${i}`,
        from: name(e.u),
        to: name(e.v),
        kind: 'edge',
        label: `${f}/${e.cap} $${e.cost}`,
        widest: `${e.cap}/${e.cap} $${e.cost}`,
        fill: e.cap ? f / e.cap : 0,
        role: roleOf(2 * i),
        emphasis: emphasis(2 * i),
      });
      views.push({
        id: `r${i}`,
        from: name(e.v),
        to: name(e.u),
        kind: 'residual',
        label: `${f} $${-e.cost || 0}`,
        widest: `${e.cap} $${-e.cost || 0}`,
        fill: 0,
        hidden: f === 0,
        role: roleOf(2 * i + 1),
        emphasis: emphasis(2 * i + 1),
      });
    });
    frames.push({
      line,
      caption,
      vars,
      state: {
        net: {
          width: layout.width,
          height: layout.height,
          nodes: input.nodes.map((id, v) => ({
            id,
            ...layout.pos.get(id)!,
            role: look.nodes?.[v] ?? 'idle',
            badge: `h=${h[v]}`,
            tag: v === source ? 'source' : v === sink ? 'sink' : undefined,
          })),
          edges: views,
          widestBadge: '', // as places
        },
        names: [...input.nodes],
        h: h.map((x, v) => ({ text: String(x), role: look.h?.[v] })),
        dist: input.nodes.map((_, v) => ({ text: shown ? show(shown[v]) : '', role: look.dist?.[v] })),
        rounds: rows.map((r, k) => ({ ...r, current: look.row === true && k === rows.length - 1 })),
        places: 0, // set by finish, when the rounds are known
        pathWidth: 0,
      },
    });
  };
  const all = (role: Role): Record<number, Role> => Object.fromEntries(input.nodes.map((_, v) => [v, role]));
  const finish = (result: MinCostRun['result']): MinCostRun => {
    const places = Math.max(1, rows.length);
    const badges = frames.flatMap((f) => f.state.net.nodes.map((v) => v.badge));
    const widestBadge = badges.reduce((a, b) => (b.length > a.length ? b : a));
    for (const f of frames) {
      f.state.places = places;
      f.state.pathWidth = Math.max(1, ...rows.map((r) => r.path.length));
      f.state.net.widestBadge = widestBadge;
    }
    return { frames, relaxed, searches, result };
  };
  const totals = (...extra: NonNullable<Frame<MinCostFlowState>['vars']>): Frame<MinCostFlowState>['vars'] => [['flow', flow], ['cost', total], ...extra];

  /* ---------- the first potentials ---------- */

  const arc = (i: number) => `${name(edges[i].u)}${ARROW}${name(edges[i].v)}`;
  const negative = edges.map((_, i) => i).filter((i) => edges[i].cap > 0 && edges[i].cost < 0);
  snap(
    0,
    `Every label reads flow/capacity $cost per unit, and nothing flows yet. ${
      negative.length
        ? `${list(negative.map(arc))} ${negative.length === 1 ? 'has' : 'have'} a negative cost, and Dijkstra needs costs of 0 or more. So Bellman-Ford first finds a potential h for every vertex, starting every h at 0.`
        : 'No edge with capacity has a negative cost, so every potential h starts at 0 and Dijkstra can run at once.'
    }`,
    totals(),
  );
  if (negative.length) {
    const before: number[] = Array(n).fill(-1);
    let first = -1;
    for (let round = 1; round <= n; round++) {
      first = -1;
      const drops: string[] = [];
      const entries: Record<number, Role> = {};
      const lowered: Record<number, Role> = {};
      edges.forEach((e, i) => {
        if (e.cap === 0 || h[e.u] + e.cost >= h[e.v]) return;
        drops.push(`h[${name(e.v)}] drops to ${h[e.u]} + ${operand(e.cost)} = ${h[e.u] + e.cost} by ${arc(i)}`);
        h[e.v] = h[e.u] + e.cost;
        before[e.v] = i;
        entries[2 * i] = 'active';
        lowered[e.v] = 'active';
        if (first === -1) first = e.v;
      });
      relaxed.push([...h]);
      if (first === -1) {
        snap(
          2,
          `Round ${round} of Bellman-Ford lowers nothing, so the potentials are ready: h[v] is at most h[u] + c for every edge with capacity, and the reduced cost c' = c + h[u] - h[v] is 0 or more.`,
          totals(['Bellman-Ford round', round]),
          { h: all('done') },
        );
        break;
      }
      snap(2, `Round ${round} of Bellman-Ford: ${drops.join('; ')}.`, totals(['Bellman-Ford round', round]), { nodes: lowered, entries, h: lowered });
    }
    if (first !== -1) {
      let on = first;
      for (let step = 0; step < n; step++) on = edges[before[on]].u;
      const ring: number[] = [];
      for (let v = on; !ring.length || v !== on; v = edges[before[v]].u) ring.unshift(before[v]);
      const lowest = ring.findIndex((i) => edges[i].u === Math.min(...ring.map((k) => edges[k].u)));
      const cycle = [...ring.slice(lowest), ...ring.slice(0, lowest)];
      const costs = cycle.map((i) => edges[i].cost);
      const sum = costs.reduce((a, b) => a + b, 0);
      const marks: Look = {
        nodes: Object.fromEntries(cycle.map((i) => [edges[i].u, 'bad' as Role])),
        entries: Object.fromEntries(cycle.map((i) => [2 * i, 'active' as Role])),
      };
      snap(
        3,
        `Round ${n} still lowered h[${name(first)}], which takes a negative cycle: ${steps([...cycle.map((i) => edges[i].u), edges[cycle[0]].u])} costs ${sumText(costs)} = ${sum}. Every lap would make a path cheaper, so there is no cheapest path to push along.`,
        totals(['negative cycle', 'yes']),
        marks,
      );
      snap(
        3,
        `The network is refused with NegativeCycleError. A cheapest flow does exist: it fills the cycle until one of its edges is full. But no path from the source to the sink sends a unit round in a circle, so this method cannot find it.`,
        totals(['negative cycle', 'yes']),
        marks,
      );
      return finish(null);
    }
  }

  /* ---------- rounds ---------- */

  const pairCount = new Map<string, number>();
  edges.forEach((e) => {
    for (const key of [`${e.u} ${e.v}`, `${e.v} ${e.u}`]) pairCount.set(key, (pairCount.get(key) ?? 0) + 1);
  });
  /** "2->1", with its cost when another edge joins the same two vertices. */
  const entryName = (e: number) => {
    const text = `${name(tail(e))}${ARROW}${name(head[e])}`;
    return pairCount.get(`${tail(e)} ${head[e]}`)! > 1 ? `${text} ($${cost[e] || 0})` : text;
  };
  const rounds: CostRound[] = [];
  const pair = ([d, v]: [number, number]) => `(${d}, ${name(v)})`;

  for (let round = 1; ; round++) {
    const d: number[] = Array(n).fill(Infinity);
    const via: number[] = Array(n).fill(-1);
    const settled: number[] = [];
    const heap: Array<[number, number]> = [[0, source]];
    const events: CostHeapEvent[] = [['push', 0, source]];
    d[source] = 0;
    shown = d;
    const from = frames.length;

    const look = (extra: Look = {}): Look => ({
      ...extra,
      nodes: { ...Object.fromEntries(d.map((x, v) => [v, settled.includes(v) ? 'done' : x === Infinity ? 'idle' : 'compare'])), ...extra.nodes } as Record<number, Role>,
      entries: {
        ...Object.fromEntries(via.flatMap((e, v) => (e === -1 ? [] : [[e, settled.includes(v) ? 'done' : 'compare']]))),
        ...extra.entries,
      } as Record<number, Role>,
    });
    const searchVars = () =>
      totals(['round', round], ['heap', heap.length ? [...heap].sort((a, b) => a[0] - b[0] || a[1] - b[1]).map(pair).join(' ') : 'empty']);

    let taken = '';
    while (heap.length) {
      const skipped: Array<[number, number]> = [];
      let top: [number, number] | null = null;
      while (heap.length && !top) {
        let k = 0;
        heap.forEach((e, i) => {
          if (e[0] < heap[k][0] || (e[0] === heap[k][0] && e[1] < heap[k][1])) k = i;
        });
        const [e] = heap.splice(k, 1);
        events.push(['pop', ...e]);
        if (e[0] > d[e[1]]) skipped.push(e);
        else top = e;
      }
      if (!top) break; // only stale entries were left
      const u = top[1];
      const tied = d.flatMap((x, v) => (v !== u && !settled.includes(v) && x === d[u] ? [v] : []));
      settled.push(u);
      taken =
        u === source
          ? `Round ${round}: Dijkstra from ${name(source)} by the reduced costs c' = c + h[u] - h[v], over the entries with room.`
          : `${skipped.length ? `Skip the stale ${skipped.length === 1 ? 'entry' : 'entries'} ${list(skipped.map(pair))}. ` : ''}Take ${pair(top)} from the heap${
              tied.length ? ` (tied with ${list(tied.map(name))}; the lower vertex goes first)` : ''
            }: d'[${name(u)}] = ${d[u]} is final.`;
      if (u === sink) break;

      const lowered: string[] = [];
      const useless: number[] = [];
      const entries: Record<number, Role> = {};
      const changed: Record<number, Role> = {};
      for (const e of out[u]) {
        if (room[e] === 0) continue;
        const v = head[e];
        const reduced = cost[e] + h[u] - h[v];
        if (d[u] + reduced >= d[v]) {
          if (!settled.includes(v)) useless.push(e);
          continue;
        }
        lowered.push(
          `${entryName(e)} costs ${cost[e] || 0} + ${operand(h[u])} - ${operand(h[v])} = ${reduced}, so d'[${name(v)}] = ${d[u]} + ${reduced} = ${d[u] + reduced} (was ${show(d[v])})`,
        );
        if (via[v] !== -1) delete entries[via[v]];
        d[v] = d[u] + reduced;
        via[v] = e;
        entries[e] = 'active';
        changed[v] = 'active';
        heap.push([d[v], v]);
        events.push(['push', d[v], v]);
      }
      const notes = [
        lowered.length ? ` ${lowered.join('; ')}.` : '',
        useless.length ? ` Nothing shorter by ${list(useless.map(entryName))}.` : '',
        !lowered.length && !useless.length ? ` No entry with room leads from ${name(u)} to an open vertex.` : '',
      ];
      snap(5, `${taken}${notes.join('')}`, searchVars(), look({ nodes: { [u]: 'active' }, entries, dist: { [u]: 'compare', ...changed } }));
    }

    const open = input.nodes.map((_, v) => v).filter((v) => !settled.includes(v));
    if (!settled.includes(sink)) {
      // The last search: one frame instead of one per vertex.
      frames.splice(from);
      snap(
        6,
        `Round ${round}: the search settles ${list(settled.map(name))}, and no entry with room leads on from there. The sink ${name(sink)} is out of reach, so ${flow} is the largest flow.`,
        totals(['round', round]),
        look(),
      );
      searches.push({ dist: [...d], via, events, h: null });
      break;
    }

    const reach = d[sink];
    const rise = d.map((x) => Math.min(x, reach));
    const parts = rise.flatMap((x, v) => (x ? [`h[${name(v)}] by ${x}`] : []));
    rise.forEach((x, v) => (h[v] += x));
    searches.push({ dist: [...d], via: [...via], events, h: [...h] });
    snap(
      7,
      `${taken} That is the sink, so the search stops. ${
        reach === 0 ? "Every h rises by min(d'[v], 0) = 0, so the potentials stay." : `Every h[v] rises by min(d'[v], ${reach}): ${list(parts)}.`
      }${
        open.length && reach ? ` ${list(open.map(name))} ${open.length === 1 ? 'was' : 'were'} not settled, and ${open.length === 1 ? 'rises' : 'rise'} by the sink's ${reach}.` : ''
      }`,
      searchVars(),
      look({
        nodes: { [sink]: 'active' },
        h: Object.fromEntries(rise.flatMap((x, v) => (x ? [[v, 'active' as Role]] : []))),
        dist: Object.fromEntries(rise.flatMap((x, v) => (x ? [[v, 'compare' as Role]] : []))),
      }),
    );

    const path: number[] = [];
    for (let v = sink; v !== source; v = tail(via[v])) path.unshift(via[v]);
    const vertices = [source, ...path.map((e) => head[e])];
    const amount = Math.min(...path.map((e) => room[e]));
    const tight = path.filter((e) => room[e] === amount);
    const unitCost = h[sink] - h[source];
    const back = path.filter((e) => e % 2);
    const nodesOnPath = (role: Role) => Object.fromEntries(vertices.map((v) => [v, role]));
    const entriesOnPath = (role: Role) => Object.fromEntries(path.map((e) => [e, role]));
    shown = null;
    snap(
      8,
      `The cheapest path is ${steps(vertices)}. A unit costs h[${name(sink)}] - h[${name(source)}] = ${h[sink]} - ${operand(h[source])} = ${unitCost}${
        path.length > 1 ? `, the sum ${sumText(path.map((e) => cost[e] || 0))} of its entries` : ''
      }.${back
        .map((e) => ` ${name(tail(e))}${ARROW}${name(head[e])} runs against ${name(head[e])}${ARROW}${name(tail(e))}: it takes flow back, at cost ${cost[e] || 0}.`)
        .join('')} The least room is ${amount}, on ${list(tight.map(entryName))}.`,
      totals(['round', round], ['amount', amount], ['unit_cost', unitCost]),
      { nodes: nodesOnPath('compare'), entries: entriesOnPath('active'), emphasis: tight },
    );

    for (const e of path) {
      room[e] -= amount;
      room[e ^ 1] += amount;
    }
    const was = [flow, total];
    flow += amount;
    total += amount * unitCost;
    rounds.push({ path: vertices, amount, unitCost });
    rows.push({ path: steps(vertices), unitCost, amount, flow, cost: total, current: false });
    const now = path.map((e) => {
      const i = e >> 1;
      return e % 2 ? `${entryName(e ^ 1)} drops to ${flowOn(i)}/${edges[i].cap}` : `${entryName(e)} carries ${flowOn(i)}/${edges[i].cap}`;
    });
    snap(
      9,
      `Push ${amount}: ${list(now)}. The flow is ${was[0]} + ${amount} = ${flow}, and the cost ${was[1]} + ${amount} ${SYM.times} ${operand(unitCost)} = ${total}.`,
      totals(['round', round], ['amount', amount], ['unit_cost', unitCost]),
      { nodes: nodesOnPath('done'), entries: entriesOnPath('done'), row: true },
    );
  }

  shown = null;
  const prices = rounds.map((r) => r.unitCost);
  snap(
    6,
    rounds.length
      ? `Done: ${flow} ${flow === 1 ? 'unit' : 'units'} at cost ${total}. Under the last potentials every entry with room has c' of 0 or more, so no cycle of entries sums below 0 and nothing can make this flow cheaper.${
          rounds.length > 1 ? ` The cost per unit never fell from one round to the next: ${prices.join(', ')}.` : ''
        }`
      : `Done: the sink cannot be reached at all, so the flow is 0 and it costs 0.`,
    totals(['rounds', rounds.length]),
    { h: all('done') },
  );
  return finish({ flow, cost: total, edgeFlows: edges.map((_, i) => flowOn(i)), rounds, potentials: [...h] });
}

export const minCostFlowTrace = (input: CostNetwork) => minCostFlowRun(input).frames;
