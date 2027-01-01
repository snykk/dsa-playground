/**
 * Hungarian algorithm tracer, drawn with HungarianView.
 *
 * It mirrors Algorithms/Graph_Algorithms/Advanced_Graph/Hungarian_Algorithm/Python/hungarian.py step
 * for step: the negated matrix for the largest total, rows and columns exchanged when there are more
 * rows than columns, one row inserted at a time, the slacks and the parents of the columns after every
 * row that joins the tree, the lowest column with the smallest slack, the delta on the potentials, and
 * the rows that move over at the end. The golden fixtures in __fixtures__/advancedGraph.json (section
 * "hungarian") pin all of it to the Python code.
 *
 * Shown more briefly than the code does it: a delta of 0 gets no frame of its own. When the matrix is
 * turned, the picture and the captions keep the names of the input: its rows are called "col 0",
 * "col 1", ... and have the potentials v.
 */
import { InputError, type Frame, type Role } from '../core/types';
import type { HungarianCell, HungarianState } from '../renderers/HungarianView';
import { names as list } from './flowNetwork';

export interface AssignmentInput {
  matrix: number[][];
  /** The largest total instead of the smallest. */
  largest: boolean;
}

export const HUNGARIAN_LIMITS = { maxSide: 6, max: 99, maxFrames: 120 };

export const HUNGARIAN_CODE = [
  'largest total: c = -profit; more rows than columns: exchange the two',
  'u[*] = v[*] = 0; no column has a row',
  'for each row i:',
  '  slack[*] = infinity; the tree is row i alone; r = i',
  '  repeat:',
  '    for each column j outside: lower slack[j] to c[r][j] - u[r] - v[j]',
  '    j = the column outside with the smallest slack; delta = slack[j]',
  '    u += delta on the rows of the tree, v -= delta on its columns',
  '    if no row has column j: stop',
  '    column j joins the tree; r = the row that has it, which joins too',
  '  each column on the way back to row i takes the row of the one before',
  'return the chosen cells, u and v     // largest total: -u and -v',
];

/** One turn of the inner loop, in the numbers of the (negated, turned) matrix that the code solves. */
export interface HungarianStep {
  /** The row being inserted, and the row that joined the tree and was read. */
  insert: number;
  row: number;
  /** After the row was read; a column in the tree keeps its last slack. */
  slack: number[];
  parent: number[];
  column: number;
  delta: number;
  /** After the delta was applied. */
  u: number[];
  v: number[];
}

export interface HungarianRun {
  frames: Array<Frame<HungarianState>>;
  steps: HungarianStep[];
  /** rowOf after every inserted row. */
  rowOf: number[][];
  result: { total: number; columnOf: number[]; u: number[]; v: number[] };
}

/** Parse "4 2 7; 3 2 1" (rows separated by ; or a new line), with "max:" in front for the largest total. */
export function parseAssignment(text: string): AssignmentInput {
  const head = text.match(/^\s*(min|max)\s*:?/i);
  const body = head ? text.slice(head[0].length) : text;
  const rows = body.split(/[;\n]+/).map((r) => r.trim()).filter(Boolean);
  if (!rows.length) throw new InputError('Enter a matrix, e.g. "4 2 7; 3 2 1; 6 6 3": the numbers of a row, then a semicolon.');
  const matrix = rows.map((r) =>
    r.split(/[\s,]+/).filter(Boolean).map((t) => {
      if (!/^-?\d+$/.test(t)) throw new InputError(`"${t}" is not a whole number. Write rows like "4 2 7; 3 2 1", with "max:" in front for the largest total.`);
      if (Math.abs(Number(t)) > HUNGARIAN_LIMITS.max) throw new InputError(`Entries go from -${HUNGARIAN_LIMITS.max} to ${HUNGARIAN_LIMITS.max} here (got ${t}).`);
      return Number(t) || 0;
    }),
  );
  matrix.forEach((r, i) => {
    if (r.length !== matrix[0].length) {
      throw new InputError(`Row ${i} has ${r.length} ${r.length === 1 ? 'entry' : 'entries'}, but row 0 has ${matrix[0].length}. Every row needs the same number.`);
    }
  });
  if (matrix.length > HUNGARIAN_LIMITS.maxSide || matrix[0].length > HUNGARIAN_LIMITS.maxSide) {
    throw new InputError(`At most ${HUNGARIAN_LIMITS.maxSide} rows and ${HUNGARIAN_LIMITS.maxSide} columns, please (got ${matrix.length} x ${matrix[0].length}).`);
  }
  return { matrix, largest: head?.[1].toLowerCase() === 'max' };
}

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
/** A number as an operand after + or -: negative ones in brackets. */
const operand = (x: number) => (x < 0 ? `(${x})` : String(x));
const sumText = (xs: number[]) => xs.map((x, k) => (k ? operand(x) : String(x))).join(' + ');
/** "2 + 3 = 5", or only "5" when there is nothing to add. */
const equation = (xs: number[]) => (xs.length > 1 ? `${sumText(xs)} = ${sum(xs)}` : String(xs[0]));
const capital = (s: string) => s[0].toUpperCase() + s.slice(1);
const neg = (x: number) => -x || 0;

