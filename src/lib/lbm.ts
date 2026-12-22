// D2Q9 lattice Boltzmann solver for flow past a cylinder in a channel.
//
// BGK collision with a Smagorinsky subgrid model (Hou et al. 1996), which keeps
// the solver stable when visitors stir the flow. Fused pull-streaming and
// collision, half-way bounce-back on the cylinder, a fixed free-stream inlet,
// a zero-gradient outlet, and periodic top and bottom edges (ghost rows).
//
// Plain TypeScript with no DOM access: the same code runs in the browser worker,
// in the Node tests and in the script that renders the still image.

export interface LbmConfig {
  nx: number; // lattice width (streamwise)
  ny: number; // lattice height
  cx: number; // cylinder centre, lattice units
  cy: number;
  radius: number; // cylinder radius, lattice units
  u0?: number; // inflow speed in lattice units per step (default 0.1)
  re?: number; // Reynolds number based on the diameter (default 150)
  smagorinsky?: number; // Smagorinsky constant, 0 turns the model off (default 0.12)
}

// Direction order: rest, E, N, W, S, NE, NW, SW, SE (y grows with the row index).
export const EX = [0, 1, 0, -1, 0, 1, -1, -1, 1];
export const EY = [0, 0, 1, 0, -1, 1, 1, -1, -1];
export const WEIGHTS = [4 / 9, 1 / 9, 1 / 9, 1 / 9, 1 / 9, 1 / 36, 1 / 36, 1 / 36, 1 / 36];

export class Lbm {
  readonly nx: number;
  readonly ny: number;
  readonly n: number;
  readonly cx: number;
  readonly cy: number;
  readonly radius: number;
  readonly u0: number;
  readonly re: number;
  readonly tau0: number;
  readonly nu: number;
  /** 18 * sqrt(2) * C_s^2, the constant in the Smagorinsky relaxation time. */
  readonly smag: number;
  /** Post-collision populations, layout f[d * n + k] with k = y * nx + x. */
  f: Float32Array;
  private g: Float32Array;
  readonly solid: Uint8Array;
  /** Fluid cells with a solid neighbour: only these need bounce-back checks. */
  readonly wall: Uint8Array;
  readonly rho: Float32Array;
  readonly ux: Float32Array;
  readonly uy: Float32Array;
  private readonly scratch: Float32Array;
  steps = 0;

  constructor(cfg: LbmConfig) {
    this.nx = Math.max(8, Math.round(cfg.nx));
    this.ny = Math.max(8, Math.round(cfg.ny));
    this.n = this.nx * this.ny;
    this.cx = cfg.cx;
    this.cy = cfg.cy;
    this.radius = cfg.radius;
    this.u0 = cfg.u0 ?? 0.1;
    this.re = cfg.re ?? 150;
    this.nu = (this.u0 * 2 * this.radius) / this.re;
    this.tau0 = 3 * this.nu + 0.5;
    const cs = cfg.smagorinsky ?? 0.12;
    this.smag = 18 * Math.SQRT2 * cs * cs;

    const n = this.n;
    this.f = new Float32Array(9 * n);
    this.g = new Float32Array(9 * n);
    this.solid = new Uint8Array(n);
    this.wall = new Uint8Array(n);
    this.rho = new Float32Array(n);
    this.ux = new Float32Array(n);
    this.uy = new Float32Array(n);
    this.scratch = new Float32Array(n);

    const { nx, ny } = this;
    const r2 = this.radius * this.radius;
    for (let y = 0; y < ny; y++) {
      for (let x = 0; x < nx; x++) {
        const dx = x - this.cx;
        const dy = y - this.cy;
        if (dx * dx + dy * dy <= r2) this.solid[y * nx + x] = 1;
      }
    }
    for (let y = 1; y < ny - 1; y++) {
      for (let x = 1; x < nx - 1; x++) {
        const k = y * nx + x;
        if (this.solid[k]) continue;
        let near = 0;
        for (let d = 1; d < 9; d++) near |= this.solid[k - EX[d] - EY[d] * nx];
        this.wall[k] = near;
      }
    }
    this.reset();
  }

