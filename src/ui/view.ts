import { useCallback, useEffect, useLayoutEffect, useMemo, useState, type RefObject } from 'react';
import type { XY } from '../geo/paths';

/** Screen pixels to a mm, and where the page's corner is on the screen. */
export interface View { zoom: number; x: number; y: number }
const PAD = 36;

/** How the page is seen: fitted to the window until it is zoomed or moved. The wheel works by itself. */
export function useView(desk: RefObject<HTMLDivElement | null>, W: number, H: number) {
  const [size, setSize] = useState({ w: 0, h: 0 }), [view, setView] = useState<View | null>(null); // null: fitted to the window
  useLayoutEffect(() => {
    const el = desk.current!, look = () => setSize({ w: el.clientWidth, h: el.clientHeight }), o = new ResizeObserver(look);
    look(); o.observe(el);
    return () => o.disconnect();
  }, [desk]);
  const fitted = useMemo((): View => { const zoom = Math.max(0.05, Math.min((size.w - 2 * PAD) / W, (size.h - 2 * PAD) / H)); return { zoom, x: (size.w - W * zoom) / 2, y: (size.h - H * zoom) / 2 }; }, [size, W, H]);
  const zoomBy = useCallback((k: number, at?: XY) => setView((old) => {
    const o = old ?? fitted, zoom = Math.min(60, Math.max(fitted.zoom / 4, o.zoom * k)), [px, py] = at ?? [size.w / 2, size.h / 2], r = zoom / o.zoom;
    return { zoom, x: px - (px - o.x) * r, y: py - (py - o.y) * r };
  }), [fitted, size]);
  const fit = useCallback(() => setView(null), []);

  // the wheel zooms about the pointer (or scrolls sideways and down on a trackpad); it must not scroll the page
  useEffect(() => {
    const el = desk.current!;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect(), line = e.deltaMode === 1 ? 16 : 1;
      if (e.ctrlKey || e.metaKey || (e.deltaX === 0 && Math.abs(e.deltaY) * line >= 50)) zoomBy(Math.exp(-Math.max(-120, Math.min(120, e.deltaY * line)) * (e.ctrlKey ? 0.008 : 0.0025)), [e.clientX - r.left, e.clientY - r.top]);
      else setView((o) => { const b = o ?? fitted; return { ...b, x: b.x - e.deltaX * line, y: b.y - e.deltaY * line }; });
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  }, [desk, zoomBy, fitted]);
  return { size, view: view ?? fitted, fitted, setView, zoomBy, fit };
}
