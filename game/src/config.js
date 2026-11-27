// Ridge Runner — Sky Courier: every tunable number of the game in one place.
// Units: metres, seconds, knots for speed, degrees for heading. The world is
// a valley that runs north (+z); the runway sits near its far end.
export const VIEW = { width: 1280, height: 720 };
export const STEP = 1 / 60;

export const PLANE = {
  cruiseSpeed: 82, // m/s the engine holds at full throttle, level
  maxSpeed: 118,
  minFlySpeed: 26, // below this the wing stops lifting and the nose drops
  stallSpeed: 30,
  accel: 14, // m/s^2 at full throttle
  drag: 0.012, // quadratic drag: full throttle tops out near maxSpeed
  climbRate: 9.5, // m/s at full pitch up, full speed
  turnRate: 42, // degrees/s at full bank
  maxBank: 58, // degrees
  maxPitch: 24, // degrees
  fuelBurn: 0.55, // % per second at full throttle
  fuelBurnIdle: 0.12,
  damageOnGroundHit: 34,
  damageOnRingClip: 12,
  damageOnHardLanding: 26,
};

export const WORLD = {
  valleyHalfWidth: 620, // metres either side of the centre line
  terrainLength: 5200, // metres of valley the missions use
  groundCeiling: 150, // highest hill the terrain reaches
  runway: { x: 0, z: 4450, length: 620, width: 46 },
};

// One mission = one sortie: rings to fly, then a landing. The palette is the
// time of day; the wind pushes the plane sideways and must be flown against.
export const MISSIONS = [
  {
    id: 'dawn-rings',
    name: 'Dawn Rings',
    blurb: '8 rings, then land on Runway 27.',
    seed: 101,
    rings: 8,
    fuel: 100,
    wind: 2.5,
    palette: 'dawn',
    timeBonus: 120,
  },
  {
    id: 'ridge-delivery',
    name: 'Ridge Delivery',
    blurb: '10 rings in the high pass. Strong crosswind.',
    seed: 202,
    rings: 10,
    fuel: 88,
    wind: 7,
    palette: 'noon',
    timeBonus: 180,
  },
  {
    id: 'dusk-courier',
    name: 'Dusk Courier',
    blurb: '12 rings at dusk. Short tank — fly smooth.',
    seed: 303,
    rings: 12,
    fuel: 72,
    wind: 5,
    palette: 'dusk',
    timeBonus: 240,
  },
];

// Sky, fog and terrain colours per time of day, so every mission reads as one style.
export const PALETTES = {
  dawn: {
    skyTop: '#7fb2e8', skyMid: '#cfe4f7', skyLow: '#ffe3b3',
    sun: '#fff3c4', sunGlow: 'rgba(255, 214, 130, 0.55)',
    fog: '#d8e6f2', mountainFar: '#8fa8c8', mountainNear: '#6d8aa8',
    grass: '#5da24a', grassDry: '#8aa653', rock: '#8a7a63', snow: '#f2f6fa',
    field: '#7fae56', water: '#5f9cc4',
    ring: '#ffb02e', ringGlow: 'rgba(255, 176, 46, 0.5)',
    runway: '#3c4148', runwayMark: '#f4f6f2',
    panel: '#232a33', panelEdge: '#4a5563', gaugeFace: '#f4efe2',
  },
  noon: {
    skyTop: '#4f9be0', skyMid: '#a8d2f2', skyLow: '#e8f3fb',
    sun: '#fffbe0', sunGlow: 'rgba(255, 250, 200, 0.45)',
    fog: '#cfe2f0', mountainFar: '#7d9cc0', mountainNear: '#5d7ea6',
    grass: '#4f9a44', grassDry: '#7fae4e', rock: '#8d7d66', snow: '#eef4f8',
    field: '#6fae4e', water: '#4f8fc0',
    ring: '#ff9d1e', ringGlow: 'rgba(255, 157, 30, 0.5)',
    runway: '#33383f', runwayMark: '#f4f6f2',
    panel: '#232a33', panelEdge: '#4a5563', gaugeFace: '#f4efe2',
  },
  dusk: {
    skyTop: '#3d3a6e', skyMid: '#b06a8e', skyLow: '#ff9e5e',
    sun: '#ffcf8a', sunGlow: 'rgba(255, 158, 94, 0.6)',
    fog: '#c98d8a', mountainFar: '#5d4a72', mountainNear: '#4a3860',
    grass: '#4a6e3e', grassDry: '#6e7a44', rock: '#6e5a4e', snow: '#d8c8d8',
    field: '#55703e', water: '#5a6a9e',
    ring: '#ffd23e', ringGlow: 'rgba(255, 210, 62, 0.55)',
    runway: '#2c2f36', runwayMark: '#f4f6f2',
    panel: '#1e222b', panelEdge: '#4a5563', gaugeFace: '#f4efe2',
  },
};

export const RING_RADIUS = 26;
export const RING_SCORE = 100;
export const LANDING_SOFT_VS = 3.2; // m/s vertical speed or less counts as soft
export const LANDING_HARD_VS = 7.5; // above this the touchdown hurts
export const LANDING_MAX_SPEED = 62; // m/s: faster than this on touchdown is a crash
