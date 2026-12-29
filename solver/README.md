# PDE solver

A general solver for partial differential equations that runs in the browser, in the spirit of COMSOL
and Fluent. Type the equations, build the domain from shapes, set boundary conditions, and solve.
Plain JavaScript: no libraries and no build step.

## Run it

    cd solver && python3 -m http.server 8000     # then open http://localhost:8000

## What it does

- **Equations as text.** `ut = div(k*grad(u)) + f`, any number of coupled unknowns, linear or nonlinear.
  Newton's method uses exact symbolic derivatives. Third and fourth order equations are split with an extra unknown.
- **Domains.** 1D intervals, 2D shapes joined and cut from each other, 3D shapes made by pulling a 2D shape upwards.
  Automatic triangle and tetrahedron meshes, local refinement, several materials, periodic sides.
- **Finite elements.** Linear and quadratic, steady state, time-dependent (BDF2, Newmark, adaptive steps) and eigenvalues.
- **Finite volumes.** Second order, for shocks and other conservation laws.
- **Several cores.** Finite volume runs use all cores in the browser. For large models of either kind, the
  [parallel solver](parallel/README.md) runs the same models as compiled code on many cores or machines.
- **Direct sparse solver.** Multifrontal LU with nested dissection and pivoting.
- **Accuracy tools.** Compare with an exact solution and run a convergence study.

## What it does not do yet

Turbulence models, contact and plasticity, imported CAD, freely shaped 3D parts, moving meshes, and
implicit finite volumes. The browser limits models to about 250,000 unknowns, and far fewer in 3D;
the parallel solver goes to many millions.

## Checks

    node --test solver/test/*.test.js            # from the repository root, about a minute

| Case | Here | Reference |
| --- | --- | --- |
| Flow past a cylinder, Re 20: drag, lift | 5.571, 0.01059 | [5.5795, 0.01062](https://wwwold.mathematik.tu-dortmund.de/~featflow/en/benchmarks/cfdbenchmarking/flow/dfg_benchmark1_re20.html) |
| Natural convection, Ra 10^4: Nusselt number | 2.2447 | [2.245](https://arxiv.org/pdf/physics/0305049) |
| Mach 2 flow, 10 degree wedge: pressure ratio | 1.710 | 1.7066, oblique shock theory |
| Call option, Black-Scholes | 10.451 | 10.4506, exact formula |
| 3D cantilever: tip deflection | -0.0398 | -0.0400, beam theory |
| Order of accuracy, linear / quadratic elements | 2 / 3 | 2 / 3, theory |

## Files

`js/expr.js` expressions and symbolic derivatives, `js/pde.js` equations to weak form, `js/mesh.js` meshing,
`js/lu.js` sparse solver, `js/fem.js` finite elements, `js/fvm.js` finite volumes, `js/parallel.js` several cores, `js/solve.js` running and evaluating,
`js/presets.js` examples, `js/view.js` drawing, `js/app.js` the screen.

To use the solver from code: `PDE.run(model)`. Each entry in `js/presets.js` is a complete model.
