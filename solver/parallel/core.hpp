// Distributed mesh, communication and parallel refinement.
#pragma once
#include <mpi.h>
#include <algorithm>
#include <array>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <map>
#include <memory>
#include <numeric>
#include <string>
#include <unordered_map>
#include <vector>
using std::vector; typedef uint64_t u64; typedef int64_t i64;
struct Term { int i, p; }; struct Jac { int i, p, k, q, tm; };
typedef void (*Fn)(const double*, double*);
struct Kernel { Fn res, full; const Term* T; const Jac* J; int n, m; u64 tags; };
struct Fixed { Fn fn; int f; u64 tags; int point; double at[3]; };
struct Value { const char* name; Fn fn; int kind; u64 tags; int f; double scale; int post; double at[3]; };
struct Round { int on; double cx, cy, rx, ry; };
static inline double noise(double x, double y) { double s = std::sin(x * 12.9898 + y * 78.233) * 43758.5453; return s - std::floor(s); }
#include "model.h"
constexpr int ND = DIM + 1, NVAR = 10 + 9 * N, NF = DIM; // corners of a cell, kernel variables, corners of a face
static int rank_ = 0, size_ = 1; static MPI_Comm W = MPI_COMM_WORLD;
[[noreturn]] static void die(const char* m) { fprintf(stderr, "Error: %s\n", m); fflush(stderr); MPI_Abort(W, 1); abort(); }
static double gsum(double v) { double r; MPI_Allreduce(&v, &r, 1, MPI_DOUBLE, MPI_SUM, W); return r; }
static double gmax(double v) { double r; MPI_Allreduce(&v, &r, 1, MPI_DOUBLE, MPI_MAX, W); return r; }
static double gmin(double v) { double r; MPI_Allreduce(&v, &r, 1, MPI_DOUBLE, MPI_MIN, W); return r; }
static i64 gsumi(i64 v) { i64 r; MPI_Allreduce(&v, &r, 1, MPI_INT64_T, MPI_SUM, W); return r; }
static std::map<std::string, double> clocks; struct Tick { const char* n; double t; Tick(const char* n) : n(n), t(MPI_Wtime()) {} ~Tick() { clocks[n] += MPI_Wtime() - t; } };
static u64 mix(u64 x) { x ^= x >> 30; x *= 0xbf58476d1ce4e5b9ULL; x ^= x >> 27; x *= 0x94d049bb133111ebULL; return x ^ (x >> 31); }
static u64 pairKey(u64 a, u64 b) { if (a > b) std::swap(a, b); return mix(mix(a + 0x9e3779b97f4a7c15ULL) * 3 + b); }
template <class T> MPI_Datatype mt(); template <> MPI_Datatype mt<double>() { return MPI_DOUBLE; } template <> MPI_Datatype mt<int>() { return MPI_INT; } template <> MPI_Datatype mt<u64>() { return MPI_UINT64_T; } template <> MPI_Datatype mt<i64>() { return MPI_INT64_T; }

