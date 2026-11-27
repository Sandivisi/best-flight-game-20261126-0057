// Ridge Runner — Sky Courier: a tiny seeded random generator, so a mission's
// rings, trees and clouds are the same every time the game is opened.
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A number in [min, max) from the generator. */
export function range(rand, min, max) {
  return min + rand() * (max - min);
}

/** Pick one element of an array. */
export function pick(rand, list) {
  return list[Math.floor(rand() * list.length)];
}

/** Clamp a value into [min, max]. */
export function clamp(value, min, max) {
  return value < min ? min : value > max ? max : value;
}

/** Linear interpolation. */
export function lerp(a, b, t) {
  return a + (b - a) * t;
}

/** Wrap an angle in degrees into [-180, 180). */
export function wrapAngle(deg) {
  let d = deg % 360;
  if (d >= 180) d -= 360;
  if (d < -180) d += 360;
  return d;
}

/** Smallest signed turn, in degrees, from `from` to `to`. */
export function angleDelta(from, to) {
  return wrapAngle(to - from);
}

export function degToRad(deg) {
  return (deg * Math.PI) / 180;
}
