import { describe, expect, it } from 'vitest';
import { InputError } from '../core/types';
import { hungarianSpec as spec } from '../specs/advancedGraph';
import fixtures from './__fixtures__/advancedGraph.json';
import { HUNGARIAN_LIMITS, hungarianRun, parseAssignment, type AssignmentInput, type HungarianRun, type HungarianStep } from './hungarian';

interface HungarianFixture extends AssignmentInput {
  steps: HungarianStep[];
  rowOf: number[][];
  result: HungarianRun['result'];
}

const cases = (fixtures as unknown as { hungarian: HungarianFixture[] }).hungarian;
const [WORKED, WIDE, LARGEST, TALL] = spec.examples.map((e) => e.value);
const run = (text: string) => hungarianRun(parseAssignment(text));
const captionsOf = (text: string) => run(text).frames.map((f) => f.caption);

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

/** Every shape up to 6 x 6, small entries with many ties, large ones, negative ones, both directions. */
function randomText(rand: () => number): string {
  const int = (k: number) => Math.floor(rand() * k);
  const rows = 1 + int(6);
  const columns = rand() < 0.4 ? rows : 1 + int(6);
  const kind = int(4);
  const entry = [() => int(4), () => 1 + int(9), () => int(199) - 99, () => int(13) - 6][kind];
  const matrix = Array.from({ length: rows }, () => Array.from({ length: columns }, entry).join(' ')).join('; ');
  return rand() < 0.35 ? `max: ${matrix}` : matrix;
}

describe('the input of the Hungarian algorithm', () => {
  it('reads rows, signs and the direction', () => {
    expect(parseAssignment('4 2 7; 3 -2 1')).toEqual({ matrix: [[4, 2, 7], [3, -2, 1]], largest: false });
    expect(parseAssignment(' MAX: 4, 2\n3,1\n')).toEqual({ matrix: [[4, 2], [3, 1]], largest: true });
    expect(parseAssignment('min 4 -0;')).toEqual({ matrix: [[4, 0]], largest: false });
  });

  it('refuses what the picture has no room for, with a message that says what fits', () => {
    const refusals: Array<[string, RegExp]> = [
      ['', /Enter a matrix/],
      ['max:', /Enter a matrix/],
      [' ; ;', /Enter a matrix/],
      ['1 x; 2 3', /"x" is not a whole number/],
      ['1.5', /"1.5" is not a whole number/],
      ['1 100', /from -99 to 99 here \(got 100\)/],
      ['-100', /from -99 to 99 here \(got -100\)/],
      ['1 2; 3', /Row 1 has 1 entry, but row 0 has 2/],
      ['1; 2; 3 4', /Row 2 has 2 entries, but row 0 has 1/],
      ['1 2 3 4 5 6 7', /At most 6 rows and 6 columns.*got 1 x 7/],
      ['1;2;3;4;5;6;7', /At most 6 rows and 6 columns.*got 7 x 1/],
    ];
    for (const [text, message] of refusals) {
      expect(() => parseAssignment(text), text).toThrow(InputError);
      expect(() => parseAssignment(text), text).toThrow(message);
    }
  });
});

