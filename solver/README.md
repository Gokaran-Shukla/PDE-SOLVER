# PDE solver

A general PDE solver that runs in the browser, in the spirit of COMSOL and Fluent. You type the
equations, draw the domain, set boundary conditions, and solve. No libraries, no build step.

Under construction. In place now:

- `js/expr.js`: expression parser, symbolic derivatives, compiler
- `js/pde.js`: turns typed equations such as `ut = div(k*grad(u)) + f` into weak form
