import { layoutTree, type PlacedNode, type TreeNode } from './diagram';

/** Where TreeDiagram puts every node, badge and edge label, so that no text is covered or cut. */

const R = 18;
const KEY_W = 30;
const NODE_H = 36;
const PAD = 10;
/** From one row of nodes to the next; badges under the nodes need more. */
const ROW = 74;
const ROW_UNDER = 92;
/** The widest picture that keeps its badges beside the nodes; the article column has 680 px. */
const WIDE = 640;
/** Width of a character of the mono font: 0.6 em, in badges (11 px) and edge labels (12 px). */
const BADGE_CH = 6.6;
const EDGE_CH = 7.2;

export interface NodeShape {
  w: number;
  h: number;
  kind: 'circle' | 'pill' | 'keys';
}
export interface TreeText {
  text: string;
  x: number;
  y: number;
  anchor: 'start' | 'middle' | 'end';
}
export interface TreePicture {
  width: number;
  height: number;
  nodes: Array<{ node: TreeNode; shape: NodeShape; x: number; y: number; badge?: TreeText }>;
  edges: Array<{ tone?: string; x1: number; y1: number; x2: number; y2: number; label?: TreeText }>;
}

interface Box {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

export const keysOf = (n: TreeNode) => (Array.isArray(n.label) ? n.label : []);
export { KEY_W, R };

function shapeOf(n: TreeNode): NodeShape {
  if (Array.isArray(n.label)) return { w: Math.max(1, n.label.length) * KEY_W + 2, h: NODE_H, kind: 'keys' };
  const text = n.label === undefined ? '' : String(n.label);
  if (text.length <= 3) return { w: 2 * R, h: 2 * R, kind: 'circle' };
  return { w: text.length * 8.6 + 20, h: NODE_H, kind: 'pill' };
}

/** The room a text takes, with some space on both sides. */
function textBox(t: TreeText, ch: number, space: number): Box {
  const w = t.text.length * ch;
  const left = t.anchor === 'start' ? t.x : t.anchor === 'end' ? t.x - w : t.x - w / 2;
  return { left: left - space, right: left + w + space, top: t.y - 6, bottom: t.y + 6 };
}

/**
 * The texts that must stay clear, and the nodes; a node's own label lies inside it. The labels of
 * two edges need more space between them, or they read as one word.
 */
function boxesOf(p: TreePicture): { texts: Box[]; shapes: Box[] } {
  return {
    texts: [...p.nodes.flatMap((n) => (n.badge ? [textBox(n.badge, BADGE_CH, 2)] : [])), ...p.edges.flatMap((e) => (e.label ? [textBox(e.label, EDGE_CH, 7)] : []))],
    shapes: p.nodes.map(({ shape: s, x, y }) => ({ left: x - s.w / 2, right: x + s.w / 2, top: y - s.h / 2, bottom: y + s.h / 2 })),
  };
}

const meet = (a: Box, b: Box) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

/** Whether a text of the picture lies on a node or on another text, or starts left of the picture. */
export function collides(p: TreePicture): boolean {
  const { texts, shapes } = boxesOf(p);
  return texts.some((t, i) => t.left < 0 || shapes.some((s) => meet(t, s)) || texts.some((u, j) => j > i && meet(t, u)));
}

function draw(layout: ReturnType<typeof layoutTree>, slotW: number, under: boolean): TreePicture {
  const row = under ? ROW_UNDER : ROW;
  const x = (p: PlacedNode) => PAD + p.x * slotW + slotW / 2;
  const y = (p: PlacedNode) => PAD + 2 + NODE_H / 2 + p.depth * row;
  const nodes = layout.placed.map((p) => {
    const shape = shapeOf(p.node);
    const badge = p.node.badge;
    const at: TreeText | undefined = !badge
      ? undefined
      : under
        ? { text: badge, x: x(p), y: y(p) + shape.h / 2 + 11, anchor: 'middle' }
        : { text: badge, x: x(p) + shape.w / 2 + 4, y: y(p) - shape.h / 2 + 4, anchor: 'start' };
    return { node: p.node, shape, x: x(p), y: y(p), badge: at };
  });
  const edges = layout.placed.flatMap((p) => {
    if (!p.parent) return [];
    const from = p.parent;
    const x1 = x(from);
    const y1 = y(from) + shapeOf(from.node).h / 2 + (under && from.node.badge ? 20 : 0);
    const x2 = x(p);
    const y2 = y(p) - shapeOf(p.node).h / 2;
    const right = x2 >= x1;
    const label: TreeText | undefined = p.node.edge
      ? { text: p.node.edge, x: (x1 + x2) / 2 + (right ? 8 : -8), y: (y1 + y2) / 2, anchor: right ? 'start' : 'end' }
      : undefined;
    return [{ tone: p.node.edgeTone, x1, y1, x2, y2, label }];
  });
  const picture: TreePicture = { width: 0, height: PAD * 2 + layout.depth * row + NODE_H + 4 + (under ? 20 : 0), nodes, edges };
  const right = boxesOf(picture).texts.map((b) => b.right + PAD);
  // 34 px at the right are always there, so a tree with short badges sits where it always did.
  picture.width = Math.ceil(Math.max(PAD * 2 + Math.max(layout.slots, 1) * slotW + 34, ...right));
  return picture;
}

/**
 * The picture of a tree: the narrowest one in which every badge and edge label is clear of the
 * nodes and of each other. Badges stand at the top right of their node, or under it when that
 * would make the picture too wide for an article.
 */
export function drawTree(root: TreeNode): TreePicture {
  const layout = layoutTree(root);
  const least = Math.max(...layout.placed.map((p) => shapeOf(p.node).w + 16), 48);
  const fit = (under: boolean) => {
    let slotW = least;
    let picture = draw(layout, slotW, under);
    while (collides(picture) && slotW < 240) picture = draw(layout, (slotW += 2), under);
    return picture;
  };
  const beside = fit(false);
  if (beside.width <= WIDE || !layout.placed.some((p) => p.node.badge)) return beside;
  const below = fit(true);
  return below.width < beside.width ? below : beside;
}
