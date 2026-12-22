import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Lbm } from '../src/lib/lbm.ts';
import { FlowEngine } from '../src/lib/flow-engine.ts';
import { THEMES } from '../src/lib/hero-config.ts';

test('flow past a cylinder sheds vortices at a Strouhal number near 0.19 (Re 150)', () => {
  const R = 8;
  const sim = new Lbm({ nx: 240, ny: 130, cx: 80, cy: 65, radius: R, re: 150 });
  const probe = 65 * sim.nx + 80 + 6 * R;
  let last = 0;
  const upCrossings: number[] = [];
  for (let i = 0; i < 11000; i++) {
    sim.step();
    const v = sim.uy[probe];
    if (i > 4000 && last < 0 && v >= 0) upCrossings.push(i);
    last = v;
  }
  assert.equal(sim.unstable(), false);
  assert.ok(upCrossings.length >= 4, `expected shedding, got ${upCrossings.length} crossings`);
  const period = (upCrossings[upCrossings.length - 1] - upCrossings[0]) / (upCrossings.length - 1);
  const st = (2 * R) / (period * sim.u0);
  // Williamson's fit gives about 0.18 at Re 150; blockage raises it a little.
  assert.ok(st > 0.16 && st < 0.23, `Strouhal number ${st.toFixed(3)}`);
});

test('the solver survives heavy stirring', () => {
  const sim = new Lbm({ nx: 160, ny: 90, cx: 50, cy: 45, radius: 8, re: 150 });
  let seed = 7;
  const rand = (): number => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
  for (let i = 0; i < 3000; i++) {
    if (i % 3 === 0) sim.stir(rand() * 160, rand() * 90, (rand() - 0.5) * 0.6, (rand() - 0.5) * 0.6, 5);
    sim.step();
  }
  assert.equal(sim.unstable(), false);
});

test('the header engine warms up, steps and keeps tracers inside the domain', () => {
  const surface = (w: number, h: number) =>
    ({
      getContext: () => ({
        createImageData: () => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h }),
        putImageData: () => {},
      }),
    }) as unknown as OffscreenCanvas;
  const engine = new FlowEngine(
    { width: 1200, height: 700, maxCells: 20000, minCell: 3, cylinderX: 0.5, cylinderY: 0.5, particles: 500 },
    THEMES.dark,
    surface,
  );
  engine.warmup(300);
  let steps = 0;
  for (let i = 0; i < 60; i++) steps += engine.frame(16.7, 300, 1000);
  assert.ok(steps > 200 && steps < 400, `steps ${steps}`);
  assert.equal(engine.sim.unstable(), false);
});
