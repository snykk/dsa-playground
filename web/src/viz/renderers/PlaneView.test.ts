import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { Frame } from '../core/types';
import { boundsOf, PlaneView, stabilizePlane, type PlaneState } from './PlaneView';

describe('PlaneView bounds', () => {
  it('pads the data box onto whole numbers and keeps at least 4 units each way', () => {
    expect(boundsOf([])).toEqual({ x0: -1, y0: -1, x1: 5, y1: 5 });
    expect(boundsOf([[2, 3]])).toEqual({ x0: 0, y0: 1, x1: 4, y1: 5 });
    const b = boundsOf([
      [0, 0],
      [100, 50],
    ]);
    expect([b.x0, b.y0, b.x1, b.y1]).toEqual([-8, -8, 108, 58]);
  });

  it('gives every frame of a run the same bounds, from everything any frame draws', () => {
    const frame = (s: Partial<PlaneState>): Frame<PlaneState> => ({ caption: 'step', state: { label: 'test', points: [], ...s } });
    const frames = stabilizePlane([
      frame({ points: [{ id: 'a', at: [0, 0] }] }),
      frame({ circles: [{ id: 'c', c: [10, 10], r: 3 }] }),
      frame({ segments: [{ id: 's', a: [-4, 2], b: [1, 1] }], lines: [{ id: 'l', at: [5, 5], dir: [1, 0] }] }),
    ]);
    const all = frames.map((f) => f.state.bounds);
    expect(new Set(all.map((b) => JSON.stringify(b))).size).toBe(1);
    expect(all[0]).toEqual({ x0: -6, y0: -2, x1: 15, y1: 15 });
  });
});

/** The rules of a stylesheet, comments dropped: each selector of a rule with the rule's body. */
function rules(file: URL): Array<{ selector: string; body: string }> {
  const text = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  return [...text.matchAll(/([^{}]+)\{([^{}]*)\}/g)].flatMap((m) => m[1].split(',').map((s) => ({ selector: s.trim(), body: m[2] })));
}

/** WCAG contrast ratio of two #rrggbb colours. */
function contrast(a: string, b: string): number {
  const lum = (hex: string) => {
    const [r, g, b2] = [1, 3, 5].map((i) => {
      const c = parseInt(hex.slice(i, i + 2), 16) / 255;
      return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b2;
  };
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

describe('PlaneView point labels', () => {
  const css = rules(new URL('./PlaneView.css', import.meta.url));

  it('fades only the dot of a muted or ghost point, never its label or tag', () => {
    const fading = css.filter((r) => r.selector.includes('.plane-point') && /(^|;)\s*opacity\s*:/.test(r.body));
    expect(fading.map((r) => r.selector)).toEqual(['.plane .plane-point.role-muted circle', '.plane .plane-point.ghost circle']);
  });

  it("writes a muted point's label in the role's text colour, which keeps 4.5:1 on the stage in both themes", () => {
    const label = css.find((r) => r.selector === '.plane .plane-point.role-muted text:not(.plane-tag)');
    expect(label?.body).toMatch(/fill\s*:\s*var\(--role-text\)/);

    const roles = readFileSync(new URL('../ui/roles.css', import.meta.url), 'utf8');
    expect(roles).toMatch(/\.viz \.role-muted \{[^}]*--role-text: var\(--viz-neutral-text\)/);
    const tokens = readFileSync(new URL('../../styles/tokens.css', import.meta.url), 'utf8');
    const values = (name: string) => [...tokens.matchAll(new RegExp(`${name}:\\s*(#[0-9a-f]{6});`, 'gi'))].map((m) => m[1]);
    const ink = values('--viz-neutral-text');
    const stage = values('--viz-surface');
    // The light theme, then the dark one twice (by the system setting and by data-theme).
    expect(ink).toHaveLength(3);
    expect(stage).toHaveLength(3);
    ink.forEach((c, i) => expect(contrast(c, stage[i])).toBeGreaterThanOrEqual(4.5));
  });

  it('draws the label as plain text inside the point, apart from its tag', () => {
    const state: PlaneState = { label: 'test', points: [{ id: 'r', at: [2, 2], label: 'r (2, 2)', role: 'muted', tag: '#3' }] };
    const html = renderToStaticMarkup(createElement(PlaneView, { state }));
    const point = /<g class="plane-point role-muted">([\s\S]*?)<\/g>/.exec(html)?.[1] ?? '';
    expect(point).toMatch(/<text [^>]*>r \(2, 2\)<\/text>/);
    expect(point).not.toMatch(/<text class="[^"]*"[^>]*>r \(2, 2\)/);
    expect(point).toMatch(/<text class="plane-tag"[^>]*>#3<\/text>/);
    expect(point).not.toMatch(/opacity/);
  });
});
