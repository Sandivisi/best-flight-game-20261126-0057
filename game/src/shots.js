// Ridge Runner — Sky Courier: the staged scenes behind ?shot=, for the
// screenshots. Each one plays the real rules forward from a fresh world for
// a fixed number of steps, steered by a simple autopilot that flies toward
// the next ring (or the runway centreline on final), so every frame is what
// a real flight looks like and the same seed always gives the same frame.
import { STEP, WORLD } from './config.js';
import { newWorld, startMission, stepWorld, nextRing, ringsRemaining, SCREEN_PLAY, SCREEN_COMPLETE, SCREEN_CRASHED } from './world.js';
import { absoluteY } from './world.js';
import { groundHeight } from './terrain.js';
import { clamp, angleDelta } from './random.js';

const SAMPLE = STEP;

/**
 * The autopilot's stick for one tick: bank toward the heading the objective
 * needs, pitch toward the altitude it sits at, throttle to hold a cruise
 * speed, and flaps out on final approach. On final it first aims at a point
 * on the extended centreline well short of the threshold, so the approach
 * is lined up with the runway instead of chasing its centre.
 */
export function autopilot(world) {
  const plane = world.plane;
  const ring = nextRing(world);
  const ringsDone = ringsRemaining(world) === 0;
  let target;
  let onFinal = false;
  let touchdownLeg = false;
  if (ring) {
    target = ring;
  } else {
    // Aim at the pre-final point only while it is still ahead: once the
    // plane flies past it, chasing it would turn the plane around. The last
    // leg aims past the runway centre, so the plane flies down the strip
    // and touches down on it instead of orbiting the centre point.
    const preFinal = { x: WORLD.runway.x, z: WORLD.runway.z - WORLD.runway.length / 2 - 420, y: groundHeight(WORLD.runway.x, WORLD.runway.z) + 60 };
    const touchdown = { x: WORLD.runway.x, z: WORLD.runway.z + 200, y: groundHeight(WORLD.runway.x, WORLD.runway.z) + 2 };
    touchdownLeg = plane.z >= preFinal.z - 60;
    target = touchdownLeg ? touchdown : preFinal;
    onFinal = true;
  }
  const dx = target.x - plane.x;
  const dz = target.z - plane.z;
  const wantHeading = (Math.atan2(dx, dz) * 180) / Math.PI;
  const delta = angleDelta(plane.heading, wantHeading);
  const absY = absoluteY(plane);
  const dy = (target.y ?? absY) - absY;
  const dist = Math.hypot(dx, dz);

  // Heading: bank in proportion to how far off the wanted heading we are.
  const bank = clamp(delta / 28, -1, 1);
  // Altitude: climb when below the target, descend gently toward the runway.
  let pitch = clamp(dy / 45, -1, 1);
  // On final hold a descent that ends on the runway. The pre-final leg
  // holds 55 m; the touchdown leg glides to two metres *below* the ground
  // 200 m short of the aim point, so the wheels meet the strip around its
  // middle: aiming at the ground itself would fade the sink to nothing
  // exactly as the plane arrives, and it would float forever. The sink only
  // starts once the plane is lined up with the strip — descending while
  // still turning in from the side would put it down in a field.
  if (onFinal) {
    const aligned = Math.abs(plane.x - WORLD.runway.x) < 70 && Math.abs(plane.heading) < 18;
    const wantAlt = touchdownLeg
      ? (aligned ? Math.max(-4, (dist - 200) * 0.05 - 2) : 40)
      : 55;
    const gain = touchdownLeg ? 8 : 22;
    pitch = clamp((wantAlt - plane.y) / gain - plane.verticalSpeed * 0.02, -0.7, 0.7);
  }
  // Throttle: full until cruising, ease off on final, idle on the ground.
  let throttle = 0;
  if (plane.onGround) throttle = plane.speed < 52 ? 1 : -0.4;
  else if (onFinal) throttle = plane.speed > 48 ? -0.8 : 0.2;
  else throttle = plane.speed > 84 ? -0.3 : 0.7;
  // Flaps on final to bleed speed for the landing.
  const brake = onFinal && plane.speed > 56;
  // Takeoff: pull up once there is flying speed.
  if (plane.onGround && plane.speed > 40) pitch = 0.8;
  return { pitch, bank, throttle, brake };
}

function runSteps(world, seconds, pilot) {
  const steps = Math.round(seconds / SAMPLE);
  for (let i = 0; i < steps; i += 1) {
    if (world.screen !== SCREEN_PLAY) break;
    stepWorld(world, pilot(world), SAMPLE);
  }
}

/**
 * Set `world` to the named scene and return the screen to draw over it.
 * - start: parked on the valley floor at dawn, title over the live view.
 * - cover: mid-flight through the rings, runway ahead, HUD lit — the best frame.
 * - rings: close behind the next ring, wings level, ring dead ahead.
 * - landing: on short final, gear down, runway filling the view.
 * Any other name is the title scene.
 */
export function stageShot(name, world) {
  if (name === 'cover') {
    const w = newWorld(0);
    startMission(w);
    runSteps(w, 26, autopilot);
    return { world: w, screen: SCREEN_PLAY };
  }
  if (name === 'rings') {
    const w = newWorld(0);
    startMission(w);
    runSteps(w, 15, autopilot);
    return { world: w, screen: SCREEN_PLAY };
  }
  if (name === 'landing') {
    // Short final, staged as a real approach: all rings flown, the plane
    // lined up on the centreline 1,100 m out, then the autopilot flies the
    // descent forward until the runway fills the view.
    const w = newWorld(0);
    for (const ring of w.rings) ring.passed = true;
    w.ringsHit = w.rings.length;
    w.score = 1160;
    w.plane.fuel = 59;
    w.plane.x = -30;
    w.plane.z = WORLD.runway.z - WORLD.runway.length / 2 - 1100;
    w.plane.y = 72;
    w.plane.heading = 2;
    w.plane.speed = 56;
    w.plane.throttle = 0.35;
    w.plane.onGround = false;
    startMission(w);
    w.time = 158;
    for (let i = 0; i < 20 / SAMPLE; i += 1) {
      if (w.screen !== SCREEN_PLAY) break;
      if (w.plane.z > WORLD.runway.z - WORLD.runway.length / 2 - 130) break;
      stepWorld(w, autopilot(w), SAMPLE);
    }
    return { world: w, screen: w.screen };
  }
  // start: the title over a gentle cruise above the valley, the plane
  // flying level with the dawn light behind it.
  const w = newWorld(0);
  w.plane.x = 0;
  w.plane.z = 700;
  w.plane.y = 62;
  w.plane.heading = 0;
  w.plane.speed = 62;
  w.plane.throttle = 0.45;
  w.plane.onGround = false;
  startMission(w);
  // Level cruise, not the mission autopilot: the first ring sits behind
  // this start point, and chasing it would turn the plane around.
  const levelFlight = (world) => {
    const plane = world.plane;
    return {
      pitch: clamp((62 - plane.y) / 20, -0.5, 0.5),
      bank: 0,
      throttle: plane.speed > 64 ? -0.3 : 0.4,
      brake: false,
    };
  };
  for (let i = 0; i < 6 / SAMPLE; i += 1) {
    stepWorld(w, levelFlight(w), SAMPLE);
  }
  w.screen = 'title';
  w.plane.throttle = 0.25;
  return { world: w, screen: 'title' };
}

export { SCREEN_COMPLETE, SCREEN_CRASHED };
