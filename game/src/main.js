// Ridge Runner — Sky Courier: the bootstrap. It owns the canvas, the fixed
// game loop, the menus (title, pause, crash, complete) and the debug hooks
// the playtest reads. The game itself lives in world.js; the drawing in
// render.js; the sounds in audio.js.
import { MISSIONS, STEP, VIEW } from './config.js';
import { newWorld, startMission, stepWorld, SCREEN_TITLE, SCREEN_PLAY, SCREEN_PAUSED, SCREEN_LANDED, SCREEN_CRASHED, SCREEN_COMPLETE } from './world.js';
import { render, TITLE_CARDS } from './render.js';
import { newInput, attachInput, readControl, wasPressed, clearPressed } from './input.js';
import { newAudio, ensureAudio, updateAudio, ringSound, thudSound, crashSound, fanfareSound, toggleMute } from './audio.js';
import { stageShot, autopilot } from './shots.js';
import { EVENT_RING, EVENT_CLIP, EVENT_LANDED, EVENT_CRASHED } from './world.js';

const canvas = document.getElementById('game');
const statusLine = document.getElementById('status');
const ctx = canvas.getContext('2d');

function resize() {
  canvas.width = VIEW.width;
  canvas.height = VIEW.height;
}
resize();

const input = newInput();
attachInput(input, canvas);
const audio = newAudio();

let world = newWorld(0);
world.missions = MISSIONS;
let time = 0;
let lastFrame = performance.now();
let accumulator = 0;

/** The ?shot= query picks a staged scene for screenshots; no query = play. */
const params = new URLSearchParams(window.location.search);
const shotName = params.get('shot');
/** ?demo=1 lets the autopilot fly the mission: an attract mode to watch. */
const demoMode = params.get('demo') === '1';
let shotStaged = null;
if (shotName) {
  shotStaged = stageShot(shotName, world);
  world = shotStaged.world;
  world.missions = MISSIONS;
  time = 0;
  // The staged frame is frozen: draw it once and stop the loop's stepping.
  render(ctx, world, time);
  window.__shotReady = true;
  window.__ridgerunner = debugHooks();
  updateStatus();
} else {
  requestAnimationFrame(frame);
}

function frame(now) {
  requestAnimationFrame(frame);
  const elapsed = Math.min(0.1, (now - lastFrame) / 1000);
  lastFrame = now;
  time += elapsed;
  handleMenus(now);
  if (world.screen === SCREEN_PLAY) {
    accumulator += elapsed;
    while (accumulator >= STEP) {
      accumulator -= STEP;
      const ctl = demoMode ? autopilot(world) : readControl(input, performance.now());
      const event = stepWorld(world, ctl, STEP);
      if (event & EVENT_RING) ringSound(audio);
      if (event & EVENT_CLIP) thudSound(audio);
      if (event & EVENT_LANDED) {
        thudSound(audio);
        fanfareSound(audio);
      }
      if (event & EVENT_CRASHED) crashSound(audio);
    }
  }
  updateAudio(audio, world.plane, world.screen === SCREEN_PLAY && !world.plane.onGround);
  render(ctx, world, time);
  updateStatus();
}

/** Menu keys and clicks: title cards, pause, restart, next mission. */
function handleMenus(now) {
  ensureAudioOnGesture();
  if (wasPressed(input, 'KeyM')) toggleMute(audio);
  if (world.screen === SCREEN_TITLE) {
    if (demoMode) {
      start(0);
      return;
    }
    for (let i = 0; i < MISSIONS.length; i += 1) {
      if (wasPressed(input, 'Digit' + (i + 1)) || wasPressed(input, 'Numpad' + (i + 1))) {
        start(i);
        return;
      }
    }
    if (wasPressed(input, 'MouseClick')) {
      const x = (input.clickX / window.innerWidth) * VIEW.width;
      const y = (input.clickY / window.innerHeight) * VIEW.height;
      for (let i = 0; i < TITLE_CARDS.length; i += 1) {
        const c = TITLE_CARDS[i];
        if (x >= c.x && x <= c.x + c.w && y >= c.y && y <= c.y + c.h) {
          start(i);
          return;
        }
      }
    }
    return;
  }
  if (wasPressed(input, 'KeyP')) {
    if (world.screen === SCREEN_PLAY) world.screen = SCREEN_PAUSED;
    else if (world.screen === SCREEN_PAUSED) world.screen = SCREEN_PLAY;
  }
  if (wasPressed(input, 'KeyR')) {
    if (world.screen !== SCREEN_TITLE) restart();
  }
  if (wasPressed(input, 'KeyT')) {
    if (world.screen !== SCREEN_TITLE) toTitle();
  }
  if (wasPressed(input, 'KeyN')) {
    if (world.screen === SCREEN_COMPLETE) start((world.missionIndex + 1) % MISSIONS.length);
  }
  if (wasPressed(input, 'Enter') || wasPressed(input, 'Space')) {
    if (world.screen === SCREEN_CRASHED) restart();
    else if (world.screen === SCREEN_COMPLETE) start((world.missionIndex + 1) % MISSIONS.length);
  }
  clearPressed(input);
}

function ensureAudioOnGesture() {
  if (input.keys.size > 0 || input.pressed.size > 0) ensureAudio(audio);
}

function start(missionIndex) {
  world = newWorld(missionIndex);
  world.missions = MISSIONS;
  startMission(world);
  accumulator = 0;
}

function restart() {
  start(world.missionIndex);
}

function toTitle() {
  world = newWorld(world.missionIndex);
  world.missions = MISSIONS;
  world.screen = SCREEN_TITLE;
  accumulator = 0;
}

/** The status line screen readers announce. */
function updateStatus() {
  const plane = world.plane;
  const screen = world.screen;
  let text;
  if (screen === SCREEN_TITLE) {
    text = 'Ridge Runner, Sky Courier. Choose a mission: 1 Dawn Rings, 2 Ridge Delivery, 3 Dusk Courier.';
  } else if (screen === SCREEN_PAUSED) {
    text = 'Paused. Press P to resume.';
  } else if (screen === SCREEN_CRASHED) {
    text = `Crashed: ${world.crashReason}. Score ${world.score}. Press R to fly again.`;
  } else if (screen === SCREEN_COMPLETE) {
    text = `Mission complete! Score ${world.score}. Press N for the next mission.`;
  } else {
    text = `Flying ${world.mission.name}. Altitude ${Math.round(plane.y)} metres, speed ${Math.round(plane.speed * 1.94)} knots, heading ${Math.round(plane.heading)} degrees. Rings ${world.ringsHit} of ${world.rings.length}. Fuel ${Math.round(plane.fuel)} percent.`;
  }
  if (statusLine.textContent !== text) statusLine.textContent = text;
}

/** What the playtest reads: the world, the screen, and a shot-ready flag. */
function debugHooks() {
  return {
    get world() {
      return world;
    },
    screen: () => world.screen,
    state: () => ({
      screen: world.screen,
      score: world.score,
      ringsHit: world.ringsHit,
      ringsTotal: world.rings.length,
      fuel: Math.round(world.plane.fuel),
      damage: Math.round(world.plane.damage),
      speed: Math.round(world.plane.speed),
      altitude: Math.round(world.plane.y),
      heading: Math.round(world.plane.heading),
      x: Math.round(world.plane.x),
      z: Math.round(world.plane.z),
      onGround: world.plane.onGround,
    }),
  };
}

window.__ridgerunner = debugHooks();
