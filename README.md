# yuvraj2710.github.io

Source of my personal website, [yuvraj2710.github.io](https://yuvraj2710.github.io). It is a static site built with [Astro](https://astro.build) and published on GitHub Pages.

The header runs a lattice Boltzmann simulation of flow past a cylinder in the browser. The thesis section has an interactive comparison of a discontinuous Galerkin spectral element method (DGSEM) with finite volumes on 1D advection.

## Editing the content

All text on the page lives in [`src/data/site.ts`](src/data/site.ts): about, thesis, experience, projects, education, skills and links. A text change only touches that file.

## Running it locally

Needs Node.js 22.23.4 or newer. Tests and scripts are TypeScript files that Node runs directly.

```sh
npm install
npm run dev      # live preview at http://127.0.0.1:4000
npm test         # tests for the simulation and the demo solvers
npm run check    # type check
npm run build    # static site in dist/
```

## Deploying

Every push to `main` runs [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml). It runs the tests and the type check, builds the site and publishes it to GitHub Pages. The repository's Pages source is set to GitHub Actions.

## Where the code is

| Path | What it does |
| --- | --- |
| `src/lib/lbm.ts` | D2Q9 lattice Boltzmann solver: BGK collision with a Smagorinsky model, bounce-back on the cylinder |
| `src/lib/flow-engine.ts` | Tracer particles, vorticity colouring and drawing |
| `src/lib/flow-host.ts`, `src/scripts/flow.worker.ts`, `src/scripts/hero.ts` | Runs the simulation in a Web Worker and handles pause, resize and stirring |
| `src/lib/advection.ts` | DGSEM and finite volume (upwind, WENO3) solvers for the demo |
| `src/scripts/demo.ts` | Demo controls, plots and tooltip |
| `scripts/render-still.ts` | Renders the still images shown before the simulation starts (`npm run still`) |
| `tests/` | Convergence orders of the demo solvers and the Strouhal number of the simulated vortex street |