// send one buffer to each listed neighbour and receive one of possibly different size back
template <class T> vector<vector<T>> trade(const vector<int>& nb, const vector<vector<T>>& s) {
  size_t k = nb.size(); vector<int> ns(k), nr(k); vector<MPI_Request> q(2 * k); for (size_t i = 0; i < k; i++) { ns[i] = (int)s[i].size(); MPI_Irecv(&nr[i], 1, MPI_INT, nb[i], 1, W, &q[i]); MPI_Isend(&ns[i], 1, MPI_INT, nb[i], 1, W, &q[k + i]); } MPI_Waitall((int)(2 * k), q.data(), MPI_STATUSES_IGNORE);
  vector<vector<T>> r(k); for (size_t i = 0; i < k; i++) { r[i].resize(nr[i]); MPI_Irecv(r[i].data(), nr[i], mt<T>(), nb[i], 2, W, &q[i]); MPI_Isend(s[i].data(), ns[i], mt<T>(), nb[i], 2, W, &q[k + i]); } MPI_Waitall((int)(2 * k), q.data(), MPI_STATUSES_IGNORE); return r;
}
// ghost values stored after the owned ones, grouped by neighbour
struct Halo {
  vector<int> nb, sp, si, rp; vector<double> buf; vector<MPI_Request> rq; int n = 0;
  void go(double* x, int bs) { if (nb.empty()) return; Tick t("communication"); buf.resize((size_t)sp.back() * bs); rq.resize(2 * nb.size()); for (size_t i = 0; i < si.size(); i++) std::memcpy(&buf[i * bs], &x[(size_t)si[i] * bs], bs * sizeof(double));
    for (size_t k = 0; k < nb.size(); k++) { MPI_Irecv(&x[(size_t)(n + rp[k]) * bs], (rp[k + 1] - rp[k]) * bs, MPI_DOUBLE, nb[k], 7, W, &rq[k]); MPI_Isend(&buf[(size_t)sp[k] * bs], (sp[k + 1] - sp[k]) * bs, MPI_DOUBLE, nb[k], 7, W, &rq[nb.size() + k]); } MPI_Waitall((int)rq.size(), rq.data(), MPI_STATUSES_IGNORE); }
  // the reverse: add ghost values to the rank that owns them
  void back(double* x, int bs) { if (nb.empty()) return; Tick t("communication"); buf.resize((size_t)sp.back() * bs); rq.resize(2 * nb.size()); for (size_t k = 0; k < nb.size(); k++) { MPI_Irecv(&buf[(size_t)sp[k] * bs], (sp[k + 1] - sp[k]) * bs, MPI_DOUBLE, nb[k], 8, W, &rq[k]); MPI_Isend(&x[(size_t)(n + rp[k]) * bs], (rp[k + 1] - rp[k]) * bs, MPI_DOUBLE, nb[k], 8, W, &rq[nb.size() + k]); } MPI_Waitall((int)rq.size(), rq.data(), MPI_STATUSES_IGNORE); for (size_t i = 0; i < si.size(); i++) for (int b = 0; b < bs; b++) x[(size_t)si[i] * bs + b] += buf[i * bs + b]; }
  // ghosts: global numbers, sorted; start: first global number of each rank
  void build(int nown, const vector<i64>& g, const vector<i64>& start) {
    n = nown; vector<int> want(size_, 0), give(size_); auto own = [&](i64 v) { return (int)(std::upper_bound(start.begin(), start.end(), v) - start.begin()) - 1; }; for (i64 v : g) want[own(v)]++; MPI_Alltoall(want.data(), 1, MPI_INT, give.data(), 1, MPI_INT, W);
    nb.clear(); sp = {0}; rp = {0}; vector<vector<i64>> ask; size_t p = 0; for (int r = 0; r < size_; r++) if (want[r] || give[r]) { nb.push_back(r); ask.emplace_back(g.begin() + p, g.begin() + p + want[r]); p += want[r]; rp.push_back((int)p); }
    auto got = trade(nb, ask); si.clear(); for (auto& v : got) { for (i64 x : v) si.push_back((int)(x - start[rank_])); sp.push_back((int)si.size()); }
  }
};

// how the nodes of a refined mesh follow from the mesh before it: global numbers of the two parents of each owned node
struct Mesh; struct Interp { i64 total; std::shared_ptr<Mesh> mesh; vector<i64> start; vector<std::array<i64, 2>> p; };

struct Mesh {
  vector<std::array<u64, 2>> par; vector<Interp> chain; // parents of each node by key; finest interpolation first
  vector<double> X; vector<int> T, dom, BF, BE, BT; // points, cells, cell material, boundary faces: corners, cell, tag
  vector<int> node; vector<u64> key; // node[point]: the unknown it carries (periodic sides share nodes); key: same on every rank
  vector<vector<int>> with;          // other ranks that also hold the node (empty for most)
  int ne() const { return (int)T.size() / ND; } int np() const { return (int)X.size() / DIM; } int nn() const { return (int)key.size(); } int nb() const { return (int)BE.size(); }
  vector<int> nbr; vector<vector<int>> shared; // neighbour ranks and the shared nodes with each, in one agreed order
  int own = 0; i64 first = 0, total = 0; vector<i64> gid, start; vector<double> grad, vol, hE;

