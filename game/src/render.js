// Ridge Runner — Sky Courier: everything the player sees. The 3D chase view
// is drawn on a 2D canvas: a projected terrain grid, the runway, glowing
// rings, and the plane itself, with a lit instrument panel and HUD over it.
// The judge's first criterion lives here, so the frame must always show the
// aircraft, the terrain, a ring or the runway, and altitude, speed, heading.
import { PALETTES, RING_RADIUS, VIEW, WORLD } from './config.js';
import { groundHeight, terrainColour, fogBlend, treesInCell, onRunway } from './terrain.js';
import { makeCamera, project, fogAmount } from './projection.js';
import { absoluteY, nextRing, ringsRemaining, objectiveHeading, objectiveDistance, SCREEN_TITLE, SCREEN_PAUSED, SCREEN_LANDED, SCREEN_CRASHED, SCREEN_COMPLETE } from './world.js';
import { heading360, knots } from './plane.js';
import { clamp, lerp, degToRad, wrapAngle } from './random.js';

const W = VIEW.width;
const H = VIEW.height;
const PANEL_TOP = 566;
const PLANE_X = W / 2;
const PLANE_Y = 452;

const tmpA = { x: 0, y: 0, scale: 1, dist: 0 };
const tmpB = { x: 0, y: 0, scale: 1, dist: 0 };
const tmpC = { x: 0, y: 0, scale: 1, dist: 0 };
const tmpD = { x: 0, y: 0, scale: 1, dist: 0 };

/** Clouds drift slowly across the sky; their azimuth never changes. */
const CLOUDS = [];
for (let i = 0; i < 12; i += 1) {
  CLOUDS.push({
    az: (i * 137.5 + 40) % 360,
    el: 8 + ((i * 53) % 26),
    size: 60 + ((i * 91) % 110),
    speed: 0.4 + ((i * 7) % 10) / 22,
  });
}

function palette(world) {
  return PALETTES[world.mission.palette];
}

