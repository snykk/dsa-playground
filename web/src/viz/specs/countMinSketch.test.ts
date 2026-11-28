import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { AnyVizSpec } from '../core/types';
import { countMinConservativeSpec, countMinSketchSpec } from './countMinSketch';

const SPECS: AnyVizSpec[] = [countMinSketchSpec, countMinConservativeSpec];

describe('Count-Min Sketch specs', () => {
  it.each(SPECS.map((s) => [s.id, s] as const))('%s: every frame of every example renders the whole table', (_, spec) => {
    for (const { value } of spec.examples) {
      const input = spec.parse(value);
      for (const frame of spec.trace(input)) {
        const html = renderToStaticMarkup(spec.render(frame.state) as Parameters<typeof renderToStaticMarkup>[0]);
        // One cell per counter, plus one column number per column.
        expect((html.match(/class="cell[ "]/g) ?? []).length, value).toBe(input.width * input.depth + input.width);
        expect(html).toContain('role="img"');
      }
    }
  });

  it('the two tabs read the same script', () => {
    expect(countMinSketchSpec.inputKind).toBe(countMinConservativeSpec.inputKind);
    for (const { value } of countMinSketchSpec.examples) expect(() => countMinConservativeSpec.parse(value)).not.toThrow();
    for (let i = 0; i < 50; i++) {
      const text = countMinSketchSpec.randomInput();
      expect(() => countMinSketchSpec.parse(text), text).not.toThrow();
    }
  });

  it('the examples show what their labels say', () => {
    const byLabel = Object.fromEntries(countMinSketchSpec.examples.map((e) => [e.label, countMinSketchSpec.parse(e.value)]));
    const last = (spec: AnyVizSpec, label: string) => spec.trace(byLabel[label]).at(-2)!.caption as string;
    // Conservative helps: dog is 8 with the plain update and exactly 4 with the conservative one.
    const plainDog = countMinSketchSpec.trace(byLabel['Conservative helps']).find((f) => /^estimate = .* = 8\. The true count of 'dog' is 4/.test(f.caption));
    const consDog = countMinConservativeSpec.trace(byLabel['Conservative helps']).find((f) => /^estimate = .* = 4\. The true count of 'dog' is 4\. The estimate is exact/.test(f.caption));
    expect(plainDog).toBeDefined();
    expect(consDog).toBeDefined();
    // Heavy hitter: p was never added and inherits a's 20.
    expect(countMinSketchSpec.trace(byLabel['Heavy hitter']).some((f) => /^estimate = min\(21, 20\) = 20\. 'p' was never added/.test(f.caption))).toBe(true);
    // One row: both updates give the same table.
    const oneRow = byLabel['One row (d 1)'];
    expect(countMinSketchSpec.trace(oneRow).at(-1)!.state.rows).toEqual(countMinConservativeSpec.trace(oneRow).at(-1)!.state.rows);
    expect(last(countMinSketchSpec, 'Overestimate')).toMatch(/^estimate = min\(0, 0, 0\) = 0\. 'fox' was never added/);
  });
});
