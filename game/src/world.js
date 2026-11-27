// Ridge Runner — Sky Courier: the game itself. One world holds the plane, the
// mission's rings, the clock, the score and the phase (title, flying, landed,
// crashed). It steps the flight model, checks ring crossings and touchdowns,
// and hands the renderer everything it needs to draw.
import { MISSIONS, PLANE, RING_RADIUS, RING_SCORE, WORLD, LANDING_SOFT_VS, LANDING_HARD_VS, LANDING_MAX_SPEED } from './config.js';
import { newPlane, stepPlane } from './plane.js';
import { groundHeight, onRunway } from './terrain.js';
import { mulberry32, range, clamp, angleDelta } from './random.js';

export const SCREEN_TITLE = 'title';
export const SCREEN_PLAY = 'play';
export const SCREEN_PAUSED = 'paused';
export const SCREEN_LANDED = 'landed';
export const SCREEN_CRASHED = 'crashed';
export const SCREEN_COMPLETE = 'complete';

export const EVENT_NONE = 0;
export const EVENT_RING = 1;
export const EVENT_CLIP = 2;
export const EVENT_LANDED = 4;
export const EVENT_CRASHED = 8;
export const EVENT_FUEL_EMPTY = 16;

/** Absolute altitude (metres above sea level) of the plane: ground + AGL. */
export function absoluteY(plane) {
  return groundHeight(plane.x, plane.z) + plane.y;
}

/**
 * Lay out a mission's rings along the valley: each one ahead of the last,
 * wandering side to side, high enough to clear the hills below it.
 */
export function buildRings(mission) {
  const rand = mulberry32(mission.seed);
  const rings = [];
  let x = 0;
  const firstZ = 520;
  const lastZ = WORLD.runway.z - 620;
  for (let i = 0; i < mission.rings; i += 1) {
    const z = firstZ + ((lastZ - firstZ) * i) / Math.max(1, mission.rings - 1);
    x = clamp(x + range(rand, -190, 190), -280, 280);
    const ground = groundHeight(x, z);
    const alt = ground + range(rand, 55, 105);
    rings.push({ x, y: alt, z, passed: false, missed: false, clipped: false });
  }
  return rings;
}

/** A fresh world for a mission index. */
export function newWorld(missionIndex) {
  const mission = MISSIONS[missionIndex];
  return {
    missionIndex,
    mission,
    plane: newPlane(mission),
    rings: buildRings(mission),
    screen: SCREEN_TITLE,
    time: 0,
    score: 0,
    ringsHit: 0,
    bestCombo: 0,
    combo: 0,
    message: '',
    messageUntil: 0,
    crashReason: '',
    landingSoftness: 0,
    finalBonus: 0,
    event: EVENT_NONE,
    wind: mission.wind,
    started: false,
  };
}

export function startMission(world) {
  world.screen = SCREEN_PLAY;
  world.started = true;
  world.time = 0;
  world.message = `Fly the rings — then land on Runway 27`;
  world.messageUntil = 5;
}

export function nextRing(world) {
  for (let i = 0; i < world.rings.length; i += 1) {
    if (!world.rings[i].passed && !world.rings[i].missed) return world.rings[i];
  }
  return null;
}

export function ringsRemaining(world) {
  let n = 0;
  for (const ring of world.rings) if (!ring.passed && !ring.missed) n += 1;
  return n;
}

/**
 * One fixed step of the game. `ctl` is the pilot input; `dt` is STEP.
 * Returns an event bitmask (ring passed, touchdown, crash, ...).
 */
