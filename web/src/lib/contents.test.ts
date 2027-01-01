import { describe, expect, it } from 'vitest';
import { entryAt, listScroll, readingLine } from './contents';

// A window of 900 px on a page 5000 px longer than it; followed headings land 72 px down.
const view = (scrolled: number, over = {}) => ({ height: 900, landing: 72, scrolled, scrollable: 5000, ...over });

describe('the entry of "On this page" that is being read', () => {
  it('is the last heading that has passed the line, and the first one before that', () => {
    expect(entryAt([400, 900, 1500], 250)).toBe(0);
    expect(entryAt([-700, 250, 1500], 250)).toBe(1);
    expect(entryAt([-700, 251, 1500], 250)).toBe(0);
    expect(entryAt([-2000, -900, -300], 250)).toBe(2);
  });

  it('is a followed heading, also in a low window', () => {
    for (const height of [200, 400, 900, 2600]) {
      expect(readingLine(view(1000, { height }))).toBeGreaterThan(72);
    }
  });

  it('is judged a third of the way down until the last screen of the page', () => {
    expect(readingLine(view(0))).toBe(300);
    expect(readingLine(view(4400))).toBe(300);
    expect(readingLine(view(4700))).toBe(600);
    expect(readingLine(view(5000))).toBe(900);
    // Overscroll at the end of the page.
    expect(readingLine(view(5040))).toBe(900);
  });

  it('gives every short section at the end its turn, in order', () => {
    // Three headings that end up 450, 650 and 850 px down when the page is at its end.
    const seen: number[] = [];
    for (let scrolled = 4000; scrolled <= 5000; scrolled += 1) {
      const left = 5000 - scrolled;
      const now = entryAt([450 + left, 650 + left, 850 + left], readingLine(view(scrolled)));
      if (seen.at(-1) !== now) seen.push(now);
    }
    expect(seen).toEqual([0, 1, 2]);
  });

  it('is the first one at the top of a page that barely scrolls, or not at all', () => {
    expect(readingLine(view(0, { scrollable: 0 }))).toBe(300);
    expect(readingLine(view(0, { scrollable: 120 }))).toBe(300);
    expect(readingLine(view(120, { scrollable: 120 }))).toBe(900);
  });
});

describe('the list itself', () => {
  it('stays put while the entry shows with room around it', () => {
    expect(listScroll(0, 600, { top: 100, bottom: 120 })).toBe(0);
    expect(listScroll(300, 600, { top: 400, bottom: 420 })).toBe(300);
  });

  it('scrolls just far enough, down or up, and never above its top', () => {
    expect(listScroll(0, 600, { top: 640, bottom: 660 })).toBe(108);
    expect(listScroll(300, 600, { top: 310, bottom: 330 })).toBe(262);
    expect(listScroll(300, 600, { top: 10, bottom: 30 })).toBe(0);
  });
});