describe('the tracer of the Hungarian algorithm', () => {
  it('follows the worked example: the deltas, the rows that move and the proof', () => {
    const { steps, rowOf, result } = run(WORKED);
    expect(result).toEqual({ total: 9, columnOf: [1, 0, 2, 3], u: [3, 3, 5, 3], v: [0, -1, -2, -2] });
    expect(steps.map((s) => [s.insert, s.delta])).toEqual([[0, 1], [1, 1], [2, 3], [2, 1], [3, 1], [3, 1], [3, 0], [3, 1]]);
    expect(rowOf).toEqual([[-1, -1, -1, 0], [-1, -1, 1, 0], [-1, 1, 2, 0], [1, 0, 2, 3]]);
    const captions = captionsOf(WORKED);
    expect(captions).toContain('Row 1 has col 2, so it joins the tree: it could give col 2 up. Its reduced costs lower the slack of col 0 from 3 to 3 - 1 - 0 = 2 and col 1 from 3 to 2 - 1 - 0 = 1.');
    expect(captions).toContain('Outside the tree, col 2 has the smallest slack, 0. So the cell of row 1 and col 2 is a zero already, and no potential changes.');
    expect(captions[captions.length - 1]).toBe(
      'Done: 2 + 3 + 3 + 1 = 9, where greedy gets 15. The proof: no cell is below its u + v, so no assignment can cost less than all potentials together, 14 + (-5) = 9.',
    );
  });

  it('gives the results of the other examples in the names and signs of the input', () => {
    expect(run(WIDE).result).toEqual({ total: 7, columnOf: [1, 3, 0], u: [3, 4, 3], v: [-2, 0, 0, -1, 0] });
    expect(run(LARGEST).result).toEqual({ total: 20, columnOf: [1, 2, 0], u: [2, 3, 7], v: [2, 6, 0] });
    expect(run(TALL).result).toEqual({ total: 4, columnOf: [1, -1, 0, -1], u: [-1, 0, 0, 0], v: [3, 2] });
    const last = run(TALL).frames.at(-1)!.state;
    expect([last.rows.map((r) => r.name), last.symbols]).toEqual([['col 0', 'col 1'], ['v', 'u']]);
  });

  it('reproduces the golden fixtures from the Python code: slacks, parents, deltas, potentials and results', () => {
    expect(cases.length).toBeGreaterThanOrEqual(150);
    expect(cases.filter((c) => c.largest).length).toBeGreaterThan(30);
    expect(cases.filter((c) => c.matrix.length > c.matrix[0].length).length).toBeGreaterThan(30);
    expect(cases.filter((c) => c.matrix.length < c.matrix[0].length).length).toBeGreaterThan(30);
    for (const c of cases) {
      const { steps, rowOf, result } = hungarianRun(c);
      expect({ largest: c.largest, matrix: c.matrix, steps, rowOf, result }, JSON.stringify(c.matrix)).toEqual(c);
    }
  });

  it('uses the same examples as the fixtures', () => {
    const known = cases.map((c) => JSON.stringify([c.matrix, c.largest]));
    for (const text of [WORKED, WIDE, LARGEST, TALL]) {
      const { matrix, largest } = parseAssignment(text);
      expect(known).toContain(JSON.stringify([matrix, largest]));
    }
  });
});

/* ---------- captions ---------- */

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
const b = (x: number) => (x < 0 ? `(${x})` : `${x}`);
const plus = (xs: number[]) => xs.map((x, k) => (k ? b(x) : x)).join(' + ');
const and = (xs: Array<string | number>) => (xs.length > 1 ? `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}` : String(xs[0]));
const upper = (s: string) => s[0].toUpperCase() + s.slice(1);

