import { describe, expect, it } from 'vitest';
import { stylesReady } from '../viz/stylesReady';
import { deferVizStyles, vizStylesChunk } from './deferredStyles';

describe('vizStylesChunk', () => {
  it('takes the stylesheets of the visualizations and nothing else', () => {
    expect(vizStylesChunk('/repo/web/src/viz/renderers/Grid.css')).toBe('viz');
    expect(vizStylesChunk('/repo/web/src/viz/ui/roles.css')).toBe('viz');
    expect(vizStylesChunk('/repo/web/src/viz/renderers/Grid.tsx')).toBeUndefined();
    expect(vizStylesChunk('/repo/web/src/styles/base.css')).toBeUndefined();
  });
});

describe('deferVizStyles', () => {
  const page = '<link rel="stylesheet" href="/p/_astro/a.X1.css"><link rel="stylesheet" href="/p/_astro/viz.D-_9.css"><p>Text</p>';

  it('takes the visualizations out of the first paint and leaves the other styles in it', () => {
    const html = deferVizStyles(page);
    expect(html).toContain('<link rel="stylesheet" href="/p/_astro/a.X1.css">');
    expect(html).toContain('href="/p/_astro/viz.D-_9.css" media="print" onload="this.media=\'all\'"');
    expect(html.indexOf('a.X1')).toBeLessThan(html.indexOf('viz.D-_9'));
  });

  it('changes a page once', () => {
    expect(deferVizStyles(deferVizStyles(page))).toBe(deferVizStyles(page));
  });
});

describe('stylesReady', () => {
  const link = (media: string) => Object.assign(new EventTarget(), { media });
  const settled = async (p: Promise<void>) => {
    let done = false;
    void p.then(() => (done = true));
    await new Promise((r) => setTimeout(r, 0));
    return done;
  };
  const docWith = (el: unknown) => ({ querySelector: () => el }) as unknown as Document;

  it('does not wait without the link, or once the styles apply', async () => {
    expect(await settled(stylesReady(docWith(null)))).toBe(true);
    expect(await settled(stylesReady(docWith(link('all'))))).toBe(true);
  });

  it.each(['load', 'error'])('waits for the stylesheet, up to its %s event', async (type) => {
    const el = link('print');
    const ready = stylesReady(docWith(el));
    expect(await settled(ready)).toBe(false);
    el.dispatchEvent(new Event(type));
    expect(await settled(ready)).toBe(true);
  });
});