  static double det(const double* a, const double* b, const double* c, const double* d) {
    if (DIM == 1) return b[0] - a[0]; double u[3], v[3], w[3]; for (int k = 0; k < DIM; k++) { u[k] = b[k] - a[k]; v[k] = c[k] - a[k]; if (DIM == 3) w[k] = d[k] - a[k]; } if (DIM == 2) return u[0] * v[1] - u[1] * v[0];
    return u[0] * (v[1] * w[2] - v[2] * w[1]) - u[1] * (v[0] * w[2] - v[2] * w[0]) + u[2] * (v[0] * w[1] - v[1] * w[0]);
  }
  void read(const char* f) {
    vector<char> b; i64 n = 0; if (!rank_) { FILE* h = fopen(f, "rb"); if (!h) die("cannot open mesh.bin"); fseek(h, 0, SEEK_END); n = ftell(h); rewind(h); b.resize(n); if ((i64)fread(b.data(), 1, n, h) != n) die("cannot read mesh.bin"); fclose(h); } MPI_Bcast(&n, 1, MPI_INT64_T, 0, W); b.resize(n); MPI_Bcast(b.data(), (int)n, MPI_BYTE, 0, W);
    const char* p = b.data(); int hd[5]; memcpy(hd, p, 20); p += 20; if (hd[0] != DIM) die("mesh.bin does not match this program"); auto ints = [&](vector<int>& v, size_t c) { v.resize(c); memcpy(v.data(), p, 4 * c); p += 4 * c; }; X.resize((size_t)hd[1] * DIM); memcpy(X.data(), p, X.size() * 8); p += X.size() * 8;
    ints(node, hd[1]); ints(T, (size_t)hd[2] * ND); ints(dom, hd[2]); ints(BF, (size_t)hd[3] * NF); ints(BE, hd[3]); ints(BT, hd[3]); key.resize(hd[4]); for (int i = 0; i < hd[4]; i++) key[i] = mix(i + 1); with.assign(hd[4], {});
  }
  // split the starting mesh by recursive coordinate bisection; every rank works out the same answer
  void partition() {
    int n = ne(); vector<int> id(n), part(n, 0); std::iota(id.begin(), id.end(), 0); vector<double> c((size_t)n * DIM, 0.0); for (int e = 0; e < n; e++) for (int a = 0; a < ND; a++) for (int k = 0; k < DIM; k++) c[(size_t)e * DIM + k] += X[(size_t)T[e * ND + a] * DIM + k] / ND;
    auto rec = [&](auto&& self, int a, int b, int r0, int r1) -> void { if (r1 - r0 == 1) { for (int i = a; i < b; i++) part[id[i]] = r0; return; } int ax = 0; double best = -1; for (int k = 0; k < DIM; k++) { double lo = 1e300, hi = -1e300; for (int i = a; i < b; i++) { double v = c[(size_t)id[i] * DIM + k]; lo = std::min(lo, v); hi = std::max(hi, v); } if (hi - lo > best) { best = hi - lo; ax = k; } }
      int rm = (r0 + r1) / 2, m = a + (int)((i64)(b - a) * (rm - r0) / (r1 - r0)); std::nth_element(id.begin() + a, id.begin() + m, id.begin() + b, [&](int p, int q) { double u = c[(size_t)p * DIM + ax], v = c[(size_t)q * DIM + ax]; return u < v || (u == v && p < q); }); self(self, a, m, r0, rm); self(self, m, b, rm, r1); }; rec(rec, 0, n, 0, size_);
    vector<vector<int>> on(nn()); for (int e = 0; e < n; e++) for (int a = 0; a < ND; a++) { auto& v = on[node[T[e * ND + a]]]; if (std::find(v.begin(), v.end(), part[e]) == v.end()) v.push_back(part[e]); }
    Mesh m; vector<int> pt(np(), -1), nd(nn(), -1), el(n, -1); auto point = [&](int i) { if (pt[i] < 0) { pt[i] = m.np(); for (int k = 0; k < DIM; k++) m.X.push_back(X[(size_t)i * DIM + k]); int q = node[i]; if (nd[q] < 0) { nd[q] = m.nn(); m.key.push_back(key[q]); vector<int> o; for (int r : on[q]) if (r != rank_) o.push_back(r); std::sort(o.begin(), o.end()); m.with.push_back(o); } m.node.push_back(nd[q]); } return pt[i]; };
    for (int e = 0; e < n; e++) if (part[e] == rank_) { el[e] = m.ne(); for (int a = 0; a < ND; a++) { int q = point(T[e * ND + a]); m.T.push_back(q); } m.dom.push_back(dom[e]); }
    for (int i = 0; i < nb(); i++) if (el[BE[i]] >= 0) { for (int a = 0; a < NF; a++) m.BF.push_back(pt[BF[i * NF + a]]); m.BE.push_back(el[BE[i]]); m.BT.push_back(BT[i]); } *this = std::move(m);
  }
  void refine() { // each cell becomes 2, 4 or 8; no rank needs more than its own part of the mesh
    Mesh m; m.X = X; m.node = node; m.key = key; m.with = with; m.par.resize(nn()); for (int i = 0; i < nn(); i++) m.par[i] = {key[i], key[i]}; std::unordered_map<u64, int> pm; std::unordered_map<u64, int> nm; pm.reserve(T.size() * 2); nm.reserve(T.size() * 2); u64 np0 = np();
    auto mid = [&](int a, int b) { u64 k = a < b ? (u64)a * np0 + b : (u64)b * np0 + a; auto it = pm.find(k); if (it != pm.end()) return it->second; int id = m.np(); pm[k] = id; for (int q = 0; q < DIM; q++) m.X.push_back(.5 * (X[(size_t)a * DIM + q] + X[(size_t)b * DIM + q])); int p = node[a], q = node[b]; u64 nk = pairKey(key[p], key[q]); auto f = nm.find(nk); int n; if (f != nm.end()) n = f->second; else { n = m.nn(); nm[nk] = n; m.key.push_back(nk); m.par.push_back({key[p], key[q]}); vector<int> w; if (!with[p].empty() && !with[q].empty()) std::set_intersection(with[p].begin(), with[p].end(), with[q].begin(), with[q].end(), std::back_inserter(w)); m.with.push_back(w); } m.node.push_back(n); return id; };
    auto cell = [&](std::array<int, 4> c, int d) { for (int a = 0; a < ND; a++) m.T.push_back(c[a]); m.dom.push_back(d); }; int n = ne(); vector<int> childStart(n);
    for (int e = 0; e < n; e++) { const int* t = &T[e * ND]; int d = dom[e]; childStart[e] = m.ne(); if constexpr (DIM == 1) { int q = mid(t[0], t[1]); cell({t[0], q}, d); cell({q, t[1]}, d); }
      else if constexpr (DIM == 2) { int ab = mid(t[0], t[1]), bc = mid(t[1], t[2]), ca = mid(t[2], t[0]); cell({t[0], ab, ca}, d); cell({ab, t[1], bc}, d); cell({ca, bc, t[2]}, d); cell({ab, bc, ca}, d); }
      else { int ab = mid(t[0], t[1]), ac = mid(t[0], t[2]), ad = mid(t[0], t[3]), bc = mid(t[1], t[2]), bd = mid(t[1], t[3]), cd = mid(t[2], t[3]); cell({t[0], ab, ac, ad}, d); cell({ab, t[1], bc, bd}, d); cell({ac, bc, t[2], cd}, d); cell({ad, bd, cd, t[3]}, d);
        auto len = [&](int a, int b) { double s = 0; for (int k = 0; k < 3; k++) { double v = m.X[a * 3 + k] - m.X[b * 3 + k]; s += v * v; } return s; }; double l0 = len(ab, cd), l1 = len(ac, bd), l2 = len(ad, bc); std::array<int, 6> r = l0 <= l1 && l0 <= l2 ? std::array<int, 6>{ab, cd, ac, bc, bd, ad} : l1 <= l2 ? std::array<int, 6>{ac, bd, ab, bc, cd, ad} : std::array<int, 6>{ad, bc, ab, bd, cd, ac}; // r0-r1 is the shortest diagonal, r2..r5 go round it
        for (int k = 0; k < 4; k++) { std::array<int, 4> c{r[0], r[1], r[2 + k], r[2 + (k + 1) % 4]}; if (det(&m.X[c[0] * 3], &m.X[c[1] * 3], &m.X[c[2] * 3], &m.X[c[3] * 3]) < 0) std::swap(c[2], c[3]); cell(c, d); } } }
    vector<char> snapped; for (int i = 0; i < nb(); i++) { const int* f = &BF[i * NF]; vector<std::array<int, 3>> s; if (DIM == 1) s = {{f[0], 0, 0}}; else if (DIM == 2) { int q = mid(f[0], f[1]); s = {{f[0], q, 0}, {q, f[1], 0}}; } else { int a = mid(f[0], f[1]), b = mid(f[1], f[2]), c = mid(f[2], f[0]); s = {{f[0], a, c}, {a, f[1], b}, {c, b, f[2]}, {a, b, c}}; }
      for (auto& q : s) { int c0 = childStart[BE[i]], own = -1; for (int c = c0; c < c0 + (1 << DIM) && own < 0; c++) { int hit = 0; for (int a = 0; a < NF; a++) for (int b = 0; b < ND; b++) hit += m.T[(size_t)c * ND + b] == q[a]; if (hit == NF) own = c; } if (own < 0) die("lost a boundary face"); for (int a = 0; a < NF; a++) m.BF.push_back(q[a]); m.BE.push_back(own); m.BT.push_back(BT[i]); }
      const Round& R = ROUND[BT[i]]; if (R.on) for (int a = 0; a < NF; a++) for (int b = a + 1; b < NF; b++) { double* x = &m.X[(size_t)mid(f[a], f[b]) * DIM]; double u = (x[0] - R.cx) / R.rx, v = (x[1] - R.cy) / R.ry, l = std::sqrt(u * u + v * v); if (l > 0) { x[0] = R.cx + R.rx * u / l; x[1] = R.cy + R.ry * v / l; } } }
    *this = std::move(m); verify();
  }
  void refineKeeping() { // refine and remember the coarse mesh as a multigrid level
    finish(); Interp q; q.start = start; q.total = total; std::unordered_map<u64, i64> g; g.reserve(nn() * 2); for (int i = 0; i < nn(); i++) g[key[i]] = gid[i]; auto old = std::move(chain); chain.clear(); if (STAB) q.mesh = std::make_shared<Mesh>(*this); refine(); finish(); q.p.resize(own); for (int i = 0; i < own; i++) q.p[i] = {g.at(par[i][0]), g.at(par[i][1])}; chain = std::move(old); chain.insert(chain.begin(), std::move(q));
  }
  void neighbours() { vector<char> h(size_, 0); for (auto& w : with) for (int r : w) h[r] = 1; vector<char> g(size_); MPI_Alltoall(h.data(), 1, MPI_CHAR, g.data(), 1, MPI_CHAR, W); nbr.clear(); for (int r = 0; r < size_; r++) if (h[r] || g[r]) nbr.push_back(r); }
  void verify() { // a midpoint is shared only if the other rank created it too
    neighbours(); vector<vector<u64>> s(nbr.size()); vector<int> pos(size_, -1); for (size_t i = 0; i < nbr.size(); i++) pos[nbr[i]] = (int)i; for (int n = 0; n < nn(); n++) for (int r : with[n]) s[pos[r]].push_back(key[n]); auto g = trade(nbr, s); for (auto& v : g) std::sort(v.begin(), v.end()); for (int n = 0; n < nn(); n++) { auto& w = with[n]; w.erase(std::remove_if(w.begin(), w.end(), [&](int r) { auto& v = g[pos[r]]; return !std::binary_search(v.begin(), v.end(), key[n]); }), w.end()); }
  }
  void finish() { // number the unknowns: owned first, then copies of other ranks' nodes; geometry of every cell
    neighbours(); int n = nn(); vector<int> perm(n); own = 0; for (int i = 0; i < n; i++) if (with[i].empty() || with[i][0] > rank_) perm[i] = own++; int g = own; for (int i = 0; i < n; i++) if (!(with[i].empty() || with[i][0] > rank_)) perm[i] = g++;
    vector<u64> k2(n); vector<vector<int>> w2(n); for (int i = 0; i < n; i++) { k2[perm[i]] = key[i]; w2[perm[i]] = std::move(with[i]); } if (!par.empty()) { auto p2 = par; for (int i = 0; i < n; i++) p2[perm[i]] = par[i]; par.swap(p2); } key.swap(k2); with.swap(w2); for (int& v : node) v = perm[v];
    shared.assign(nbr.size(), {}); vector<int> pos(size_, -1); for (size_t i = 0; i < nbr.size(); i++) pos[nbr[i]] = (int)i; for (int i = 0; i < n; i++) for (int r : with[i]) shared[pos[r]].push_back(i); for (auto& s : shared) std::sort(s.begin(), s.end(), [&](int a, int b) { return key[a] < key[b]; });
    i64 o = own; start.assign(size_ + 1, 0); MPI_Allgather(&o, 1, MPI_INT64_T, &start[1], 1, MPI_INT64_T, W); for (int r = 0; r < size_; r++) start[r + 1] += start[r]; first = start[rank_]; total = start[size_]; start.pop_back(); gid.assign(n, -1); for (int i = 0; i < own; i++) gid[i] = first + i; share(gid, 1, [](i64 a, i64 b) { return std::max(a, b); });
    int E = ne(); grad.resize((size_t)E * ND * DIM); vol.resize(E); hE.resize(E); for (int e = 0; e < E; e++) { const double* p[4]; for (int a = 0; a < ND; a++) p[a] = &X[(size_t)T[e * ND + a] * DIM]; double D = det(p[0], p[1], p[DIM > 1 ? 2 : 0], p[DIM > 2 ? 3 : 0]), J[3][3], I[3][3]; vol[e] = std::fabs(D) / (DIM == 3 ? 6 : DIM); if (!(vol[e] > 0)) die("a mesh cell has no volume"); for (int i = 0; i < DIM; i++) for (int k = 0; k < DIM; k++) J[i][k] = p[i + 1][k] - p[0][k];
      if (DIM == 1) I[0][0] = 1 / D; else if (DIM == 2) { I[0][0] = J[1][1] / D; I[0][1] = -J[1][0] / D; I[1][0] = -J[0][1] / D; I[1][1] = J[0][0] / D; } else for (int i = 0; i < 3; i++) { const double *a = J[(i + 1) % 3], *b = J[(i + 2) % 3]; I[i][0] = (a[1] * b[2] - a[2] * b[1]) / D; I[i][1] = (a[2] * b[0] - a[0] * b[2]) / D; I[i][2] = (a[0] * b[1] - a[1] * b[0]) / D; }
      double* G = &grad[(size_t)e * ND * DIM]; for (int k = 0; k < DIM; k++) { double s = 0; for (int i = 0; i < DIM; i++) { G[(i + 1) * DIM + k] = I[i][k]; s -= I[i][k]; } G[k] = s; } double m = 0; for (int a = 0; a < ND; a++) for (int b = 0; b < a; b++) { double s = 0; for (int k = 0; k < DIM; k++) s += (p[a][k] - p[b][k]) * (p[a][k] - p[b][k]); m = std::max(m, s); } hE[e] = std::sqrt(m); }
  }
  // combine values of shared nodes over all ranks that hold them (sum, max, or ...)
  template <class V, class Op> void share(vector<V>& x, int bs, Op op) const {
    if (nbr.empty()) return; Tick t("communication"); size_t k = nbr.size(); static thread_local vector<vector<V>> s, r; s.resize(k); r.resize(k); vector<MPI_Request> q(2 * k); for (size_t i = 0; i < k; i++) { size_t c = shared[i].size() * bs; s[i].resize(c); r[i].resize(c); for (size_t j = 0; j < shared[i].size(); j++) for (int b = 0; b < bs; b++) s[i][j * bs + b] = x[(size_t)shared[i][j] * bs + b]; MPI_Irecv(r[i].data(), (int)c, mt<V>(), nbr[i], 5, W, &q[i]); MPI_Isend(s[i].data(), (int)c, mt<V>(), nbr[i], 5, W, &q[k + i]); }
    MPI_Waitall((int)(2 * k), q.data(), MPI_STATUSES_IGNORE); for (size_t i = 0; i < k; i++) for (size_t j = 0; j < shared[i].size(); j++) for (int b = 0; b < bs; b++) { V& v = x[(size_t)shared[i][j] * bs + b]; v = op(v, r[i][j * bs + b]); }
  }
  void sum(vector<double>& x, int bs) const { share(x, bs, [](double a, double b) { return a + b; }); }
};

