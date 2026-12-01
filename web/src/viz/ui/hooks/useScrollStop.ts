import { useEffect, useRef, type RefObject } from 'react';
import { syncScrollStop } from '../scrollStop';

/** Whether a box scrolls sideways at all: one inside another scrolling box may let its content show. */
function scrollsSideways(box: HTMLElement): boolean {
  if (typeof getComputedStyle !== 'function') return true;
  const overflow = getComputedStyle(box).overflowX;
  return overflow === 'auto' || overflow === 'scroll';
}

const sync = (box: HTMLElement) => syncScrollStop(box, scrollsSideways(box));

/**
 * For a box inside a renderer that scrolls sideways on its own (a wide picture on a phone): while
 * it hides content, it takes a tab stop so a keyboard can scroll it (see syncScrollStop). Pass
 * the returned ref to the box, or pass in the ref the box already has.
 *
 * The box is checked after every render, since a new frame can widen the picture inside a box
 * of the same size, and again whenever the box or its first child changes size (a resize, a
 * late font). A box drawn only in some frames is picked up on the render that draws it. A box
 * set to let its content show (overflow-x: visible, inside an outer box that scrolls) takes no
 * stop, so the outer box keeps its own.
 */
export function useScrollStop<T extends HTMLElement>(given?: RefObject<T | null>): RefObject<T | null> {
  const own = useRef<T>(null);
  const ref = given ?? own;
  const watched = useRef<{ box: T; observer: ResizeObserver | null } | null>(null);
  useEffect(() => {
    const box = ref.current;
    if (watched.current?.box !== box) {
      watched.current?.observer?.disconnect();
      watched.current = null;
      if (box) {
        let observer: ResizeObserver | null = null;
        if (typeof ResizeObserver === 'function') {
          observer = new ResizeObserver(() => sync(box));
          observer.observe(box);
          if (box.firstElementChild) observer.observe(box.firstElementChild);
        }
        watched.current = { box, observer };
      }
    }
    if (box) sync(box);
  });
  useEffect(
    () => () => {
      watched.current?.observer?.disconnect();
      watched.current = null;
    },
    [],
  );
  return ref;
}
