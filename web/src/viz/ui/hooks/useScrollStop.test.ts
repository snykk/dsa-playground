import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RefObject } from 'react';
import { useScrollStop } from './useScrollStop';

// Just enough of React's hooks to render useScrollStop, run its effects after each render the
// way React does (an effect without deps after every render, one with [] once) and unmount it.
const hooks = vi.hoisted(() => {
  const slots: unknown[] = [];
  let cursor = 0;
  let pending: Array<[number, () => void | (() => void)]> = [];
  const cleanups = new Map<number, () => void>();
  return {
    useRef<T>(initial: T) {
      const i = cursor++;
      if (!(i in slots)) slots[i] = { current: initial };
      return slots[i] as { current: T };
    },
    useEffect(fn: () => void | (() => void), deps?: unknown[]) {
      const i = cursor++;
      const prev = slots[i] as unknown[] | undefined;
      const changed = !deps || !prev || deps.length !== prev.length || deps.some((d, k) => d !== prev[k]);
      slots[i] = deps;
      if (changed) pending.push([i, fn]);
    },
    render<R>(hook: () => R): R {
      cursor = 0;
      const out = hook();
      for (const [i, fn] of pending) {
        cleanups.get(i)?.();
        cleanups.delete(i);
        const cleanup = fn();
        if (typeof cleanup === 'function') cleanups.set(i, cleanup);
      }
      pending = [];
      return out;
    },
    unmount() {
      for (const cleanup of cleanups.values()) cleanup();
      cleanups.clear();
      slots.length = 0;
      pending = [];
    },
  };
});

vi.mock('react', () => ({ useRef: hooks.useRef, useEffect: hooks.useEffect }));

/** ResizeObservers made by the hook: what each watches, and a way to fire its callback. */
class FakeObserver {
  static all: FakeObserver[] = [];
  watched = new Set<unknown>();
  connected = true;
  constructor(private readonly callback: () => void) {
    FakeObserver.all.push(this);
  }
  observe(el: unknown) {
    this.watched.add(el);
  }
  disconnect() {
    this.connected = false;
    this.watched.clear();
  }
  fire() {
    if (this.connected) this.callback();
  }
}

/**
 * A scroll box: `scrollWidth` is the width of what it holds, `clientWidth` what it shows, and
 * `overflowX` its computed overflow ('visible' lets the content show past its edge).
 */
function box(scrollWidth: number, clientWidth: number, overflowX = 'auto') {
  const attrs = new Map<string, string>();
  return {
    scrollWidth,
    clientWidth,
    overflowX,
    firstElementChild: { picture: true },
    attrs,
    querySelector: () => null,
    getAttribute: (n: string) => attrs.get(n) ?? null,
    setAttribute: (n: string, v: string) => void attrs.set(n, v),
    removeAttribute: (n: string) => void attrs.delete(n),
  };
}
type Box = ReturnType<typeof box>;

/** Render the hook as a renderer does, with `el` as the box it draws this time (or none). */
function renderWith(ref: RefObject<HTMLElement | null> | undefined, el: Box | null) {
  return hooks.render(() => {
    const r = useScrollStop<HTMLElement>(ref);
    r.current = el as unknown as HTMLElement | null;
    return r;
  });
}

beforeEach(() => {
  FakeObserver.all = [];
  vi.stubGlobal('ResizeObserver', FakeObserver);
  vi.stubGlobal('getComputedStyle', (el: Box) => ({ overflowX: el.overflowX }));
});
afterEach(() => {
  hooks.unmount();
  vi.unstubAllGlobals();
});

describe('useScrollStop', () => {
  it('gives a box whose picture is wider a tab stop, and one that fits none', () => {
    const wide = box(900, 320);
    renderWith(undefined, wide);
    expect(wide.attrs.get('tabindex')).toBe('0');
    expect(wide.attrs.has('data-scroll-stop')).toBe(true);
    hooks.unmount();

    const fits = box(320, 320);
    renderWith(undefined, fits);
    expect(fits.attrs.has('tabindex')).toBe(false);
    expect(fits.attrs.has('data-scroll-stop')).toBe(false);
  });

  it('watches the box and its picture, and follows a resize either way', () => {
    const b = box(320, 320);
    renderWith(undefined, b);
    const [observer] = FakeObserver.all;
    expect([...observer.watched]).toEqual([b, b.firstElementChild]);
    b.clientWidth = 280; // a narrower screen
    observer.fire();
    expect(b.attrs.get('tabindex')).toBe('0');
    b.clientWidth = 1200; // a wider one
    observer.fire();
    expect(b.attrs.has('tabindex')).toBe(false);
  });

  it('checks again after every render: a later frame can widen the picture in a box of the same size', () => {
    const b = box(320, 320);
    renderWith(undefined, b);
    expect(b.attrs.has('tabindex')).toBe(false);
    b.scrollWidth = 700; // the next frame draws a longer chain
    renderWith(undefined, b);
    expect(b.attrs.get('tabindex')).toBe('0');
    expect(FakeObserver.all).toHaveLength(1); // the same box keeps its one observer
  });

  it('picks up a box drawn only in some frames, and lets go of one that is replaced', () => {
    renderWith(undefined, null); // a frame without the box
    expect(FakeObserver.all).toHaveLength(0);
    const first = box(900, 320);
    renderWith(undefined, first);
    expect(first.attrs.get('tabindex')).toBe('0');
    const second = box(900, 320);
    renderWith(undefined, second);
    expect(second.attrs.get('tabindex')).toBe('0');
    expect(FakeObserver.all.map((o) => o.connected)).toEqual([false, true]);
  });

  it('gives none to a box that lets its picture show past its edge inside an outer box that scrolls', () => {
    const inner = box(900, 320, 'visible');
    renderWith(undefined, inner);
    expect(inner.attrs.has('tabindex')).toBe(false);
    inner.overflowX = 'auto'; // on its own, the same box scrolls
    renderWith(undefined, inner);
    expect(inner.attrs.get('tabindex')).toBe('0');
  });

  it('uses the ref the box already has, and stops watching when unmounted', () => {
    const given = { current: null } as RefObject<HTMLElement | null>;
    const b = box(900, 320);
    expect(renderWith(given, b)).toBe(given);
    expect(b.attrs.get('tabindex')).toBe('0');
    hooks.unmount();
    expect(FakeObserver.all[0].connected).toBe(false);
  });
});