/** Wrong grammar and values that did not print. */
function wording(caption: string): string[] {
  const out: string[] = [];
  if (/undefined|NaN|\bnull\b|\[object|Infinity/.test(caption)) out.push('a value did not print');
  if (/\b1 (rows|cols|entries)\b/.test(caption)) out.push('plural after 1');
  if (/\s{2}|\s[.,:;]|\.\./.test(caption)) out.push('stray space or dot');
  if (/\+ -|- -\d/.test(caption)) out.push('a negative operand without brackets');
  if (/-0\b/.test(caption)) out.push('a negative zero');
  if (!/^[A-Z].*\.$/.test(caption) || /\. [a-z]/.test(caption)) out.push('a sentence starts small or has no full stop');
  return out;
}

/** The best total by trying every assignment of the shorter side. */
function bestTotal(cost: number[][]): number {
  const go = (i: number, used: number): number => {
    if (i === cost.length) return 0;
    let best = Infinity;
    cost[i].forEach((c, j) => {
      if (!(used & (1 << j))) best = Math.min(best, c + go(i + 1, used | (1 << j)));
    });
    return best;
  };
  return go(0, 0);
}

/**
 * The captions and the table that a run must show, worked out from the input with the definitions: the
 * slack of a column is the least c - u - v over the rows of the tree, computed anew every time.
 */
function issuesOf(text: string): string[] {
  const issues: string[] = [];
  const { matrix, largest } = parseAssignment(text);
  const { frames, result } = run(text);
  const tall = matrix.length > matrix[0].length;
  const given = tall ? matrix[0].map((_, j) => matrix.map((r) => r[j])) : matrix;
  const c = given.map((r) => r.map((x) => (largest ? 0 - x : x)));
  const [n, m] = [c.length, c[0].length];
  const [R, C, P, Q] = tall ? ['col', 'row', 'v', 'u'] : ['row', 'col', 'u', 'v'];
  const [anyRow, anyCol] = tall ? ['column', 'row'] : ['row', 'column'];
  const u: number[] = Array(n).fill(0);
  const v: number[] = Array(m).fill(0);
  const rowOf: number[] = Array(m).fill(-1);
  let at = 0;

  const expectFrame = (line: number, caption: string, upTo: number, cells = c, sign = 1) => {
    const f = frames[at];
    const bad = (what: string) => issues.push(`${text} | step ${at}: ${what}`);
    at++;
    if (!f) return bad(`missing, should read "${caption}"`);
    if (f.caption !== caption) bad(`reads "${f.caption}", should read "${caption}"`);
    if (f.line !== line) bad(`line ${f.line} instead of ${line}`);
    for (const w of wording(f.caption)) bad(`${w}: ${f.caption}`);
    const s = f.state;
    s.cells.forEach((r, i) =>
      r.forEach((cell, j) => {
        const left = c[i][j] - u[i] - v[j];
        if (cell.cost !== String(cells[i][j]) || cell.reduced !== (i <= upTo ? String(left) : '') || cell.zero !== (i <= upTo && left === 0)) bad(`cell ${i},${j}`);
        if (i <= upTo && left < 0 && !(f.line === 5 || f.line === 6)) bad(`cell ${i},${j} is below its u + v`);
      }),
    );
    if (s.rows.some((r, i) => r.potential !== (i <= upTo ? String(sign * u[i] || 0) : ''))) bad('the potentials of the rows');
    if (s.cols.some((k, j) => k.potential !== String(sign * v[j] || 0))) bad('the potentials of the columns');
    const pairs = rowOf.flatMap((i, j) => (i < 0 ? [] : [[i, j]])).sort((x, y) => x[0] - y[0]);
    const chosen = pairs.map(([i, j]) => cells[i][j]);
    if (s.total.text !== (chosen.length ? (chosen.length > 1 ? `${plus(chosen)} = ${sum(chosen)}` : String(chosen[0])) : 'none yet')) bad('the sum of the chosen cells');
    const halves = [sign * sum(u) || 0, sign * sum(v) || 0];
    if (tall) halves.reverse();
    if (s.potentials.text !== `${plus(halves)} = ${sum(halves)}`) bad('the sum of the potentials');
  };

  /* greedy, in the numbers of the input */
  const free = new Set(v.map((_, j) => j));
  const greedy = given.map((r) => {
    const options = [...free].sort((x, y) => (largest ? r[y] - r[x] : r[x] - r[y]) || x - y);
    free.delete(options[0]);
    return r[options[0]];
  });
  const rest = m - n;
  const start =
    `Every cell holds what a row ${largest ? 'earns' : 'costs'} with a column.` +
    (tall ? ` There are more rows than columns, so the two are exchanged and the picture is turned: every column gets a row, and ${rest === 1 ? '1 row stays' : `${rest} rows stay`} without one.` : '') +
    ` Greedy, where each ${anyRow} in turn takes its ${largest ? 'largest' : 'smallest'} entry in a free ${anyCol}, gets ${n > 1 ? `${plus(greedy)} = ` : ''}${sum(greedy)}.`;
  expectFrame(largest || tall ? 0 : 1, start, -1, given);
  if (largest) expectFrame(0, 'For the largest total the code changes the sign of every entry and then looks for the smallest total.', -1);

  for (let i = 0; i < n; i++) {
    const before = sum(rowOf.flatMap((r, j) => (r < 0 ? [] : [c[r][j]])));
    const rows = [i];
    const cols: number[] = [];
    const deltas: number[] = [];
    /** The least c - u - v of column k over some rows of the tree, and the first row that has it. */
    const slack = (k: number, over: number[]) => Math.min(...over.map((r) => c[r][k] - u[r] - v[k]));
    const origin: number[] = Array(m).fill(i);
    for (;;) {
      const r = rows[rows.length - 1];
      const open = v.map((_, k) => k).filter((k) => !cols.includes(k));
      if (rows.length === 1) expectFrame(5, `Insert ${R} ${i}, with ${P}[${i}] = 0. It is the whole tree so far, so the slack of each ${anyCol} is its reduced cost there, c - u - v: ${and(open.map((k) => c[i][k] - v[k]))}.`, i);
      else {
        const older = rows.slice(0, -1);
        const lower = open.filter((k) => slack(k, [r]) < slack(k, older));
        for (const k of lower) origin[k] = r;
        const last = cols[cols.length - 1];
        expectFrame(
          5,
          `${upper(R)} ${r} has ${C} ${last}, so it joins the tree: it could give ${C} ${last} up. ` +
            (lower.length
              ? `Its reduced costs lower the slack of ${and(lower.map((k) => `${C} ${k} from ${slack(k, older)} to ${c[r][k]} - ${b(u[r])} - ${b(v[k])} = ${slack(k, [r])}`))}.`
              : 'None of its reduced costs is below the slack that is there.'),
          i,
        );
      }
      const delta = Math.min(...open.map((k) => slack(k, rows)));
      const [j, ...tied] = open.filter((k) => slack(k, rows) === delta);
      const by = origin[j];
      if (c[by][j] - u[by] - v[j] !== delta) issues.push(`${text}: ${C} ${j} does not get its slack from ${R} ${by}`);
      deltas.push(delta);
      expectFrame(
        6,
        `Outside the tree, ${C} ${j} has the smallest slack, ${delta}${tied.length ? ` (tied with ${and(tied.map((k) => `${C} ${k}`))}; the lower ${anyCol} goes first)` : ''}. ` +
          (delta ? `It comes from ${R} ${by}. So delta = ${delta}.` : `So the cell of ${R} ${by} and ${C} ${j} is a zero already, and no potential changes.`),
        i,
      );
      if (delta) {
        for (const k of rows) u[k] += delta;
        for (const k of cols) v[k] -= delta;
        expectFrame(
          7,
          `Add ${delta} to ${P} of ${and(rows.map((k) => `${R} ${k}`))}${
            cols.length ? `, and subtract it from ${Q} of ${and(cols.map((k) => `${C} ${k}`))}. The zeros inside the tree stay zeros, and` : '. Now'
          } the cell of ${R} ${by} and ${C} ${j} is a zero as well.`,
          i,
        );
      }
      if (cols.some((k) => c[rowOf[k]][k] - u[rowOf[k]] - v[k] !== 0 || c[origin[k]][k] - u[origin[k]] - v[k] !== 0)) issues.push(`${text}: a zero of the tree is gone`);
      if (rowOf[j] !== -1) {
        cols.push(j);
        rows.push(rowOf[j]);
        continue;
      }
      const moves: string[] = [];
      for (let k = j; ; ) {
        const mover = origin[k];
        const from = rowOf.indexOf(mover);
        moves.push(mover === i ? `${R} ${i} takes ${C} ${k}` : `${R} ${mover} moves from ${C} ${from} to ${C} ${k}`);
        rowOf[k] = mover;
        if (mover === i) break;
        k = from;
        rowOf[k] = -1;
      }
      const total = sum(rowOf.flatMap((r2, k) => (r2 < 0 ? [] : [c[r2][k]])));
      if (total - before !== sum(deltas)) issues.push(`${text}: the deltas do not add up to the change`);
      expectFrame(
        10,
        `No ${anyRow} has ${C} ${j}, so the search ends, and the way back shows who moves: ${and(moves)}. The total is ${total}. ` +
          (deltas.length > 1 ? `The deltas of ${R} ${i} add up to what it changed: ${plus(deltas)} = ${sum(deltas)}.` : `The delta of ${R} ${i}, ${delta}, is what it changed.`),
        i,
      );
      break;
    }
  }

  const sign = largest ? -1 : 1;
  if (largest) expectFrame(11, 'Change the signs back, of the entries and of the potentials. Now u + v is at least the entry in every cell, and equal to it in the chosen ones.', n - 1, given, -1);
  const total = sign * bestTotal(c) || 0;
  const chosen = given.map((r, i) => r[rowOf.indexOf(i)]);
  const halves = [sign * sum(u) || 0, sign * sum(v) || 0];
  if (tall) halves.reverse();
  const spare = v.map((_, k) => k).filter((k) => rowOf[k] === -1);
  expectFrame(
    11,
    `Done: ${n > 1 ? `${plus(chosen)} = ` : ''}${total}${sum(greedy) === total ? ', the same as greedy' : `, where greedy gets ${sum(greedy)}`}. ` +
      `The proof: no cell is ${largest ? 'above' : 'below'} its u + v, so no assignment can ${largest ? 'bring more' : 'cost less'} than all potentials together, ${plus(halves)} = ${total}.` +
      (spare.length ? ` ${upper(and(spare.map((k) => `${C} ${k}`)))} ${spare.length === 1 ? 'stays' : 'stay'} free with ${Q} = 0, and no ${Q} is ${largest ? 'below' : 'above'} 0, so leaving out another ${anyCol} cannot help.` : ''),
    n - 1,
    given,
    sign,
  );
  if (v.some((x, k) => x > 0 || (rowOf[k] === -1 && x !== 0))) issues.push(`${text}: the signs of ${Q}`);
  if (sum(chosen) !== total || sum(halves) !== total || result.total !== total) issues.push(`${text}: the total`);
  if (at !== frames.length) issues.push(`${text}: ${frames.length - at} frames too many`);
  return issues;
}

describe('the captions of the Hungarian algorithm', () => {
  it('state only numbers that follow from the input, for the examples and 3,000 random matrices', () => {
    const rand = rng(20270101);
    const texts = [...spec.examples.map((e) => e.value), '5', 'max: 5', '-99', '1 1; 1 1', '1; 1', ...Array.from({ length: 3000 }, () => randomText(rand))];
    expect(texts.flatMap(issuesOf).slice(0, 5)).toEqual([]);
  });
});

describe('the picture of the Hungarian algorithm', () => {
  it('keeps one size and stays within the limit of frames', () => {
    const rand = rng(7);
    const full = Array.from({ length: 6 }, (_, i) => Array.from({ length: 6 }, (_, j) => (i + 1) * (j + 1)).join(' ')).join('; ');
    let most = 0;
    for (const text of [full, `max: ${full}`, ...Array.from({ length: 1500 }, () => randomText(rand))]) {
      const { frames } = run(text);
      most = Math.max(most, frames.length);
      const { state } = frames[0];
      const shape = (s: typeof state) => JSON.stringify([s.rows.map((r) => r.name), s.cols.map((c) => c.name), s.slack.length, s.from.length, s.widest]);
      for (const f of frames) {
        expect(shape(f.state)).toBe(shape(state));
        expect(f.state.total.text.length).toBeLessThanOrEqual(state.widest[0].length);
        expect(f.state.potentials.text.length).toBeLessThanOrEqual(state.widest[1].length);
      }
    }
    expect(most).toBeGreaterThan(50);
    expect(most).toBeLessThanOrEqual(HUNGARIAN_LIMITS.maxFrames);
  });

  it('draws random inputs that it can read', () => {
    for (let k = 0; k < 300; k++) expect(() => spec.parse(spec.randomInput!())).not.toThrow();
  });
});
