import { parseGraph, type Graph } from '../algorithms/graph';
import { johnson as johnsonTrace, parseJohnsonGraph, type JohnsonGraph } from '../algorithms/johnson';
import { astar as astarTrace, bellmanFord as bellmanFordTrace, floydWarshall as floydWarshallTrace, parseMap, type AStarMap } from '../algorithms/shortestPaths';
import { parseZeroOneGraph, zeroOneBfs as zeroOneBfsTrace } from '../algorithms/zeroOneBfs';
import type { VizSpec } from '../core/types';
import { GraphView, type GraphState } from '../renderers/GraphView';
import { Grid, type GridState } from '../renderers/Grid';
import { GridMap, type GridMapState } from '../renderers/GridMap';
import { JohnsonView, type JohnsonState } from '../renderers/JohnsonView';

/** Random directed graph on A.. with weights in lo..hi; a spanning chain keeps most vertices reachable. */
function randomDirected(lo: number, hi: number, nodes: number, extra: number): string {
  const names = 'ABCDEFGH'.slice(0, nodes).split('');
  const w = () => lo + Math.floor(Math.random() * (hi - lo + 1));
  const edges = new Set<string>();
  for (let i = 1; i < names.length; i++) edges.add(`${names[Math.floor(Math.random() * i)]}->${names[i]} ${w()}`);
  for (let k = 0; k < extra; k++) {
    const a = names[Math.floor(Math.random() * names.length)];
    const b = names[Math.floor(Math.random() * names.length)];
    if (a !== b) edges.add(`${a}->${b} ${w()}`);
  }
  return `${[...edges].join(', ')}; start A`;
}

export const bellmanFord: VizSpec<Graph, GraphState> = {
  id: 'bellman-ford',
  title: 'Bellman-Ford Algorithm',
  inputKind: 'negative-graph',
  inputLabel: 'Weighted graph edges (negative weights allowed)',
  inputHelp:
    'Edges like "A->B 4" or "A->C -2", separated by commas; finish with "; start A". Up to 8 nodes. A negative undirected edge "A-B -2" is itself a negative cycle (walk back and forth), so use arrows for negative weights.',
  examples: [
    { label: 'Negative edge', value: 'A->B 4, A->C 5, B->C -3, C->D 4, B->D 5; start A' },
    { label: 'Needs later rounds', value: 'D->E -5, C->D 1, B->C 1, A->B 1, A->D 10, A->E 9; start A' },
    { label: 'Negative cycle', value: 'A->B 1, B->C -3, C->B 1, C->D 2; start A' },
    { label: 'Unreachable', value: 'A->B 2, B->C -1, D->E 3; start A' },
  ],
  randomInput: () => randomDirected(-2, 9, 5 + Math.floor(Math.random() * 3), 3),
  parse: (text) => parseGraph(text, { maxNodes: 8, maxEdges: 16 }),
  trace: bellmanFordTrace,
  render: (state) => <GraphView state={state} />,
  pseudocode: [
    'dist[*] = inf; dist[s] = 0',
    'repeat V - 1 times:                  // rounds',
    '  for each edge (u, v, w):',
    '    if dist[u] + w < dist[v]:',
    '      dist[v] = dist[u] + w; parent[v] = u',
    'for each edge (u, v, w):             // extra round',
    '  if dist[u] + w < dist[v]: return "negative cycle"',
  ],
  legend: [
    { role: 'active', label: 'edge ends being relaxed' },
    { role: 'compare', label: 'reached; improved this round' },
    { role: 'done', label: 'final distance; shortest-path tree' },
    { role: 'bad', label: 'on a negative cycle' },
  ],
  complexity: { time: 'O(V * E)', space: 'O(V)' },
};

export const floydWarshall: VizSpec<Graph, GridState> = {
  id: 'floyd-warshall',
  title: 'Floyd-Warshall Algorithm',
  inputKind: 'apsp-graph',
  inputLabel: 'Weighted graph edges',
  inputHelp:
    'Edges like "A->B 3" or "A-B 3", separated by commas (the cheapest of parallel edges is kept). Up to 6 nodes; the table has one row and column per node.',
  examples: [
    { label: 'Textbook', value: 'A->B 3, A->D 7, B->A 8, B->C 2, C->A 5, C->D 1, D->A 2; start A' },
    { label: 'Negative edge', value: 'A->B 4, A->C 5, B->C -3, C->D 4, D->A 1; start A' },
    { label: 'Negative cycle', value: 'A->B 1, B->C -3, C->B 1, C->D 2; start A' },
    { label: 'Undirected', value: 'A-B 2, B-C 3, A-C 7, C-D 1; start A' },
  ],
  randomInput: () => randomDirected(1, 9, 4 + Math.floor(Math.random() * 2), 4),
  parse: (text) => parseGraph(text, { maxNodes: 6, maxEdges: 20 }),
  trace: floydWarshallTrace,
  render: (state) => <Grid state={state} />,
  pseudocode: [
    'dist[i][i] = 0; dist[u][v] = min(weight of u->v); others = inf',
    'for k in vertices:                    // allow k as a stop',
    '  for i in vertices: for j in vertices:',
    '    if dist[i][k] + dist[k][j] < dist[i][j]:',
    '      dist[i][j] = dist[i][k] + dist[k][j]',
    'if any dist[i][i] < 0: return "negative cycle"',
  ],
  legend: [
    { role: 'compare', label: 'row k and column k entries used' },
    { role: 'active', label: 'cell i,j being tested' },
    { role: 'done', label: 'improved this round' },
  ],
  complexity: { time: 'O(V^3)', space: 'O(V^2)' },
};

