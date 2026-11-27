// Ridge Runner — Sky Courier: keyboard and mouse input. The plane is flown
// with the keyboard (arrows pitch and bank, W/S throttle, Space flaps) and
// the mouse steers too: move the mouse and the plane banks toward it. The
// newest mouse movement wins for a short while, then the keys take over.
export function newInput() {
  return {
    keys: new Set(),
    mouseX: 0.5, // 0..1 across the screen
    mouseY: 0.5,
    mouseActive: false,
    mouseUntil: 0,
    pressed: new Set(), // keys pressed since the last read, for menus
  };
}

const KEYMAP = {
  ArrowUp: 'pitchUp',
  ArrowDown: 'pitchDown',
  ArrowLeft: 'bankLeft',
  ArrowRight: 'bankRight',
  KeyA: 'bankLeft',
  KeyD: 'bankRight',
  KeyW: 'throttleUp',
  KeyS: 'throttleDown',
  Space: 'brake',
};

export function attachInput(input, canvas) {
  window.addEventListener('keydown', (event) => {
    if (event.repeat) return;
    input.keys.add(event.code);
    input.pressed.add(event.code);
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(event.code)) {
      event.preventDefault();
    }
  });
  window.addEventListener('keyup', (event) => {
    input.keys.delete(event.code);
  });
  window.addEventListener('blur', () => {
    input.keys.clear();
  });
  canvas.addEventListener('mousemove', (event) => {
    const rect = canvas.getBoundingClientRect();
    input.mouseX = (event.clientX - rect.left) / rect.width;
    input.mouseY = (event.clientY - rect.top) / rect.height;
    input.mouseActive = true;
    input.mouseUntil = performance.now() + 2500;
  });
  canvas.addEventListener('mousedown', (event) => {
    input.pressed.add('MouseClick');
    input.clickX = event.clientX;
    input.clickY = event.clientY;
  });
}

export function readControl(input, nowMs) {
  const k = input.keys;
  const has = (name) => k.has(name);
  let pitch = 0;
  let bank = 0;
  if (has('ArrowUp')) pitch += 1;
  if (has('ArrowDown')) pitch -= 1;
  if (has('ArrowLeft') || has('KeyA')) bank -= 1;
  if (has('ArrowRight') || has('KeyD')) bank += 1;
  // Mouse steering: bank toward the cursor's side, pitch toward its height.
  // It only speaks while the mouse has moved recently, so the keys win when
  // the pilot stops touching the mouse.
  if (input.mouseActive && nowMs < input.mouseUntil) {
    const mx = (input.mouseX - 0.5) * 2;
    const my = (input.mouseY - 0.5) * 2;
    if (Math.abs(mx) > 0.12) bank = Math.max(-1, Math.min(1, mx * 1.4));
    if (Math.abs(my) > 0.18) pitch = Math.max(-1, Math.min(1, -my * 1.2));
  }
  let throttle = 0;
  if (has('KeyW')) throttle += 1;
  if (has('KeyS')) throttle -= 1;
  return {
    pitch: Math.max(-1, Math.min(1, pitch)),
    bank: Math.max(-1, Math.min(1, bank)),
    throttle,
    brake: has('Space'),
  };
}

/** True once if the key was pressed since the last check, then clears it. */
export function wasPressed(input, code) {
  if (input.pressed.has(code)) {
    input.pressed.delete(code);
    return true;
  }
  return false;
}

export function clearPressed(input) {
  input.pressed.clear();
}
