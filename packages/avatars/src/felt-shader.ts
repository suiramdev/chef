export const feltVertex = `#version 300 es
void main() {
  vec2 corner = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  gl_Position = vec4(corner * 2.0 - 1.0, 0, 1);
}`;

export const feltFragment = `#version 300 es
precision highp float;

const vec2 cuff = vec2(23.0, 10.0);
const vec3 stem = vec3(21.0, 22.0, 16.0);
const float hatTop = 51.5;
const float sag = 3.2;
const float nudge = 0.35;
const vec4 folds[3] = vec4[3](vec4(-9.0, 15.0, 29.0, -3.0), vec4(2.0, 15.0, 33.0, 0.0), vec4(12.0, 15.0, 29.0, 3.0));
const vec3 cotton = vec3(0.93, 0.915, 0.89);
const vec3 light = normalize(vec3(-0.45, 0.72, 0.62));

uniform vec2 origin;
uniform vec2 window;
uniform float span;
uniform vec4 hat;
uniform vec3 warp;
uniform vec3 lobes[3];
uniform vec2 corners[12];
uniform int cornerCount;
uniform vec3 headPlace;
uniform vec3 headScale;
uniform vec3 skin;
uniform vec3 pile;
uniform float run;
uniform float foldDepth;

out vec4 color;

float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}

float noise(vec2 p) {
  vec2 cell = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash(cell), hash(cell + vec2(1, 0)), f.x),
    mix(hash(cell + vec2(0, 1)), hash(cell + vec2(1, 1)), f.x),
    f.y
  );
}

vec2 swirl(vec2 p) {
  return vec2(noise(p * 0.16 + 3.0), noise(p * 0.16 + 21.0)) - 0.5;
}

vec2 turned(vec2 p, float angle) {
  float c = cos(angle);
  float s = sin(angle);
  return vec2(c * p.x + s * p.y, c * p.y - s * p.x);
}

float box(vec2 p, vec2 size) {
  vec2 q = abs(p) - size;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0);
}

vec2 crownSpot(vec2 q) {
  float y = (0.5 - q.y) / warp.z;
  float x = (q.x - warp.x * pow(max(y, 0.0) / hatTop, 1.4)) / warp.y;
  y += sag * (1.0 - min(1.0, x * x / (cuff.x * cuff.x))) * clamp(1.0 - y / 14.0, 0.0, 1.0);
  return vec2(x, y);
}

float crownEdge(vec2 p) {
  float stemWidth = mix(stem.x, stem.y, clamp(p.y / stem.z, 0.0, 1.0));
  float e = exp(-(box(p - vec2(0, 5), vec2(cuff.x - 2.0, 10.0)) - 1.5) / 1.5);
  e += exp(-max(abs(p.x) - stemWidth, max(p.y - stem.z, -p.y)) / 1.5);
  for (int i = 0; i < 3; i++) e += exp(-(length(p - lobes[i].xy) - lobes[i].z) / 1.5);
  return max(-1.5 * log(max(e, 1e-30)), 1.2 - p.y);
}

float crownHeight(vec2 p) {
  float stemWidth = mix(stem.x, stem.y, clamp(p.y / stem.z, 0.0, 1.0));
  float top = max(0.0, p.y - stem.z + 9.0);
  float m = stemWidth * stemWidth - p.x * p.x + 8.0;
  float side = 0.8 * (m > 1.0 ? sqrt(m) : 1.0 + (m - 1.0) * 0.12);
  float ribs = 0.4 * cos(p.x * 0.8) * smoothstep(8.0, 14.0, abs(p.x));
  float e = exp((side - top * top * 0.09 + ribs) / 2.4);
  for (int i = 0; i < 3; i++) {
    vec2 v = p - lobes[i].xy;
    float n = lobes[i].z * lobes[i].z * 1.15 - dot(v, v);
    e += exp((n > 0.0 ? sqrt(n) * 1.25 + 7.0 : n * 0.09 + 7.0) / 2.4);
  }
  float z = 2.4 * log(max(e, 1e-20));
  float base = max(0.0, 5.0 - p.y);
  z -= base * base * 0.22;
  for (int i = 0; i < 3; i++) {
    vec2 a = folds[i].xy;
    vec2 along = vec2(folds[i].w, folds[i].z - folds[i].y);
    float t = clamp(dot(p - a, along) / dot(along, along), 0.0, 1.0);
    float d = length(p - a - along * t);
    z -= 4.6 * foldDepth * exp(-d * d / 3.2) * smoothstep(0.0, 0.35, t) * (1.0 - 0.7 * t);
  }
  return z;
}

float cuffRow(vec2 q) {
  return q.y - sag * (1.0 - q.x * q.x / (cuff.x * cuff.x));
}

float cuffEdge(vec2 q) {
  return box(vec2(q.x, cuffRow(q) - cuff.y * 0.5), vec2(cuff.x, cuff.y * 0.5) - 1.0) - 2.2;
}

float headEdge(vec2 p) {
  float d = 1e9;
  float side = 1.0;
  for (int i = 0; i < cornerCount; i++) {
    vec2 a = corners[i];
    vec2 b = corners[(i + cornerCount - 1) % cornerCount];
    vec2 e = b - a;
    vec2 w = p - a;
    vec2 t = w - e * clamp(dot(w, e) / dot(e, e), 0.0, 1.0);
    d = min(d, dot(t, t));
    bvec3 c = bvec3(p.y >= a.y, p.y < b.y, e.x * w.y > e.y * w.x);
    if (all(c) || all(not(c))) side = -side;
  }
  return side * sqrt(d) - headScale.z;
}

float headHeight(vec2 p) {
  float f = 0.0;
  for (int i = 0; i < cornerCount; i++) {
    vec2 a = corners[i];
    vec2 e = normalize(corners[(i + 1) % cornerCount] - a);
    vec2 m = vec2(-e.y, e.x);
    float h = dot(m, a);
    if (h < 0.0) {
      m = -m;
      h = -h;
    }
    f += pow(max(0.0, dot(m, p) / (h + headScale.z)), 5.0);
  }
  f = pow(f / (cornerCount > 9 ? 2.2 : 1.0), 0.2);
  return 27.0 * (f < 0.93 ? sqrt(1.04 - f * f) : 0.4183 - 2.22 * (f - 0.93));
}

vec3 tone(vec3 base, float lit) {
  vec3 low = base * base * 0.42 + base * 0.1;
  vec3 high = mix(base, vec3(1), 0.5);
  return lit < 0.5
    ? mix(low, base, smoothstep(0.0, 0.5, lit))
    : mix(base, high, smoothstep(0.5, 1.15, lit));
}

vec3 strands(vec2 p, float edge, vec2 outward, vec2 comb, float reach, float cell, float curl) {
  if (edge > reach * 1.2) return vec3(0);
  float clump = 0.6 + 0.55 * noise(p * 0.22);
  for (int layer = 0; layer < 18; layer++) {
    float h = 1.0 - float(layer) / 17.0;
    vec2 bend = comb * (h * reach) + vec2(-comb.y, comb.x) * sin(h * 3.1) * reach * curl;
    if (edge - dot(outward, bend) > 0.0) continue;
    vec2 spot = (p - bend) / cell;
    vec2 id = floor(spot);
    float shade = hash(id);
    float tall = (0.45 + 0.55 * hash(id + 5.1)) * clump;
    vec2 root = id + 0.5 + (vec2(shade, hash(id + 17.3)) - 0.5) * 0.7;
    if (h <= tall && length(spot - root) < mix(0.62, 0.2, h / tall)) return vec3(h, shade, 1.0);
  }
  return vec3(0, 0, edge < 0.0 ? 1.0 : 0.0);
}

void drawHead(vec2 p, vec2 onHat) {
  vec2 h = turned(p - headPlace.xy, headPlace.z);
  h = vec2(h.x, -h.y) / headScale.xy;
  float d = headEdge(h);
  if (d > pile.x * 1.2) return;
  vec2 outward = vec2(headEdge(h + vec2(nudge, 0)) - d, headEdge(h + vec2(0, nudge)) - d) / nudge;
  float z = headHeight(h);
  vec2 slope = vec2(headHeight(h + vec2(nudge, 0)) - z, headHeight(h + vec2(0, nudge)) - z) / nudge;
  vec3 n = normalize(vec3(-clamp(slope, -2.0, 2.0) * 0.85, 1));
  vec2 comb = normalize(
    n.xy + outward * smoothstep(-6.0, 0.0, d) * 0.9 + swirl(h) * 1.7 * pile.z - vec2(0, 0.3)
  );
  vec3 felt = strands(h, d, outward, comb, pile.x, pile.y, 0.22);
  if (felt.z == 0.0) return;
  float lit = 0.26 + 0.56 * max(0.0, dot(n, light)) + 0.06 * n.z;
  lit *= mix(0.66, 1.14, felt.x) * (0.88 + 0.24 * felt.y);
  float near = max(0.0, cuffEdge(onHat - vec2(1.2, 2.6)));
  lit *= 1.0 - 0.42 * exp(-near * near / 14.0);
  color = vec4(tone(skin, lit), 1);
}

void drawCuff(vec2 q) {
  float d = cuffEdge(q);
  if (d > pile.x) return;
  vec2 outward = vec2(cuffEdge(q + vec2(nudge, 0)) - d, cuffEdge(q + vec2(0, nudge)) - d) / nudge;
  float across = clamp(q.x / (cuff.x + 2.0), -1.0, 1.0);
  float row = cuffRow(q) / cuff.y;
  float rims = smoothstep(0.22, 0.0, row) - smoothstep(0.78, 1.0, row);
  vec3 n = normalize(vec3(across * 1.1, 0.12 + 0.9 * rims, sqrt(1.0 - across * across) + 0.25));
  vec2 stray = vec2(noise(q * 0.5), noise(q * 0.5 + 9.0)) - 0.5;
  vec2 comb = normalize(outward * 0.6 + vec2(0, 0.9) + stray);
  vec3 felt = strands(q, d, outward, comb, pile.x * 0.42, pile.y * 0.9, 0.1);
  if (felt.z == 0.0) return;
  float lit = 0.2 + 0.62 * max(0.0, dot(n, light));
  lit *= mix(0.72, 1.12, felt.x) * (0.88 + 0.24 * felt.y);
  lit *= 1.0 - 0.5 * exp(-max(0.0, cuffRow(q)) / 2.6);
  vec3 base = cotton;
  if (run >= 0.0) {
    float x = (q.x / cuff.x + 1.0) * 0.5;
    float from = run * 1.5 - 0.5;
    float inside = smoothstep(from - 0.02, from + 0.02, x) * smoothstep(from + 0.52, from + 0.48, x);
    base = mix(cotton, skin, inside);
  }
  color = vec4(tone(base, lit), 1);
}

void drawCrown(vec2 q) {
  vec2 p = crownSpot(q);
  float d = crownEdge(p);
  if (d > pile.x * 1.2) return;
  vec2 outward = vec2(crownEdge(p + vec2(nudge, 0)) - d, crownEdge(p + vec2(0, nudge)) - d) / nudge;
  float z = crownHeight(p);
  vec2 slope = vec2(crownHeight(p + vec2(nudge, 0)) - z, crownHeight(p + vec2(0, nudge)) - z) / nudge;
  vec3 n = normalize(vec3(-clamp(slope, -2.0, 2.0) * 0.8, 1));
  vec2 comb = normalize(
    n.xy * 1.1 + outward * smoothstep(-6.0, 0.0, d) * 0.9 + swirl(p) * 1.7 * pile.z - vec2(0, 0.3)
  );
  vec3 felt = strands(p, d, outward, comb, pile.x, pile.y, 0.22);
  if (felt.z == 0.0) return;
  float lit = 0.2 + 0.62 * max(0.0, dot(n, light)) + 0.06 * n.z;
  lit *= mix(0.62, 1.16, felt.x) * (0.86 + 0.28 * felt.y);
  lit *= 1.0 - 0.22 * smoothstep(9.0, 0.0, p.y);
  lit += 0.1 * smoothstep(-2.5, 1.0, d);
  color = vec4(tone(cotton, lit), 1);
}

void main() {
  vec2 pixel = gl_FragCoord.xy - origin;
  vec2 p = window + vec2(pixel.x, span - pixel.y) / span * (100.0 - 2.0 * window);
  vec2 onHat = turned(p - hat.xy, hat.z) / hat.w + vec2(0, cuff.y);
  color = vec4(0);
  drawHead(p, onHat);
  drawCuff(onHat);
  drawCrown(onHat);
}`;
