import { assertSize, type Path, type XY } from '../../geo/paths';
import { simplifyXY } from '../../geo/simplify';
import { deg, generator, mm, num, pen } from '../contract';

export const orbitalWeave = generator({
  id: 'orbital-weave', version: 1, name: 'Orbital Weave', category: 'Curves', seeded: true,
  description: 'Swinging pendulums that slowly run down, drawn as one unbroken line.',
  keywords: 'harmonograph lissajous pendulum',
  params: {
    size: mm('Size', 160, 5, 1500, 1),
    across: num('Swings across', 2, 1, 12, 1), down: num('Swings down', 3, 1, 12, 1),
    detune: num('Out of tune', 0.6, 0, 5, 0.05, '%', { hint: 'How far the swings drift from whole numbers' }),
    second: num('Second pendulum', 35, 0, 100, 1, '%'),
    damping: num('Damping', 0.004, 0, 0.05, 0.0005), turns: num('Length', 70, 2, 400, 1, undefined, { hint: 'In swings' }),
    turn: deg('Turn', 0), pen: pen(),
  },
  run(p, { random, centre }): Path[] {
    const r = random(), phase = () => r() * 2 * Math.PI, off = () => 1 + ((r() * 2 - 1) * p.detune) / 100;
    const share = p.second / 100;
    const swings = [
      { x: 1, y: 0, f: p.across * off(), a: phase() }, { x: 0, y: 1, f: p.down * off(), a: phase() },
      { x: share, y: 0, f: p.down * off(), a: phase() }, { x: 0, y: share, f: p.across * off(), a: phase() },
    ].filter((s) => s.x || s.y);
    const perTurn = Math.ceil(28 * Math.max(p.across, p.down) * Math.sqrt(Math.max(1, p.size / 100)));
    const n = Math.round(p.turns * perTurn);
    assertSize(n);
    const pts: XY[] = [];
    let reach = 1e-9;
    for (let i = 0; i <= n; i++) {
      const t = i / perTurn, fade = Math.exp(-p.damping * 2 * Math.PI * t);
      let x = 0, y = 0;
      for (const s of swings) { const v = Math.sin(2 * Math.PI * s.f * t + s.a) * fade; x += s.x * v; y += s.y * v; }
      reach = Math.max(reach, Math.abs(x), Math.abs(y));
      pts.push([x, y]);
    }
    const k = p.size / 2 / reach, c = Math.cos((p.turn * Math.PI) / 180), s = Math.sin((p.turn * Math.PI) / 180);
    return [{ pts: simplifyXY(pts.map(([x, y]): XY => [centre[0] + k * (c * x - s * y), centre[1] + k * (s * x + c * y)]), 0.01), closed: false, pen: p.pen }];
  },
});
