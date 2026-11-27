// Ridge Runner — Sky Courier: every sound is synthesised with WebAudio — an
// engine drone that follows the throttle, wind noise that follows the speed,
// and short chimes for rings, landings and crashes. No audio files at all.
export function newAudio() {
  return {
    ctx: null,
    master: null,
    engineOsc: null,
    engineGain: null,
    windSource: null,
    windGain: null,
    windFilter: null,
    muted: false,
    started: false,
  };
}

/** Create the audio graph on the first user gesture (browsers require one). */
export function ensureAudio(audio) {
  if (audio.started) return;
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    audio.ctx = ctx;
    audio.master = ctx.createGain();
    audio.master.gain.value = 0.5;
    audio.master.connect(ctx.destination);
    // Engine: two detuned sawtooths through a low-pass, like a prop drone.
    audio.engineOsc = ctx.createOscillator();
    audio.engineOsc.type = 'sawtooth';
    audio.engineOsc.frequency.value = 62;
    const engineOsc2 = ctx.createOscillator();
    engineOsc2.type = 'sawtooth';
    engineOsc2.frequency.value = 93;
    const engineFilter = ctx.createBiquadFilter();
    engineFilter.type = 'lowpass';
    engineFilter.frequency.value = 420;
    audio.engineGain = ctx.createGain();
    audio.engineGain.gain.value = 0;
    audio.engineOsc.connect(engineFilter);
    engineOsc2.connect(engineFilter);
    engineFilter.connect(audio.engineGain);
    audio.engineGain.connect(audio.master);
    audio.engineOsc.start();
    engineOsc2.start();
    audio.engineOsc2 = engineOsc2;
    // Wind: looped noise through a band-pass, louder and higher with speed.
    const length = ctx.sampleRate * 2;
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i += 1) data[i] = Math.random() * 2 - 1;
    audio.windSource = ctx.createBufferSource();
    audio.windSource.buffer = buffer;
    audio.windSource.loop = true;
    audio.windFilter = ctx.createBiquadFilter();
    audio.windFilter.type = 'bandpass';
    audio.windFilter.frequency.value = 500;
    audio.windFilter.Q.value = 0.6;
    audio.windGain = ctx.createGain();
    audio.windGain.gain.value = 0;
    audio.windSource.connect(audio.windFilter);
    audio.windFilter.connect(audio.windGain);
    audio.windGain.connect(audio.master);
    audio.windSource.start();
    audio.started = true;
  } catch {
    // No audio on this machine: the game plays silent, never crashes.
    audio.started = false;
  }
}

/** Follow the plane: engine pitch with throttle, wind with speed. */
export function updateAudio(audio, plane, flying) {
  if (!audio.started || !audio.ctx) return;
  const t = audio.ctx.currentTime;
  const muted = audio.muted;
  const engineLevel = plane.engineOn && plane.fuel > 0 ? 0.05 + plane.throttle * 0.075 : 0;
  audio.engineGain.gain.setTargetAtTime(muted ? 0 : engineLevel, t, 0.1);
  const freq = 52 + plane.throttle * 55 + plane.speed * 0.35;
  audio.engineOsc.frequency.setTargetAtTime(freq, t, 0.1);
  audio.engineOsc2.frequency.setTargetAtTime(freq * 1.5, t, 0.1);
  const windLevel = flying ? Math.min(0.14, plane.speed * 0.0011) : 0;
  audio.windGain.gain.setTargetAtTime(muted ? 0 : windLevel, t, 0.15);
  audio.windFilter.frequency.setTargetAtTime(320 + plane.speed * 6, t, 0.15);
}

function blip(audio, freq, start, dur, type, level) {
  if (!audio.started || !audio.ctx || audio.muted) return;
  const ctx = audio.ctx;
  const osc = ctx.createOscillator();
  osc.type = type;
  osc.frequency.value = freq;
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(level, ctx.currentTime + start);
  gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + start + dur);
  osc.connect(gain);
  gain.connect(audio.master);
  osc.start(ctx.currentTime + start);
  osc.stop(ctx.currentTime + start + dur + 0.05);
}

/** Two-note chime when a ring is flown. */
export function ringSound(audio) {
  blip(audio, 660, 0, 0.16, 'sine', 0.22);
  blip(audio, 990, 0.09, 0.24, 'sine', 0.22);
}

/** Low thud when the wheels touch down. */
export function thudSound(audio) {
  if (!audio.started || !audio.ctx || audio.muted) return;
  const ctx = audio.ctx;
  const osc = ctx.createOscillator();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(120, ctx.currentTime);
  osc.frequency.exponentialRampToValueAtTime(38, ctx.currentTime + 0.22);
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.4, ctx.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.3);
  osc.connect(gain);
  gain.connect(audio.master);
  osc.start();
  osc.stop(ctx.currentTime + 0.35);
}

/** Noise burst for a crash. */
export function crashSound(audio) {
  if (!audio.started || !audio.ctx || audio.muted) return;
  const ctx = audio.ctx;
  const length = ctx.sampleRate * 0.5;
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i += 1) data[i] = (Math.random() * 2 - 1) * (1 - i / length);
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = 900;
  const gain = ctx.createGain();
  gain.gain.value = 0.5;
  source.connect(filter);
  filter.connect(gain);
  gain.connect(audio.master);
  source.start();
}

/** Little fanfare when a mission is completed. */
export function fanfareSound(audio) {
  blip(audio, 523, 0, 0.18, 'triangle', 0.22);
  blip(audio, 659, 0.14, 0.18, 'triangle', 0.22);
  blip(audio, 784, 0.28, 0.34, 'triangle', 0.24);
}

export function toggleMute(audio) {
  audio.muted = !audio.muted;
  return audio.muted;
}
