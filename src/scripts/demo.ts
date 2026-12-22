// Interactive comparison of DGSEM and finite volumes on a 1D advection toy problem.
// Two plots: the concentration along the column at the current time, and the
// outlet signal over time. Hover or focus a plot for a crosshair readout.

import {
  END_TIME,
  exact,
  interpolationMatrix,
  simulate,
  type DemoRun,
  type FvScheme,
  type PulseShape,
} from '../lib/advection.ts';

const PLAY_MS = 7000;
const HOLD_MS = 1600; // pause on the finished run before looping
const STATIC_T = 0.75; // profile time shown when not animating (pulse mid-column)
const SAMPLES = 12; // points per DG element when drawing the polynomial

type PlotName = 'profile' | 'outlet';

interface Plot {
  name: PlotName;
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  tip: HTMLElement;
  w: number;
  h: number;
  xMin: number;
  xMax: number;
}

const Y_MIN = -0.25;
const Y_MAX = 1.25;
const M = { l: 34, r: 10, t: 10, b: 26 };

const root = document.querySelector<HTMLElement>('[data-demo]');
if (root) init(root);

function init(root: HTMLElement): void {
  const q = <T extends Element>(sel: string): T => root.querySelector<T>(sel) as T;
  const degree = q<HTMLInputElement>('[data-in="degree"]');
  const degreeOut = q<HTMLOutputElement>('[data-out="degree"]');
  const play = q<HTMLButtonElement>('[data-play]');
  const playLabel = play.querySelector<HTMLElement>('[data-label]');
  const restart = q<HTMLButtonElement>('[data-restart]');
  const timeOut = q<HTMLElement>('[data-time]');
  const dgSize = q<HTMLElement>('[data-dg-size]');
  const fvSize = q<HTMLElement>('[data-fv-size]');
  const dgErr = q<HTMLElement>('[data-dg-error]');
  const fvErr = q<HTMLElement>('[data-fv-error]');
  const fvName = root.querySelectorAll<HTMLElement>('[data-fv-name]');
  const live = q<HTMLElement>('[data-live]');
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;

  const state = {
    degree: Number(degree.value),
    unknowns: Number(q<HTMLInputElement>('input[name="unknowns"]:checked').value),
    fv: q<HTMLInputElement>('input[name="fv"]:checked').value as FvScheme,
    pulse: q<HTMLInputElement>('input[name="pulse"]:checked').value as PulseShape,
  };

  let run: DemoRun;
  let interp: Float64Array;
  let progress = 0; // 0 to 1 through the run
  let playing = false;
  let seen = false;
  let visible = false;
  let lastT = 0;
  let holdUntil = 0;
  // Static view (reduced motion, or a finished run): the profile shows the pulse
  // mid-column while the outlet plot shows the whole run.
  let staticView = reduce;
  const hover: Record<PlotName, number | null> = { profile: null, outlet: null };

  const makePlot = (name: PlotName, xMin: number, xMax: number): Plot => {
    const canvas = q<HTMLCanvasElement>(`[data-plot="${name}"]`);
    const tip = q<HTMLElement>(`[data-tip="${name}"]`);
    return { name, canvas, ctx: canvas.getContext('2d')!, tip, w: 0, h: 0, xMin, xMax };
  };
  const plots = { profile: makePlot('profile', 0, 1), outlet: makePlot('outlet', 0, END_TIME) };

  let colors = readColors();
  function readColors() {
    const cs = getComputedStyle(root);
    const v = (name: string): string => cs.getPropertyValue(name).trim();
    return { dg: v('--dg'), fv: v('--fv'), ink2: v('--ink-2'), ink3: v('--ink-3'), grid: v('--grid'), axis: v('--axis'), font: v('--font-mono') };
  }

  const compute = (): void => {
    run = simulate({ degree: state.degree, unknowns: state.unknowns, fv: state.fv, pulse: state.pulse });
    const targets = new Float64Array(SAMPLES);
    for (let s = 0; s < SAMPLES; s++) targets[s] = -1 + (2 * s) / (SAMPLES - 1);
    interp = interpolationMatrix(run.xi, targets);
    const fvLabel = state.fv === 'weno3' ? 'WENO3' : 'upwind';
    dgSize.textContent = `${run.elements} elements × ${run.degree + 1} nodes = ${run.dgUnknowns} unknowns`;
    fvSize.textContent = `${run.fvUnknowns} cells`;
    dgErr.textContent = formatError(run.dgError);
    fvErr.textContent = formatError(run.fvError);
    fvName.forEach((el) => (el.textContent = `Finite volumes (${fvLabel})`));
    live.textContent = `Polynomial degree ${run.degree}. Outlet error: DG ${formatError(run.dgError)}, finite volumes ${formatError(run.fvError)}.`;
  };

  // Frame interpolation for smooth playback.
  const at = (p: number): { t: number; i0: number; i1: number; a: number } => {
    const F = run.times.length;
    const fi = Math.min(F - 1, Math.max(0, p * (F - 1)));
    const i0 = Math.floor(fi);
    const i1 = Math.min(F - 1, i0 + 1);
    const a = fi - i0;
    return { t: run.times[i0] * (1 - a) + run.times[i1] * a, i0, i1, a };
  };
  const lerpFrame = (frames: Float64Array[], i0: number, i1: number, a: number, k: number): number =>
    frames[i0][k] * (1 - a) + frames[i1][k] * a;

  const X = (p: Plot, x: number): number => M.l + ((x - p.xMin) / (p.xMax - p.xMin)) * (p.w - M.l - M.r);
  const Y = (p: Plot, y: number): number => M.t + (1 - (y - Y_MIN) / (Y_MAX - Y_MIN)) * (p.h - M.t - M.b);
  const invX = (p: Plot, px: number): number => p.xMin + ((px - M.l) / (p.w - M.l - M.r)) * (p.xMax - p.xMin);

  const size = (p: Plot): void => {
    const r = p.canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    p.w = r.width;
    p.h = r.height;
    p.canvas.width = Math.round(r.width * dpr);
    p.canvas.height = Math.round(r.height * dpr);
    p.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };

  const frameAxes = (p: Plot, xticks: Array<[number, string]>): void => {
    const c = p.ctx;
    c.clearRect(0, 0, p.w, p.h);
    c.lineWidth = 1;
    c.font = `11px ${colors.font}`;
    c.textBaseline = 'middle';
    c.textAlign = 'right';
    for (const y of [0, 0.5, 1]) {
      c.strokeStyle = y === 0 ? colors.axis : colors.grid;
      c.beginPath();
      c.moveTo(M.l, Math.round(Y(p, y)) + 0.5);
      c.lineTo(p.w - M.r, Math.round(Y(p, y)) + 0.5);
      c.stroke();
      c.fillStyle = colors.ink3;
      c.fillText(y.toFixed(1), M.l - 6, Y(p, y));
    }
    c.textBaseline = 'top';
    xticks.forEach(([x, text], i) => {
      c.textAlign = i === 0 ? 'left' : i === xticks.length - 1 ? 'right' : 'center';
      c.fillStyle = colors.ink3;
      c.fillText(text, X(p, x), p.h - M.b + 8);
    });
  };

  const line = (c: CanvasRenderingContext2D, color: string, width: number, dash: number[] = []): void => {
    c.strokeStyle = color;
    c.lineWidth = width;
    c.lineJoin = 'round';
    c.lineCap = 'round';
    c.setLineDash(dash);
    c.stroke();
    c.setLineDash([]);
  };

  const clip = (p: Plot): void => {
    p.ctx.save();
    p.ctx.beginPath();
    p.ctx.rect(M.l, M.t - 4, p.w - M.l - M.r, p.h - M.t - M.b + 8);
    p.ctx.clip();
  };

  // DG value anywhere in the column at the current frame.
  const dgValueAt = (x: number, i0: number, i1: number, a: number): number => {
    const np = run.degree + 1;
    const K = run.elements;
    const e = Math.min(K - 1, Math.floor(x * K));
    const xi = 2 * (x * K - e) - 1;
    const I = interpolationMatrix(run.xi, new Float64Array([xi]));
    let v = 0;
    for (let j = 0; j < np; j++) v += I[j] * lerpFrame(run.dgFrames, i0, i1, a, e * np + j);
    return v;
  };

  const drawProfile = (): void => {
    const p = plots.profile;
    const c = p.ctx;
    const { t, i0, i1, a } = at(staticView ? STATIC_T / END_TIME : progress);
    frameAxes(p, [
      [0, 'inlet'],
      [0.5, 'x = 0.5'],
      [1, 'outlet'],
    ]);
    clip(p);
    // Exact solution: reference line.
    c.beginPath();
    for (let s = 0; s <= 240; s++) {
      const x = s / 240;
      const px = X(p, x);
      const py = Y(p, exact(run.pulse, x, t));
      if (s === 0) c.moveTo(px, py);
      else c.lineTo(px, py);
    }
    line(c, colors.ink2, 1.5, [6, 4]);
    // Finite volumes: cell averages as steps.
    const Mc = run.fvUnknowns;
    c.beginPath();
    for (let i = 0; i < Mc; i++) {
      const v = lerpFrame(run.fvFrames, i0, i1, a, i);
      const y = Y(p, v);
      if (i === 0) c.moveTo(X(p, 0), y);
      else c.lineTo(X(p, i / Mc), y);
      c.lineTo(X(p, (i + 1) / Mc), y);
    }
    line(c, colors.fv, 2);
    // DG: the polynomial in each element, drawn separately so jumps between elements show.
    const np = run.degree + 1;
    const K = run.elements;
    const h = 1 / K;
    c.beginPath();
    for (let e = 0; e < K; e++) {
      for (let s = 0; s < SAMPLES; s++) {
        let v = 0;
        for (let j = 0; j < np; j++) v += interp[s * np + j] * lerpFrame(run.dgFrames, i0, i1, a, e * np + j);
        const x = e * h + (s / (SAMPLES - 1)) * h;
        if (s === 0) c.moveTo(X(p, x), Y(p, v));
        else c.lineTo(X(p, x), Y(p, v));
      }
    }
    line(c, colors.dg, 2);
    c.restore();
    // Element boundaries as a rug on the baseline.
    c.strokeStyle = colors.dg;
    c.globalAlpha = 0.7;
    c.lineWidth = 1;
    c.beginPath();
    for (let e = 0; e <= K; e++) {
      const x = Math.round(X(p, e * h)) + 0.5;
      c.moveTo(x, p.h - M.b);
      c.lineTo(x, p.h - M.b - 5);
    }
    c.stroke();
    c.globalAlpha = 1;
    timeOut.textContent = t.toFixed(2);
    crosshair(p, (x) => [
      ['Exact', exact(run.pulse, x, t), null],
      ['DG', dgValueAt(x, i0, i1, a), colors.dg],
      ['FV', lerpFrame(run.fvFrames, i0, i1, a, Math.min(Mc - 1, Math.floor(x * Mc))), colors.fv],
    ], `x = ${hover.profile?.toFixed(2)}`);
  };

  const drawOutlet = (): void => {
    const p = plots.outlet;
    const c = p.ctx;
    const { t, i0, a } = at(progress);
    const F = run.times.length;
    frameAxes(p, [
      [0, 't = 0'],
      [0.5, '0.5'],
      [1, '1.0'],
      [END_TIME, END_TIME.toFixed(2)],
    ]);
    clip(p);
    c.beginPath();
    for (let f = 0; f < F; f++) {
      const px = X(p, run.times[f]);
      const py = Y(p, run.exactOutlet[f]);
      if (f === 0) c.moveTo(px, py);
      else c.lineTo(px, py);
    }
    line(c, colors.ink2, 1.5, [6, 4]);
    const upTo = (series: Float64Array, color: string): void => {
      c.beginPath();
      for (let f = 0; f <= i0; f++) {
        const px = X(p, run.times[f]);
        const py = Y(p, series[f]);
        if (f === 0) c.moveTo(px, py);
        else c.lineTo(px, py);
      }
      if (i0 < F - 1) c.lineTo(X(p, t), Y(p, series[i0] * (1 - a) + series[i0 + 1] * a));
      line(c, color, 2);
    };
    upTo(run.fvOutlet, colors.fv);
    upTo(run.dgOutlet, colors.dg);
    c.restore();
    if (progress < 1) {
      c.strokeStyle = colors.ink3;
      c.lineWidth = 1;
      c.beginPath();
      c.moveTo(Math.round(X(p, t)) + 0.5, M.t);
      c.lineTo(Math.round(X(p, t)) + 0.5, p.h - M.b);
      c.stroke();
    }
    crosshair(p, (time) => {
      const f = Math.round((Math.min(time, t) / END_TIME) * (F - 1));
      return [
        ['Exact', run.exactOutlet[f], null],
        ['DG', run.dgOutlet[f], colors.dg],
        ['FV', run.fvOutlet[f], colors.fv],
      ];
    }, `t = ${hover.outlet?.toFixed(2)}`);
  };

  // Crosshair and tooltip; text stays in text colours, a short line key carries identity.
  type Row = [string, number, string | null];
  const crosshair = (p: Plot, rows: (x: number) => Row[], title: string): void => {
    const x = hover[p.name];
    if (x === null) {
      p.tip.hidden = true;
      return;
    }
    const c = p.ctx;
    const px = Math.round(X(p, x)) + 0.5;
    c.strokeStyle = colors.ink3;
    c.lineWidth = 1;
    c.beginPath();
    c.moveTo(px, M.t);
    c.lineTo(px, p.h - M.b);
    c.stroke();
    const data = rows(x);
    p.tip.replaceChildren();
    const head = document.createElement('div');
    head.className = 'tip-title';
    head.textContent = title;
    p.tip.append(head);
    for (const [name, value, color] of data) {
      const row = document.createElement('div');
      row.className = 'tip-row';
      const key = document.createElement('span');
      key.className = color ? 'key' : 'key key-exact';
      if (color) key.style.background = color;
      const val = document.createElement('strong');
      val.textContent = value.toFixed(3);
      const label = document.createElement('span');
      label.textContent = name;
      row.append(key, val, label);
      p.tip.append(row);
    }
    p.tip.hidden = false;
    const left = Math.min(p.w - p.tip.offsetWidth - 4, Math.max(4, px + 12));
    p.tip.style.transform = `translate(${left}px, ${M.t}px)`;
  };

  const draw = (): void => {
    drawProfile();
    drawOutlet();
  };

  const setPlaying = (on: boolean): void => {
    const was = playing;
    playing = on;
    if (on) staticView = false;
    if (playLabel) playLabel.textContent = on ? 'Pause' : progress >= 1 && !staticView ? 'Replay' : 'Play';
    play.dataset.state = on ? 'running' : 'paused';
    if (on && !was) {
      lastT = performance.now();
      requestAnimationFrame(tick);
    }
  };
  const tick = (now: number): void => {
    if (!playing) return;
    requestAnimationFrame(tick);
    if (!visible) {
      lastT = now;
      return;
    }
    if (holdUntil) {
      if (now < holdUntil) return;
      holdUntil = 0;
      progress = 0;
      lastT = now;
    }
    progress = Math.min(1, progress + (now - lastT) / PLAY_MS);
    lastT = now;
    draw();
    if (progress < 1) return;
    if (reduce) {
      // One run on request, then back to the static view.
      setPlaying(false);
      staticView = true;
      draw();
    } else {
      holdUntil = now + HOLD_MS;
    }
  };

  // A changed setting replays the run (or shows its end state for reduced motion).
  const rerun = (): void => {
    compute();
    seen = true;
    if (reduce) {
      progress = 1;
      staticView = true;
      setPlaying(false);
      draw();
    } else {
      progress = 0;
      setPlaying(true);
      draw();
    }
  };

  // Controls.
  degree.addEventListener('input', () => {
    state.degree = Number(degree.value);
    degreeOut.value = degree.value;
    rerun();
  });
  root.querySelectorAll<HTMLInputElement>('input[type="radio"]').forEach((input) =>
    input.addEventListener('change', () => {
      if (!input.checked) return;
      if (input.name === 'unknowns') state.unknowns = Number(input.value);
      if (input.name === 'fv') state.fv = input.value as FvScheme;
      if (input.name === 'pulse') state.pulse = input.value as PulseShape;
      rerun();
    }),
  );
  play.addEventListener('click', () => {
    if (playing) {
      setPlaying(false);
      draw();
      return;
    }
    if (progress >= 1) progress = 0;
    holdUntil = 0;
    setPlaying(true);
  });
  restart.addEventListener('click', () => {
    progress = 0;
    holdUntil = 0;
    setPlaying(true);
  });

  // Hover and keyboard crosshair.
  for (const p of Object.values(plots)) {
    p.canvas.addEventListener('pointermove', (e) => {
      const r = p.canvas.getBoundingClientRect();
      const x = invX(p, e.clientX - r.left);
      hover[p.name] = x >= p.xMin && x <= p.xMax ? x : null;
      draw();
    });
    p.canvas.addEventListener('pointerleave', () => {
      hover[p.name] = null;
      draw();
    });
    p.canvas.addEventListener('focus', () => {
      hover[p.name] ??= (p.xMin + p.xMax) / 2;
      draw();
    });
    p.canvas.addEventListener('blur', () => {
      hover[p.name] = null;
      draw();
    });
    p.canvas.addEventListener('keydown', (e) => {
      const stepX = (p.xMax - p.xMin) / 50;
      const x = hover[p.name] ?? (p.xMin + p.xMax) / 2;
      if (e.key === 'ArrowRight') hover[p.name] = Math.min(p.xMax, x + stepX);
      else if (e.key === 'ArrowLeft') hover[p.name] = Math.max(p.xMin, x - stepX);
      else if (e.key === 'Escape') hover[p.name] = null;
      else return;
      e.preventDefault();
      draw();
    });
  }

  const resize = (): void => {
    size(plots.profile);
    size(plots.outlet);
    draw();
  };
  new ResizeObserver(resize).observe(plots.profile.canvas);
  document.addEventListener('themechange', () => {
    colors = readColors();
    draw();
  });

  compute();
  progress = reduce ? 1 : 0;
  resize();
  setPlaying(false);

  // Start playing the first time the demo scrolls into view; pause while off screen.
  new IntersectionObserver(
    ([entry]) => {
      visible = entry.isIntersecting;
      if (!visible || seen) return;
      seen = true;
      if (!reduce) {
        progress = 0;
        setPlaying(true);
      }
    },
    { threshold: 0.35 },
  ).observe(root);
}

function formatError(e: number): string {
  const pct = e * 100;
  if (pct >= 10) return `${pct.toFixed(0)}%`;
  if (pct >= 1) return `${pct.toFixed(1)}%`;
  if (pct >= 0.01) return `${pct.toFixed(2)}%`;
  return '< 0.01%';
}
