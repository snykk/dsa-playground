import { readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { AstroIntegration } from 'astro';

/**
 * The styles of the visualizations (src/viz, two thirds of the site's CSS) are needed only once a
 * player starts, but a stylesheet in the head holds back the first paint of the whole page. So
 * they get a file of their own, and the built pages load it without waiting for it. VizMount waits
 * for it instead (src/viz/stylesReady.ts), and the placeholder it shows until then is styled in
 * src/styles/base.css.
 */
const CHUNK = 'viz';

/** For Rollup's manualChunks: every stylesheet of the visualizations goes into one file. */
export function vizStylesChunk(id: string): string | undefined {
  return /\/src\/viz\/.+\.css$/.test(id) ? CHUNK : undefined;
}

/**
 * Loads the visualizations' stylesheet as one for print, which a browser fetches without holding
 * the page back, and applies it to every medium when it arrives. The link keeps its place in the
 * head, so the order of the rules stays the same.
 */
export function deferVizStyles(html: string): string {
  return html.replace(
    /<link rel="stylesheet" href="([^"]*\/viz\.[^"/]+\.css)">/g,
    `<link rel="stylesheet" href="$1" media="print" onload="this.media='all'" onerror="this.media='all'" data-viz-styles>`,
  );
}

/** Rewrites the pages of a finished build. */
export function deferredVizStyles(): AstroIntegration {
  return {
    name: 'deferred-viz-styles',
    hooks: {
      'astro:build:done': async ({ dir, logger }) => {
        const root = fileURLToPath(dir);
        const pages = (await readdir(root, { recursive: true })).filter((file) => file.endsWith('.html'));
        const changed = await Promise.all(
          pages.map(async (page) => {
            const file = path.join(root, page);
            const html = await readFile(file, 'utf8');
            const next = deferVizStyles(html);
            if (next !== html) await writeFile(file, next);
            return next !== html;
          }),
        );
        const count = changed.filter(Boolean).length;
        // A new Astro version may name or write the link in another way: better to stop here than
        // to bring the wait back unnoticed.
        if (count === 0) throw new Error('No page links the stylesheet of the visualizations (viz.*.css).');
        logger.info(`${count} pages load the visualizations' stylesheet without waiting for it`);
      },
    },
  };
}