/**
 * Random directed graph on A.. with negative edges and no negative cycle: the edge u->v weighs
 * p[v] - p[u] plus 0 to 6 for a hidden p, so every cycle sums to 0 or more. One in five gets
 * plain weights instead, where a negative cycle may turn up.
 */
function randomWithPotentials(): string {
  const names = 'ABCDE'.slice(0, 4 + Math.floor(Math.random() * 2)).split('');
  const plain = Math.random() < 0.2;
  const p = names.map(() => Math.floor(Math.random() * 7));
  const pairs = new Set<string>();
  const add = (u: number, v: number) => u !== v && pairs.add(`${u} ${v}`);
  for (let i = 1; i < names.length; i++) {
    const other = Math.floor(Math.random() * i);
    if (Math.random() < 0.6) add(other, i);
    else add(i, other);
  }
  for (let k = 0; k < 5; k++) add(Math.floor(Math.random() * names.length), Math.floor(Math.random() * names.length));
  return [...pairs]
    .map((pair) => {
      const [u, v] = pair.split(' ').map(Number);
      const extra = Math.floor(Math.random() * 7);
      return `${names[u]}->${names[v]} ${plain ? extra - 2 : p[v] - p[u] + extra}`;
    })
    .join(', ');
}

export const johnson: VizSpec<JohnsonGraph, JohnsonState> = {
  id: 'johnson',
  title: "Johnson's Algorithm",
  inputKind: 'johnson-graph',
  inputLabel: 'Directed graph edges (negative weights allowed)',
  inputHelp:
    'Edges like "A->B 5" or "C->B -4", separated by commas. Up to 5 vertices and 10 directed edges, weights from -99 to 99. "A-B 3" stands for both directions, and of parallel edges the cheapest is kept. There is no start: every vertex is a source.',
  examples: [
    { label: 'Worked example', value: 'A->B 5, A->D 3, B->D 6, B->E 1, C->B -4, D->C 4, D->E 2, E->A -2' },
    { label: 'Negative cycle', value: 'A->B 2, B->C -4, C->D 1, D->B 2' },
    { label: 'Unreachable vertices', value: 'A->B 4, B->C -3, A->C 2, D->C 1' },
  ],
  randomInput: randomWithPotentials,
  parse: parseJohnsonGraph,
  trace: johnsonTrace,
  render: (state) => <JohnsonView state={state} />,
  pseudocode: [
    'h[*] = 0                             // as from an added source',
    'repeat V times:                      // rounds of Bellman-Ford',
    '  for each edge (u, v, w): if h[u] + w < h[v]: h[v] = h[u] + w',
    '  if no h dropped: break',
    'if round V lowered an h: return None // negative cycle',
    'for each edge (u, v, w): w = w + h[u] - h[v]   // now w >= 0',
    "for each vertex s: d'[*] = inf; d'[s] = 0; heap = [(0, s)]",
    "  while heap: (d, u) = heap.popMin(); skip it if d > d'[u]",
    '    dist[s][u] = d - h[s] + h[u]     // the real distance',
    "    for each edge (u, v, w): if d + w < d'[v]:",
    "      d'[v] = d + w; heap.push((d'[v], v))",
  ],
  legend: [
    { role: 'active', label: 'edge, vertex or number being worked on' },
    { role: 'compare', label: 'numbers in the sum; reached, not settled yet' },
    { role: 'done', label: 'final: potential, new weight, settled vertex, tree edge' },
    { role: 'muted', label: 'edges that change nothing' },
    { role: 'bad', label: 'on a negative cycle' },
  ],
  complexity: { time: 'O(V (V + E) log V), after O(V E) for the potentials', space: 'O(V^2 + E)' },
};

