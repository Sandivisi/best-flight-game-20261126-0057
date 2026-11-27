// Ridge Runner — Sky Courier: the valley itself. A deterministic heightfield
// made of layered sine ridges, so the terrain is the same on every run, with
// the runway strip flattened to sea level and a river winding down the middle.
import { WORLD } from './config.js';
import { clamp } from './random.js';

// Ridge waves: each is [frequency along x, frequency along z, amplitude, phase].
const RIDGES = [
  [0.0042, 0.0011, 46, 1.7],
  [0.0016, 0.0026, 62, 4.1],
  [0.0090, 0.0007, 18, 0.4],
  [0.0021, 0.0044, 26, 2.9],
];

function ridgeHeight(x, z) {
  let h = 0;
  for (let i = 0; i < RIDGES.length; i += 1) {
    const r = RIDGES[i];
    h += r[2] * Math.sin(x * r[0] + r[3]) * Math.cos(z * r[1] + r[3] * 0.7);
  }
  return h;
}

/**
 * Ground height in metres at world (x, z). The valley floor follows a gentle
 * bowl: high at the sides, low near the centre line, with a river dip, and
 * the runway apron is flattened so a landing is possible.
 */
export function groundHeight(x, z) {
  const ax = Math.abs(x);
  const side = Math.pow(clamp((ax - 90) / WORLD.valleyHalfWidth, 0, 1), 1.6);
  let h = 8 + side * 120 + ridgeHeight(x, z) * (0.25 + side);
  // River dip along the centre line.
  const river = Math.sin(z * 0.004 + 1.2) * 60;
  const dRiver = Math.abs(x - river);
  if (dRiver < 55) h -= (1 - dRiver / 55) * 6;
  // Flatten the runway apron.
  const rw = WORLD.runway;
  const dx = Math.abs(x - rw.x);
  const dz = Math.abs(z - rw.z);
  if (dx < rw.width * 1.6 && dz < rw.length / 2 + 90) {
    const t = clamp(Math.max(dx / (rw.width * 1.6), dz / (rw.length / 2 + 90)), 0, 1);
    h = h * t * t;
  }
  return Math.max(0, h);
}

/** True when (x, z) is on the paved runway strip. */
export function onRunway(x, z) {
  const rw = WORLD.runway;
  return Math.abs(x - rw.x) <= rw.width / 2 && Math.abs(z - rw.z) <= rw.length / 2;
}

/** True when (x, z) is on the grass apron around the runway. */
export function nearRunway(x, z) {
  const rw = WORLD.runway;
  return Math.abs(x - rw.x) <= rw.width * 1.6 && Math.abs(z - rw.z) <= rw.length / 2 + 90;
}

/** Terrain colour for a patch at height `h`, with a sun-lit and shaded side. */
export function terrainColour(palette, h, slope, lit) {
  let base;
  if (h > 118) base = palette.snow;
  else if (h > 78) base = palette.rock;
  else if (h > 34) base = slope > 0.35 ? palette.rock : palette.grassDry;
  else base = palette.grass;
  if (!lit) return shade(base, 0.82);
  return base;
}

function shade(hex, factor) {
  const r = Math.round(parseInt(hex.slice(1, 3), 16) * factor);
  const g = Math.round(parseInt(hex.slice(3, 5), 16) * factor);
  const b = Math.round(parseInt(hex.slice(5, 7), 16) * factor);
  return `rgb(${r},${g},${b})`;
}

/** Blend a colour toward the fog colour by `amount` (0 = clear, 1 = full fog). */
export function fogBlend(hex, fogHex, amount) {
  const a = clamp(amount, 0, 1);
  const r = Math.round(lerpHex(hex, fogHex, 0, a));
  const g = Math.round(lerpHex(hex, fogHex, 2, a));
  const b = Math.round(lerpHex(hex, fogHex, 4, a));
  return `rgb(${r},${g},${b})`;
}

function lerpHex(hex, fogHex, offset, a) {
  const c = parseInt(hex.slice(1 + offset, 3 + offset), 16);
  const f = parseInt(fogHex.slice(1 + offset, 3 + offset), 16);
  return c + (f - c) * a;
}

/** Deterministic tree spots for a cell: returns 0..2 trees with offsets. */
export function treesInCell(cx, cz, seed) {
  let s = (Math.abs(cx) * 374761393 + Math.abs(cz) * 668265263 + seed * 974634) >>> 0;
  s = (s ^ (s >>> 13)) >>> 0;
  const count = s % 3;
  const out = [];
  for (let i = 0; i < count; i += 1) {
    s = (Math.imul(s, 1103515245) + 12345) >>> 0;
    out.push({ ox: ((s % 100) / 100 - 0.5) * 0.8, oz: (((s >>> 7) % 100) / 100 - 0.5) * 0.8 });
  }
  return out;
}
