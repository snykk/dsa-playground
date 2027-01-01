/** Which entry of "On this page" is being read, from positions measured in the window. */

export interface ReadingView {
  /** Height of the window. */
  height: number;
  /** Where a heading lands when its entry is followed (the page's scroll padding). */
  landing: number;
  /** How far the page is scrolled, and how far it can be. */
  scrolled: number;
  scrollable: number;
}

/**
 * The height in the window that a heading has to pass to be the one being read. It lies a third
 * of the way down, and slides to the bottom over the last screen of the page: headings there can
 * no longer reach the top, so without it a short last section would never have its turn.
 */
export function readingLine({ height, landing, scrolled, scrollable }: ReadingView): number {
  const line = Math.min(Math.max(landing + 8, height / 3), height);
  const run = Math.min(height - line, scrollable);
  if (run <= 0) return line;
  const left = Math.max(0, scrollable - scrolled);
  return line + (height - line) * Math.max(0, 1 - left / run);
}

/** The index of the last heading at or above the line; the first one while none has passed it. */
export function entryAt(tops: number[], line: number): number {
  let current = 0;
  tops.forEach((top, i) => {
    if (top <= line) current = i;
  });
  return current;
}

/**
 * Where a list that scrolls by itself has to be so that an entry shows with some room around it.
 * It stays where it is while the entry already does.
 */
export function listScroll(scroll: number, height: number, entry: { top: number; bottom: number }, room = 48): number {
  if (entry.top - room < scroll) return Math.max(0, entry.top - room);
  if (entry.bottom + room > scroll + height) return entry.bottom + room - height;
  return scroll;
}