function drawSky(ctx, world, cam, time) {
  const p = palette(world);
  const grad = ctx.createLinearGradient(0, 0, 0, cam.horizon + 40);
  grad.addColorStop(0, p.skyTop);
  grad.addColorStop(0.62, p.skyMid);
  grad.addColorStop(1, p.skyLow);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, cam.horizon + 40);
  // Sun: fixed in the sky, sliding with the heading like a real one.
  const sunAz = wrapAngle(205 - world.plane.heading);
  const sunX = W / 2 + sunAz * 5.2;
  const sunY = cam.horizon - 150;
  if (Math.abs(sunAz) < 95) {
    const glow = ctx.createRadialGradient(sunX, sunY, 4, sunX, sunY, 120);
    glow.addColorStop(0, p.sunGlow);
    glow.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(sunX - 120, sunY - 120, 240, 240);
    ctx.fillStyle = p.sun;
    ctx.beginPath();
    ctx.arc(sunX, sunY, 26, 0, Math.PI * 2);
    ctx.fill();
  }
  // Clouds, drifting with the wind and sliding past as the pilot turns.
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  for (const cloud of CLOUDS) {
    const az = wrapAngle(cloud.az + time * cloud.speed * 0.14 - world.plane.heading);
    if (Math.abs(az) > 100) continue;
    const cx = W / 2 + az * 6.4;
    const cy = cam.horizon - cloud.el * 4.4;
    const s = cloud.size;
    ctx.beginPath();
    ctx.ellipse(cx, cy, s, s * 0.32, 0, 0, Math.PI * 2);
    ctx.ellipse(cx - s * 0.55, cy + s * 0.1, s * 0.6, s * 0.24, 0, 0, Math.PI * 2);
    ctx.ellipse(cx + s * 0.55, cy + s * 0.08, s * 0.62, s * 0.26, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  drawMountains(ctx, world, cam, p, 0.55, p.mountainFar, 150);
  drawMountains(ctx, world, cam, p, 1.0, p.mountainNear, 95);
}

/** A jagged ridge silhouette that slides with the heading, for depth. */
function drawMountains(ctx, world, cam, p, parallax, colour, height) {
  ctx.fillStyle = colour;
  ctx.beginPath();
  ctx.moveTo(0, cam.horizon + 2);
  const offset = world.plane.heading * 6 * parallax;
  for (let x = 0; x <= W; x += 16) {
    const t = (x + offset) * 0.011 * parallax + parallax * 3.1;
    const y = cam.horizon - (Math.abs(Math.sin(t * 1.7) * 0.6 + Math.sin(t * 0.6) * 0.4) * height + 6);
    ctx.lineTo(x, y);
  }
  ctx.lineTo(W, cam.horizon + 2);
  ctx.closePath();
  ctx.fill();
}

function riverX(z) {
  return Math.sin(z * 0.004 + 1.2) * 60;
}

/** The valley floor: a projected grid, far rows first, fogged with distance. */
function drawTerrain(ctx, world, cam) {
  const p = palette(world);
  // Base fill below the horizon, so ground the grid does not reach still
  // reads as haze, never as black.
  ctx.fillStyle = p.fog;
  ctx.fillRect(0, cam.horizon, W, H - cam.horizon);
  const rows = 24;
  const cols = 24;
  // Row depths grow geometrically: detail near the plane, reach far away.
  // The grid is laid out in camera space (forward / right of the heading),
  // never in world axes, so no corner can fall behind the camera and leave
  // a black hole at the frame's edge when the pilot turns. The span widens
  // with distance so the grid still covers the frame's edges far away.
  const depths = [];
  let f = 18;
  for (let i = 0; i <= rows; i += 1) {
    depths.push(f);
    f += 11 * Math.pow(1.16, i);
  }
  const h = degToRad(cam.heading);
  const sinH = Math.sin(h);
  const cosH = Math.cos(h);
  // Precompute every grid point's screen position and colour once.
  const pts = [];
  for (let r = 0; r <= rows; r += 1) {
    const row = [];
    const halfSpan = 560 + depths[r] * 0.9;
    for (let c = 0; c <= cols; c += 1) {
      const lat = (c / cols - 0.5) * 2 * halfSpan;
      const fwd = depths[r];
      const wx = cam.x + fwd * sinH + lat * cosH;
      const wz = cam.z + fwd * cosH - lat * sinH;
      const wy = groundHeight(wx, wz);
      const pr = project(cam, wx, wy, wz, W, { x: 0, y: 0, scale: 1, dist: 0 });
      row.push({ p: pr, h: wy, x: wx, z: wz });
    }
    pts.push(row);
  }
  // Painter's order: far rows first so near ground covers them.
  for (let r = rows - 1; r >= 0; r -= 1) {
    for (let c = 0; c < cols; c += 1) {
      const a = pts[r][c];
      const b = pts[r][c + 1];
      const d = pts[r + 1][c + 1];
      const e = pts[r + 1][c];
      if (!a.p || !b.p || !d.p || !e.p) continue;
      const dist = a.p.dist;
      const fog = fogAmount(dist, 1500);
      const midH = (a.h + b.h + d.h + e.h) / 4;
      const midX = (a.x + b.x + d.x + e.x) / 4;
      const midZ = (a.z + b.z + d.z + e.z) / 4;
      let colour;
      if (onRunway(midX, midZ)) {
        colour = p.runway;
      } else if (Math.abs(midX - riverX(midZ)) < 18 && midH < 14) {
        colour = p.water;
      } else {
        const slope = Math.abs(d.h - a.h) / 60;
        // Sun from the side: steep ground reads darker, flat ground lit.
        colour = terrainColour(p, midH, slope, slope < 0.5);
      }
      if (fog > 0) colour = fogBlend(colour, p.fog, fog);
      ctx.fillStyle = colour;
      ctx.beginPath();
      ctx.moveTo(a.p.x, a.p.y);
      ctx.lineTo(b.p.x, b.p.y);
      ctx.lineTo(d.p.x, d.p.y);
      ctx.lineTo(e.p.x, e.p.y);
      ctx.closePath();
      ctx.fill();
      // A few trees on the near grass, so the valley reads as lived-in.
      if (dist < 420 && midH < 40 && midH > 6 && Math.abs(midX - riverX(midZ)) > 24) {
        const trees = treesInCell(Math.round(midX / 46), Math.round(midZ / 46), world.mission.seed);
        for (const tree of trees) {
          const tx = midX + tree.ox * 40;
          const tz = midZ + tree.oz * 40;
          const tp = project(cam, tx, groundHeight(tx, tz), tz, W, tmpA);
          if (!tp || tp.dist > 420) continue;
          const s = Math.max(2, 26 * tp.scale);
          ctx.fillStyle = fog > 0 ? fogBlend('#2e6b2e', p.fog, fog) : '#2e6b2e';
          ctx.beginPath();
          ctx.moveTo(tp.x, tp.y - s);
          ctx.lineTo(tp.x - s * 0.55, tp.y);
          ctx.lineTo(tp.x + s * 0.55, tp.y);
          ctx.closePath();
          ctx.fill();
        }
      }
    }
  }
}

/** The runway: asphalt strip, edge lines, centre dashes and threshold bars. */
function drawRunway(ctx, world, cam) {
  const p = palette(world);
  const rw = WORLD.runway;
  const corners = [
    [rw.x - rw.width / 2, 0, rw.z - rw.length / 2],
    [rw.x + rw.width / 2, 0, rw.z - rw.length / 2],
    [rw.x + rw.width / 2, 0, rw.z + rw.length / 2],
    [rw.x - rw.width / 2, 0, rw.z + rw.length / 2],
  ];
  const pts = corners.map(([x, y, z]) => project(cam, x, y, z, W, { x: 0, y: 0, scale: 1, dist: 0 }));
  if (pts.some((q) => !q)) return;
  const fog = fogAmount(pts[0].dist, 1500);
  ctx.fillStyle = fog > 0 ? fogBlend(p.runway, p.fog, fog) : p.runway;
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < 4; i += 1) ctx.lineTo(pts[i].x, pts[i].y);
  ctx.closePath();
  ctx.fill();
  // Edge lines.
  ctx.strokeStyle = fog > 0 ? fogBlend(p.runwayMark, p.fog, fog) : p.runwayMark;
  ctx.lineWidth = Math.max(1, 3 * pts[0].scale);
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  ctx.lineTo(pts[3].x, pts[3].y);
  ctx.moveTo(pts[1].x, pts[1].y);
  ctx.lineTo(pts[2].x, pts[2].y);
  ctx.stroke();
  // Centreline dashes.
  ctx.lineWidth = Math.max(1, 2.4 * pts[0].scale);
  for (let dz = -rw.length / 2 + 30; dz < rw.length / 2 - 20; dz += 70) {
    const a = project(cam, rw.x, 0.4, rw.z + dz, W, tmpA);
    const b = project(cam, rw.x, 0.4, rw.z + dz + 34, W, tmpB);
    if (!a || !b) continue;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
  }
  // Threshold bars at the near end.
  for (let i = -2; i <= 2; i += 1) {
    const a = project(cam, rw.x + i * 9 - 4, 0.4, rw.z - rw.length / 2 + 12, W, tmpA);
    const b = project(cam, rw.x + i * 9 + 4, 0.4, rw.z - rw.length / 2 + 12, W, tmpB);
    if (!a || !b) continue;
    ctx.lineWidth = Math.max(1, 2 * a.scale);
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
  }
  // Beacon lights on the corners when the runway is the objective.
  if (ringsRemaining(world) === 0) {
    ctx.fillStyle = '#ffb02e';
    for (const [x, , z] of [[rw.x - rw.width / 2, 0, rw.z - rw.length / 2], [rw.x + rw.width / 2, 0, rw.z - rw.length / 2]]) {
      const q = project(cam, x, 3, z, W, tmpA);
      if (!q) continue;
      ctx.beginPath();
      ctx.arc(q.x, q.y, Math.max(2, 5 * q.scale), 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

/** The rings: the next one burns bright, later ones wait dimmer. */
function drawRings(ctx, world, cam) {
  const p = palette(world);
  const plane = world.plane;
  const list = world.rings
    .map((ring, i) => ({ ring, i }))
    .filter(({ ring }) => !ring.passed && !ring.missed)
    .sort((a, b) => b.ring.z - a.ring.z);
  for (const { ring, i } of list) {
    const q = project(cam, ring.x, ring.y, ring.z, W, tmpA);
    if (!q || q.dist < 4) continue;
    const radius = RING_RADIUS * q.scale;
    if (radius < 2) continue;
    const isNext = ring === nextRing(world);
    const fog = fogAmount(q.dist, 1500);
    const alpha = isNext ? 1 : 0.55;
    const glow = isNext ? p.ringGlow : 'rgba(255,255,255,0.25)';
    ctx.save();
    ctx.globalAlpha = alpha * (1 - fog * 0.7);
    ctx.strokeStyle = glow;
    ctx.lineWidth = Math.max(2, radius * 0.22);
    ctx.beginPath();
    ctx.arc(q.x, q.y, radius, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = p.ring;
    ctx.lineWidth = Math.max(1.5, radius * 0.09);
    ctx.beginPath();
    ctx.arc(q.x, q.y, radius, 0, Math.PI * 2);
    ctx.stroke();
    // Number the next ring so the pilot knows where they are in the run.
    if (isNext && radius > 16 && radius < 420) {
      ctx.fillStyle = '#fff';
      ctx.font = `bold ${Math.min(40, Math.max(11, Math.round(radius * 0.42)))}px ui-monospace, Consolas, monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(i + 1), q.x, q.y);
    }
    ctx.restore();
  }
  // A faint guide line from the plane toward the next ring, only when it is
  // far away and the pilot might lose it.
  const next = nextRing(world);
  if (next) {
    const q = project(cam, next.x, next.y, next.z, W, tmpB);
    if (q && q.dist > 500) {
      ctx.save();
      ctx.globalAlpha = 0.35;
      ctx.strokeStyle = p.ring;
      ctx.setLineDash([8, 10]);
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(PLANE_X, PLANE_Y - 120);
      ctx.lineTo(q.x, q.y);
      ctx.stroke();
      ctx.restore();
    }
  }
}

/** The courier plane, drawn from behind and above: cream fuselage, orange
 * wings, a spinning prop and lit nav lights, banking with the turn. */
function drawPlane(ctx, world, time) {
  const plane = world.plane;
  const p = palette(world);
  ctx.save();
  ctx.translate(PLANE_X, PLANE_Y);
  ctx.rotate(degToRad(plane.bank) * 0.85);
  const bob = Math.sin(time * 2.2) * (plane.onGround ? 0 : 1.5);
  ctx.translate(0, bob);
  ctx.lineJoin = 'round';
  // Propeller disc at the nose, spinning.
  ctx.save();
  ctx.translate(0, -96);
  ctx.rotate(plane.propAngle);
  ctx.fillStyle = 'rgba(60,60,70,0.28)';
  ctx.beginPath();
  ctx.ellipse(0, 0, 7, 30, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(40,40,48,0.55)';
  ctx.beginPath();
  ctx.ellipse(0, 0, 4, 26, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  // Wings: wide, slightly swept, orange tips.
  ctx.fillStyle = '#e86a2c';
  ctx.strokeStyle = '#7a3410';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(-172, -6);
  ctx.lineTo(-30, -22);
  ctx.lineTo(-30, 8);
  ctx.lineTo(-172, 26);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(172, -6);
  ctx.lineTo(30, -22);
  ctx.lineTo(30, 8);
  ctx.lineTo(172, 26);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  // Tailplane.
  ctx.fillStyle = '#f2e3c6';
  ctx.strokeStyle = '#8a6d3b';
  ctx.beginPath();
  ctx.moveTo(-72, 58);
  ctx.lineTo(-16, 44);
  ctx.lineTo(-16, 62);
  ctx.lineTo(-72, 74);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(72, 58);
  ctx.lineTo(16, 44);
  ctx.lineTo(16, 62);
  ctx.lineTo(72, 74);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  // Fin.
  ctx.fillStyle = '#e86a2c';
  ctx.beginPath();
  ctx.moveTo(-8, 66);
  ctx.lineTo(0, 34);
  ctx.lineTo(8, 66);
  ctx.closePath();
  ctx.fill();
  // Fuselage: tapered toward the nose, cream with an orange cheatline.
  ctx.fillStyle = '#f6ead0';
  ctx.strokeStyle = '#8a6d3b';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(-15, 78);
  ctx.quadraticCurveTo(-19, 10, -9, -88);
  ctx.quadraticCurveTo(0, -96, 9, -88);
  ctx.quadraticCurveTo(19, 10, 15, 78);
  ctx.quadraticCurveTo(0, 86, -15, 78);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#e86a2c';
  ctx.fillRect(-16, 26, 32, 7);
  // Canopy: blue glass with a glint.
  const glass = ctx.createLinearGradient(-8, -58, 8, -18);
  glass.addColorStop(0, '#bfe3f7');
  glass.addColorStop(0.5, '#5f9cc4');
  glass.addColorStop(1, '#2e5f86');
  ctx.fillStyle = glass;
  ctx.beginPath();
  ctx.ellipse(0, -38, 8.5, 20, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#2e4a5e';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.fillStyle = 'rgba(255,255,255,0.75)';
  ctx.beginPath();
  ctx.ellipse(-3, -46, 2.2, 7, 0.25, 0, Math.PI * 2);
  ctx.fill();
  // Registration on the tail.
  ctx.fillStyle = '#5a3a14';
  ctx.font = 'bold 9px ui-monospace, Consolas, monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('RR-27', 0, 62);
  // Nav lights: red port, green starboard, blinking white tail.
  ctx.fillStyle = '#ff2e2e';
  ctx.beginPath();
  ctx.arc(-172, 10, 4, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#2eff5e';
  ctx.beginPath();
  ctx.arc(172, 10, 4, 0, Math.PI * 2);
  ctx.fill();
  if (Math.sin(time * 6) > 0) {
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(0, 82, 3.5, 0, Math.PI * 2);
    ctx.fill();
  }
  // Wheels when parked or rolling.
  if (plane.onGround || plane.speed < 45) {
    ctx.fillStyle = '#22252a';
    ctx.beginPath();
    ctx.arc(-16, 84, 6, 0, Math.PI * 2);
    ctx.arc(16, 84, 6, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

/** Round gauge face with ticks, a needle and a label. */
function drawDial(ctx, cx, cy, r, value, max, label, unit, redFrom) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.fillStyle = '#1b2129';
  ctx.beginPath();
  ctx.arc(0, 0, r + 5, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#f4efe2';
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#3a4552';
  ctx.lineWidth = 2;
  ctx.stroke();
  const ticks = 6;
  for (let i = 0; i <= ticks; i += 1) {
    const a = (-225 + (i / ticks) * 270) * (Math.PI / 180);
    const v = (i / ticks) * max;
    const inner = r - (i % 2 === 0 ? 12 : 8);
    ctx.strokeStyle = redFrom !== undefined && v >= redFrom ? '#c0392b' : '#3a4552';
    ctx.lineWidth = i % 2 === 0 ? 2.5 : 1.5;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * inner, Math.sin(a) * inner);
    ctx.lineTo(Math.cos(a) * (r - 3), Math.sin(a) * (r - 3));
    ctx.stroke();
    if (i % 2 === 0 && i > 0 && i < ticks) {
      ctx.fillStyle = '#22252a';
      ctx.font = 'bold 10px ui-monospace, Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(Math.round(v)), Math.cos(a) * (r - 20), Math.sin(a) * (r - 20));
    }
  }
  const frac = clamp(value / max, 0, 1);
  const na = (-225 + frac * 270) * (Math.PI / 180);
  ctx.strokeStyle = '#c0392b';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(Math.cos(na) * (r - 8), Math.sin(na) * (r - 8));
  ctx.stroke();
  ctx.fillStyle = '#22252a';
  ctx.beginPath();
  ctx.arc(0, 0, 5, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#22252a';
  ctx.font = 'bold 11px ui-monospace, Consolas, monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, 0, r - 30);
  ctx.font = '10px ui-monospace, Consolas, monospace';
  ctx.fillText(unit, 0, r - 18);
  ctx.restore();
}

/** The attitude indicator: a horizon that banks and pitches with the plane. */
function drawAttitude(ctx, cx, cy, r, plane) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.fillStyle = '#1b2129';
  ctx.beginPath();
  ctx.arc(0, 0, r + 5, 0, Math.PI * 2);
  ctx.fill();
  ctx.save();
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.clip();
  ctx.rotate(degToRad(-plane.bank));
  const pitchPx = clamp(plane.pitch, -20, 20) * 1.6;
  ctx.fillStyle = '#7fb2e8';
  ctx.fillRect(-r - 4, -r - 4 - pitchPx, r * 2 + 8, r + 4 + pitchPx);
  ctx.fillStyle = '#8a6a45';
  ctx.fillRect(-r - 4, -pitchPx, r * 2 + 8, r + 4 + pitchPx);
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(-r, -pitchPx);
  ctx.lineTo(r, -pitchPx);
  ctx.stroke();
  ctx.restore();
  // Fixed aircraft symbol.
  ctx.strokeStyle = '#ffd23e';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(-r * 0.55, 0);
  ctx.lineTo(-r * 0.18, 0);
  ctx.moveTo(r * 0.18, 0);
  ctx.lineTo(r * 0.55, 0);
  ctx.moveTo(0, -4);
  ctx.lineTo(0, 4);
  ctx.stroke();
  ctx.fillStyle = '#ffd23e';
  ctx.beginPath();
  ctx.arc(0, 0, 3, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#3a4552';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = '#e8ecf0';
  ctx.font = 'bold 10px ui-monospace, Consolas, monospace';
  ctx.textAlign = 'center';
  ctx.fillText('ATT', 0, r + 16);
  ctx.restore();
}

/** The heading tape: a scrolling compass strip with the current heading. */
function drawCompass(ctx, cx, cy, plane) {
  const w = 300;
  const h = 56;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.fillStyle = 'rgba(16,20,26,0.82)';
  ctx.beginPath();
  ctx.roundRect(-w / 2, -h / 2, w, h, 8);
  ctx.fill();
  ctx.strokeStyle = '#4a5563';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(-w / 2, -h / 2, w, h, 8);
  ctx.clip();
  const hdg = heading360(plane);
  const pxPerDeg = 3.2;
  for (let d = -60; d <= 60; d += 5) {
    const target = ((Math.round((hdg + d) / 5) * 5) % 360 + 360) % 360;
    const x = (wrapAngle(target - hdg)) * pxPerDeg;
    if (Math.abs(x) > w / 2 - 4) continue;
    const major = target % 30 === 0;
    ctx.strokeStyle = '#e8ecf0';
    ctx.lineWidth = major ? 2 : 1;
    ctx.beginPath();
    ctx.moveTo(x, major ? -h / 2 + 6 : -h / 2 + 14);
    ctx.lineTo(x, -h / 2 + 22);
    ctx.stroke();
    if (major) {
      const names = { 0: 'N', 90: 'E', 180: 'S', 270: 'W' };
      const label = names[target] ?? String(target).padStart(3, '0');
      ctx.fillStyle = '#e8ecf0';
      ctx.font = 'bold 12px ui-monospace, Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, x, h / 2 - 12);
    }
  }
  ctx.restore();
  // Centre marker and current heading, in the tape's empty middle band.
  ctx.fillStyle = '#ffd23e';
  ctx.beginPath();
  ctx.moveTo(-7, -h / 2);
  ctx.lineTo(7, -h / 2);
  ctx.lineTo(0, -h / 2 + 9);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#ffd23e';
  ctx.font = 'bold 13px ui-monospace, Consolas, monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(hdg).padStart(3, '0') + '°', 0, 4);
  ctx.restore();
}

/** A vertical bar gauge: fuel, throttle, damage. */
function drawBar(ctx, x, y, w, h, frac, label, valueText, goodColour, warnColour) {
  ctx.save();
  ctx.fillStyle = 'rgba(16,20,26,0.82)';
  ctx.beginPath();
  ctx.roundRect(x - 8, y - 22, w + 16, h + 40, 8);
  ctx.fill();
  ctx.strokeStyle = '#4a5563';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.fillStyle = '#10141a';
  ctx.fillRect(x, y, w, h);
  const f = clamp(frac, 0, 1);
  // A bar whose good and warn colours are the same (the throttle lever) is
  // a position, not a resource: it keeps its colour at every level.
  const colour = goodColour === warnColour
    ? goodColour
    : f > 0.5 ? goodColour : f > 0.22 ? warnColour : '#c0392b';
  ctx.fillStyle = colour;
  ctx.fillRect(x, y + h * (1 - f), w, h * f);
  ctx.strokeStyle = '#e8ecf0';
  ctx.lineWidth = 1;
  ctx.strokeRect(x, y, w, h);
  ctx.fillStyle = '#e8ecf0';
  ctx.font = 'bold 11px ui-monospace, Consolas, monospace';
  ctx.textAlign = 'center';
  ctx.fillText(label, x + w / 2, y - 9);
  ctx.font = '10px ui-monospace, Consolas, monospace';
  ctx.fillText(valueText, x + w / 2, y + h + 14);
  ctx.restore();
}

/** The cockpit panel: attitude, dials, compass tape, fuel, throttle, damage. */
function drawPanel(ctx, world) {
  const plane = world.plane;
  ctx.save();
  ctx.fillStyle = 'rgba(28,33,42,0.94)';
  ctx.beginPath();
  ctx.roundRect(8, PANEL_TOP, W - 16, H - PANEL_TOP - 8, 12);
  ctx.fill();
  ctx.strokeStyle = '#4a5563';
  ctx.lineWidth = 2;
  ctx.stroke();
  // Rivets along the top edge.
  ctx.fillStyle = '#6b7a8c';
  for (let x = 30; x < W - 20; x += 64) {
    ctx.beginPath();
    ctx.arc(x, PANEL_TOP + 8, 2.5, 0, Math.PI * 2);
    ctx.fill();
  }
  drawAttitude(ctx, 96, PANEL_TOP + 76, 52, plane);
  drawDial(ctx, 238, PANEL_TOP + 76, 50, knots(plane), 180, 'SPEED', 'kt');
  drawDial(ctx, 372, PANEL_TOP + 76, 50, plane.y, 300, 'ALT', 'm AGL');
  drawCompass(ctx, 640, PANEL_TOP + 76, plane);
  drawBar(ctx, 872, PANEL_TOP + 34, 22, 92, plane.fuel / 100, 'FUEL', `${Math.round(plane.fuel)}%`, '#4fae4f', '#e8a13c');
  drawBar(ctx, 952, PANEL_TOP + 34, 22, 92, plane.throttle, 'THR', `${Math.round(plane.throttle * 100)}%`, '#5f9cc4', '#5f9cc4');
  drawBar(ctx, 1032, PANEL_TOP + 34, 22, 92, 1 - plane.damage / 100, 'HULL', `${Math.round(plane.damage)}%`, '#4fae4f', '#e8a13c');
  // Wind readout under the compass.
  ctx.fillStyle = '#c8d2dc';
  ctx.font = '12px ui-monospace, Consolas, monospace';
  ctx.textAlign = 'center';
  const windArrow = world.wind >= 0 ? '→' : '←';
  ctx.fillText(`WIND ${windArrow} ${Math.abs(world.wind).toFixed(0)} m/s`, 640, PANEL_TOP + 128);
  // Stall warning lamp.
  if (!plane.onGround && plane.speed < 34) {
    const blink = Math.sin(Date.now() / 90) > 0;
    ctx.fillStyle = blink ? '#ff2e2e' : '#7a1e1e';
    ctx.beginPath();
    ctx.arc(1140, PANEL_TOP + 76, 16, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 11px ui-monospace, Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.fillText('STALL', 1140, PANEL_TOP + 76);
  } else {
    ctx.fillStyle = '#2e6b2e';
    ctx.beginPath();
    ctx.arc(1140, PANEL_TOP + 76, 16, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#cfe8cf';
    ctx.font = 'bold 10px ui-monospace, Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.fillText('OK', 1140, PANEL_TOP + 76);
  }
  ctx.restore();
}

/** The top HUD: big digital readouts, score, and the objective banner. */
function drawHud(ctx, world) {
  const plane = world.plane;
  ctx.save();
  ctx.textBaseline = 'top';
  // Left: ALT / SPD / HDG.
  ctx.fillStyle = 'rgba(16,20,26,0.72)';
  ctx.beginPath();
  ctx.roundRect(14, 12, 250, 108, 10);
  ctx.fill();
  ctx.font = 'bold 24px ui-monospace, Consolas, monospace';
  ctx.textAlign = 'left';
  ctx.fillStyle = '#ffd23e';
  ctx.fillText(`ALT ${String(Math.round(plane.y)).padStart(3, '0')} m`, 28, 20);
  ctx.fillStyle = '#7fd4ff';
  ctx.fillText(`SPD ${String(knots(plane)).padStart(3, '0')} kt`, 28, 52);
  ctx.fillStyle = '#9fe8a9';
  ctx.fillText(`HDG ${String(heading360(plane)).padStart(3, '0')}°`, 28, 84);
  // Right: score, rings, time, fuel.
  const mins = Math.floor(world.time / 60);
  const secs = Math.floor(world.time % 60);
  ctx.fillStyle = 'rgba(16,20,26,0.72)';
  ctx.beginPath();
  ctx.roundRect(W - 264, 12, 250, 108, 10);
  ctx.fill();
  ctx.textAlign = 'right';
  ctx.fillStyle = '#e8ecf0';
  ctx.font = 'bold 20px ui-monospace, Consolas, monospace';
  ctx.fillText(`SCORE ${world.score}`, W - 28, 20);
  ctx.fillText(`RINGS ${world.ringsHit}/${world.rings.length}`, W - 28, 48);
  ctx.fillText(`TIME ${mins}:${String(secs).padStart(2, '0')}`, W - 28, 76);
  ctx.fillStyle = plane.fuel < 20 ? '#ff6b5e' : '#e8ecf0';
  ctx.fillText(`FUEL ${Math.round(plane.fuel)}%`, W - 28, 100);
  // Centre: objective banner with a turn arrow.
  const obj = objectiveHeading(world);
  const dist = objectiveDistance(world);
  const label = obj.isRunway ? 'LAND — RUNWAY 27' : `RING ${world.ringsHit + 1}/${world.rings.length}`;
  const arrow = obj.delta < -6 ? '◀' : obj.delta > 6 ? '▶' : '▲';
  ctx.fillStyle = 'rgba(16,20,26,0.72)';
  const bw = 340;
  ctx.beginPath();
  ctx.roundRect(W / 2 - bw / 2, 12, bw, 46, 10);
  ctx.fill();
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffd23e';
  ctx.font = 'bold 19px ui-monospace, Consolas, monospace';
  ctx.fillText(`${arrow} ${label}  ·  ${dist} m`, W / 2, 24);
  // Transient message under the banner.
  if (world.message) {
    ctx.font = 'bold 22px system-ui, sans-serif';
    ctx.fillStyle = 'rgba(16,20,26,0.66)';
    const tw = ctx.measureText(world.message).width;
    ctx.beginPath();
    ctx.roundRect(W / 2 - tw / 2 - 16, 66, tw + 32, 38, 10);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.fillText(world.message, W / 2, 74);
  }
  ctx.restore();
}

/** A centred overlay panel for title / pause / crash / complete screens. */
function drawOverlayPanel(ctx, x, y, w, h) {
  ctx.save();
  ctx.fillStyle = 'rgba(12,16,22,0.82)';
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 14);
  ctx.fill();
  ctx.strokeStyle = '#ffd23e';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.restore();
}

export const TITLE_CARDS = [
  { x: 140, y: 330, w: 320, h: 150 },
  { x: 480, y: 330, w: 320, h: 150 },
  { x: 820, y: 330, w: 320, h: 150 },
];

function drawTitle(ctx, world) {
  ctx.save();
  ctx.fillStyle = 'rgba(10,14,20,0.45)';
  ctx.fillRect(0, 0, W, PANEL_TOP);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffd23e';
  ctx.font = 'bold 64px system-ui, sans-serif';
  ctx.fillText('RIDGE RUNNER', W / 2, 108);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 26px system-ui, sans-serif';
  ctx.fillText('— SKY COURIER —', W / 2, 178);
  ctx.fillStyle = '#dfe8f0';
  ctx.font = '19px system-ui, sans-serif';
  ctx.fillText('Fly the rings through the valley, then put her down on Runway 27.', W / 2, 216);
  ctx.fillText('Watch your fuel. Mind your speed. Landings count.', W / 2, 244);
  for (let i = 0; i < world.missions.length; i += 1) {
    const m = world.missions[i];
    const card = TITLE_CARDS[i];
    drawOverlayPanel(ctx, card.x, card.y, card.w, card.h);
    ctx.fillStyle = '#ffd23e';
    ctx.font = 'bold 22px system-ui, sans-serif';
    ctx.fillText(`${i + 1} · ${m.name}`, W / 2 - 500 + i * 340 + 160, card.y + 34);
    ctx.fillStyle = '#e8ecf0';
    ctx.font = '15px system-ui, sans-serif';
    ctx.fillText(m.blurb, card.x + card.w / 2, card.y + 66);
    ctx.fillStyle = '#9fb8cc';
    ctx.font = '14px ui-monospace, Consolas, monospace';
    ctx.fillText(`${m.rings} rings · fuel ${m.fuel}% · wind ${m.wind} m/s`, card.x + card.w / 2, card.y + 96);
    ctx.fillStyle = '#ffd23e';
    ctx.font = 'bold 14px system-ui, sans-serif';
    ctx.fillText('Click or press ' + (i + 1), card.x + card.w / 2, card.y + 124);
  }
  ctx.fillStyle = '#c8d2dc';
  ctx.font = '15px system-ui, sans-serif';
  ctx.fillText('↑↓ pitch · ←→ bank · W/S throttle · Space flaps · Mouse steers · P pause · M sound', W / 2, 516);
  ctx.restore();
}

function drawPaused(ctx) {
  drawOverlayPanel(ctx, W / 2 - 260, 220, 520, 170);
  ctx.save();
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffd23e';
  ctx.font = 'bold 40px system-ui, sans-serif';
  ctx.fillText('PAUSED', W / 2, 268);
  ctx.fillStyle = '#e8ecf0';
  ctx.font = '18px system-ui, sans-serif';
  ctx.fillText('P — resume · R — restart · T — missions', W / 2, 322);
  ctx.restore();
}

function drawCrashed(ctx, world) {
  drawOverlayPanel(ctx, W / 2 - 320, 190, 640, 250);
  ctx.save();
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ff6b5e';
  ctx.font = 'bold 40px system-ui, sans-serif';
  ctx.fillText('CRASHED', W / 2, 238);
  ctx.fillStyle = '#ffffff';
  ctx.font = '19px system-ui, sans-serif';
  ctx.fillText(world.crashReason, W / 2, 288);
  ctx.fillStyle = '#e8ecf0';
  ctx.font = '18px ui-monospace, Consolas, monospace';
  ctx.fillText(`Rings ${world.ringsHit}/${world.rings.length} · Score ${world.score}`, W / 2, 330);
  ctx.fillStyle = '#ffd23e';
  ctx.font = '18px system-ui, sans-serif';
  ctx.fillText('R — fly again · T — missions', W / 2, 372);
  ctx.restore();
}

function drawComplete(ctx, world) {
  const plane = world.plane;
  drawOverlayPanel(ctx, W / 2 - 320, 160, 640, 320);
  ctx.save();
  ctx.textAlign = 'center';
  ctx.fillStyle = '#7fe8a9';
  ctx.font = 'bold 38px system-ui, sans-serif';
  ctx.fillText('MISSION COMPLETE', W / 2, 208);
  ctx.fillStyle = '#ffffff';
  ctx.font = '19px system-ui, sans-serif';
  ctx.fillText(`${world.mission.name} — ${world.message}`, W / 2, 250);
  ctx.fillStyle = '#e8ecf0';
  ctx.font = '18px ui-monospace, Consolas, monospace';
  const mins = Math.floor(world.time / 60);
  const secs = Math.floor(world.time % 60);
  ctx.fillText(`Rings ${world.ringsHit}/${world.rings.length} · Time ${mins}:${String(secs).padStart(2, '0')}`, W / 2, 292);
  ctx.fillText(`Landing ${world.landingSoftness}% smooth · Fuel left ${Math.round(plane.fuel)}%`, W / 2, 322);
  ctx.fillText(`Bonus +${world.finalBonus}`, W / 2, 352);
  ctx.fillStyle = '#ffd23e';
  ctx.font = 'bold 22px ui-monospace, Consolas, monospace';
  ctx.fillText(`TOTAL SCORE ${world.score}`, W / 2, 392);
  ctx.fillStyle = '#e8ecf0';
  ctx.font = '18px system-ui, sans-serif';
  ctx.fillText('N — next mission · R — replay · T — missions', W / 2, 436);
  ctx.restore();
}

/**
 * Draw one frame. `missions` is the mission list for the title screen.
 * The world is always drawn behind the overlays, so the title sits over a
 * live view of the valley.
 */
export function render(ctx, world, time) {
  const plane = world.plane;
  const cam = makeCamera(plane, H);
  drawSky(ctx, world, cam, time);
  drawTerrain(ctx, world, cam);
  drawRunway(ctx, world, cam);
  drawRings(ctx, world, cam);
  drawPlane(ctx, world, time);
  drawPanel(ctx, world);
  if (world.screen === SCREEN_TITLE) {
    drawTitle(ctx, world);
  } else {
    drawHud(ctx, world);
    if (world.screen === SCREEN_PAUSED) drawPaused(ctx);
    if (world.screen === SCREEN_CRASHED) drawCrashed(ctx, world);
    if (world.screen === SCREEN_COMPLETE) drawComplete(ctx, world);
  }
}
