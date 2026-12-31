// Copied from moire/src/ui/controls/AngleDial.tsx (kept in step by hand).
import { useRef } from 'react';
import { lineAngleFrom, snapTo, wrapLine } from './math';

/** Detent the dial snaps to with Shift held: the halftone screen angles are multiples of 15 degrees. */
export const SNAP_DEG = 15;

/**
 * A small dial for the direction of a line (0 to 180 degrees; 0 is along the page's top, 90 straight down the
 * page, turning clockwise). Drag around it, or use the arrow keys (1 degree; Shift for 15).
 */
export function AngleDial({ value, onChange, label, size = 30, full = false }: { value: number; onChange: (deg: number) => void; label: string; size?: number; full?: boolean }) {
  const ref = useRef<SVGSVGElement>(null);
  const r = size / 2 - 2;
  // a line's direction repeats every half turn; a direction (full) every whole turn
  const wrap = (d: number) => (full ? ((d % 360) + 360) % 360 : wrapLine(d));
  const turn = full ? 360 : 180;
  const a = (wrap(value) * Math.PI) / 180;
  const set = (e: React.PointerEvent) => {
    const box = ref.current!.getBoundingClientRect();
    const cx = box.left + box.width / 2, cy = box.top + box.height / 2;
    const deg = full ? (((Math.atan2(e.clientY - cy, e.clientX - cx) * 180) / Math.PI) + 360) % 360 : lineAngleFrom(cx, cy, e.clientX, e.clientY);
    onChange(Math.round(e.shiftKey ? snapTo(deg, SNAP_DEG) : deg) % turn);
  };
  return (
    <svg ref={ref} className="dial" width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="slider" tabIndex={0}
      aria-label={label} aria-valuemin={0} aria-valuemax={turn - 1} aria-valuenow={Math.round(wrap(value)) % turn} aria-valuetext={`${Math.round(wrap(value)) % turn} degrees`}
      onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); set(e); }}
      onPointerMove={(e) => { if (e.buttons & 1) set(e); }}
      onKeyDown={(e) => {
        const d = e.key === 'ArrowRight' || e.key === 'ArrowUp' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? -1 : 0;
        if (!d) return;
        e.preventDefault();
        onChange(Math.round(wrap(value + d * (e.shiftKey ? SNAP_DEG : 1))) % turn);
      }}>
      <circle cx={size / 2} cy={size / 2} r={r} className="dial-face" />
      <line x1={full ? size / 2 : size / 2 - r * Math.cos(a)} y1={full ? size / 2 : size / 2 - r * Math.sin(a)} x2={size / 2 + r * Math.cos(a)} y2={size / 2 + r * Math.sin(a)} className="dial-line" />
    </svg>
  );
}
