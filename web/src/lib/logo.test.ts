import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { cardSvg } from './og';
import { LOGO_PATH, LOGO_PATH_SMALL, LOGO_SIZE } from './logo';

/** The outlines of a path made of M, L and Z commands only. */
const outlines = (d: string) =>
  d
    .split('Z')
    .filter(Boolean)
    .map((part) =>
      part
        .slice(1)
        .split('L')
        .map((p) => p.split(' ').map(Number)),
    );

describe('the mark', () => {
  for (const [name, d] of [
    ['LOGO_PATH', LOGO_PATH],
    ['LOGO_PATH_SMALL', LOGO_PATH_SMALL],
  ]) {
    it(`${name} is one arm and the same arm turned by half a turn, inside its square`, () => {
      const [a, b, ...rest] = outlines(d);
      expect(rest).toEqual([]);
      expect(b).toHaveLength(a.length);
      a.forEach(([x, y], i) => {
        expect(b[i][0]).toBeCloseTo(LOGO_SIZE - x, 1);
        expect(b[i][1]).toBeCloseTo(LOGO_SIZE - y, 1);
      });
      for (const v of [...a, ...b].flat()) {
        expect(v).toBeGreaterThanOrEqual(0);
        expect(v).toBeLessThanOrEqual(LOGO_SIZE);
      }
    });
  }

  it('is what the favicon and the link previews draw', () => {
    const favicon = readFileSync(new URL('../../public/favicon.svg', import.meta.url), 'utf8');
    expect(favicon).toContain(`viewBox="0 0 ${LOGO_SIZE} ${LOGO_SIZE}"`);
    expect(favicon).toContain(`d="${LOGO_PATH_SMALL}"`);
    const shaper = { measure: (s: string, size: number) => s.length * size * 0.5, outline: () => 'M0 0' };
    const card = cardSvg({ slug: 'x', title: 'X', area: '' }, { heading: shaper, text: shaper, mono: shaper }, 'a.b/c');
    expect(card).toContain(`d="${LOGO_PATH}"`);
  });
});
