/* ---------- rays against the surfer: the body as 16 rounded sticks, the board as a flattened ellipsoid ---------- */
export const BODY_GLSL = /* glsl */`
uniform vec4 uCapA[16], uCapB[16], uCapC[16], uBound; uniform mat4 uBoardInv; uniform vec3 uBoardHalf, uBoardCol;
float iCap(vec3 ro, vec3 rd, vec3 pa, vec3 pb, float r) {
  vec3 ba = pb - pa, oa = ro - pa; float baba = dot(ba, ba), bard = dot(ba, rd), baoa = dot(ba, oa), rdoa = dot(rd, oa), oaoa = dot(oa, oa), a = baba - bard * bard, b = baba * rdoa - baoa * bard, c = baba * oaoa - baoa * baoa - r * r * baba, h = b * b - a * c;
  if (h >= 0.0) { float t = (-b - sqrt(h)) / a, y = baoa + t * bard; if (y > 0.0 && y < baba) return t; vec3 oc = y <= 0.0 ? oa : ro - pb; b = dot(rd, oc); c = dot(oc, oc) - r * r; h = b * b - c; if (h > 0.0) return -b - sqrt(h); } return -1.0;
}
bool nearBody(vec3 o, vec3 d) { vec3 q = uBound.xyz - o; float b = dot(q, d), r = uBound.w; float c2 = dot(q, q) - b * b; return c2 < r * r && b > -r; }
// returns distance, or -1. n and col describe what was hit
float traceBody(vec3 o, vec3 d, out vec3 n, out vec3 col) {
  float best = 1e5; n = vec3(0, 1, 0); col = vec3(0.0); if (!nearBody(o, d)) return -1.0;
  for (int i = 0; i < 16; i++) { float r = uCapA[i].w; if (r <= 0.0) continue; float t = iCap(o, d, uCapA[i].xyz, uCapB[i].xyz, r); if (t > 0.0 && t < best) { best = t; vec3 p = o + d * t, pa = uCapA[i].xyz, ba = uCapB[i].xyz - pa; n = normalize(p - pa - ba * clamp(dot(p - pa, ba) / dot(ba, ba), 0.0, 1.0)); col = uCapC[i].rgb; } }
  vec3 bo = (uBoardInv * vec4(o, 1.0)).xyz / uBoardHalf, bd = (uBoardInv * vec4(d, 0.0)).xyz / uBoardHalf; float a = dot(bd, bd), b = dot(bo, bd), c = dot(bo, bo) - 1.0, h = b * b - a * c;
  if (h > 0.0) { float t = (-b - sqrt(h)) / a; if (t > 0.0 && t < best) { best = t; vec3 q = (bo + bd * t) / uBoardHalf; n = normalize(transpose(mat3(uBoardInv)) * q); col = uBoardCol; } }
  return best < 1e4 ? best : -1.0;
}
float bodyShadow(vec3 o, vec3 d) {
  if (!nearBody(o, d)) return 1.0; float s = 1.0;
  for (int i = 0; i < 16; i++) { float r = uCapA[i].w; if (r <= 0.0) continue; vec3 pa = uCapA[i].xyz, ba = uCapB[i].xyz - pa, oa = o - pa; float oad = dot(oa, d), dba = dot(d, ba), baba = dot(ba, ba), oaba = dot(oa, ba);
    vec2 th = vec2(-oad * baba + dba * oaba, oaba - oad * dba) / max(baba - dba * dba, 1e-4); th.x = max(th.x, 0.0001); th.y = clamp(th.y, 0.0, 1.0); vec3 p = pa + ba * th.y, q = o + d * th.x; float dd = length(p - q) / r; float w = 0.0093 * th.x / r; s = min(s, 1.0 - (1.0 - smoothstep(0.86 - 0.5 * w, 1.04 + 0.5 * w, dd)) * min(1.0, 1.6 / (w + 0.6))); } // the sun is half a degree wide, so shadows soften and fade with distance
  vec3 bo = (uBoardInv * vec4(o, 1.0)).xyz / uBoardHalf, bd = (uBoardInv * vec4(d, 0.0)).xyz / uBoardHalf; float a = dot(bd, bd), b = dot(bo, bd), t = max(0.0, -b / a), m = length(bo + bd * t); return min(s, smoothstep(0.86, 1.06, m));
}
`;
