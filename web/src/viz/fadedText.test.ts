import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// A part that no longer takes part (discarded, finished, a ghost) fades, but its text still names
// a value, so it must keep 4.5:1 (WCAG 1.4.3). The shapes fade by opacity and the text takes the
// ink --viz-text-faded. Opacity on an element that holds text multiplies down onto it, so this
// pins that a stylesheet fades shapes only. It reads the source: it cannot see an inline style, or
// a text colour that is too pale for the fill behind it.

const root = new URL('./', import.meta.url);
const dirs = ['renderers/', 'ui/atoms/', 'ui/molecules/', 'ui/organisms/'];
const files = dirs.flatMap((d) => readdirSync(new URL(d, root)).map((f) => d + f));
const read = (f: string) => readFileSync(new URL(f, root), 'utf8');
const tsx = files.filter((f) => f.endsWith('.tsx')).map(read);

const SHAPES = new Set(['rect', 'circle', 'ellipse', 'line', 'path', 'polygon', 'polyline']);
/** Groups that hold shapes only, and a control that WCAG exempts because it is disabled. */
const NO_TEXT = new Set(['ac-fail', 'ac-output', 'board-queen', 'mw-link', 'viz-icon']);

/** The elements that a component draws with this class. */
function tagsOf(cls: string): Set<string> {
  const out = new Set<string>();
  for (const src of tsx) {
    for (const m of src.matchAll(/<(\w+)\b[^>]*?className=(\{`[^`]*`\}|"[^"]*"|\{'[^']*'\}|\{[^}]*\})/gs)) {
      if (m[2].replace(/\$\{[^}]*\}/g, ' ').split(/[^\w-]+/).includes(cls)) out.add(m[1]);
    }
  }
  return out;
}

/** Every selector whose declarations pass the check, outside keyframes. */
function selectors(check: (body: string) => boolean): Array<{ file: string; selector: string }> {
  const out: Array<{ file: string; selector: string }> = [];
  for (const file of files.filter((f) => f.endsWith('.css'))) {
    const css = read(file)
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/@keyframes[^{]*\{([^{}]*\{[^{}]*\})*[^{}]*\}/g, '');
    for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      if (check(m[2])) for (const s of m[1].split(',')) out.push({ file, selector: s.trim() });
    }
  }
  return out;
}

const partlyOpaque = (body: string) => {
  const value = Number(/(?:^|[;\s])opacity\s*:\s*([\d.]+)/.exec(body)?.[1] ?? 1);
  return value > 0 && value < 1;
};
const inRoleFill = (body: string) => /(?:^|[;\s])(?:fill|color)\s*:\s*var\(--role\)/.test(body);

const shapesOnly = (selector: string) => {
  const subject = selector.split(/[\s>]+/).pop()!;
  const tag = /^[a-z]+/.exec(subject)?.[0];
  if (tag) return SHAPES.has(tag);
  const cls = /^\.([\w-]+)/.exec(subject)?.[1] ?? '';
  const tags = tagsOf(cls);
  return NO_TEXT.has(cls) || (tags.size > 0 && [...tags].every((t) => SHAPES.has(t)));
};

type Rgb = [number, number, number];
const hex = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as Rgb;
const mix = (top: Rgb, under: Rgb, share: number) => top.map((v, i) => Math.round(v * share + under[i] * (1 - share))) as Rgb;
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

describe('text in the visualizations', () => {
  it('is never faded by opacity: a stylesheet fades shapes only', () => {
    const all = selectors(partlyOpaque);
    expect(all.length).toBeGreaterThan(50);
    expect(all.filter((f) => !shapesOnly(f.selector))).toEqual([]);
  });

  it("never takes a role's fill colour: text in a role's colour uses --role-text", () => {
    const all = selectors(inRoleFill);
    expect(all.length).toBeGreaterThan(50);
    expect(all.filter((f) => !shapesOnly(f.selector))).toEqual([]);
  });

  it('keeps 4.5:1 when faded, on every surface and on every faded fill, in both themes', () => {
    const css = readFileSync(new URL('../styles/tokens.css', root), 'utf8');
    const share = Number(/--viz-text-faded:\s*color-mix\(in srgb, var\(--text\) (\d+)%, transparent\)/.exec(css)?.[1]) / 100;
    const values = (name: string) => [...css.matchAll(new RegExp(`${name}:\\s*(#[0-9a-f]{6});`, 'gi'))].map((m) => hex(m[1]));
    /** The light value, then the dark one; a token that the dark theme keeps has one value. */
    const themed = (name: string, i: number) => values(name)[i] ?? values(name)[0];
    for (const i of [0, 1]) {
      const text = themed('--text', i);
      const stage = themed('--viz-surface', i);
      const reads = (bg: Rgb) => contrast(mix(text, bg, share), bg);
      for (const s of ['--bg', '--surface', '--surface-2', '--surface-3']) expect(reads(themed(s, i)), s).toBeGreaterThanOrEqual(4.5);
      // A muted part's neutral fill fades to 40%; a ghost can have any role, so its fill fades to 25%.
      expect(reads(mix(themed('--viz-neutral', i), stage, 0.4))).toBeGreaterThanOrEqual(4.5);
      for (const r of ['neutral', 'compare', 'active', 'done', 'good', 'bad']) {
        expect(reads(mix(themed(`--viz-${r}`, i), stage, 0.25)), r).toBeGreaterThanOrEqual(4.5);
      }
    }
  });
});
