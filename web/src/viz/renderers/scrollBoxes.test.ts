import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// A renderer box that scrolls sideways (a wide picture on a phone) needs a tab stop while it
// hides content, or a keyboard cannot scroll it (axe: scrollable-region-focusable). The hook
// that gives it one, useScrollStop, is tested on its own; this pins that every such box in the
// renderers is wired to it, including any box added later.

const dir = new URL('./', import.meta.url);
const files = readdirSync(dir);
const read = (f: string) => readFileSync(new URL(f, dir), 'utf8');

/**
 * Every class a renderer stylesheet lets scroll (a `.name { ... overflow-x: auto }` rule), and
 * any scrolling rule this test cannot follow (a selector that is not a single class).
 */
function scrollClasses(): { boxes: Array<{ css: string; cls: string }>; other: string[] } {
  const boxes: Array<{ css: string; cls: string }> = [];
  const other: string[] = [];
  for (const css of files.filter((f) => f.endsWith('.css'))) {
    const text = read(css).replace(/\/\*[\s\S]*?\*\//g, '');
    for (const m of text.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      if (!/overflow(-x)?\s*:\s*(auto|scroll)/.test(m[2])) continue;
      for (const sel of m[1].split(',').map((s) => s.trim())) {
        const one = /^\.([\w-]+)$/.exec(sel);
        if (one) boxes.push({ css, cls: one[1] });
        else other.push(`${css}: ${sel}`);
      }
    }
  }
  return { boxes, other };
}

describe('sideways-scrolling boxes in the renderers', () => {
  const { boxes, other } = scrollClasses();

  it('finds them all, each selected by one class', () => {
    expect(boxes.length).toBeGreaterThanOrEqual(58);
    expect(other).toEqual([]);
  });

  it.each(boxes.map((b) => [`${b.css}: .${b.cls}`, b.cls]))('%s takes its tab stop from useScrollStop', (_box, cls) => {
    const users = files.filter((f) => f.endsWith('.tsx') && read(f).includes(`className="${cls}"`));
    expect(users, `no renderer draws .${cls}`).not.toHaveLength(0);
    for (const f of users) {
      const src = read(f);
      const tags = [...src.matchAll(new RegExp(`<div className="${cls}"([^>]*)>`, 'g'))];
      expect(tags, `${f} draws .${cls} on a div`).not.toHaveLength(0);
      for (const tag of tags) {
        const ref = /\bref=\{(\w+)\}/.exec(tag[1])?.[1];
        expect(ref, `${f}: .${cls} has a ref`).toBeDefined();
        const wired = new RegExp(`const ${ref} = useScrollStop<|useScrollStop\\(${ref}\\)`).test(src);
        expect(wired, `${f}: the ref of .${cls} (${ref}) comes from useScrollStop`).toBe(true);
      }
    }
  });
});
