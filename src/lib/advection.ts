// 1D linear advection of a pulse injected at the inlet of a column, c_t + a c_x = 0
// on 0 <= x <= 1, solved two ways with the same budget of unknowns:
//
//  * DGSEM: nodal discontinuous Galerkin on Legendre-Gauss-Lobatto nodes with
//    collocated quadrature (strong form), upwind numerical flux.
//  * Finite volumes: first-order upwind, or third-order WENO (Jiang and Shu).
//
// Both use classical RK4 with the same time step, so the comparison is about the
// spatial discretisation. The exact solution is c(x, t) = g(t - x / a).

export type FvScheme = 'upwind' | 'weno3';
export type PulseShape = 'smooth' | 'steep';

export interface DemoParams {
  degree: number; // DG polynomial degree N
  unknowns: number; // budget of unknowns for each method
  fv: FvScheme;
  pulse: PulseShape;
  frames?: number; // snapshots kept for playback
}

export interface DemoRun {
  degree: number;
  unknowns: number;
  fv: FvScheme;
  pulse: PulseShape;
  elements: number;
  dgUnknowns: number;
  fvUnknowns: number;
  steps: number;
  times: Float64Array;
  dgNodes: Float64Array;
  fvCenters: Float64Array;
  dgFrames: Float64Array[];
  fvFrames: Float64Array[];
  dgOutlet: Float64Array;
  fvOutlet: Float64Array;
  exactOutlet: Float64Array;
  dgError: number; // relative L2 error of the outlet signal over the whole run
  fvError: number;
  xi: Float64Array; // reference nodes on [-1, 1]
}

export const SPEED = 1;
export const END_TIME = 1.45;
export const MAX_DEGREE = 8;

/** Concentration fed into the inlet over time. */
export function pulse(shape: PulseShape, t: number): number {
  if (shape === 'smooth') {
    const s = (t - 0.18) / 0.04;
    return Math.exp(-0.5 * s * s);
  }
  const d = 0.004;
  return 0.5 * (Math.tanh((t - 0.1) / d) - Math.tanh((t - 0.3) / d));
}

export function exact(shape: PulseShape, x: number, t: number): number {
  return pulse(shape, t - x / SPEED);
}

/** Legendre-Gauss-Lobatto nodes (ascending) and weights on [-1, 1]. */
export function lgl(N: number): { x: Float64Array; w: Float64Array } {
  const n1 = N + 1;
  const x = new Float64Array(n1);
  const w = new Float64Array(n1);
  for (let i = 0; i < n1; i++) x[i] = -Math.cos((Math.PI * i) / N);
  const legendre = (xi: number): [number, number] => {
    let p0 = 1;
    let p1 = xi;
    for (let k = 2; k <= N; k++) {
      const p2 = ((2 * k - 1) * xi * p1 - (k - 1) * p0) / k;
      p0 = p1;
      p1 = p2;
    }
    return [p1, p0]; // P_N, P_{N-1}
  };
  for (let iter = 0; iter < 100; iter++) {
    let change = 0;
    for (let i = 1; i < N; i++) {
      const [pn, pm] = legendre(x[i]);
      const dx = (x[i] * pn - pm) / (n1 * pn);
      x[i] -= dx;
      change = Math.max(change, Math.abs(dx));
    }
    if (change < 1e-15) break;
  }
  x[0] = -1;
  x[N] = 1;
  for (let i = 0; i < n1; i++) {
    const [pn] = legendre(x[i]);
    w[i] = 2 / (N * n1 * pn * pn);
  }
  return { x, w };
}

function barycentricWeights(x: Float64Array): Float64Array {
  const n = x.length;
  const lam = new Float64Array(n);
  for (let j = 0; j < n; j++) {
    let p = 1;
    for (let k = 0; k < n; k++) if (k !== j) p *= x[j] - x[k];
    lam[j] = 1 / p;
  }
  return lam;
}

/** Nodal differentiation matrix, row-major: (D u)_i approximates u'(x_i). */
export function diffMatrix(x: Float64Array): Float64Array {
  const n = x.length;
  const lam = barycentricWeights(x);
  const D = new Float64Array(n * n);
  for (let i = 0; i < n; i++) {
    let diag = 0;
    for (let j = 0; j < n; j++) {
      if (j === i) continue;
      const v = lam[j] / lam[i] / (x[i] - x[j]);
      D[i * n + j] = v;
      diag -= v;
    }
    D[i * n + i] = diag;
  }
  return D;
}

/** Matrix that maps nodal values on x to the interpolating polynomial at targets, row-major. */
export function interpolationMatrix(x: Float64Array, targets: Float64Array): Float64Array {
  const n = x.length;
  const lam = barycentricWeights(x);
  const m = targets.length;
  const I = new Float64Array(m * n);
  for (let s = 0; s < m; s++) {
    const t = targets[s];
    const hit = x.findIndex((xj) => Math.abs(t - xj) < 1e-14);
    if (hit >= 0) {
      I[s * n + hit] = 1;
      continue;
    }
    let den = 0;
    for (let j = 0; j < n; j++) den += lam[j] / (t - x[j]);
    for (let j = 0; j < n; j++) I[s * n + j] = lam[j] / (t - x[j]) / den;
  }
  return I;
}

