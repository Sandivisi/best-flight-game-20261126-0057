// Ridge Runner — Sky Courier: the flight model. One step of physics per tick:
// throttle sets thrust, drag bleeds speed, bank turns the heading, pitch trades
// speed for climb, and below flying speed the wing stalls and the nose drops.
import { PLANE } from './config.js';
import { clamp, degToRad, wrapAngle } from './random.js';

/** A fresh plane, parked at the start of the valley facing the runway. */
export function newPlane(mission) {
  return {
    x: 0, y: 0, z: 120,
    heading: 0, // degrees, 0 = north along the valley
    pitch: 0, // degrees, positive = nose up
    bank: 0, // degrees, positive = right wing down
    speed: 0, // m/s
    throttle: 0, // 0..1
    fuel: mission.fuel,
    damage: 0,
    verticalSpeed: 0,
    touchVs: 0, // vertical speed of the last touchdown, m/s
    justTouched: false, // set on the tick the wheels touch, read by the world
    onGround: true,
    engineOn: true,
    propAngle: 0,
  };
}

/**
 * Advance the plane one tick. `ctl` is the pilot's input for this tick:
 * { pitch: -1..1, bank: -1..1, throttle: -1..1, brake: boolean }.
 * `wind` is the mission's sideways wind in m/s. Returns nothing; mutates plane.
 */
export function stepPlane(plane, ctl, wind, dt) {
  // Throttle: W/S move the lever; the engine only burns fuel while it runs.
  plane.throttle = clamp(plane.throttle + ctl.throttle * dt * 0.55, 0, 1);
  const running = plane.engineOn && plane.fuel > 0;
  if (running) {
    const burn = PLANE.fuelBurnIdle + (PLANE.fuelBurn - PLANE.fuelBurnIdle) * plane.throttle;
    plane.fuel = Math.max(0, plane.fuel - burn * dt);
    if (plane.fuel <= 0) plane.engineOn = false;
  }

  // Thrust vs drag sets the speed; the brake (flaps) scrubs it fast.
  const thrust = running ? plane.throttle * PLANE.accel : 0;
  const drag = PLANE.drag * plane.speed * plane.speed * 0.09 + (ctl.brake ? 22 : 0);
  plane.speed = Math.max(0, plane.speed + (thrust - drag) * dt);
  if (plane.speed > PLANE.maxSpeed) plane.speed = PLANE.maxSpeed;

  // Bank eases toward the stick and turns the heading; a stalled wing will
  // not hold a turn, so the heading barely moves at low speed.
  const targetBank = ctl.bank * PLANE.maxBank;
  plane.bank += clamp(targetBank - plane.bank, -90 * dt, 90 * dt);
  const flying = plane.speed > PLANE.minFlySpeed;
  const turnAuthority = flying ? clamp((plane.speed - PLANE.minFlySpeed) / 40, 0, 1) : 0;
  plane.heading = wrapAngle(
    plane.heading + plane.bank * 0.62 * turnAuthority * dt * (PLANE.turnRate / PLANE.maxBank),
  );

  // Pitch eases toward the stick; below flying speed the nose drops by itself.
  const targetPitch = ctl.pitch * PLANE.maxPitch;
  plane.pitch += clamp(targetPitch - plane.pitch, -55 * dt, 55 * dt);
  if (!flying && !plane.onGround) plane.pitch = Math.max(plane.pitch - 26 * dt, -18);

  // Climb: pitch converts speed into altitude; a stalled plane sinks.
  const climb = flying
    ? Math.sin(degToRad(plane.pitch)) * plane.speed * 0.92
    : -9;
  const prevY = plane.y;
  plane.verticalSpeed = climb;
  plane.y = Math.max(0, plane.y + climb * dt);

  // Move forward along the heading, with the wind shoving the plane sideways.
  const h = degToRad(plane.heading);
  plane.x += Math.sin(h) * plane.speed * dt + wind * dt;
  plane.z += Math.cos(h) * plane.speed * dt;

  // Propeller spins with the engine; faster with more throttle.
  plane.propAngle += (running ? 18 + plane.throttle * 46 : 0) * dt;

  // On the ground the plane rolls, it does not fly: keep it planted until
  // there is enough speed to lift off, and let it settle back when it slows.
  // The pitch is only levelled when the pilot is not pulling up: resetting
  // it every tick would stop a takeoff from ever happening.
  if (plane.onGround) {
    if (plane.speed > PLANE.minFlySpeed + 6 && plane.pitch > 2) {
      plane.onGround = false;
    } else {
      plane.y = 0;
      plane.verticalSpeed = 0;
      if (ctl.pitch < 0.2) plane.pitch = 0;
    }
  } else if (plane.y <= 0) {
    // Touchdown: remember how hard it was, then roll.
    plane.touchVs = Math.abs(climb);
    plane.justTouched = true;
    plane.y = 0;
    plane.pitch = 0;
    plane.verticalSpeed = 0;
    plane.onGround = true;
  }
  return prevY;
}

/** Speed in knots, for the instruments. */
export function knots(plane) {
  return Math.round(plane.speed * 1.94384);
}

/** Heading in degrees 0..359, for the compass. */
export function heading360(plane) {
  return ((Math.round(plane.heading) % 360) + 360) % 360;
}