export const aStar: VizSpec<AStarMap, GridMapState> = {
  id: 'a-star',
  title: 'A* Search',
  inputKind: 'ascii-map',
  inputLabel: 'Map (rows separated by "/")',
  inputHelp:
    '. floor, # wall, 2-9 rough terrain (cost to enter), S start, G goal. Rows separated by "/" (or ";"), all the same length, up to 10 rows by 14 columns. Cells are written (row,col), counting from 0.',
  examples: [
    { label: 'Around a wall', value: 'S..#..../.#.#.##./.#...#../.####.#./......#G' },
    { label: 'Open field', value: 'S......./......../......../.......G' },
    { label: 'Rough terrain', value: 'S.2222../..2222../..2222../.......G' },
    { label: 'No path', value: 'S.#../..#../..#.G' },
  ],
  randomInput: () => {
    const rows = 6;
    const cols = 10;
    const cells: string[][] = Array.from({ length: rows }, () => Array.from({ length: cols }, () => (Math.random() < 0.25 ? '#' : '.')));
    cells[0][0] = 'S';
    cells[rows - 1][cols - 1] = 'G';
    return cells.map((r) => r.join('')).join('/');
  },
  parse: (text) => parseMap(text),
  trace: astarTrace,
  render: (state) => <GridMap state={state} />,
  pseudocode: [
    'open = {(f = h(s), g = 0, s)}; g[s] = 0',
    'while open is not empty:',
    '  (f, g, u) = open.popMin()            // smallest f = g + h',
    '  if u == goal: return g and the parent path',
    '  if g > g[u]: continue                // stale entry',
    '  for each walkable neighbor v of u (step cost w):',
    '    if g + w < g[v]:',
    '      g[v] = g + w; parent[v] = u; open.push((g[v] + h(v), g[v], v))',
  ],
  legend: [
    { role: 'active', label: 'cell being expanded' },
    { role: 'compare', label: 'open set (number = f)' },
    { role: 'muted', label: 'closed (already expanded)' },
    { role: 'done', label: 'final path' },
    { role: 'good', label: 'neighbor improved' },
    { role: 'bad', label: 'neighbor not improved' },
  ],
  complexity: { time: 'O(b^d) worst case; far fewer expansions with a good heuristic', space: 'O(b^d)' },
};

export const zeroOneBfs: VizSpec<Graph, GraphState> = {
  id: 'zero-one-bfs',
  title: '0-1 BFS',
  inputKind: 'zero-one-graph',
  inputLabel: 'Graph edges with weights 0 or 1',
  inputHelp:
    'Edges like "A->B 0" or "A-B 1", separated by commas (an edge without a weight weighs 1); finish with "; start A". Weights must be 0 or 1. Up to 10 nodes and 20 edges. An undirected edge "A-B" is relaxed as A->B and then B->A, at its place in the list.',
  examples: [
    { label: 'Worked example', value: 'A->B 1, A->C 0, C->B 0, B->D 1, C->E 1, E->D 0, E->F 1, D->F 1, G->A 1; start A' },
    { label: 'Every vertex pushed twice', value: 'A->B 1, A->C 1, A->D 1, A->B 0, B->C 0, C->D 0; start A' },
    { label: 'Zero-weight cycle', value: 'A->B 0, B->C 0, C->A 0, C->D 1; start A' },
    { label: 'Undirected roads', value: 'A-B 0, B-C 1, A-D 1, D-C 0, C-E 0, B-E 1, E-F 1; start A' },
    { label: 'All weights 1 (BFS)', value: 'A-B, A-C, B-D, C-D, D-E; start A' },
  ],
  randomInput: () => randomDirected(0, 1, 5 + Math.floor(Math.random() * 3), 4),
  parse: (text) => parseZeroOneGraph(text),
  trace: zeroOneBfsTrace,
  render: (state) => <GraphView state={state} />,
  pseudocode: [
    'dist[*] = -1; parent[*] = -1; dist[s] = 0; deque = [(0, s)]',
    'while deque is not empty:',
    '  (d, u) = deque.popFront()',
    '  if d > dist[u]: continue           // stale entry',
    '  for each edge (u, v, w), in input order:',
    '    if dist[v] == -1 or d + w < dist[v]:',
    '      dist[v] = d + w; parent[v] = u',
    '      if w == 0: deque.pushFront((d, v))',
    '      else: deque.pushBack((d + 1, v))',
  ],
  legend: [
    { role: 'active', label: 'vertex being processed; edge being relaxed; new deque entry' },
    { role: 'compare', label: 'reached, waiting in the deque; tentative parent edge' },
    { role: 'done', label: 'final distance; shortest-path tree' },
    { role: 'muted', label: 'stale entry, skipped' },
    { role: 'idle', label: 'not reached yet' },
  ],
  complexity: { time: 'O(V + E)', space: 'O(V + E)' },
};
