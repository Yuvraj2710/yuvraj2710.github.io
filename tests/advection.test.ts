import { test } from 'node:test';
import assert from 'node:assert/strict';
import { diffMatrix, interpolationMatrix, lgl, simulate, MAX_DEGREE } from '../src/lib/advection.ts';

const eoc = (coarse: number, fine: number): number => Math.log2(coarse / fine);

test('LGL quadrature is exact for polynomials up to degree 2N-1', () => {
  for (let N = 1; N <= MAX_DEGREE; N++) {
    const { x, w } = lgl(N);
    assert.equal(x[0], -1);
    assert.equal(x[N], 1);
    for (let k = 0; k <= 2 * N - 1; k++) {
      let q = 0;
      for (let i = 0; i <= N; i++) q += w[i] * x[i] ** k;
      const exact = k % 2 === 1 ? 0 : 2 / (k + 1);
      assert.ok(Math.abs(q - exact) < 1e-12, `N=${N}, k=${k}: ${q} vs ${exact}`);
    }
  }
});

test('differentiation matrix is exact for polynomials up to degree N', () => {
  for (let N = 1; N <= MAX_DEGREE; N++) {
    const { x } = lgl(N);
    const D = diffMatrix(x);
    for (let k = 0; k <= N; k++) {
      for (let i = 0; i <= N; i++) {
        let d = 0;
        for (let j = 0; j <= N; j++) d += D[i * (N + 1) + j] * x[j] ** k;
        const exact = k === 0 ? 0 : k * x[i] ** (k - 1);
        assert.ok(Math.abs(d - exact) < 1e-10, `N=${N}, k=${k}, i=${i}`);
      }
    }
  }
});

test('interpolation matrix reproduces polynomials of degree N', () => {
  const N = 5;
  const { x } = lgl(N);
  const targets = new Float64Array([-0.93, -0.4, 0, 0.123, 0.77, 1]);
  const I = interpolationMatrix(x, targets);
  const p = (t: number): number => 1 - 2 * t + 0.5 * t ** 3 + t ** 5;
  targets.forEach((t, s) => {
    let v = 0;
    for (let j = 0; j <= N; j++) v += I[s * (N + 1) + j] * p(x[j]);
    assert.ok(Math.abs(v - p(t)) < 1e-12);
  });
});

test('DGSEM converges at about order N+1 on the smooth pulse', () => {
  const N = 3;
  const e = [8, 16, 32].map((K) => simulate({ degree: N, unknowns: K * (N + 1), fv: 'upwind', pulse: 'smooth' }).dgError);
  assert.ok(e[0] > e[1] && e[1] > e[2], `errors should fall: ${e}`);
  assert.ok(eoc(e[1], e[2]) > 3.3, `observed order ${eoc(e[1], e[2]).toFixed(2)}`);
});

test('first-order upwind converges at no better than first order', () => {
  const e = [256, 512, 1024].map((M) => simulate({ degree: 1, unknowns: M, fv: 'upwind', pulse: 'smooth' }).fvError);
  const order = eoc(e[1], e[2]);
  assert.ok(order > 0.5 && order < 1.2, `observed order ${order.toFixed(2)}`);
});

test('WENO3 converges faster than upwind on the smooth pulse', () => {
  const e = [128, 256, 512].map((M) => simulate({ degree: 1, unknowns: M, fv: 'weno3', pulse: 'smooth' }).fvError);
  const order = eoc(e[1], e[2]);
  assert.ok(order > 1.2 && order < 3.5, `observed order ${order.toFixed(2)}`);
});

test('at 64 unknowns, DG with N=4 beats both finite volume schemes on the smooth pulse', () => {
  const up = simulate({ degree: 4, unknowns: 64, fv: 'upwind', pulse: 'smooth' });
  const we = simulate({ degree: 4, unknowns: 64, fv: 'weno3', pulse: 'smooth' });
  assert.ok(up.dgUnknowns <= 64);
  assert.ok(up.dgError < up.fvError / 10, `dg ${up.dgError}, upwind ${up.fvError}`);
  assert.ok(we.dgError < we.fvError / 5, `dg ${we.dgError}, weno3 ${we.fvError}`);
});

test('every demo setting stays bounded', () => {
  for (const pulse of ['smooth', 'steep'] as const) {
    for (const fv of ['upwind', 'weno3'] as const) {
      for (const unknowns of [32, 64, 128]) {
        for (let degree = 1; degree <= MAX_DEGREE; degree++) {
          const run = simulate({ degree, unknowns, fv, pulse });
          for (const frame of [...run.dgFrames, ...run.fvFrames]) {
            for (const v of frame) assert.ok(Number.isFinite(v) && Math.abs(v) < 2, `${pulse} ${fv} ${unknowns} N=${degree}: ${v}`);
          }
        }
      }
    }
  }
});