// ParaView output: one .vtu per rank and a .pvtu that joins them
static void writeVtu(const Mesh& m, const std::string& dir, int frame, const vector<std::pair<std::string, vector<double>>>& pt, const vector<std::pair<std::string, vector<double>>>& cl) {
  Tick t("output"); char f[512]; snprintf(f, sizeof f, "%s/f%04d_%05d.vtu", dir.c_str(), frame, rank_); FILE* h = fopen(f, "wb"); if (!h) die("cannot write to the output folder"); i64 off = 0; int np = m.np(), ne = m.ne(); std::string hd = "<?xml version=\"1.0\"?>\n<VTKFile type=\"UnstructuredGrid\" version=\"1.0\" byte_order=\"LittleEndian\" header_type=\"UInt64\"><UnstructuredGrid><Piece NumberOfPoints=\"" + std::to_string(np) + "\" NumberOfCells=\"" + std::to_string(ne) + "\">\n";
  auto da = [&](const std::string& n, const char* ty, int c, i64 bytes) { hd += "<DataArray type=\"" + std::string(ty) + "\" Name=\"" + n + "\" NumberOfComponents=\"" + std::to_string(c) + "\" format=\"appended\" offset=\"" + std::to_string(off) + "\"/>\n"; off += bytes + 8; };
  hd += "<PointData>\n"; for (auto& q : pt) da(q.first, "Float64", 1, (i64)np * 8); hd += "</PointData><CellData>\n"; for (auto& q : cl) da(q.first, "Float64", 1, (i64)ne * 8); da("rank", "Int32", 1, (i64)ne * 4); hd += "</CellData><Points>\n"; da("Points", "Float64", 3, (i64)np * 24); hd += "</Points><Cells>\n"; da("connectivity", "Int32", 1, (i64)ne * ND * 4); da("offsets", "Int32", 1, (i64)ne * 4); da("types", "UInt8", 1, ne); hd += "</Cells></Piece></UnstructuredGrid><AppendedData encoding=\"raw\">_"; fwrite(hd.data(), 1, hd.size(), h);
  auto put = [&](const void* p, u64 b) { fwrite(&b, 8, 1, h); fwrite(p, 1, b, h); }; for (auto& q : pt) put(q.second.data(), (u64)np * 8); for (auto& q : cl) put(q.second.data(), (u64)ne * 8); vector<int> r(ne, rank_), of(ne); put(r.data(), (u64)ne * 4); vector<double> x((size_t)np * 3, 0.0); for (int i = 0; i < np; i++) for (int k = 0; k < DIM; k++) x[i * 3 + k] = m.X[(size_t)i * DIM + k]; put(x.data(), (u64)np * 24); put(m.T.data(), (u64)ne * ND * 4); for (int i = 0; i < ne; i++) of[i] = (i + 1) * ND; put(of.data(), (u64)ne * 4); vector<unsigned char> ty(ne, DIM == 1 ? 3 : DIM == 2 ? 5 : 10); put(ty.data(), ne); fputs("</AppendedData></VTKFile>\n", h); fclose(h);
  if (!rank_) { snprintf(f, sizeof f, "%s/f%04d.pvtu", dir.c_str(), frame); h = fopen(f, "w"); fprintf(h, "<?xml version=\"1.0\"?>\n<VTKFile type=\"PUnstructuredGrid\" version=\"1.0\" byte_order=\"LittleEndian\" header_type=\"UInt64\"><PUnstructuredGrid GhostLevel=\"0\"><PPointData>\n"); for (auto& q : pt) fprintf(h, "<PDataArray type=\"Float64\" Name=\"%s\"/>\n", q.first.c_str()); fprintf(h, "</PPointData><PCellData>\n"); for (auto& q : cl) fprintf(h, "<PDataArray type=\"Float64\" Name=\"%s\"/>\n", q.first.c_str()); fprintf(h, "<PDataArray type=\"Int32\" Name=\"rank\"/></PCellData><PPoints><PDataArray type=\"Float64\" Name=\"Points\" NumberOfComponents=\"3\"/></PPoints>\n"); for (int r = 0; r < size_; r++) fprintf(h, "<Piece Source=\"f%04d_%05d.vtu\"/>\n", frame, r); fprintf(h, "</PUnstructuredGrid></VTKFile>\n"); fclose(h); }
}
struct Options { int refine = 0; double dt = DT_, t1 = T1_, cfl = CFL_, tol = 1e-8; int frames = FRAMES_; std::string out; bool quiet = false; };
