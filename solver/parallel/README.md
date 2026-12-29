# Parallel solver

Takes the same models as the browser app, writes C++ for the equations (with exact derivatives), and solves them on
many processor cores or many machines with MPI. The mesh is split between processes and then refined in parallel, so
no process ever holds the whole fine mesh.

## Run it

You need Node.js, a C++17 compiler and MPI (`sudo apt install openmpi-bin libopenmpi-dev` on Ubuntu, `brew install open-mpi` on a Mac).

    cd solver/parallel
    node run.js cylinder --np 4 --refine 3          # a ready-made example on 4 processes
    node run.js mymodel.json --np 8 --out results   # your own model, with files for ParaView

| Option | Meaning |
| --- | --- |
| `--np` | number of processes, one for each core |
| `--refine` | how many times to halve the cell size. Each time gives 4 times as many cells in 2D and 8 times in 3D |
| `--dt`, `--t1`, `--frames`, `--cfl` | time step, end time, saved moments, step size limit for finite volumes |
| `--tol` | how exactly linear systems are solved, 1e-8 unless you change it |
| `--out` | folder for ParaView files (`.pvtu`) |
| `--build-only` | write and compile the program without running it |

A model file is JSON. In the app, open **Model as text**, press Copy, and save the text as `mymodel.json`.

**On a cluster:** build with `ARCH="-march=x86-64-v3" node run.js mymodel.json --build-only`, copy `build/mymodel/solve` and
`build/mymodel/mesh.bin`, and start them with your scheduler, such as `srun -n 256 ./solve --mesh mesh.bin --refine 6 --out results`.
`MPICXX` and `MPIRUN` choose another compiler or launcher.

## How it works

- **Finite elements:** linear elements, Newton's method, second order time stepping. Linear systems use GMRES with multigrid over
  the refined meshes, so the number of iterations hardly grows with the size of the model.
- **Finite volumes:** second order, explicit. Gives the same cell averages as the browser app.
- **Flow:** stabilised equal-order elements, added automatically when an equation such as `ux + vy = 0` fixes the pressure.

## Measured speed

One virtual machine with 4 cores (GCC 13, Open MPI 4.1). Seconds to solve, without building the mesh:

| Model | Unknowns | 1 process | 2 | 4 | Speedup |
| --- | --- | --- | --- | --- | --- |
| Poisson, 2D | 2,160,129 | 13.6 | 7.8 | 3.9 | 3.5 |
| 3D beam in bending | 1,045,440 | 15.4 | 8.0 | 4.1 | 3.7 |
| Flow past a cylinder | 724,326 | 16.4 | 8.5 | 4.2 | 3.9 |
| Mach 3 flow, 213 steps | 206,336 | 5.2 | 2.6 | 1.3 | 4.0 |

The largest run so far is 8,645,633 unknowns in 18 seconds on 4 processes. **It has not been tried on more than one machine
or more than 4 real cores**, so speed beyond that is not known.

## Limits

No eigenvalue studies and no graphics cards. Time steps are fixed for finite elements (pass `--dt` for models that adapt it
in the app). Only linear elements, so use `--refine` where the app uses quadratic ones. Short waves (many wavelengths across
the domain) can converge slowly on large meshes.

## Checks

    node --test solver/test/parallel.test.js        # from the repository root; skipped when there is no MPI compiler
