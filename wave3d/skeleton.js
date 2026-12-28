// The surfer's joints in a relaxed standing pose, in metres, for a person 1.78 m tall. +X forward, +Y up, +Z to their right.
export const TALL = 1.78;
const D = [0, -0.72, 0.694], add = (a, d, k) => [a[0] + d[0] * k, a[1] + d[1] * k, a[2] + d[2] * k];
export const ARM = D, LEN = { upper: 0.285, fore: 0.25, hand: 0.17, thigh: 0.4255, shin: 0.4159 };
const sh = [-0.02, 1.435, 0.185], el = add(sh, D, LEN.upper), wr = add(el, D, LEN.fore), hd = add(wr, D, LEN.hand);
const hip = [0, 0.925, 0.095], kn = [0.012, 0.5, 0.112], an = [-0.015, 0.085, 0.12], toe = [0.15, 0.03, 0.135];
export const J = { pelvis: [0, 0.97, 0], spine: [-0.005, 1.08, 0], chest: [-0.01, 1.24, 0], neck: [-0.02, 1.49, 0], head: [-0.005, 1.57, 0], top: [0, 1.78, 0], shoulder: sh, elbow: el, wrist: wr, hand: hd, hip, knee: kn, ankle: an, toe };
// bone order used by the mesh
export const BONES = ["pelvis", "spine", "chest", "neck", "head", "armR", "foreR", "handR", "armL", "foreL", "handL", "thighR", "shinR", "footR", "thighL", "shinL", "footL"];
export const left = p => [p[0], p[1], -p[2]];
