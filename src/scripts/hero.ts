// Header simulation, main-thread side: sizes the canvas, starts the solver in a
// worker (or on the main thread as a fallback), forwards pointer stirring and
// runs the frame loop. Pauses when the header is off screen, the tab is hidden,
// or the visitor presses Pause; starts paused for prefers-reduced-motion.

import { LAYOUTS, THEMES } from '../lib/hero-config.ts';
import type { FlowSetup, FlowTheme } from '../lib/flow-engine.ts';
import type { HostMessage, HostReply } from '../lib/flow-host.ts';

const STEPS_PER_SECOND = 320;
const FRAME_BUDGET_MS = 10;
const WARMUP_STEPS = 500;

const hero = document.querySelector<HTMLElement>('[data-hero]');
if (hero) start(hero);

function start(hero: HTMLElement): void {
  const stage = hero.querySelector<HTMLElement>('[data-stage]');
  let canvas = hero.querySelector<HTMLCanvasElement>('[data-canvas]');
  const toggle = hero.querySelector<HTMLButtonElement>('[data-sim-toggle]');
  const hint = hero.querySelector<HTMLElement>('[data-hint]');
  if (!stage || !canvas || !toggle) return;

  const narrow = matchMedia('(max-width: 1099px)');
  if (hint && matchMedia('(pointer: coarse)').matches && hint.dataset.touch) hint.textContent = hint.dataset.touch;

  let running = !matchMedia('(prefers-reduced-motion: reduce)').matches;
  let visible = true;
  let ready = false;
  let busy = false;
  let dead = false;
  let last = performance.now();
  let stirs: number[] = [];
  let pointer: { x: number; y: number } | null = null;
  let send: (msg: HostMessage, transfer?: Transferable[]) => void = () => {};
  let current = { width: 0, height: 0, narrow: narrow.matches };

  const theme = (): FlowTheme => (document.documentElement.dataset.theme === 'light' ? THEMES.light : THEMES.dark);

  const setup = (): FlowSetup => {
    const rect = stage.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const layout = LAYOUTS[narrow.matches ? 'narrow' : 'wide'];
    const area = rect.width * rect.height;
    current = { width: rect.width, height: rect.height, narrow: narrow.matches };
    return {
      width: Math.max(1, Math.round(rect.width * dpr)),
      height: Math.max(1, Math.round(rect.height * dpr)),
      dpr,
      maxCells: layout.maxCells,
      minCell: 3 * dpr,
      cylinderX: layout.cylinderX,
      cylinderY: layout.cylinderY,
      particles: Math.round(Math.min(1100, Math.max(300, area / 900))),
    };
  };

  const onReply = (r: HostReply): void => {
    if (r.type === 'ready') {
      ready = true;
      busy = false;
      hero.classList.add('live');
    } else if (r.type === 'drawn') {
      busy = false;
    } else {
      console.warn('Header simulation stopped:', r.message);
      dead = true;
      hero.classList.remove('live');
      toggle.hidden = true;
    }
  };

  // Fallback: run the solver on the main thread with a fresh canvas.
  const mainThread = (): void => {
    if (canvas && canvas.dataset.transferred) {
      const fresh = document.createElement('canvas');
      fresh.className = canvas.className;
      fresh.setAttribute('aria-hidden', 'true');
      canvas.replaceWith(fresh);
      canvas = fresh;
    }
    const target = canvas!;
    import('../lib/flow-host.ts').then(({ createHost }) => {
      const handle = createHost((w, h) => {
        const c = document.createElement('canvas');
        c.width = w;
        c.height = h;
        return c;
      }, onReply);
      send = (msg) => handle(msg);
      setTimeout(() => {
        const s = setup();
        send({ type: 'init', canvas: target, setup: { ...s, maxCells: s.maxCells / 2 }, theme: theme(), warmup: WARMUP_STEPS / 2 });
      }, 250);
    });
  };

  if ('transferControlToOffscreen' in canvas && typeof Worker !== 'undefined') {
    try {
      const worker = new Worker(new URL('./flow.worker.ts', import.meta.url), { type: 'module' });
      worker.onmessage = (e: MessageEvent<HostReply>) => onReply(e.data);
      worker.onerror = (e) => {
        e.preventDefault();
        worker.terminate();
        if (!ready) mainThread();
      };
      const offscreen = canvas.transferControlToOffscreen();
      canvas.dataset.transferred = 'true';
      send = (msg, transfer) => worker.postMessage(msg, transfer ?? []);
      send({ type: 'init', canvas: offscreen, setup: setup(), theme: theme(), warmup: WARMUP_STEPS }, [offscreen]);
    } catch {
      mainThread();
    }
  } else {
    mainThread();
  }

  const loop = (t: number): void => {
    if (dead) return;
    requestAnimationFrame(loop);
    if (!running || !visible || document.hidden) {
      last = t;
      return;
    }
    if (!ready || busy) return;
    const dt = t - last;
    last = t;
    busy = true;
    send({ type: 'tick', dt, stirs, sps: STEPS_PER_SECOND, budget: FRAME_BUDGET_MS });
    stirs = [];
  };
  requestAnimationFrame(loop);

  // Stirring: the mouse stirs on hover, touch and pen while in contact.
  const track = (e: PointerEvent): void => {
    if (!running || !ready) return;
    if (e.pointerType !== 'mouse' && e.buttons === 0) {
      pointer = null;
      return;
    }
    const r = stage.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width;
    const y = (e.clientY - r.top) / r.height;
    if (x < 0 || x > 1 || y < 0 || y > 1) {
      pointer = null;
      return;
    }
    if (pointer) stirs.push(pointer.x, pointer.y, x, y);
    if (stirs.length > 80) stirs = stirs.slice(-80);
    pointer = { x, y };
  };
  hero.addEventListener('pointermove', track, { passive: true });
  hero.addEventListener('pointerdown', track, { passive: true });
  hero.addEventListener('pointerleave', () => (pointer = null));
  hero.addEventListener('pointerup', () => (pointer = null));

  // Pause and play.
  const label = toggle.querySelector<HTMLElement>('[data-label]');
  const render = (): void => {
    toggle.dataset.state = running ? 'running' : 'paused';
    hero.classList.toggle('running', running);
    toggle.setAttribute('aria-label', running ? 'Pause the simulation' : 'Play the simulation');
    if (label) label.textContent = running ? 'Pause' : 'Play';
  };
  toggle.addEventListener('click', () => {
    running = !running;
    last = performance.now();
    render();
  });
  render();

  new IntersectionObserver(([entry]) => (visible = entry.isIntersecting)).observe(hero);

  document.addEventListener('themechange', () => send({ type: 'theme', theme: theme() }));

  let timer = 0;
  new ResizeObserver(() => {
    clearTimeout(timer);
    timer = window.setTimeout(() => {
      const r = stage.getBoundingClientRect();
      const changed =
        narrow.matches !== current.narrow ||
        Math.abs(r.width - current.width) > 0.08 * current.width ||
        Math.abs(r.height - current.height) > 0.15 * current.height;
      if (!changed || dead) return;
      ready = false;
      hero.classList.remove('live');
      send({ type: 'resize', setup: setup(), warmup: WARMUP_STEPS });
    }, 300);
  }).observe(stage);
}
