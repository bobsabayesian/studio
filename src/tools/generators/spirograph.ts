import { apply, assertSize, ToolError, turnAbout, type Path, type XY } from '../../geo/paths';
import { choice, deg, generator, mm, num, pen, toggle } from '../contract';

const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);
/** Trips of the gear round the ring until the pen is back where it began: lcm(ring, gear) / ring. */
export const turnsToClose = (ring: number, gear: number): number => gear / gcd(ring, gear);

export const spirograph = generator({
  id: 'spirograph', version: 1, name: 'Spirograph', category: 'Curves', seeded: false,
  description: 'A toothed gear rolling round a ring, with the pen in one of its holes.',
  keywords: 'hypotrochoid epitrochoid gear rose',
  params: {
    ring: num('Ring teeth', 96, 12, 400), gear: num('Gear teeth', 36, 5, 400),
    side: choice('Gear rolls', 'inside', [['inside', 'Inside'], ['outside', 'Outside']]),
    hole: num('Pen hole', 0.7, 0, 1.5, 0.01, undefined, { hint: '0 is the middle of the gear, 1 its rim' }),
    size: mm('Size', 150, 5, 1500, 1),
    allTurns: toggle('Run until it closes', true),
    turns: num('Turns', 5, 1, 400, 1, undefined, { when: (p) => !p.allTurns }),
    copies: num('Copies', 1, 1, 60), step: deg('Turn each copy', 5, -180, 180, 0.5, { when: (p) => p.copies !== 1 }),
    shrink: num('Size of each next', 100, 50, 150, 0.5, '%', { when: (p) => p.copies !== 1 }),
    pen: pen(),
  },
  thumb: { params: { size: 110 } },
  run(p, { centre }): Path[] {
    const ring = Math.round(p.ring), gear = Math.round(p.gear), out = p.side === 'outside';
    if (!out && gear >= ring) throw new ToolError('A gear inside the ring must have fewer teeth than the ring.');
    const full = turnsToClose(ring, gear), turns = p.allTurns ? full : Math.min(full, Math.round(p.turns));
    const arm = out ? ring + gear : ring - gear, d = p.hole * gear, spin = arm / gear;
    const scale = p.size / 2 / (arm + d);
    // points close enough together that the line stays within 0.02 mm of the curve
    const bendy = (arm + d * spin * spin) * scale;
    const perTurn = Math.max(72, Math.ceil((2 * Math.PI) / Math.sqrt((8 * 0.02) / bendy)));
    const n = Math.round(perTurn * turns), copies = Math.round(p.copies);
    assertSize(n * copies);
    const pts: XY[] = [];
    for (let i = 0; i <= n; i++) {
      const t = (i / n) * turns * 2 * Math.PI;
      const s = out ? -1 : 1;
      pts.push([centre[0] + scale * (arm * Math.cos(t) + s * d * Math.cos(spin * t)), centre[1] + scale * (arm * Math.sin(t) - d * Math.sin(spin * t))]);
    }
    const closed = turns === full;
    if (closed) pts.pop();
    return Array.from({ length: copies }, (_, k): Path => {
      const m = turnAbout(centre, k * p.step, (p.shrink / 100) ** k);
      return { pts: k ? pts.map((q) => apply(m, q)) : pts, closed, pen: p.pen };
    });
  },
});
