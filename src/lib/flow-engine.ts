// Drives the lattice Boltzmann solver for the header animation: picks a lattice
// size for the canvas, advects tracer particles released from a smoke rake in
// front of the cylinder, and draws vorticity, tracer trails and the cylinder.
// Works with a worker's OffscreenCanvas or a normal canvas on the main thread.

import { Lbm } from './lbm.ts';
import { RE, cylinderRadius } from './hero-config.ts';

export type RGB = [number, number, number];

export interface FlowTheme {
  positive: RGB; // counter-clockwise vorticity
  negative: RGB; // clockwise vorticity
  trail: RGB; // tracer trails
  cylinder: RGB; // cylinder fill
  outline: RGB; // cylinder outline
  fieldAlpha: number; // opacity of the strongest vorticity
  trailAlpha: number; // opacity of the newest trail segment
}

export interface FlowSetup {
  width: number; // canvas size in device pixels
  height: number;
  maxCells: number; // upper bound on lattice cells, sets the cost per step
  minCell: number; // smallest lattice cell in device pixels
  dpr?: number; // device pixel ratio, for line widths
  cylinderX: number; // cylinder centre as a fraction of the width
  cylinderY: number; // and of the height
  particles: number;
  re?: number;
}

type Ctx2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
type Surface = HTMLCanvasElement | OffscreenCanvas;

const TRAIL = 22; // positions kept per particle

export function latticeSize(setup: FlowSetup): { nx: number; ny: number; cell: number } {
  const { width, height, maxCells, minCell } = setup;
  const cell = Math.max(minCell, Math.sqrt((width * height) / maxCells));
  return { nx: Math.max(24, Math.round(width / cell)), ny: Math.max(16, Math.round(height / cell)), cell };
}

export class FlowEngine {
  readonly sim: Lbm;
  readonly width: number;
  readonly height: number;
  readonly scaleX: number; // device pixels per lattice cell
  readonly scaleY: number;
  private theme: FlowTheme;
  private readonly omega: Float32Array;
  private readonly image: ImageData;
  private readonly field: Surface;
  private readonly fieldCtx: Ctx2D;
  private readonly count: number;
  private readonly px: Float32Array;
  private readonly py: Float32Array;
  private readonly hx: Float32Array; // trail history, ring buffer of TRAIL positions per particle
  private readonly hy: Float32Array;
  private readonly fresh: Uint8Array; // history slots written since the last respawn
  private readonly life: Float32Array;
  private readonly slow: Float32Array;
  private frameNo = 0;
  private lastSteps = 5;
  private readonly dpr: number;
  private carry = 0; // fractional steps owed from the last frame
  private msPerStep = 0.5; // running estimate, used to stay inside the frame budget
  private seed = 12345;

  constructor(setup: FlowSetup, theme: FlowTheme, makeSurface: (w: number, h: number) => Surface) {
    const { nx, ny } = latticeSize(setup);
    const radius = cylinderRadius(nx, ny);
    this.sim = new Lbm({
      nx,
      ny,
      cx: Math.round(setup.cylinderX * nx),
      cy: Math.round(setup.cylinderY * ny),
      radius,
      re: setup.re ?? RE,
    });
    this.width = setup.width;
    this.height = setup.height;
    this.scaleX = setup.width / nx;
    this.scaleY = setup.height / ny;
    this.theme = theme;
    this.dpr = setup.dpr ?? 1;
    this.omega = new Float32Array(nx * ny);
    this.field = makeSurface(nx, ny);
    const fctx = this.field.getContext('2d') as Ctx2D | null;
    if (!fctx) throw new Error('2D canvas not available');
    this.fieldCtx = fctx;
    this.image = fctx.createImageData(nx, ny);

    this.count = Math.max(60, Math.round(setup.particles));
    this.px = new Float32Array(this.count);
    this.py = new Float32Array(this.count);
    this.hx = new Float32Array(this.count * TRAIL);
    this.hy = new Float32Array(this.count * TRAIL);
    this.fresh = new Uint8Array(this.count);
    this.life = new Float32Array(this.count);
    this.slow = new Float32Array(this.count);
  }

  setTheme(theme: FlowTheme): void {
    this.theme = theme;
  }

  /** Seed a vortex street, then run the solver for a while so the first frame looks settled. */
  warmup(steps: number): void {
    this.sim.seedVortexStreet();
    for (let i = 0; i < steps; i++) this.sim.step();
    for (let p = 0; p < this.count; p++) this.respawn(p, true);
    // Let the particles spread through the wake before anything is shown.
    for (let i = 0; i < 160; i++) {
      for (let s = 0; s < 4; s++) this.sim.step();
      this.advect(4);
    }
  }