export function simulate(params: DemoParams): DemoRun {
  const N = Math.min(MAX_DEGREE, Math.max(1, Math.round(params.degree)));
  const M = Math.max(4, Math.round(params.unknowns));
  const F = Math.max(2, Math.round(params.frames ?? 241));
  const shape = params.pulse;
  const a = SPEED;
  const np = N + 1;
  const K = Math.max(1, Math.floor(M / np));
  const h = 1 / K;
  const dgN = K * np;
  const { x: xi, w } = lgl(N);
  const D = diffMatrix(xi);
  const dx = 1 / M;

  const dgNodes = new Float64Array(dgN);
  for (let e = 0; e < K; e++) for (let i = 0; i < np; i++) dgNodes[e * np + i] = e * h + ((xi[i] + 1) * h) / 2;
  const fvCenters = new Float64Array(M);
  for (let i = 0; i < M; i++) fvCenters[i] = (i + 0.5) * dx;

  // Same step for both methods, inside the RK4 stability limit of each.
  const dtMax = Math.min((0.5 * h) / (a * (2 * N + 1)), (0.5 * dx) / a);
  const interval = END_TIME / (F - 1);
  const sub = Math.max(1, Math.ceil(interval / dtMax));
  const dt = interval / sub;

  const dgRhs = (u: Float64Array, t: number, out: Float64Array): void => {
    const g = a * pulse(shape, t);
    const fac = -2 / h;
    for (let e = 0; e < K; e++) {
      const b = e * np;
      const fluxLeft = e === 0 ? g : a * u[b - 1]; // upwind: state from the left
      for (let i = 0; i < np; i++) {
        let s = 0;
        const row = i * np;
        for (let j = 0; j < np; j++) s += D[row + j] * u[b + j];
        s *= a;
        if (i === 0) s -= (fluxLeft - a * u[b]) / w[0];
        // On the right face the upwind flux is the element's own state: no correction.
        out[b + i] = fac * s;
      }
    }
  };

  const flux = new Float64Array(M + 1);
  const fvRhs = (c: Float64Array, t: number, out: Float64Array): void => {
    const g = pulse(shape, t);
    if (params.fv === 'upwind') {
      for (let i = 0; i < M; i++) {
        const left = i === 0 ? g : c[i - 1];
        out[i] = (-a * (c[i] - left)) / dx;
      }
      return;
    }
    flux[0] = a * g;
    for (let i = 0; i < M; i++) {
      const cm = i === 0 ? g : c[i - 1];
      const c0 = c[i];
      const cp = i === M - 1 ? c0 : c[i + 1];
      const p0 = -0.5 * cm + 1.5 * c0;
      const p1 = 0.5 * c0 + 0.5 * cp;
      const b0 = (c0 - cm) * (c0 - cm);
      const b1 = (cp - c0) * (cp - c0);
      const a0 = 1 / 3 / ((1e-6 + b0) * (1e-6 + b0));
      const a1 = 2 / 3 / ((1e-6 + b1) * (1e-6 + b1));
      flux[i + 1] = (a * (a0 * p0 + a1 * p1)) / (a0 + a1);
    }
    for (let i = 0; i < M; i++) out[i] = -(flux[i + 1] - flux[i]) / dx;
  };

  const rk4 = (
    rhs: (u: Float64Array, t: number, out: Float64Array) => void,
    n: number,
  ): ((u: Float64Array, t: number) => void) => {
    const k1 = new Float64Array(n);
    const k2 = new Float64Array(n);
    const k3 = new Float64Array(n);
    const k4 = new Float64Array(n);
    const tmp = new Float64Array(n);
    return (u, t) => {
      rhs(u, t, k1);
      for (let i = 0; i < n; i++) tmp[i] = u[i] + 0.5 * dt * k1[i];
      rhs(tmp, t + 0.5 * dt, k2);
      for (let i = 0; i < n; i++) tmp[i] = u[i] + 0.5 * dt * k2[i];
      rhs(tmp, t + 0.5 * dt, k3);
      for (let i = 0; i < n; i++) tmp[i] = u[i] + dt * k3[i];
      rhs(tmp, t + dt, k4);
      for (let i = 0; i < n; i++) u[i] += (dt / 6) * (k1[i] + 2 * k2[i] + 2 * k3[i] + k4[i]);
    };
  };

  const u = new Float64Array(dgN);
  const c = new Float64Array(M);
  const stepDg = rk4(dgRhs, dgN);
  const stepFv = rk4(fvRhs, M);

  const times = new Float64Array(F);
  const dgFrames: Float64Array[] = [];
  const fvFrames: Float64Array[] = [];
  const dgOutlet = new Float64Array(F);
  const fvOutlet = new Float64Array(F);
  const exactOutlet = new Float64Array(F);
  let t = 0;
  for (let f = 0; f < F; f++) {
    if (f > 0) {
      for (let s = 0; s < sub; s++) {
        stepDg(u, t);
        stepFv(c, t);
        t += dt;
      }
    }
    times[f] = t;
    dgFrames.push(u.slice());
    fvFrames.push(c.slice());
    dgOutlet[f] = u[dgN - 1];
    fvOutlet[f] = c[M - 1];
    exactOutlet[f] = exact(shape, 1, t);
  }

  let eDg = 0;
  let eFv = 0;
  let norm = 0;
  for (let f = 0; f < F; f++) {
    eDg += (dgOutlet[f] - exactOutlet[f]) ** 2;
    eFv += (fvOutlet[f] - exactOutlet[f]) ** 2;
    norm += exactOutlet[f] ** 2;
  }

  return {
    degree: N,
    unknowns: M,
    fv: params.fv,
    pulse: shape,
    elements: K,
    dgUnknowns: dgN,
    fvUnknowns: M,
    steps: (F - 1) * sub,
    times,
    dgNodes,
    fvCenters,
    dgFrames,
    fvFrames,
    dgOutlet,
    fvOutlet,
    exactOutlet,
    dgError: Math.sqrt(eDg / norm),
    fvError: Math.sqrt(eFv / norm),
    xi,
  };
}
