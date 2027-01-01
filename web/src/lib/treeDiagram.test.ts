import { describe, expect, it } from 'vitest';
import { treeFromLevelOrder, type TreeNode } from './diagram';
import { collides, drawTree } from './treeDiagram';

const tree = (values: Array<number | null>, badges?: string[]) => drawTree(treeFromLevelOrder(values, { badges }) as TreeNode);
const FULL = [1, 2, 3, 4, 5, 6, 7];

describe('drawTree', () => {
  it('gives every badge room beside its node', () => {
    for (const badge of ['1', 'h1', '0.6', 'max 20', 'chain 70', '(10, 12)']) {
      const picture = tree(FULL, FULL.map(() => badge));
      expect(collides(picture), badge).toBe(false);
      expect(picture.nodes.every((n) => n.badge?.anchor === 'start'), badge).toBe(true);
    }
  });

  it('puts badges under the nodes when beside them the picture gets too wide', () => {
    const values = Array.from({ length: 15 }, (_, i) => i);
    const picture = tree(values, values.map(() => 'sum 1234 (+3)'));
    expect(collides(picture)).toBe(false);
    expect(picture.nodes.every((n) => n.badge?.anchor === 'middle')).toBe(true);
    // An edge starts below the badge of its parent.
    const root = picture.nodes[0];
    expect(Math.min(...picture.edges.map((e) => e.y1))).toBeGreaterThan((root.badge?.y ?? 0) + 6);
  });

  it('never cuts a badge at the right border', () => {
    const picture = tree([1, 2, 3], ['the whole sum 22 (no tag)', '', '']);
    const badge = picture.nodes[0].badge;
    expect(picture.width).toBeGreaterThan((badge?.x ?? 0) + 'the whole sum 22 (no tag)'.length * 6.6);
  });

  it('keeps the labels of neighbouring edges apart', () => {
    const leaf = (edge: string): TreeNode => ({ label: 0, edge });
    const picture = drawTree({ label: '', children: [leaf('$'), leaf('a'), leaf('banana$'), leaf('na')] });
    expect(collides(picture)).toBe(false);
  });

  it('leaves a tree without badges or edge labels as narrow as its nodes allow', () => {
    expect(tree([2, 1, 3]).width).toBe(20 + 2 * 52 + 34);
  });
});
