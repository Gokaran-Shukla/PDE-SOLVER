// Parallel solver driver. Built once per model by run.js.
#include "fem.hpp"
#include "fvm.hpp"
int main(int c, char** v) {
  MPI_Init(&c, &v); MPI_Comm_rank(W, &rank_); MPI_Comm_size(W, &size_); Options o; std::string mesh = "mesh.bin", json; for (int i = 1; i < c; i++) { std::string a = v[i]; auto nx = [&]() { if (i + 1 >= c) die("an option needs a value"); return v[++i]; }; if (a == "--refine") o.refine = atoi(nx()); else if (a == "--dt") o.dt = atof(nx()); else if (a == "--t1") o.t1 = atof(nx()); else if (a == "--cfl") o.cfl = atof(nx()); else if (a == "--frames") o.frames = atoi(nx()); else if (a == "--tol") o.tol = atof(nx()); else if (a == "--out") o.out = nx(); else if (a == "--mesh") mesh = nx(); else if (a == "--json") json = nx(); else if (a == "--quiet") o.quiet = true; else die(("unknown option " + a).c_str()); }
  double t0 = MPI_Wtime(); Mesh m; m.read(mesh.c_str()); int left = o.refine; int one = size_; { int r = rank_; rank_ = 0; size_ = 1; MPI_Comm w = W; W = MPI_COMM_SELF; while (left > 0 && m.ne() < 64 * one) { m.refine(); left--; } W = w; rank_ = r; size_ = one; } if (m.ne() < size_) die("fewer cells than processes: use more refinement"); m.partition(); 
#if FVM
  while (left-- > 0) m.refine(); m.finish();
#else
  while (left-- > 0) m.refineKeeping(); if (m.chain.empty()) m.finish();
#endif
  i64 cells = gsumi(m.ne()); double tm = MPI_Wtime() - t0, big = gmax(m.ne()) * size_ / (double)cells;
  if (!rank_) printf("%d process%s, %lld cells, %lld points\n", size_, size_ > 1 ? "es" : "", (long long)cells, (long long)m.total), fflush(stdout); double t1 = MPI_Wtime();
#if FVM
  Fvm s(m, o); i64 unk = s.cells * N; int steps = s.run(); double ts = MPI_Wtime() - t1; auto val = s.values(); int its = 0, newt = 0;
#else
  Fem s(m, o); i64 unk = s.unknowns; int steps = s.run(); double ts = MPI_Wtime() - t1; auto val = s.values(); int its = s.nits, newt = s.newtons;
#endif
  ts = gmax(ts); if (!rank_) { printf("%lld unknowns, %d step%s, mesh %.2f s, solve %.2f s, largest share of cells %.2f of average\n", (long long)unk, steps, steps > 1 ? "s" : "", tm, ts, big); if (its) printf("%d linear iterations, %d Newton iterations\n", its, newt); for (int i = 0; i < NVALS; i++) printf("%s = %.8g\n", VALS[i].name, val[i]); }
  std::string cl; for (const char* k : {"matrix setup", "assembly", "multigrid setup", "linear solve", "fluxes", "communication", "output"}) { double q = gmax(clocks[k]); if (q > 0) { char b[96]; snprintf(b, sizeof b, "%s\"%s\":%.4f", cl.empty() ? "" : ",", k, q); cl += b; } } if (!rank_) { printf("time by part: %s\n", cl.c_str()); if (!json.empty()) { FILE* h = fopen(json.c_str(), "w"); fprintf(h, "{\"processes\":%d,\"cells\":%lld,\"unknowns\":%lld,\"steps\":%d,\"iterations\":%d,\"mesh\":%.5f,\"solve\":%.5f,\"parts\":{%s},\"values\":{", size_, (long long)cells, (long long)unk, steps, its, tm, ts, cl.c_str()); for (int i = 0; i < NVALS; i++) fprintf(h, "%s\"%s\":%.17g", i ? "," : "", VALS[i].name, val[i]); fprintf(h, "}}\n"); fclose(h); } }
  MPI_Finalize(); return 0;
}
