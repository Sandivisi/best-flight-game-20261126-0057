// Ridge Runner — Sky Courier: the chase camera and the 3D-to-screen projection.
// The camera sits behind and above the plane, looking along its heading, so
// the pilot always sees where the nose points and the camera never fights them.
import { degToRad } from './random.js';

export const FOCAL = 620; // pixels: how strongly the world converges

/**
 * Build the camera for this frame from the plane: a point behind the nose,
 * above the fuselage, and the horizon line the sky meets the ground on.
 */
export function makeCamera(plane, viewHeight) {
  const h = degToRad(plane.heading);
  const back = 14; // metres behind the plane
  const up = 4.5; // metres above it
  const camX = plane.x - Math.sin(h) * back;
  const camY = plane.y + up;
  const camZ = plane.z - Math.cos(h) * back;
  // The horizon sits where the camera looks: level flight puts it mid-frame,
  // climbing lifts it, diving drops it, and banking tilts it with the plane.
  const horizon = viewHeight * 0.44 - plane.pitch * 7;
  return { x: camX, y: camY, z: camZ, heading: plane.heading, bank: plane.bank, horizon };
}

/**
 * Project a world point to screen space. Returns null when the point is
 * behind the camera. `out` is reused to avoid garbage each frame.
 */
export function project(cam, wx, wy, wz, viewWidth, out) {
  const dx = wx - cam.x;
  const dy = wy - cam.y;
  const dz = wz - cam.z;
  const h = degToRad(cam.heading);
  const sinH = Math.sin(h);
  const cosH = Math.cos(h);
  // Camera space: forward is +z along the heading, right is +x.
  const cz = dx * sinH + dz * cosH;
  if (cz < 2) return null;
  const cx = dx * cosH - dz * sinH;
  const scale = FOCAL / cz;
  // Roll the whole frame with the bank so the horizon tilts like a real one.
  const bank = degToRad(cam.bank);
  const sx = viewWidth / 2 + cx * scale;
  const sy = cam.horizon - dy * scale;
  const rx = viewWidth / 2 + (sx - viewWidth / 2) * Math.cos(bank) - (sy - cam.horizon) * Math.sin(bank);
  const ry = cam.horizon + (sx - viewWidth / 2) * Math.sin(bank) + (sy - cam.horizon) * Math.cos(bank);
  out.x = rx;
  out.y = ry;
  out.scale = scale;
  out.dist = cz;
  return out;
}

/** How far away a projected point is, for fog and draw order. */
export function fogAmount(dist, far) {
  if (dist < 120) return 0;
  return Math.min(1, (dist - 120) / (far - 120));
}
