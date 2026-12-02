/**
 * Pointer handling for swiping a Today card sideways (the maths is in swipeDismiss.ts). The card
 * follows the finger with a transform only, painted once per animation frame, without re-rendering
 * React. Handlers go on the moving layer, which must have `touch-action: pan-y` so the browser
 * keeps vertical scrolling and tells us (pointercancel) when it takes a touch over. The frame (the
 * card's outer element) gets `data-zone` / `data-dir` so CSS can show the cue behind the card.
 */
import { useEffect, useMemo, useRef } from 'react';
import { tap } from './haptics';
import { prefersReducedMotion } from './motion';
import {
  flingVelocity,
  lockAxis,
  rubberBand,
  swipeEnd,
  swipeZone,
  type Axis,
  type SwipeSample,
} from './swipeDismiss';

interface Options {
  pinned: boolean;
  /** More than one card could be dismissed right now. */
  canAll: boolean;
  /** The card was let go far enough; `dir` is -1 (left) or 1 (right). Start the exit from here. */
  onRelease: (end: 'dismiss' | 'all', dir: 1 | -1) => void;
}

interface Drag {
  pointerId: number;
  x0: number;
  y0: number;
  axis: Axis;
  dx: number;
  samples: SwipeSample[];
  zone: string;
}

const BACK_MS = 240;

export function useCardSwipe(opts: Options) {
  const slideRef = useRef<HTMLDivElement>(null);
  const frameRef = useRef<HTMLDivElement>(null);
  const latest = useRef(opts);
  useEffect(() => {
    latest.current = opts;
  });
  const drag = useRef<Drag | null>(null);
  const frame = useRef(0);
  const swallow = useRef(false);
  const timers = useRef<number[]>([]);
  useEffect(() => {
    const t = timers.current;
    return () => {
      cancelAnimationFrame(frame.current);
      t.forEach(clearTimeout);
    };
  }, []);

  const bind = useMemo(() => {
    const geometry = (d: Drag) => ({
      dx: d.dx,
      cardWidth: slideRef.current?.offsetWidth ?? 0,
      viewportWidth: document.documentElement.clientWidth,
      pinned: latest.current.pinned,
      canAll: latest.current.canAll,
    });

    const paint = () => {
      frame.current = 0;
      const d = drag.current;
      const slide = slideRef.current;
      const box = frameRef.current;
      if (!d || d.axis !== 'x' || !slide || !box) return;
      const shown = latest.current.pinned ? rubberBand(d.dx) : d.dx;
      if (!prefersReducedMotion()) slide.style.transform = `translate3d(${shown}px,0,0)`;
      const zone = swipeZone(geometry(d));
      box.dataset.dir = String(Math.sign(d.dx));
      if (zone !== d.zone) {
        // A tick as the cue changes to something bigger, so you can feel the "all" line.
        if (zone === 'all' || (zone === 'pinned' && d.zone === 'none')) tap();
        d.zone = zone;
        box.dataset.zone = zone;
      }
    };

    const reset = () => {
      const box = frameRef.current;
      if (box) {
        delete box.dataset.swiping;
        delete box.dataset.zone;
      }
    };

    const springBack = () => {
      const slide = slideRef.current;
      if (slide) {
        if (!prefersReducedMotion())
          slide.style.transition = `transform ${BACK_MS}ms cubic-bezier(0.2, 0.9, 0.3, 1)`;
        slide.style.transform = '';
      }
      timers.current.push(
        window.setTimeout(() => {
          if (slideRef.current) slideRef.current.style.transition = '';
          reset();
        }, BACK_MS),
      );
    };

    const finish = (e: React.PointerEvent, cancelled: boolean) => {
      const d = drag.current;
      if (!d || d.pointerId !== e.pointerId) return;
      drag.current = null;
      cancelAnimationFrame(frame.current);
      frame.current = 0;
      if (d.axis !== 'x') return;
      // The tap that ends a swipe must not also open the card.
      swallow.current = true;
      timers.current.push(window.setTimeout(() => (swallow.current = false), 120));
      const end = cancelled
        ? 'back'
        : swipeEnd({ ...geometry(d), velocity: flingVelocity(d.samples) });
      if (end === 'back') return springBack();
      const slide = slideRef.current;
      if (slide) {
        // Hand over to the CSS exit: it slides on from where the finger let go.
        slide.style.transition = '';
        slide.style.transform = '';
      }
      latest.current.onRelease(end, d.dx < 0 ? -1 : 1);
    };

    return {
      onPointerDown(e: React.PointerEvent) {
        if (e.button !== 0 || !e.isPrimary || drag.current) return;
        swallow.current = false;
        drag.current = {
          pointerId: e.pointerId,
          x0: e.clientX,
          y0: e.clientY,
          axis: 'undecided',
          dx: 0,
          samples: [{ t: e.timeStamp, x: e.clientX }],
          zone: 'none',
        };
      },
      onPointerMove(e: React.PointerEvent) {
        const d = drag.current;
        if (!d || d.pointerId !== e.pointerId || d.axis === 'y') return;
        const dx = e.clientX - d.x0;
        if (d.axis === 'undecided') {
          d.axis = lockAxis(dx, e.clientY - d.y0);
          if (d.axis === 'y') return;
          if (d.axis === 'x') {
            // Only now: capturing from the start would also redirect a plain tap's click.
            try {
              slideRef.current?.setPointerCapture(e.pointerId);
            } catch {
              /* the pointer is already gone */
            }
            if (frameRef.current) frameRef.current.dataset.swiping = '1';
          } else return;
        }
        d.dx = dx;
        d.samples.push({ t: e.timeStamp, x: e.clientX });
        if (d.samples.length > 12) d.samples.shift();
        if (!frame.current) frame.current = requestAnimationFrame(paint);
      },
      onPointerUp: (e: React.PointerEvent) => finish(e, false),
      onPointerCancel: (e: React.PointerEvent) => finish(e, true),
      onDragStart(e: React.DragEvent) {
        e.preventDefault();
      },
      onClickCapture(e: React.MouseEvent) {
        if (!swallow.current) return;
        swallow.current = false;
        e.preventDefault();
        e.stopPropagation();
      },
    };
  }, []);

  return { slideRef, frameRef, bind };
}