  /** Uniform free stream everywhere, plus a small kick behind the cylinder to start shedding early. */
  reset(): void {
    const { nx, ny, u0, radius } = this;
    for (let y = 0; y < ny; y++) {
      for (let x = 0; x < nx; x++) {
        const k = y * nx + x;
        let vx = this.solid[k] ? 0 : u0;
        let vy = 0;
        if (!this.solid[k]) {
          const dx = (x - (this.cx + 2.5 * radius)) / (1.5 * radius);
          const dy = (y - this.cy) / (1.5 * radius);
          vy = 0.35 * u0 * Math.exp(-(dx * dx + dy * dy));
        }
        this.setEquilibrium(k, 1, vx, vy);
      }
    }
    this.g.set(this.f);
    this.steps = 0;
  }

  /** Superimpose a row of staggered vortices in the wake, so the street is visible from the first frame. */
  seedVortexStreet(): void {
    const { nx, ny, u0, radius } = this;
    const d = 2 * radius;
    const spacing = 4.4 * d; // streamwise distance between same-sign vortices
    const offset = 0.55 * d; // distance of each row from the centreline
    const core = 0.75 * radius;
    const strength = 1.6 * u0 * core; // circulation scale
    const vortices: Array<[number, number, number]> = [];
    for (let x0 = this.cx + 1.2 * d, i = 0; x0 < nx + spacing; x0 += spacing / 2, i++) {
      const sign = i % 2 === 0 ? 1 : -1;
      vortices.push([x0, this.cy + sign * offset, sign]);
    }
    for (let y = 1; y < ny - 1; y++) {
      for (let x = 1; x < nx - 1; x++) {
        const k = y * nx + x;
        if (this.solid[k]) continue;
        let vx = this.ux[k] || u0;
        let vy = this.uy[k];
        for (const [x0, y0, s] of vortices) {
          const rx = x - x0;
          const ry = y - y0;
          const rr = rx * rx + ry * ry;
          const fall = Math.exp(-rr / (core * core));
          vx += (s * strength * -ry * fall) / (core * core);
          vy += (s * strength * rx * fall) / (core * core);
        }
        const speed = Math.hypot(vx, vy);
        if (speed > 0.16) {
          vx *= 0.16 / speed;
          vy *= 0.16 / speed;
        }
        this.setEquilibrium(k, 1, vx, vy);
      }
    }
    this.g.set(this.f);
  }

  private setEquilibrium(k: number, rho: number, vx: number, vy: number): void {
    const n = this.n;
    const usq = 1.5 * (vx * vx + vy * vy);
    for (let d = 0; d < 9; d++) {
      const eu = EX[d] * vx + EY[d] * vy;
      this.f[d * n + k] = WEIGHTS[d] * rho * (1 + 3 * eu + 4.5 * eu * eu - usq);
    }
    this.rho[k] = rho;
    this.ux[k] = vx;
    this.uy[k] = vy;
  }

