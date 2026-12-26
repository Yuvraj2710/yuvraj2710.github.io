// All the text on the site lives here. Edit this file, push to main, and the
// site rebuilds. Inline formatting: *italic* and [link text](https://...).

export const site = {
  name: 'Yuvraj Singh Rathore',
  url: 'https://yuvraj2710.github.io',
  repo: 'https://github.com/Yuvraj2710/yuvraj2710.github.io',
  description:
    'Yuvraj Singh Rathore, MSc student in Computational Modeling and Simulation at TU Dresden. High-order numerical methods for flow and transport.',
  location: 'Dresden, Germany',
  email: 'yuvraj.rathore2710@gmail.com',
  links: [
    { label: 'GitHub', href: 'https://github.com/Yuvraj2710', icon: 'github' },
    { label: 'ORCID', href: 'https://orcid.org/0009-0009-8395-8508', icon: 'orcid' },
    { label: 'LinkedIn', href: 'https://www.linkedin.com/in/yuvrajrathore27/', icon: 'linkedin' },
  ],
  // Shown only in the Contact section, after the links above.
  contactLinks: [{ label: 'Instagram', href: 'https://www.instagram.com/yuvj_27', icon: 'instagram' }],

  hero: {
    overline: 'MSc Computational Modeling and Simulation, TU Dresden',
    tagline: 'High-order numerical methods for flow and transport.',
    lead:
      "For my master's thesis at Forschungszentrum Jülich I implemented discontinuous Galerkin spectral element methods for radial-flow chromatography models in CADET-Core. I am now looking for a PhD position in computational engineering or scientific computing.",
    caption: 'Live lattice Boltzmann simulation (D2Q9) of flow past a cylinder at Re 150, computed in your browser.',
    hintPointer: 'Move your cursor through it to stir.',
    hintTouch: 'Drag across it to stir.',
  },

  about: {
    paragraphs: [
      'I am completing an MSc in Computational Modeling and Simulation at TU Dresden. I work on high-order numerical methods, mainly discontinuous Galerkin spectral element methods (DGSEM).',
      'Before that I did a BE in Mechanical Engineering at Thapar Institute of Engineering and Technology (2019 to 2023). There I ran finite element simulations of nanocomposite coatings in Abaqus. As an undergraduate research intern at IIT Bombay I modelled heat extraction from hydrogen-based syngas for solid oxide fuel cells.',
      'I am looking for a PhD position in computational engineering or scientific computing.',
      'Outside work I box, mostly to deal with stress, and play tennis. I also paint, and I share my paintings on [Patreon](https://www.patreon.com/c/yuvj_27).',
    ],
    interests: [
      'High-order methods (DG and spectral element methods)',
      'Multiphase and turbulent flows',
      'Machine learning for fluid dynamics',
      'Finite element and finite difference structural analysis',
    ],
  },

  thesis: {
    title: 'DGSEM for a Family of Radial-Flow Chromatography Models',
    facts: [
      { label: 'Where', value: 'Forschungszentrum Jülich (IBG-1), external thesis for TU Dresden' },
      { label: 'When', value: 'Dec 2025 to Jul 2026' },
      { label: 'Supervisors', value: 'Jan Breuer (FZJ), Prof. Dr. Gunar Matthies (TU Dresden)' },
    ],
    summary:
      'I implemented DGSEM for the radial lumped rate model (rLRM), the radial lumped rate model with pores (rLRMP) and the radial general rate model (rGRM) in CADET-Core, the open-source C++ solver of the CADET project, and compared it with finite volume references.',
    results: [
      { value: '>100×', label: 'faster than finite volumes for linear binding at tight tolerances' },
      { value: '4 to 8×', label: 'fewer degrees of freedom for nonlinear steric mass action (SMA) binding' },
    ],
  },

  demo: {
    title: 'Try it: DG against finite volumes',
    intro:
      'A pulse enters a column and is carried to the outlet by advection alone. Both methods get the same budget of unknowns. Raise the polynomial degree and the DG solution stays sharp while finite volumes smear the pulse out. Switch to the steep pulse to see the catch: high-order methods oscillate at sharp fronts unless they are stabilized.',
    note:
      'Toy problem: 1D linear advection with upwind fluxes and RK4 time stepping, the same time step for both methods. It shows the idea only. The thesis results come from the full radial models in CADET-Core.',
  },

  experience: [
    {
      role: "Master's thesis (external)",
      org: 'Forschungszentrum Jülich, IBG-1',
      period: 'Dec 2025 to Jul 2026',
      text: 'DGSEM for radial-flow chromatography models in CADET-Core. [More above](#thesis).',
    },
    {
      role: 'Student assistant',
      org: 'Forschungszentrum Jülich',
      period: 'Dec 2025 to Jun 2026',
      text: 'Contributed more than 35 merged pull requests to CADET, covering radial-flow and frustum geometries, binding, reaction and crystallization models, and LaTeX export. Implemented second-order finite volume schemes for radial-flow models and convergence tests for the multichannel transport (MCT) and 2D general rate model (2D-GRM) finite volume variants.',
    },
    {
      role: 'Student assistant, Chair of Thermodynamics',
      org: 'TU Dresden',
      period: 'May 2024 to Oct 2025',
      text: 'Researched measured substance data for relevant mixtures in the literature and compared state variables against it.',
    },
    {
      role: 'Student assistant, Chair of Fluid Mechanics',
      org: 'TU Dresden',
      period: 'Nov 2024 to Mar 2025',
      text: 'Set up, ran and evaluated experiments for the fluid mechanics lab course and helped students in the lab.',
    },
    {
      role: 'Undergraduate research intern',
      org: 'IIT Bombay',
      period: 'Jan 2022 to Jun 2022',
      text: 'Semester project on heat extraction from hydrogen-based syngas for solid oxide fuel cells, using thermodynamic simulation and heat transfer analysis.',
    },
  ],

  projects: [
    {
      title: 'IncompressibleCFD.jl',
      context: 'Personal project',
      period: 'Since Nov 2026',
      text: 'A Julia framework for 2D incompressible Navier–Stokes flow with second- and fourth-order finite differences and discontinuous Galerkin spectral elements. It handles transported scalars, Boussinesq buoyancy, non-Newtonian fluids, variable density and RANS turbulence models. Verified against manufactured and exact solutions, and validated on the lid-driven cavity, the backward-facing step and natural convection.',
      tags: ['Julia', 'DGSEM', 'Finite differences', 'Turbulence'],
      links: [
        { label: 'Code on GitHub', href: 'https://github.com/Yuvraj2710/IncompressibleCFD' },
        { label: 'Model equations app', href: 'https://yuvraj2710.github.io/IncompressibleCFD-app/' },
      ],
    },
    {
      title: 'Thermodynamic reactions for chromatography',
      context: 'Personal project',
      period: 'Since Dec 2026',
      text: 'Thermodynamically consistent reaction source terms for chromatography and reactor models, with a compiled C++ reaction model that runs them inside a column simulation. The equilibrium constant is the parameter and the reverse rate is derived from it, reaction cycles are checked for consistency, and rate laws are written in activities so that an apparent pKa shifts with the salt gradient.',
      tags: ['Python', 'C++', 'Chromatography', 'Reaction kinetics'],
      links: [
        { label: 'Code on GitHub', href: 'https://github.com/Yuvraj2710/thermodynamic-reactions' },
        { label: 'Model equations app', href: 'https://yuvraj2710.github.io/thermodynamic-reactions-app/' },
      ],
    },
    {
      title: 'Machine learning in fluid dynamics',
      context: 'Course projects, TU Dresden',
      period: 'Nov 2025 to Feb 2026',
      text: 'Trained PyTorch models for bubble regimes, mass transfer and boundary-layer velocity profiles. Applied POD, DMD and a cluster-based reduced-order model to cylinder flow, and looked at open-loop and deep reinforcement learning flow control.',
      tags: ['PyTorch', 'POD and DMD', 'Reduced-order models'],
    },
    {
      title: 'Particle-wall collisions of wood chips',
      context: '',
      period: 'Oct 2024 to Mar 2025',
      text: 'Measured wall collisions of mustard seeds, used as stand-ins for wood chips, with high-speed imaging and TrackMate: mean restitution coefficient 0.43 at 30° and 0.58 at 45°. Implemented a CFD-DEM model to classify particle shapes, 83 to 94% accurate for ellipsoids and needles on synthetic Blender particles.',
      tags: ['CFD-DEM', 'High-speed imaging'],
    },
    {
      title: 'Bio-fouling prevention on submerged marine structures',
      context: '',
      period: 'Aug to Dec 2022',
      text: 'Studied sharklet surface patterns that reduce algae and microorganism buildup on ship keels and submarines. Simulated flow over patterns of different depth and width in OpenFOAM and Ansys Fluent, and found that the secondary flow also reduces drag.',
      tags: ['OpenFOAM', 'Ansys Fluent'],
    },
    {
      title: 'Nanocomposite coating for heat exchanger plates',
      context: 'Thapar Institute',
      period: 'Aug to Dec 2021',
      text: 'Calculated effective thermal properties of nanocomposites for different mass fractions, aspect ratios and platelet orientations. Ran transient heat transfer simulations with a mesh convergence study in Abaqus CAE on coated steel plates, and a coupled temperature-displacement analysis with a cohesive zone model on a 2D axisymmetric coated tube.',
      tags: ['Abaqus', 'Finite elements'],
    },
  ],

  education: [
    {
      degree: 'MSc Computational Modeling and Simulation',
      school: 'TU Dresden',
      period: '2023 to present',
      note: 'Selected electives: Turbulence Modeling, Numerical Modeling of Multi-Phase Flows, Advanced Computational Fluid Dynamics, Machine Learning in Fluid Mechanics, High-Performance Computing.',
    },
    {
      degree: 'BE Mechanical Engineering',
      school: 'Thapar Institute of Engineering and Technology',
      period: '2019 to 2023',
      note: '',
    },
  ],

  skills: [
    { group: 'Programming', items: 'Julia, Python, C++, Fortran, MATLAB' },
    { group: 'Parallel computing', items: 'OpenMP, MPI' },
    { group: 'Simulation and ML', items: 'CADET, Abaqus, OpenFOAM, Ansys Fluent, PyTorch' },
    { group: 'Writing', items: 'LaTeX' },
    { group: 'Languages', items: 'English (academic and professional), German (elementary), Italian (beginner)' },
  ],
} as const;

export const sections = [
  { id: 'about', label: 'About' },
  { id: 'thesis', label: 'Thesis' },
  { id: 'experience', label: 'Experience' },
  { id: 'projects', label: 'Projects' },
  { id: 'education', label: 'Education' },
  { id: 'contact', label: 'Contact' },
] as const;
