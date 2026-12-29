import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Grid, type GridState } from './Grid';

const render = (state: GridState) => renderToStaticMarkup(createElement(Grid, { state }));

// A table header must name something (axe: empty-table-header), so an empty corner, column
// header or row header is drawn as a plain cell.
describe('Grid headers', () => {
  const base: GridState = { rowHeaders: ['a', 'b'], colHeaders: ['x', 'y'], cells: [[1, 2], [3, 4]], roles: {} };

  it('draws an empty corner, column header or row header as a plain cell, never an empty th', () => {
    const html = render({ ...base, rowHeaders: ['', 'b'], colHeaders: ['x', ''] });
    expect(html).not.toMatch(/<th[^>]*><\/th>/);
    expect(html.match(/<td class="blank"><\/td>/g)).toHaveLength(3);
    expect(html).toContain('<th scope="col">x</th>');
    expect(html).toContain('<th scope="row">b</th>');
  });

  it('keeps a named corner as a header', () => {
    const html = render({ ...base, corner: 'i \\ j' });
    expect(html).toContain('<th scope="col">i \\ j</th>');
    expect(html).not.toContain('class="blank"');
  });
});