  /**
   * Drag the fluid near a point towards a velocity, falling off over the radius.
   * Shifts each population by the change in its equilibrium, so the stress
   * (non-equilibrium part) is kept.
   */
  stir(px: number, py: number, vx: number, vy: number, radius: number): void {
    const { nx, ny, n } = this;
    const f = this.f;
    const speed = Math.hypot(vx, vy);
    const cap = 0.12;
    if (speed > cap) {
      vx *= cap / speed;
      vy *= cap / speed;
    }
    const x0 = Math.max(1, Math.floor(px - radius));
    const x1 = Math.min(nx - 2, Math.ceil(px + radius));
    const y0 = Math.max(1, Math.floor(py - radius));
    const y1 = Math.min(ny - 2, Math.ceil(py + radius));
    const r2 = radius * radius;
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const k = y * nx + x;
        if (this.solid[k]) continue;
        const dx = x - px;
        const dy = y - py;
        const dd = dx * dx + dy * dy;
        if (dd > r2) continue;
        const wgt = 0.5 * (1 - dd / r2);
        let rho = 0;
        let mx = 0;
        let my = 0;
        for (let d = 0; d < 9; d++) {
          const v = f[d * n + k];
          rho += v;
          mx += EX[d] * v;
          my += EY[d] * v;
        }
        const ox = mx / rho;
        const oy = my / rho;
        const tx = ox + wgt * (vx - ox);
        const ty = oy + wgt * (vy - oy);
        const usqOld = 1.5 * (ox * ox + oy * oy);
        const usqNew = 1.5 * (tx * tx + ty * ty);
        for (let d = 0; d < 9; d++) {
          const euOld = EX[d] * ox + EY[d] * oy;
          const euNew = EX[d] * tx + EY[d] * ty;
          const feqOld = 1 + 3 * euOld + 4.5 * euOld * euOld - usqOld;
          const feqNew = 1 + 3 * euNew + 4.5 * euNew * euNew - usqNew;
          f[d * n + k] += WEIGHTS[d] * rho * (feqNew - feqOld);
        }
      }
    }
  }

  /** Advance the flow by one time step. */
  step(): void {
    const nx = this.nx;
    const ny = this.ny;
    const n = this.n;
    const f = this.f;
    const g = this.g;
    const solid = this.solid;
    const wall = this.wall;
    const rhoA = this.rho;
    const uxA = this.ux;
    const uyA = this.uy;
    const tau0 = this.tau0;
    const smag = this.smag;
    const tau0sq = tau0 * tau0;
    const omega0 = 1 / tau0;
    const n1 = n;
    const n2 = 2 * n;
    const n3 = 3 * n;
    const n4 = 4 * n;
    const n5 = 5 * n;
    const n6 = 6 * n;
    const n7 = 7 * n;
    const n8 = 8 * n;

    // Periodic top and bottom: the ghost rows mirror the opposite interior rows.
    const top = (ny - 2) * nx;
    const bottom = (ny - 1) * nx;
    for (let d = 0; d < 9; d++) {
      const o = d * n;
      f.copyWithin(o, o + top, o + top + nx);
      f.copyWithin(o + bottom, o + nx, o + 2 * nx);
    }

    for (let y = 1; y < ny - 1; y++) {
      let k = y * nx + 1;
      for (let x = 1; x < nx - 1; x++, k++) {
        if (solid[k]) continue;
        // Pull the populations that stream into this cell.
        const f0 = f[k];
        let f1 = f[n1 + k - 1];
        let f2 = f[n2 + k - nx];
        let f3 = f[n3 + k + 1];
        let f4 = f[n4 + k + nx];
        let f5 = f[n5 + k - nx - 1];
        let f6 = f[n6 + k - nx + 1];
        let f7 = f[n7 + k + nx + 1];
        let f8 = f[n8 + k + nx - 1];
        if (wall[k]) {
          // Half-way bounce-back: a population that would come from inside the
          // cylinder is the one this cell sent towards it in the last step.
          if (solid[k - 1]) f1 = f[n3 + k];
          if (solid[k - nx]) f2 = f[n4 + k];
          if (solid[k + 1]) f3 = f[n1 + k];
          if (solid[k + nx]) f4 = f[n2 + k];
          if (solid[k - nx - 1]) f5 = f[n7 + k];
          if (solid[k - nx + 1]) f6 = f[n8 + k];
          if (solid[k + nx + 1]) f7 = f[n5 + k];
          if (solid[k + nx - 1]) f8 = f[n6 + k];
        }

        const rho = f0 + f1 + f2 + f3 + f4 + f5 + f6 + f7 + f8;
        const ir = 1 / rho;
        const vx = (f1 - f3 + f5 - f6 - f7 + f8) * ir;
        const vy = (f2 - f4 + f5 + f6 - f7 - f8) * ir;

        const usq = 1.5 * (vx * vx + vy * vy);
        const r9 = rho * (1 / 9);
        const r36 = rho * (1 / 36);
        const a = vx + vy;
        const b = vy - vx;
        const e0 = rho * (4 / 9) * (1 - usq);
        const e1 = r9 * (1 + 3 * vx + 4.5 * vx * vx - usq);
        const e2 = r9 * (1 + 3 * vy + 4.5 * vy * vy - usq);
        const e3 = r9 * (1 - 3 * vx + 4.5 * vx * vx - usq);
        const e4 = r9 * (1 - 3 * vy + 4.5 * vy * vy - usq);
        const e5 = r36 * (1 + 3 * a + 4.5 * a * a - usq);
        const e6 = r36 * (1 + 3 * b + 4.5 * b * b - usq);
        const e7 = r36 * (1 - 3 * a + 4.5 * a * a - usq);
        const e8 = r36 * (1 - 3 * b + 4.5 * b * b - usq);

        const q0 = f0 - e0;
        const q1 = f1 - e1;
        const q2 = f2 - e2;
        const q3 = f3 - e3;
        const q4 = f4 - e4;
        const q5 = f5 - e5;
        const q6 = f6 - e6;
        const q7 = f7 - e7;
        const q8 = f8 - e8;

        let omega = omega0;
        if (smag > 0) {
          // Non-equilibrium momentum flux gives the local strain rate.
          const pxx = q1 + q3 + q5 + q6 + q7 + q8;
          const pyy = q2 + q4 + q5 + q6 + q7 + q8;
          const pxy = q5 - q6 + q7 - q8;
          const pi = Math.sqrt(pxx * pxx + pyy * pyy + 2 * pxy * pxy);
          omega = 2 / (tau0 + Math.sqrt(tau0sq + smag * pi * ir));
        }

        g[k] = f0 - omega * q0;
        g[n1 + k] = f1 - omega * q1;
        g[n2 + k] = f2 - omega * q2;
        g[n3 + k] = f3 - omega * q3;
        g[n4 + k] = f4 - omega * q4;
        g[n5 + k] = f5 - omega * q5;
        g[n6 + k] = f6 - omega * q6;
        g[n7 + k] = f7 - omega * q7;
        g[n8 + k] = f8 - omega * q8;
        rhoA[k] = rho;
        uxA[k] = vx;
        uyA[k] = vy;
      }
    }

    // Zero-gradient outlet: copy the last interior column.
    for (let y = 1; y < ny - 1; y++) {
      const k = y * nx + nx - 1;
      for (let d = 0; d < 9; d++) g[d * n + k] = g[d * n + k - 1];
      rhoA[k] = rhoA[k - 1];
      uxA[k] = uxA[k - 1];
      uyA[k] = uyA[k - 1];
    }
    for (const a of [rhoA, uxA, uyA]) {
      a.copyWithin(0, top, top + nx);
      a.copyWithin(bottom, nx, 2 * nx);
    }

    this.f = g;
    this.g = f;
    this.steps++;
  }

  /** True if the state has blown up (NaN or runaway speed); callers reset on this. */
  unstable(): boolean {
    const { ux, uy, n } = this;
    for (let k = 0; k < n; k += 97) {
      const v = ux[k] * ux[k] + uy[k] * uy[k];
      if (!(v < 0.25)) return true;
    }
    return false;
  }

  /**
   * Vorticity (curl of the velocity) by central differences, then a 3x3 box
   * filter, written into out. The filter is for display only: it hides
   * grid-scale noise from the staircase cylinder.
   */
  vorticity(out: Float32Array): void {
    const { nx, ny, ux, uy, solid } = this;
    const raw = this.scratch;
    raw.fill(0);
    for (let y = 1; y < ny - 1; y++) {
      let k = y * nx + 1;
      for (let x = 1; x < nx - 1; x++, k++) {
        if (solid[k]) continue;
        raw[k] = 0.5 * (uy[k + 1] - uy[k - 1] - (ux[k + nx] - ux[k - nx]));
      }
    }
    // Horizontal pass into out, vertical pass back into raw, then copy.
    out.fill(0);
    for (let y = 1; y < ny - 1; y++) {
      let k = y * nx + 1;
      for (let x = 1; x < nx - 1; x++, k++) out[k] = (raw[k - 1] + raw[k] + raw[k + 1]) / 3;
    }
    raw.fill(0);
    for (let y = 2; y < ny - 2; y++) {
      let k = y * nx + 1;
      for (let x = 1; x < nx - 1; x++, k++) raw[k] = solid[k] ? 0 : (out[k - nx] + out[k] + out[k + nx]) / 3;
    }
    out.set(raw);
  }
}
