// Offline simulation of one wave running up a sloping seabed until it breaks (a vertical slice of ocean).
// Water is hundreds of thousands of particles that carry velocity (APIC), made incompressible on a grid each step
// (pressure solve with exact slopes at the bed and an exact free surface). Units: water depth offshore = 1, gravity = 1.
// The two runs behind wave.bin (about 300,000 particles each): ./wavesim 45 0.55 0.02 spill.bin 34   and   ./wavesim 35 0.55 0.02 plunge.bin 30
// Finer grids need the whitewater threshold below raised, or smooth water gets marked as foam.
// Build: clang++ -O3 -ffast-math -std=c++17 wavesim.cpp -o wavesim     Run: ./wavesim <1/slope> <height/depth> <dx> <out.bin> <length of the slope>
#include <algorithm>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <vector>
using std::vector; typedef float F;
static int nx, ny; static double dx, X0 = 0, Y0 = -1.06; static double slope, xs = 11; static double Lx;
static double bed(double x) { return x < xs ? -1.0 : -1.0 + (x - xs) * slope; }
struct P { F x, y, u, v, ax, ay, bx, by, air; }; // affine: du/dx,du/dy, dv/dx,dv/dy ; air = whitewater carried along
static vector<P> ps; static vector<F> U, V, MU, MV, U0, wu, wv, phi, dens, prs; static vector<char> vu, vv;
#define IU(i, j) ((j) * (nx + 1) + (i))
#define IV(i, j) ((j) * nx + (i))
#define IC(i, j) ((j) * nx + (i))
static inline F cl(F a, F lo, F hi) { return a < lo ? lo : a > hi ? hi : a; }
static F smpU(double x, double y) { double gx = (x - X0) / dx, gy = (y - Y0) / dx - 0.5; int i = std::min(nx - 1, std::max(0, (int)floor(gx))), j = std::min(ny - 2, std::max(0, (int)floor(gy))); F a = cl(gx - i, 0, 1), b = cl(gy - j, 0, 1); return (1 - b) * ((1 - a) * U[IU(i, j)] + a * U[IU(i + 1, j)]) + b * ((1 - a) * U[IU(i, j + 1)] + a * U[IU(i + 1, j + 1)]); }
static F smpV(double x, double y) { double gx = (x - X0) / dx - 0.5, gy = (y - Y0) / dx; int i = std::min(nx - 2, std::max(0, (int)floor(gx))), j = std::min(ny - 1, std::max(0, (int)floor(gy))); F a = cl(gx - i, 0, 1), b = cl(gy - j, 0, 1); return (1 - b) * ((1 - a) * V[IV(i, j)] + a * V[IV(i + 1, j)]) + b * ((1 - a) * V[IV(i, j + 1)] + a * V[IV(i + 1, j + 1)]); }
static F smpC(const vector<F>& f, double x, double y) { double gx = (x - X0) / dx - 0.5, gy = (y - Y0) / dx - 0.5; int i = std::min(nx - 2, std::max(0, (int)floor(gx))), j = std::min(ny - 2, std::max(0, (int)floor(gy))); F a = cl(gx - i, 0, 1), b = cl(gy - j, 0, 1); return (1 - b) * ((1 - a) * f[IC(i, j)] + a * f[IC(i + 1, j)]) + b * ((1 - a) * f[IC(i, j + 1)] + a * f[IC(i + 1, j + 1)]); }
static void keep(P& p) { // stay inside: above the bed, inside the walls
  double b = bed(p.x) + 0.02 * dx; if (p.y < b) p.y = b; if (p.x < X0 + 0.02 * dx) p.x = X0 + 0.02 * dx; if (p.x > X0 + Lx - 0.02 * dx) p.x = X0 + Lx - 0.02 * dx; double top = Y0 + (ny - 1.01) * dx; if (p.y > top) { p.y = top; p.v = 0; } }
