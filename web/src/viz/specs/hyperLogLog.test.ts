import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { hyperLogLogSpec } from './hyperLogLog';

describe('HyperLogLog spec', () => {
  it('every frame of every example renders the hash row and every register', () => {
    for (const { value } of hyperLogLogSpec.examples) {
      const input = hyperLogLogSpec.parse(value);
      const m = 2 ** input.p;
      for (const frame of hyperLogLogSpec.trace(input)) {
        const html = renderToStaticMarkup(hyperLogLogSpec.render(frame.state) as Parameters<typeof renderToStaticMarkup>[0]);
        const cells = (html.match(/class="cell[ "]/g) ?? []).length;
        // One cell per register, one index above each, and at least 13 for the hash: 12 bits and the dots.
        expect(cells, value).toBeGreaterThanOrEqual(2 * m + 13);
        expect((html.match(/title="register \d+ = \d+"/g) ?? []).length).toBe(m);
        expect(html).toContain('role="img"');
        if (frame.state.bits) {
          // The index bits sit before the cut, and the run of zeros after it ends with an outlined 1.
          expect((html.match(/class="hll-cut"/g) ?? []).length).toBe(1);
          expect(html).toContain('pointer');
        }
      }
    }
  });

  it('parses its examples and random inputs', () => {
    for (const { value } of hyperLogLogSpec.examples) expect(() => hyperLogLogSpec.parse(value)).not.toThrow();
    for (let i = 0; i < 50; i++) {
      const text = hyperLogLogSpec.randomInput();
      expect(() => hyperLogLogSpec.parse(text), text).not.toThrow();
    }
  });

  it('the examples show what their labels say', () => {
    const byLabel = Object.fromEntries(hyperLogLogSpec.examples.map((e) => [e.label, hyperLogLogSpec.parse(e.value)]));
    const captions = (label: string) => hyperLogLogSpec.trace(byLabel[label]).map((f) => f.caption);
    expect(captions('Duplicates').filter((c) => / was added before: /.test(c))).toHaveLength(5);
    expect(captions('Linear counting, then raw').some((c) => c.includes('Linear counting is over'))).toBe(true);
    expect(captions('No register at 0').some((c) => c.includes('but no register is 0'))).toBe(true);
    expect(captions('Trace').at(-1)).toMatch(/^Done: 10 adds, 8 distinct items, estimated at 7\.52 \(linear counting\)/);
  });
});