  /**
   * Advance by the real time since the last frame. Runs about stepsPerSecond
   * solver steps per second, but never more than fits in budgetMs.
   */
  frame(dtMs: number, stepsPerSecond: number, budgetMs: number): number {
    const dt = Math.min(dtMs, 50) / 1000;
    let want = this.carry + stepsPerSecond * dt;
    const affordable = Math.max(1, Math.floor(budgetMs / this.msPerStep));
    let steps = Math.min(Math.floor(want), affordable);
    this.carry = Math.min(want - steps, 2);
    if (steps < 1) return 0;
    const t0 = now();
    for (let i = 0; i < steps; i++) this.sim.step();
    const per = (now() - t0) / steps;
    this.msPerStep = 0.8 * this.msPerStep + 0.2 * Math.max(per, 0.01);
    if (this.sim.unstable()) {
      this.sim.reset();
      this.sim.seedVortexStreet();
    }
    this.advect(steps);
    this.lastSteps = steps;
    return steps;
  }

  /** Stir along a pointer path given in canvas fractions (0 to 1), moved over one frame. */
  stir(x0: number, y0: number, x1: number, y1: number): void {
    const steps = this.lastSteps;
    const { nx, ny } = this.sim;
    const ax = x0 * nx;
    const ay = y0 * ny;
    const bx = x1 * nx;
    const by = y1 * ny;
    const len = Math.hypot(bx - ax, by - ay);
    if (len < 0.05) return;
    const speed = len / Math.max(1, steps);
    const vx = ((bx - ax) / len) * speed;
    const vy = ((by - ay) / len) * speed;
    const r = Math.max(2.5, this.sim.radius * 0.7);
    const samples = Math.max(1, Math.ceil(len / (r * 0.5)));
    for (let i = 1; i <= samples; i++) {
      const t = i / samples;
      this.sim.stir(ax + (bx - ax) * t, ay + (by - ay) * t, vx, vy, r);
    }
  }

  draw(ctx: Ctx2D): void {
    const { width, height, scaleX, scaleY, theme } = this;
    const sim = this.sim;
    this.paintField();
    ctx.clearRect(0, 0, width, height);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    // Lattice nodes sit at cell centres; shift by half a cell so they line up.
    ctx.drawImage(this.field, -0.5 * scaleX, -0.5 * scaleY, width, height);

    // Tracer trails, newest segment brightest, one stroke per age.
    const [tr, tg, tb] = theme.trail;
    ctx.lineCap = 'butt'; // round caps overlap at the joints and look beaded
    ctx.lineWidth = Math.min(1.25 * this.dpr, Math.max(0.75 * this.dpr, 0.25 * Math.min(scaleX, scaleY)));
    const head = this.frameNo % TRAIL;
    for (let age = 0; age < TRAIL - 1; age++) {
      const a = theme.trailAlpha * Math.pow(1 - age / (TRAIL - 1), 1.25);
      if (a < 0.01) continue;
      const i1 = (head - age + TRAIL * 2) % TRAIL;
      const i0 = (i1 - 1 + TRAIL) % TRAIL;
      ctx.strokeStyle = `rgba(${tr},${tg},${tb},${a.toFixed(3)})`;
      ctx.beginPath();
      for (let p = 0; p < this.count; p++) {
        if (this.fresh[p] <= age) continue; // older slots still hold the spawn point
        const b = p * TRAIL;
        const x0 = this.hx[b + i0];
        const y0 = this.hy[b + i0];
        const x1 = this.hx[b + i1];
        const y1 = this.hy[b + i1];
        ctx.moveTo(x0 * scaleX, y0 * scaleY);
        ctx.lineTo(x1 * scaleX, y1 * scaleY);
      }
      ctx.stroke();
    }

    // The cylinder.
    const [cr, cg, cb] = theme.cylinder;
    const [or, og, ob] = theme.outline;
    ctx.beginPath();
    ctx.ellipse(sim.cx * scaleX, sim.cy * scaleY, sim.radius * scaleX, sim.radius * scaleY, 0, 0, Math.PI * 2);
    ctx.fillStyle = `rgb(${cr},${cg},${cb})`;
    ctx.fill();
    ctx.lineWidth = 1.2 * this.dpr;
    ctx.strokeStyle = `rgba(${or},${og},${ob},0.55)`;
    ctx.stroke();
  }

  /** Colour the vorticity into the lattice-sized image and upload it. */
  paintField(): void {
    vorticityToRgba(this.sim, this.omega, this.image.data, this.theme);
    this.fieldCtx.putImageData(this.image, 0, 0);
  }

  private random(): number {
    // Small deterministic generator so the still image and tests are reproducible.
    this.seed = (this.seed * 1664525 + 1013904223) >>> 0;
    return this.seed / 4294967296;
  }

