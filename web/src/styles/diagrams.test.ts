import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// The static article diagrams fade a muted part ("tone-m": discarded, out of range). Its text
// still names a value, so it must keep 4.5:1 (WCAG 1.4.3) in both themes: the shapes fade, the
// text keeps a share of the ink that is large enough.

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

/** The body of the first rule whose selector is exactly `selector`. */
function rule(css: string, selector: string): string {
  for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) if (m[1].trim() === selector) return m[2];
  throw new Error(`no rule ${selector}`);
}

type Rgb = [number, number, number];
const hex = (h: string): Rgb => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as Rgb;
const luminance = (c: Rgb) => {
  const [r, g, b] = c.map((v) => {
    const s = v / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: Rgb, b: Rgb) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
/** Ink at a share of its colour over a background, rounded to whole channels as a browser does. */
const blend = (ink: Rgb, bg: Rgb, share: number): Rgb => ink.map((v, i) => Math.round(v * share + bg[i] * (1 - share))) as Rgb;

describe('muted parts of the article diagrams', () => {
  const css = read('./diagrams.css');
  const muted = rule(css, '.dg-tone.tone-m');

  it('fade their shapes through the tone variables, not the whole element', () => {
    expect(muted).not.toMatch(/(^|;)\s*opacity\s*:/);
    expect(muted).toMatch(/--dg-fill:\s*color-mix\(in srgb, var\(--surface\) 40%, transparent\)/);
    expect(muted).toMatch(/--dg-stroke:\s*color-mix\(in srgb, var\(--border-strong\) 40%, transparent\)/);
  });

  it('keep their text at 4.5:1 on every surface, in both themes', () => {
    const share = Number(/--dg-ink:\s*color-mix\(in srgb, var\(--text\) (\d+)%, transparent\)/.exec(muted)?.[1]) / 100;
    expect(share).toBeGreaterThan(0);
    const tokens = read('./tokens.css');
    const values = (name: string) => [...tokens.matchAll(new RegExp(`${name}:\\s*(#[0-9a-f]{6});`, 'gi'))].map((m) => m[1]);
    // The light theme, then the dark one twice (by the system setting and by data-theme).
    const text = values('--text');
    expect(text).toHaveLength(3);
    for (const surface of ['--surface', '--surface-2', '--surface-3']) {
      const bgs = values(surface);
      expect(bgs).toHaveLength(3);
      bgs.forEach((bg, i) => expect(contrast(blend(hex(text[i]), hex(bg), share), hex(bg))).toBeGreaterThanOrEqual(4.5));
    }
  });

  it('give the text of a muted SVG node that does not take the tone ink the muted ink too', () => {
    for (const [file, selector] of [
      ['../components/molecules/TreeDiagram.astro', '.tone-m .badge'],
      ['../components/molecules/GraphDiagram.astro', '.tone-m .badge'],
      ['../components/molecules/ListDiagram.astro', '.tone-m .pointer-label'],
    ]) {
      const style = read(file).split('<style>')[1] ?? '';
      expect(rule(style, selector), `${file} ${selector}`).toMatch(/fill:\s*var\(--dg-ink\)/);
    }
  });
});
