// Shared settings for the header simulation, used by the page and by
// scripts/render-still.ts. The colours match the DG / FV series colours in
// src/styles/global.css (validated for colour-vision deficiency in both themes).

import type { FlowTheme } from './flow-engine.ts';

export const RE = 150;

/** Layout of the simulation. "wide": canvas behind the header text. "narrow": a band above it. */
export const LAYOUTS = {
  wide: { cylinderX: 0.62, cylinderY: 0.5, maxCells: 46000 },
  narrow: { cylinderX: 0.28, cylinderY: 0.5, maxCells: 16000 },
} as const;

export type LayoutName = keyof typeof LAYOUTS;

/** Cylinder radius in lattice cells: about 5.5% of the shorter side, never under 8 cells. */
export function cylinderRadius(nx: number, ny: number): number {
  return Math.max(8, 0.055 * Math.min(nx, ny));
}

export const THEMES: Record<'dark' | 'light', FlowTheme> = {
  dark: {
    positive: [24, 165, 150], // #18a596
    negative: [224, 127, 38], // #e07f26
    trail: [222, 228, 236],
    cylinder: [11, 15, 22], // page background
    outline: [170, 180, 195],
    fieldAlpha: 0.72,
    trailAlpha: 0.55,
  },
  light: {
    positive: [14, 143, 132], // #0e8f84
    negative: [228, 98, 15], // #e4620f
    trail: [32, 38, 48],
    cylinder: [247, 247, 244], // page background
    outline: [70, 78, 92],
    fieldAlpha: 0.56,
    trailAlpha: 0.45,
  },
};