  private respawn(p: number, anywhere: boolean): void {
    const { nx, ny, cx, cy, radius } = this.sim;
    let x: number;
    let y: number;
    const roll = this.random();
    if (anywhere && roll < 0.55) {
      // Initial fill: spread over the wake so it is populated from the start.
      x = cx + radius + this.random() * (nx - 2 - cx - radius);
      y = cy + (this.random() * 2 - 1) * Math.min(ny * 0.45, 5 * radius);
    } else if (roll < 0.92) {
      // Smoke rake just upstream of the cylinder.
      x = cx - radius * (1.4 + this.random() * 1.6);
      y = cy + (this.random() * 2 - 1) * radius * 2.8;
    } else {
      // A few loose tracers in the wake band.
      x = cx + radius * 1.2 + this.random() * (nx - 2 - cx - radius * 1.2);
      y = cy + (this.random() * 2 - 1) * Math.min(ny * 0.45, 5 * radius);
    }
    x = Math.min(nx - 3, Math.max(1.5, x));
    y = Math.min(ny - 3, Math.max(1.5, y));
    this.px[p] = x;
    this.py[p] = y;
    const b = p * TRAIL;
    for (let i = 0; i < TRAIL; i++) {
      this.hx[b + i] = x;
      this.hy[b + i] = y;
    }
    this.fresh[p] = 0;
    this.life[p] = 300 + this.random() * 500;
    this.slow[p] = 0;
  }

  private velocity(x: number, y: number, out: Float32Array): void {
    const { nx, ux, uy } = this.sim;
    const i = Math.floor(x);
    const j = Math.floor(y);
    const fx = x - i;
    const fy = y - j;
    const k = j * nx + i;
    const w00 = (1 - fx) * (1 - fy);
    const w10 = fx * (1 - fy);
    const w01 = (1 - fx) * fy;
    const w11 = fx * fy;
    out[0] = ux[k] * w00 + ux[k + 1] * w10 + ux[k + nx] * w01 + ux[k + nx + 1] * w11;
    out[1] = uy[k] * w00 + uy[k + 1] * w10 + uy[k + nx] * w01 + uy[k + nx + 1] * w11;
  }

  private readonly v1 = new Float32Array(2);
  private readonly v2 = new Float32Array(2);

  private advect(steps: number): void {
    const { nx, ny, solid, u0 } = this.sim;
    this.frameNo++;
    const slot = this.frameNo % TRAIL;
    const v1 = this.v1;
    const v2 = this.v2;
    for (let p = 0; p < this.count; p++) {
      let x = this.px[p];
      let y = this.py[p];
      // Midpoint rule over the steps taken this frame.
      this.velocity(x, y, v1);
      const mx = x + 0.5 * steps * v1[0];
      const my = y + 0.5 * steps * v1[1];
      if (mx > 1 && mx < nx - 2 && my > 1 && my < ny - 2) {
        this.velocity(mx, my, v2);
        x += steps * v2[0];
        y += steps * v2[1];
      } else {
        x += steps * v1[0];
        y += steps * v1[1];
      }
      const speed = Math.hypot(v1[0], v1[1]);
      this.slow[p] = speed < 0.2 * u0 ? this.slow[p] + 1 : 0;
      this.life[p] -= 1;
      const out = x < 1 || x >= nx - 2 || y < 1 || y >= ny - 2;
      if (out || this.life[p] <= 0 || this.slow[p] > 90 || solid[Math.floor(y) * nx + Math.floor(x)]) {
        this.respawn(p, false);
        continue;
      }
      this.px[p] = x;
      this.py[p] = y;
      const b = p * TRAIL;
      this.hx[b + slot] = x;
      this.hy[b + slot] = y;
      if (this.fresh[p] < 255) this.fresh[p]++;
    }
  }
}

/**
 * Diverging colour map for vorticity: one hue per sense of rotation, opacity
 * rising with magnitude, fully transparent at zero so the page shows through.
 */
export function vorticityToRgba(
  sim: Lbm,
  omega: Float32Array,
  data: Uint8ClampedArray,
  theme: Pick<FlowTheme, 'positive' | 'negative' | 'fieldAlpha'>,
): void {
  sim.vorticity(omega);
  const scale = 1 / (1.4 * (sim.u0 / sim.radius));
  const dead = 0.08; // below this fraction of full scale, show nothing
  const [pr, pg, pb] = theme.positive;
  const [nr, ng, nb] = theme.negative;
  const maxA = 255 * theme.fieldAlpha;
  // Upstream of the cylinder the flow is irrotational; what little vorticity the
  // fixed inlet leaves there is an artefact, so fade it out.
  const { nx, cx, radius } = sim;
  const fade = new Float32Array(nx);
  const x0 = cx - 4 * radius;
  const x1 = cx - 1.5 * radius;
  for (let x = 0; x < nx; x++) {
    const t = Math.min(1, Math.max(0, (x - x0) / (x1 - x0)));
    fade[x] = t * t * (3 - 2 * t);
  }
  for (let k = 0, j = 0; k < omega.length; k++, j += 4) {
    const v = omega[k] * scale;
    const m = v < 0 ? -v : v;
    const a = (m <= dead ? 0 : m >= 1 ? 1 : Math.pow((m - dead) / (1 - dead), 0.85)) * fade[k % nx];
    if (v >= 0) {
      data[j] = pr;
      data[j + 1] = pg;
      data[j + 2] = pb;
    } else {
      data[j] = nr;
      data[j + 1] = ng;
      data[j + 2] = nb;
    }
    data[j + 3] = a * maxA;
  }
}

function now(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}
