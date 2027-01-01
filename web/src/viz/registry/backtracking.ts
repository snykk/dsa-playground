/** Visualization registry: Backtracking (graph coloring, N-Queens, rat in a maze, subsets and permutations, Sudoku). */
import type { AnyVizSpec } from '../core/types';
import type { VizInfo } from '../catalog';

const B = 'Algorithms/Advanced_Algorithms/Backtracking';

export const entries: VizInfo[] = [
  {
    id: 'rat-in-a-maze',
    title: 'Rat in a Maze',
    group: 'Backtracking',
    blurb: 'Right, down, left, up from every cell: the path grows, backs off dead ends, and a visited cell is never entered twice.',
    topics: [`${B}/Rat_in_a_Maze`, B],
  },
  {
    id: 'subsets-and-combinations',
    title: 'Subsets and Combinations',
    group: 'Backtracking',
    blurb: 'The tree of choices grows depth first, each node adding only elements to the right of its last one; equal elements are skipped and hopeless branches cut.',
    topics: [`${B}/Subsets_and_Permutations`, B],
  },
  {
    id: 'permutations',
    title: 'Permutations',
    group: 'Backtracking',
    blurb: 'Every node tries each element that is still unused; with duplicates, equal elements enter the path from left to right only.',
    topics: [`${B}/Subsets_and_Permutations`],
  },
  {
    id: 'next-permutation',
    title: 'Next Permutation',
    group: 'Backtracking',
    blurb: 'Find the pivot before the tail that never goes up, swap it with the next larger element, and reverse the tail.',
    topics: [`${B}/Subsets_and_Permutations`],
  },
  {
    id: 'n-queens',
    title: 'N-Queens',
    group: 'Backtracking',
    blurb: 'One queen per row: is_safe scans the column and both diagonals above, and a row with no safe square lifts the queen above it.',
    topics: [`${B}/N_Queens_Problem`, B],
  },
  {
    id: 'graph-coloring',
    title: 'Graph Coloring',
    group: 'Backtracking',
    blurb: 'Vertices in index order get the smallest color no neighbor has; a vertex with no color left undoes the one before it.',
    topics: [`${B}/Graph_Coloring`, B],
  },
  {
    id: 'sudoku-solver',
    title: 'Sudoku Solver',
    group: 'Backtracking',
    blurb: 'The givens are checked first, then the first empty cell takes 1..9 against its row, column and box, undoing digits that lead nowhere.',
    topics: [`${B}/Sudoku_Solver`, B],
  },
];

export const loaders: Record<string, () => Promise<AnyVizSpec>> = {
  'rat-in-a-maze': () => import('../specs/backtracking').then((m) => m.ratInMazeSpec),
  'subsets-and-combinations': () => import('../specs/backtracking').then((m) => m.subsetsSpec),
  permutations: () => import('../specs/backtracking').then((m) => m.permutationsSpec),
  'next-permutation': () => import('../specs/backtracking').then((m) => m.nextPermutationSpec),
  'n-queens': () => import('../specs/backtracking').then((m) => m.nQueensSpec),
  'graph-coloring': () => import('../specs/backtracking').then((m) => m.graphColoringSpec),
  'sudoku-solver': () => import('../specs/backtracking').then((m) => m.sudokuSpec),
};