static void p2g() {
  std::fill(U.begin(), U.end(), 0); std::fill(V.begin(), V.end(), 0); std::fill(MU.begin(), MU.end(), 0); std::fill(MV.begin(), MV.end(), 0); std::fill(dens.begin(), dens.end(), 0);
  for (auto& p : ps) {
    { double gx = (p.x - X0) / dx, gy = (p.y - Y0) / dx - 0.5; int i = floor(gx), j = floor(gy); if (i >= 0 && i < nx && j >= 0 && j < ny - 1) { F a = gx - i, b = gy - j; for (int d = 0; d < 4; d++) { int ii = i + (d & 1), jj = j + (d >> 1); F w = ((d & 1) ? a : 1 - a) * ((d >> 1) ? b : 1 - b), rx = (ii - gx) * dx, ry = (jj - gy) * dx; U[IU(ii, jj)] += w * (p.u + p.ax * rx + p.ay * ry); MU[IU(ii, jj)] += w; } } }
    { double gx = (p.x - X0) / dx - 0.5, gy = (p.y - Y0) / dx; int i = floor(gx), j = floor(gy); if (i >= 0 && i < nx - 1 && j >= 0 && j < ny) { F a = gx - i, b = gy - j; for (int d = 0; d < 4; d++) { int ii = i + (d & 1), jj = j + (d >> 1); F w = ((d & 1) ? a : 1 - a) * ((d >> 1) ? b : 1 - b), rx = (ii - gx) * dx, ry = (jj - gy) * dx; V[IV(ii, jj)] += w * (p.v + p.bx * rx + p.by * ry); MV[IV(ii, jj)] += w; } } }
    { double gx = (p.x - X0) / dx - 0.5, gy = (p.y - Y0) / dx - 0.5; int i = floor(gx), j = floor(gy); if (i >= 0 && i < nx - 1 && j >= 0 && j < ny - 1) { F a = gx - i, b = gy - j; dens[IC(i, j)] += (1 - a) * (1 - b); dens[IC(i + 1, j)] += a * (1 - b); dens[IC(i, j + 1)] += (1 - a) * b; dens[IC(i + 1, j + 1)] += a * b; } }
  }
  for (size_t k = 0; k < U.size(); k++) { vu[k] = MU[k] > 1e-3; if (vu[k]) U[k] /= MU[k]; } for (size_t k = 0; k < V.size(); k++) { vv[k] = MV[k] > 1e-3; if (vv[k]) V[k] /= MV[k]; }
}
static void levelset() { // distance to the nearest particle, minus a radius
  const F R = 0.72 * dx, far = 3 * dx; std::fill(phi.begin(), phi.end(), far);
  for (auto& p : ps) { int i = floor((p.x - X0) / dx), j = floor((p.y - Y0) / dx); for (int jj = std::max(0, j - 1); jj <= std::min(ny - 1, j + 1); jj++) for (int ii = std::max(0, i - 1); ii <= std::min(nx - 1, i + 1); ii++) { F ddx = X0 + (ii + 0.5) * dx - p.x, ddy = Y0 + (jj + 0.5) * dx - p.y, d = sqrtf(ddx * ddx + ddy * ddy) - R; if (d < phi[IC(ii, jj)]) phi[IC(ii, jj)] = d; } }
  // cells holding the seabed count as water below the surface so the pressure sees the bed, not air
  for (int i = 0; i < nx; i++) { double b = bed(X0 + (i + 0.5) * dx); for (int j = 0; j < ny; j++) { double y = Y0 + (j + 0.5) * dx; if (y < b && phi[IC(i, j)] < 0.6 * dx) phi[IC(i, j)] = -0.5 * dx; } }
}
static vector<double> Ad, Ax, Ay, Pc, rr, zz, ss, qq, xx; static int lastIt = 0;
static void project(double dt) {
  const double sc = dt / (dx * dx); int N = nx * ny; std::fill(Ad.begin(), Ad.end(), 0); std::fill(Ax.begin(), Ax.end(), 0); std::fill(Ay.begin(), Ay.end(), 0); std::fill(rr.begin(), rr.end(), 0); std::fill(xx.begin(), xx.end(), 0);
  auto liq = [&](int i, int j) { return i >= 0 && i < nx && j >= 0 && j < ny && phi[IC(i, j)] < 0; };
  auto theta = [&](F in, F out) { return std::max(0.05f, in / (in - out)); };
  const double rho0 = 4.0;
  for (int j = 0; j < ny; j++) for (int i = 0; i < nx; i++) { int c = IC(i, j); if (phi[c] >= 0) continue; double b = 0;
    for (int d = 0; d < 4; d++) { int ii = i + (d == 0) - (d == 1), jj = j + (d == 2) - (d == 3); F w, vel; double s; if (d == 0) { w = wu[IU(i + 1, j)]; vel = U[IU(i + 1, j)]; s = -1; } else if (d == 1) { w = wu[IU(i, j)]; vel = U[IU(i, j)]; s = 1; } else if (d == 2) { w = wv[IV(i, j + 1)]; vel = V[IV(i, j + 1)]; s = -1; } else { w = wv[IV(i, j)]; vel = V[IV(i, j)]; s = 1; }
      if (w <= 0) continue; b += s * w * vel / dx; double t = w * sc; if (liq(ii, jj)) { Ad[c] += t; if (d == 0) Ax[c] = -t; if (d == 2) Ay[c] = -t; } else { F o = (ii >= 0 && ii < nx && jj >= 0 && jj < ny) ? phi[IC(ii, jj)] : 0.5f * dx; Ad[c] += t / theta(phi[c], o); } }
    // gently undo bunching so the water keeps its volume
    if (phi[c] < -0.5 * dx && dens[c] > rho0 * 1.02) b += std::min(0.6, 0.35 * (dens[c] / rho0 - 1.02)) * 0.08 / dt;
    rr[c] = b; if (Ad[c] == 0) { rr[c] = 0; } }
  // incomplete Cholesky preconditioned conjugate gradients
  for (int j = 0; j < ny; j++) for (int i = 0; i < nx; i++) { int c = IC(i, j); if (Ad[c] <= 0) { Pc[c] = 0; continue; } double e = Ad[c]; if (i) { double a = Ax[c - 1] * Pc[c - 1]; e -= a * a + 0.97 * Ax[c - 1] * Ay[c - 1] * Pc[c - 1] * Pc[c - 1]; } if (j) { double a = Ay[c - nx] * Pc[c - nx]; e -= a * a + 0.97 * Ay[c - nx] * Ax[c - nx] * Pc[c - nx] * Pc[c - nx]; } if (e < 0.25 * Ad[c]) e = Ad[c]; Pc[c] = 1 / sqrt(e); }
  auto pre = [&]() { for (int c = 0; c < N; c++) { if (Pc[c] == 0) { qq[c] = 0; continue; } double t = rr[c]; if (c % nx) t -= Ax[c - 1] * Pc[c - 1] * qq[c - 1]; if (c >= nx) t -= Ay[c - nx] * Pc[c - nx] * qq[c - nx]; qq[c] = t * Pc[c]; } for (int c = N - 1; c >= 0; c--) { if (Pc[c] == 0) { zz[c] = 0; continue; } double t = qq[c]; if (c % nx < nx - 1) t -= Ax[c] * Pc[c] * zz[c + 1]; if (c + nx < N) t -= Ay[c] * Pc[c] * zz[c + nx]; zz[c] = t * Pc[c]; } };
  double m0 = 0; for (int c = 0; c < N; c++) m0 = std::max(m0, fabs(rr[c])); if (m0 == 0) return; pre(); ss = zz; double sig = 0; for (int c = 0; c < N; c++) sig += zz[c] * rr[c]; int it = 0;
  for (; it < 400; it++) { double d = 0; for (int c = 0; c < N; c++) { if (Ad[c] <= 0) { zz[c] = 0; continue; } double t = Ad[c] * ss[c]; if (c % nx) t += Ax[c - 1] * ss[c - 1]; if (c % nx < nx - 1) t += Ax[c] * ss[c + 1]; if (c >= nx) t += Ay[c - nx] * ss[c - nx]; if (c + nx < N) t += Ay[c] * ss[c + nx]; zz[c] = t; d += t * ss[c]; }
    double a = sig / d, m = 0; for (int c = 0; c < N; c++) { xx[c] += a * ss[c]; rr[c] -= a * zz[c]; m = std::max(m, fabs(rr[c])); } if (m < 1e-5 * m0 || m < 1e-7) break; pre(); double s2 = 0; for (int c = 0; c < N; c++) s2 += zz[c] * rr[c]; double be = s2 / sig; sig = s2; for (int c = 0; c < N; c++) ss[c] = zz[c] + be * ss[c]; }
  lastIt = it; const double k = dt / dx;
  for (int j = 0; j < ny; j++) for (int i = 1; i < nx; i++) { int f = IU(i, j), a = IC(i - 1, j), b = IC(i, j); bool la = phi[a] < 0, lb = phi[b] < 0; if (wu[f] > 0 && (la || lb)) { double th = la && lb ? 1 : la ? theta(phi[a], phi[b]) : theta(phi[b], phi[a]); U[f] -= k * (xx[b] * lb - xx[a] * la) / th; vu[f] = 1; } else { vu[f] = 0; U[f] = 0; } }
  for (int j = 0; j < ny; j++) { U[IU(0, j)] = U[IU(nx, j)] = 0; vu[IU(0, j)] = vu[IU(nx, j)] = 1; }
  for (int j = 1; j < ny; j++) for (int i = 0; i < nx; i++) { int f = IV(i, j), a = IC(i, j - 1), b = IC(i, j); bool la = phi[a] < 0, lb = phi[b] < 0; if (wv[f] > 0 && (la || lb)) { double th = la && lb ? 1 : la ? theta(phi[a], phi[b]) : theta(phi[b], phi[a]); V[f] -= k * (xx[b] * lb - xx[a] * la) / th; vv[f] = 1; } else { vv[f] = 0; V[f] = 0; } }
}
static void extrap(vector<F>& f, vector<char>& ok, int w, int h, int layers) { static vector<int> add; static vector<F> val; for (int l = 0; l < layers; l++) { add.clear(); val.clear(); for (int j = 0; j < h; j++) for (int i = 0; i < w; i++) { int c = j * w + i; if (ok[c]) continue; F s = 0; int n = 0; if (i && ok[c - 1]) s += f[c - 1], n++; if (i < w - 1 && ok[c + 1]) s += f[c + 1], n++; if (j && ok[c - w]) s += f[c - w], n++; if (j < h - 1 && ok[c + w]) s += f[c + w], n++; if (n) add.push_back(c), val.push_back(s / n); } for (size_t k = 0; k < add.size(); k++) f[add[k]] = val[k], ok[add[k]] = 1; } }
static void g2p(double dt) {
  for (auto& p : ps) {
    { double gx = (p.x - X0) / dx, gy = (p.y - Y0) / dx - 0.5; int i = std::min(nx - 1, std::max(0, (int)floor(gx))), j = std::min(ny - 2, std::max(0, (int)floor(gy))); F a = gx - i, b = gy - j, f0 = U[IU(i, j)], f1 = U[IU(i + 1, j)], f2 = U[IU(i, j + 1)], f3 = U[IU(i + 1, j + 1)]; p.u = (1 - b) * ((1 - a) * f0 + a * f1) + b * ((1 - a) * f2 + a * f3); p.ax = ((1 - b) * (f1 - f0) + b * (f3 - f2)) / dx; p.ay = ((1 - a) * (f2 - f0) + a * (f3 - f1)) / dx; }
    { double gx = (p.x - X0) / dx - 0.5, gy = (p.y - Y0) / dx; int i = std::min(nx - 2, std::max(0, (int)floor(gx))), j = std::min(ny - 1, std::max(0, (int)floor(gy))); F a = gx - i, b = gy - j, f0 = V[IV(i, j)], f1 = V[IV(i + 1, j)], f2 = V[IV(i, j + 1)], f3 = V[IV(i + 1, j + 1)]; p.v = (1 - b) * ((1 - a) * f0 + a * f1) + b * ((1 - a) * f2 + a * f3); p.bx = ((1 - b) * (f1 - f0) + b * (f3 - f2)) / dx; p.by = ((1 - a) * (f2 - f0) + a * (f3 - f1)) / dx; }
  }
}
static vector<F> smo; static void smooth(int n) { smo = phi; static vector<F> t; for (int k = 0; k < n; k++) { t = smo; for (int j = 1; j < ny - 1; j++) for (int i = 1; i < nx - 1; i++) { int c = IC(i, j); smo[c] = 0.25f * t[c] + 0.125f * (t[c - 1] + t[c + 1] + t[c - nx] + t[c + nx]) + 0.0625f * (t[c - 1 - nx] + t[c + 1 - nx] + t[c - 1 + nx] + t[c + 1 + nx]); } } }
int main(int ac, char** av) {
  slope = 1 / atof(av[1]); double H = atof(av[2]); dx = atof(av[3]); FILE* out = fopen(av[4], "wb"); double end = ac > 5 ? atof(av[5]) : 1e9;
  Lx = xs + std::min(1.0 / slope * 1.02, end); double Hy = 1.06 + 1.15; nx = ceil(Lx / dx); ny = ceil(Hy / dx); Lx = nx * dx; U.assign((nx + 1) * ny, 0); MU = U0 = wu = U; V.assign(nx * (ny + 1), 0); MV = wv = V; vu.assign(U.size(), 0); vv.assign(V.size(), 0); phi.assign(nx * ny, 0); dens = phi; for (auto* a : {&Ad, &Ax, &Ay, &Pc, &rr, &zz, &ss, &qq, &xx}) a->assign(nx * ny, 0);
  // how much of each cell face is open water rather than seabed
  for (int j = 0; j < ny; j++) for (int i = 0; i <= nx; i++) { double b = bed(X0 + i * dx), y = Y0 + j * dx; double w = 1 - (b - y) / dx; wu[IU(i, j)] = i == 0 || i == nx ? 0 : w < 0.02 ? 0 : std::min(1.0, w); }
  for (int j = 0; j <= ny; j++) for (int i = 0; i < nx; i++) { double y = Y0 + j * dx, a = y - bed(X0 + i * dx), b = y - bed(X0 + (i + 1) * dx); double w = a >= 0 && b >= 0 ? 1 : a < 0 && b < 0 ? 0 : std::max(a, b) / (std::max(a, b) - std::min(a, b)); wv[IV(i, j)] = j == 0 ? 0 : w < 0.02 ? 0 : w; }
  const double k = sqrt(0.75 * H), c = sqrt(1 + H), xc = 5.4; auto eta = [&](double x) { double s = 1 / cosh(k * (x - xc)); return H * s * s; };
  srand(7); for (int j = 0; j < 2 * ny; j++) for (int i = 0; i < 2 * nx; i++) { double x = X0 + (i + 0.5 + 0.5 * (rand() / (double)RAND_MAX - 0.5)) * dx / 2, y = Y0 + (j + 0.5 + 0.5 * (rand() / (double)RAND_MAX - 0.5)) * dx / 2; double e = eta(x); if (y > e - 0.15 * dx || y < bed(x)) continue; double u = c * e / (1 + e), de = -2 * k * tanh(k * (x - xc)) * e, ux = c * de / ((1 + e) * (1 + e)); P p = {(F)x, (F)y, (F)u, (F)(-(y + 1) * ux), 0, 0, 0, 0, 0}; ps.push_back(p); }
  float hd[8] = {(float)nx, (float)ny, (float)dx, (float)slope, (float)H, (float)xs, (float)X0, (float)Y0}; fwrite(hd, 4, 8, out); fprintf(stderr, "slope 1:%s H %.2f grid %dx%d particles %zu\n", av[1], H, nx, ny, ps.size());
  double t = 0, nextOut = 0, dtOut = 0.1; int step = 0; double vol0 = ps.size(); (void)vol0;
  while (true) {
    F um = 0.3; for (auto& p : ps) um = std::max(um, p.u * p.u + p.v * p.v); double dt = std::min(0.02, 1.6 * dx / sqrt(um)); if (t + dt > nextOut) dt = std::max(1e-4, nextOut - t);
    p2g(); levelset(); for (auto& v : V) v -= dt; project(dt); extrap(U, vu, nx + 1, ny, 4); extrap(V, vv, nx, ny + 1, 4);
    for (auto& p : ps) { // whitewater: made where water slams together or tears at the surface, then slowly clears
      F f = smpC(phi, p.x, p.y); if (f > -2.5 * dx) { F sh = fabsf(p.ay + p.bx) + fabsf(p.ax - p.by), dv = hypotf(p.u - smpU(p.x, p.y), p.v - smpV(p.x, p.y)); p.air += dt * 6 * std::max(0.f, sh - 5.0f) * 0.12f + std::max(0.f, dv - 0.10f) * 0.8f; } p.air = std::min(1.5f, p.air) * (F)exp(-dt * 0.16); }
    g2p(dt); double maxx = 0, maxy = -9; for (auto& p : ps) { double mx = p.x + 0.5 * dt * p.u, my = p.y + 0.5 * dt * p.v; p.x += dt * smpU(mx, my); p.y += dt * smpV(mx, my); keep(p); if (p.y > maxy) maxy = p.y, maxx = p.x; }
    t += dt; step++;
    if (t >= nextOut - 1e-6) { nextOut += dtOut; levelset(); smooth(2); vector<F> am(nx * ny, 0), aw(nx * ny, 0); for (auto& p : ps) { int i = cl(floor((p.x - X0) / dx), 0, nx - 1), j = cl(floor((p.y - Y0) / dx), 0, ny - 1); am[IC(i, j)] += p.air; aw[IC(i, j)] += 1; }
      // keep a window around the crest: smoothed surface distance, speed and whitewater per cell
      int i0 = std::max(0, (int)((maxx - 9) / dx)), i1 = std::min(nx, (int)((maxx + 7) / dx)); float h2[4] = {(float)t, (float)i0, (float)i1, (float)maxx}; fwrite(h2, 4, 4, out); for (int j = 0; j < ny; j++) for (int i = i0; i < i1; i++) { int c2 = IC(i, j); F q[4] = {smo[c2], smpU(X0 + (i + 0.5) * dx, Y0 + (j + 0.5) * dx), smpV(X0 + (i + 0.5) * dx, Y0 + (j + 0.5) * dx), aw[c2] > 0 ? am[c2] / aw[c2] : 0}; short s[4] = {(short)cl(q[0] / dx * 8000, -32000, 32000), (short)cl(q[1] * 6000, -32000, 32000), (short)cl(q[2] * 6000, -32000, 32000), (short)(q[3] * 20000)}; fwrite(s, 2, 4, out); }
      if (((int)round(t / dtOut)) % 10 == 0) { fprintf(stderr, "1:%s t %.2f step %d crest x %.2f y %.3f depth %.3f umax %.2f it %d\n", av[1], t, step, maxx, maxy, -bed(maxx), sqrt(um), lastIt); fflush(out); } }
    if (maxx > X0 + Lx - 4.5 || t > 60) break;
  }
  fclose(out); return 0;
}