export function stepWorld(world, ctl, dt) {
  world.event = EVENT_NONE;
  if (world.screen !== SCREEN_PLAY) return world.event;
  const plane = world.plane;
  world.time += dt;
  if (world.messageUntil > 0 && world.time > world.messageUntil) world.message = '';

  const prevZ = plane.z;
  const prevX = plane.x;
  const prevAbsY = absoluteY(plane);
  stepPlane(plane, ctl, world.wind, dt);

  // Fuel out: the engine quits and the plane glides. Tell the pilot once.
  if (!plane.engineOn && plane.fuel <= 0 && !(world.event & EVENT_FUEL_EMPTY)) {
    world.event |= EVENT_FUEL_EMPTY;
    world.message = 'FUEL EMPTY — gliding! Find the runway.';
    world.messageUntil = world.time + 6;
  }

  // Ring crossings: the plane passes the ring's z-plane this tick.
  const absY = absoluteY(plane);
  for (const ring of world.rings) {
    if (ring.passed || ring.missed) continue;
    if (prevZ < ring.z && plane.z >= ring.z) {
      const dx = plane.x - ring.x;
      const dy = absY - ring.y;
      const dist = Math.sqrt(dx * dx + dy * dy);
      if (dist <= RING_RADIUS) {
        ring.passed = true;
        world.ringsHit += 1;
        world.combo += 1;
        world.bestCombo = Math.max(world.bestCombo, world.combo);
        world.score += RING_SCORE + world.combo * 10;
        world.event |= EVENT_RING;
        world.message = `RING ${world.ringsHit}/${world.rings.length}  +${RING_SCORE + world.combo * 10}`;
        world.messageUntil = world.time + 2.5;
      } else if (dist <= RING_RADIUS + 12) {
        ring.passed = true;
        ring.clipped = true;
        plane.damage += PLANE.damageOnRingClip;
        world.combo = 0;
        world.event |= EVENT_CLIP;
        world.message = 'Clipped the ring! Damage +12%';
        world.messageUntil = world.time + 2.5;
      } else {
        ring.missed = true;
        world.combo = 0;
        world.message = 'Ring missed — keep flying';
        world.messageUntil = world.time + 2;
      }
      break;
    }
  }

  // Damage kills the plane.
  if (plane.damage >= 100) {
    crash(world, 'Airframe gave out — damage 100%');
    return world.event;
  }

  // Touchdown: the wheels just met the ground this tick.
  if (plane.justTouched) {
    plane.justTouched = false;
    const vs = plane.touchVs;
    const speed = plane.speed;
    const onRw = onRunway(plane.x, plane.z);
    const allRingsDone = ringsRemaining(world) === 0;
    if (onRw && allRingsDone) {
      if (speed > LANDING_MAX_SPEED) {
        crash(world, `Too fast on touchdown — ${Math.round(speed * 1.94)} kt into the runway`);
      } else if (vs > LANDING_HARD_VS) {
        plane.damage += PLANE.damageOnHardLanding;
        if (plane.damage >= 100) {
          crash(world, 'Hard landing broke the airframe');
        } else {
          world.message = `Hard landing! Damage +${PLANE.damageOnHardLanding}% — taxi off and try again`;
          world.messageUntil = world.time + 4;
          plane.onGround = true;
        }
      } else {
        land(world, vs);
      }
    } else if (onRw) {
      // Touch-and-go on the runway before the rings are done: allowed,
      // the pilot just takes off again.
      world.message = 'Touch-and-go — rings still ahead!';
      world.messageUntil = world.time + 3;
      plane.onGround = true;
    } else if (vs > LANDING_HARD_VS || speed > LANDING_MAX_SPEED) {
      crash(world, vs > LANDING_HARD_VS ? 'Slammed into the valley floor' : 'Too fast — cartwheeled across the field');
    } else {
      // A gentle field landing off the runway: the plane survives, but the
      // sortie is over — a courier lands on the strip or not at all.
      crash(world, 'Put down in a field — the courier needs the runway');
    }
  }

  // Flying past the runway with the rings done but never landing: the
  // valley ends at the hills, so turn back or land.
  if (plane.z > WORLD.terrainLength + 400) {
    crash(world, 'Flew past the valley — the hills end the flight');
  }
  if (plane.x < -WORLD.valleyHalfWidth - 260 || plane.x > WORLD.valleyHalfWidth + 260) {
    crash(world, 'Lost over the ridges — out of the valley');
  }
  return world.event;
}

function land(world, vs) {
  const plane = world.plane;
  const soft = vs <= LANDING_SOFT_VS;
  world.landingSoftness = Math.max(0, 100 - Math.round((vs / LANDING_HARD_VS) * 100));
  const timeBonus = Math.max(0, Math.round(world.mission.timeBonus - world.time));
  const fuelBonus = Math.round(plane.fuel * 2);
  world.finalBonus = timeBonus + fuelBonus + (soft ? 150 : 0);
  world.score += world.finalBonus;
  world.screen = SCREEN_COMPLETE;
  world.event |= EVENT_LANDED;
  world.message = soft ? 'Butter-smooth landing!' : 'Down safe — a little firm.';
}

function crash(world, reason) {
  world.crashReason = reason;
  world.screen = SCREEN_CRASHED;
  world.event |= EVENT_CRASHED;
}

/** Heading the pilot should fly to reach the current objective. */
export function objectiveHeading(world) {
  const plane = world.plane;
  const ring = nextRing(world);
  const target = ring ?? { x: WORLD.runway.x, z: WORLD.runway.z };
  const dx = target.x - plane.x;
  const dz = target.z - plane.z;
  const want = (Math.atan2(dx, dz) * 180) / Math.PI;
  return { heading: want, delta: angleDelta(plane.heading, want), target, isRunway: ring === null };
}

/** Distance in metres to the current objective. */
export function objectiveDistance(world) {
  const plane = world.plane;
  const ring = nextRing(world);
  const target = ring ?? { x: WORLD.runway.x, z: WORLD.runway.z, y: groundHeight(WORLD.runway.x, WORLD.runway.z) };
  const dx = target.x - plane.x;
  const dy = (target.y ?? absoluteY(plane)) - absoluteY(plane);
  const dz = target.z - plane.z;
  return Math.round(Math.sqrt(dx * dx + dy * dy + dz * dz));
}
