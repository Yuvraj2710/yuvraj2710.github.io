// Message handler around FlowEngine. The worker uses it with an OffscreenCanvas;
// browsers without OffscreenCanvas use the same handler on the main thread.

import { FlowEngine, type FlowSetup, type FlowTheme } from './flow-engine.ts';

type Surface = HTMLCanvasElement | OffscreenCanvas;
type Ctx2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

export type HostMessage =
  | { type: 'init'; canvas: Surface; setup: FlowSetup; theme: FlowTheme; warmup: number }
  | { type: 'resize'; setup: FlowSetup; warmup: number }
  | { type: 'theme'; theme: FlowTheme }
  | { type: 'tick'; dt: number; stirs: number[]; sps: number; budget: number };

export type HostReply =
  | { type: 'ready'; nx: number; ny: number }
  | { type: 'drawn'; steps: number }
  | { type: 'error'; message: string };

export function createHost(
  makeSurface: (w: number, h: number) => Surface,
  reply: (r: HostReply) => void,
): (msg: HostMessage) => void {
  let canvas: Surface | null = null;
  let ctx: Ctx2D | null = null;
  let engine: FlowEngine | null = null;
  let theme: FlowTheme | null = null;

  const build = (setup: FlowSetup, warmup: number): void => {
    if (!canvas || !theme) return;
    canvas.width = setup.width;
    canvas.height = setup.height;
    ctx ??= canvas.getContext('2d') as Ctx2D | null;
    engine = new FlowEngine(setup, theme, makeSurface);
    engine.warmup(warmup);
    if (ctx) engine.draw(ctx);
    reply({ type: 'ready', nx: engine.sim.nx, ny: engine.sim.ny });
  };

  return (msg) => {
    try {
      switch (msg.type) {
        case 'init':
          canvas = msg.canvas;
          theme = msg.theme;
          build(msg.setup, msg.warmup);
          break;
        case 'resize':
          build(msg.setup, msg.warmup);
          break;
        case 'theme':
          theme = msg.theme;
          if (engine && ctx) {
            engine.setTheme(theme);
            engine.draw(ctx);
          }
          break;
        case 'tick': {
          if (!engine || !ctx) {
            reply({ type: 'drawn', steps: 0 });
            return;
          }
          const s = msg.stirs;
          for (let i = 0; i + 3 < s.length; i += 4) engine.stir(s[i], s[i + 1], s[i + 2], s[i + 3]);
          const steps = engine.frame(msg.dt, msg.sps, msg.budget);
          engine.draw(ctx);
          reply({ type: 'drawn', steps });
          break;
        }
      }
    } catch (err) {
      reply({ type: 'error', message: err instanceof Error ? err.message : String(err) });
    }
  };
}