/** What each row in turn pays for its cheapest free column. */
function greedyPrices(cost: number[][]): number[] {
  const taken: number[] = [];
  return cost.map((row) => {
    let best = -1;
    row.forEach((c, j) => {
      if (!taken.includes(j) && (best === -1 || c < row[best])) best = j;
    });
    taken.push(best);
    return row[best];
  });
}

export function hungarianRun({ matrix, largest }: AssignmentInput): HungarianRun {
  const turned = matrix.length > matrix[0].length;
  const given = turned ? matrix[0].map((_, j) => matrix.map((row) => row[j])) : matrix;
  const cost = largest ? given.map((row) => row.map(neg)) : given;
  const n = cost.length;
  const m = cost[0].length;
  const [R, C, P, Q] = turned ? ['col', 'row', 'v', 'u'] : ['row', 'col', 'u', 'v'];
  /** In sentences about any row or column the words are written out; the names keep the short form. */
  const [anyRow, anyCol] = turned ? ['column', 'row'] : ['row', 'column'];
  const row = (i: number) => `${R} ${i}`;
  const col = (j: number) => `${C} ${j}`;

  const u: number[] = Array(n).fill(0);
  const v: number[] = Array(m).fill(0);
  const rowOf: number[] = Array(m).fill(-1);
  const frames: HungarianRun['frames'] = [];
  const steps: HungarianStep[] = [];
  const rowOfAfter: number[][] = [];

  /** Rows up to this one have potentials; the others wait. */
  let inserted = -1;
  let slack: number[] | null = null;
  let parent: number[] = [];
  let inTree: boolean[] = Array(m).fill(false);
  /** The signs are changed back: the picture shows profits and their potentials. */
  let shown: { cells: number[][]; sign: 1 | -1 } = { cells: cost, sign: 1 };

  interface Look {
    rows?: Record<number, Role>;
    cols?: Record<number, Role>;
    u?: Record<number, Role>;
    v?: Record<number, Role>;
    /** By "row,col". */
    cells?: Record<string, Role>;
    slack?: Record<number, Role>;
  }
  const all = (k: number, role: Role): Record<number, Role> => Object.fromEntries(Array.from({ length: k }, (_, i) => [i, role]));
  const pairs = () => rowOf.flatMap((i, j) => (i === -1 ? [] : [[i, j]])).sort((a, b) => a[0] - b[0]);
  const snap = (line: number, caption: string, vars: Frame<HungarianState>['vars'], look: Look = {}) => {
    const { cells, sign } = shown;
    const chosen = pairs().map(([i, j]) => cells[i][j]);
    const potentials = [sign * sum(u), sign * sum(v)].map((x) => x || 0);
    frames.push({
      line,
      caption,
      vars,
      state: {
        rows: u.map((x, i) => ({ name: row(i), potential: i <= inserted ? String(sign * x || 0) : '', role: look.rows?.[i], potentialRole: look.u?.[i] })),
        cols: v.map((x, j) => ({ name: col(j), potential: String(sign * x || 0), role: look.cols?.[j], potentialRole: look.v?.[j] })),
        symbols: [P, Q],
        cells: cells.map((r, i) =>
          r.map((c, j): HungarianCell => {
            const reduced = cost[i][j] - u[i] - v[j];
            const role = look.cells?.[`${i},${j}`] ?? (rowOf[j] === i ? 'done' : undefined);
            return i <= inserted ? { cost: String(c), reduced: String(reduced), zero: reduced === 0, role } : { cost: String(c), reduced: '', zero: false, role: 'muted' };
          }),
        ),
        slack: v.map((_, j) => (slack ? { text: inTree[j] ? 'tree' : String(slack[j]), role: look.slack?.[j] } : { text: '' })),
        from: v.map((_, j) => ({ text: slack ? row(parent[j] === -1 ? inserted : rowOf[parent[j]]) : '' })),
        total: { label: 'chosen cells', text: chosen.length ? equation(chosen) : 'none yet' },
        potentials: { label: 'all u and v', text: `${turned ? sumText([potentials[1], potentials[0]]) : sumText(potentials)} = ${sum(potentials)}` },
        widest: ['', ''], // as soon as all frames are there
      },
    });
  };

  /* ---------- the start ---------- */

  const greedy = greedyPrices(cost).map((x) => (largest ? neg(x) : x));
  const greedyTotal = sum(greedy);
  const starts = [
    `Every cell holds what a row ${largest ? 'earns' : 'costs'} with a column.`,
    turned ? ` There are more rows than columns, so the two are exchanged and the picture is turned: every column gets a row, and ${matrix.length - n} ${matrix.length - n === 1 ? 'row stays' : 'rows stay'} without one.` : '',
    ` Greedy, where each ${anyRow} in turn takes its ${largest ? 'largest' : 'smallest'} entry in a free ${anyCol}, gets ${equation(greedy)}.`,
  ];
  if (largest) {
    shown = { cells: given, sign: 1 };
    snap(0, starts.join(''), [['largest', 'yes']]);
    shown = { cells: cost, sign: 1 };
    snap(0, 'For the largest total the code changes the sign of every entry and then looks for the smallest total.', [['largest', 'yes']]);
  } else {
    snap(turned ? 0 : 1, starts.join(''), [['largest', 'no']]);
  }

  /* ---------- one row after the other ---------- */

  for (let i = 0; i < n; i++) {
    inserted = i;
    slack = Array(m).fill(Infinity);
    parent = Array(m).fill(-1);
    inTree = Array(m).fill(false);
    const deltas: number[] = [];
    let r = i;
    let j = -1;
    /** The columns of the tree, in the order in which they joined. */
    const joined: number[] = [];
    /** The tree so far: its rows, its columns and the zero cells by which the columns were reached. */
    const look = (extra: Look = {}): Look => ({
      ...extra,
      rows: { [i]: 'compare', ...Object.fromEntries(joined.map((k) => [rowOf[k], 'compare' as Role])), ...extra.rows },
      cols: { ...Object.fromEntries(joined.map((k) => [k, 'compare' as Role])), ...extra.cols },
      cells: { ...Object.fromEntries(joined.map((k) => [`${parent[k] === -1 ? i : rowOf[parent[k]]},${k}`, 'compare' as Role])), ...extra.cells },
    });
    const vars = (): Frame<HungarianState>['vars'] => [['insert', row(i)], ['tree', [row(i), ...joined.map((k) => row(rowOf[k]))].join(', ')]];

    for (;;) {
      const lowered: string[] = [];
      const changed: Record<number, Role> = {};
      for (let k = 0; k < m; k++) {
        if (inTree[k]) continue;
        const reduced = cost[r][k] - u[r] - v[k];
        if (reduced >= slack[k]) continue;
        lowered.push(`${col(k)} from ${slack[k]} to ${cost[r][k]} - ${operand(u[r])} - ${operand(v[k])} = ${reduced}`);
        slack[k] = reduced;
        parent[k] = j;
        changed[k] = 'active';
      }
      const step: HungarianStep = { insert: i, row: r, slack: [...slack], parent: [...parent], column: -1, delta: 0, u: [], v: [] };
      snap(
        5,
        r === i
          ? `Insert ${row(i)}, with ${P}[${i}] = 0. It is the whole tree so far, so the slack of each ${anyCol} is its reduced cost there, c - u - v: ${list(slack.map(String))}.`
          : `${capital(row(r))} has ${col(j)}, so it joins the tree: it could give ${col(j)} up. ${lowered.length ? `Its reduced costs lower the slack of ${list(lowered)}.` : 'None of its reduced costs is below the slack that is there.'}`,
        vars(),
        look({ rows: { [r]: 'active' }, slack: changed }),
      );

      const open = slack.flatMap((_, k) => (inTree[k] ? [] : [k]));
      j = open.reduce((a, b) => (slack![b] < slack![a] ? b : a));
      const delta = slack[j];
      const tied = open.filter((k) => k !== j && slack![k] === delta);
      const by = parent[j] === -1 ? i : rowOf[parent[j]];
      deltas.push(delta);
      const reached = look({ cols: { [j]: 'active' }, slack: { [j]: 'active' } });
      snap(
        6,
        `Outside the tree, ${col(j)} has the smallest slack, ${delta}${tied.length ? ` (tied with ${list(tied.map(col))}; the lower ${anyCol} goes first)` : ''}. ${
          delta === 0 ? `So the cell of ${row(by)} and ${col(j)} is a zero already, and no potential changes.` : `It comes from ${row(by)}. So delta = ${delta}.`
        }`,
        [...vars()!, ['delta', delta]],
        reached,
      );
      if (delta !== 0) {
        const rows = [i, ...joined.map((k) => rowOf[k])];
        u[i] += delta;
        for (let k = 0; k < m; k++) {
          if (inTree[k]) {
            u[rowOf[k]] += delta;
            v[k] -= delta;
          } else slack[k] -= delta;
        }
        snap(
          7,
          `Add ${delta} to ${P} of ${list(rows.map(row))}${joined.length ? `, and subtract it from ${Q} of ${list(joined.map(col))}. The zeros inside the tree stay zeros, and` : '. Now'} the cell of ${row(by)} and ${col(j)} is a zero as well.`,
          [...vars()!, ['delta', delta]],
          look({
            cols: { [j]: 'active' },
            slack: { [j]: 'active' },
            cells: { [`${by},${j}`]: 'active' },
            u: Object.fromEntries(rows.map((k) => [k, 'active' as Role])),
            v: Object.fromEntries(joined.map((k) => [k, 'active' as Role])),
          }),
        );
      }
      steps.push({ ...step, column: j, delta, u: [...u], v: [...v] });
      if (rowOf[j] === -1) break;
      inTree[j] = true;
      joined.push(j);
      r = rowOf[j];
    }

    const free = j;
    const moves: string[] = [];
    const way: number[] = [];
    for (let k = free; k !== -1; k = parent[k]) {
      const before = parent[k];
      way.push(k);
      moves.push(before === -1 ? `${row(i)} takes ${col(k)}` : `${row(rowOf[before])} moves from ${col(before)} to ${col(k)}`);
      rowOf[k] = before === -1 ? i : rowOf[before];
    }
    slack = null;
    rowOfAfter.push([...rowOf]);
    const total = sum(pairs().map(([a, b]) => cost[a][b]));
    snap(
      10,
      `No ${anyRow} has ${col(free)}, so the search ends, and the way back shows who moves: ${list(moves)}. The total is ${total}. ${
        deltas.length > 1 ? `The deltas of ${row(i)} add up to what it changed: ${sumText(deltas)} = ${sum(deltas)}.` : `The delta of ${row(i)}, ${deltas[0]}, is what it changed.`
      }`,
      [['insert', row(i)], ['total', total]],
      { cells: Object.fromEntries(way.map((k) => [`${rowOf[k]},${k}`, 'active' as Role])), rows: Object.fromEntries(way.map((k) => [rowOf[k], 'active' as Role])) },
    );
  }

  /* ---------- the proof ---------- */

  const sign = largest ? -1 : 1;
  const U = u.map((x) => sign * x || 0);
  const V = v.map((x) => sign * x || 0);
  if (largest) {
    shown = { cells: given, sign: -1 };
    snap(11, 'Change the signs back, of the entries and of the potentials. Now u + v is at least the entry in every cell, and equal to it in the chosen ones.', [['largest', 'yes']], {
      u: all(n, 'active'),
      v: all(m, 'active'),
    });
  }
  const chosen = pairs().map(([i, j]) => given[i][j]);
  const total = sum(chosen);
  const free = rowOf.flatMap((i, j) => (i === -1 ? [j] : []));
  const halves = turned ? [sum(V), sum(U)] : [sum(U), sum(V)];
  snap(
    11,
    `Done: ${equation(chosen)}${greedyTotal === total ? ', the same as greedy' : `, where greedy gets ${greedyTotal}`}. The proof: no cell is ${largest ? 'above' : 'below'} its u + v, so no assignment can ${
      largest ? 'bring more' : 'cost less'
    } than all potentials together, ${sumText(halves)} = ${total}.${
      free.length
        ? ` ${capital(list(free.map(col)))} ${free.length === 1 ? 'stays' : 'stay'} free with ${Q} = 0, and no ${Q} is ${largest ? 'below' : 'above'} 0, so leaving out another ${anyCol} cannot help.`
        : ''
    }`,
    [['total', total]],
    { u: all(n, 'done'), v: all(m, 'done') },
  );

  const longest = (pick: (s: HungarianState) => string) => frames.map((f) => pick(f.state)).reduce((a, b) => (b.length > a.length ? b : a));
  const widest: [string, string] = [longest((s) => s.total.text), longest((s) => s.potentials.text)];
  for (const f of frames) f.state.widest = widest;

  const columnOf: number[] = Array(n).fill(-1);
  rowOf.forEach((i, j) => i !== -1 && (columnOf[i] = j));
  const result = turned ? { total, columnOf: [...rowOf], u: V, v: U } : { total, columnOf, u: U, v: V };
  return { frames, steps, rowOf: rowOfAfter, result };
}

export const hungarianTrace = (input: AssignmentInput) => hungarianRun(input).frames;
