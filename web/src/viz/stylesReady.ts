/**
 * Settles when the visualizations' stylesheet applies. The built pages load it without holding
 * back the first paint (src/lib/deferredStyles.ts), so it can arrive after the scripts, and a
 * player shown before it would jump into shape. The development server has no such link.
 */
export function stylesReady(doc: Pick<Document, 'querySelector'> = document): Promise<void> {
  const link = doc.querySelector<HTMLLinkElement>('link[data-viz-styles]');
  if (!link || link.media !== 'print') return Promise.resolve();
  return new Promise((resolve) => {
    // Without the styles a player still works, so a failed download does not stop it.
    link.addEventListener('load', () => resolve(), { once: true });
    link.addEventListener('error', () => resolve(), { once: true });
  });
}
