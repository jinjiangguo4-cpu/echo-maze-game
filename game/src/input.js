// input.js — keyboard, mouse and touch, translated into game intents.
// Held direction keys keep the lantern walking; a click asks for the
// shortest route to that corridor; swipes step one cell at a time.

const KEY_DIRS = {
  ArrowUp: 'north', KeyW: 'north',
  ArrowRight: 'east', KeyD: 'east',
  ArrowDown: 'south', KeyS: 'south',
  ArrowLeft: 'west', KeyA: 'west',
};

/**
 * Wire input on the canvas. Handlers: onDir(dir, held), onAction(name)
 * for 'ping' | 'chalk' | 'confirm' | 'pause' | 'mute' | 'restart',
 * onClickCell(canvasX, canvasY) in canvas pixels.
 */
export function attachInput(canvas, handlers) {
  const held = [];
  const setHeld = () => handlers.onDir(held.length ? held[held.length - 1] : null);

  window.addEventListener('keydown', (event) => {
    const dir = KEY_DIRS[event.code];
    if (dir) {
      event.preventDefault();
      if (!held.includes(dir)) held.push(dir);
      setHeld();
      return;
    }
    if (event.repeat) return;
    if (event.code === 'Space') { event.preventDefault(); handlers.onAction('ping'); }
    else if (event.code === 'KeyC') handlers.onAction('chalk');
    else if (event.code === 'Enter' || event.code === 'NumpadEnter') handlers.onAction('confirm');
    else if (event.code === 'KeyP' || event.code === 'Escape') handlers.onAction('pause');
    else if (event.code === 'KeyM') handlers.onAction('mute');
    else if (event.code === 'KeyR') handlers.onAction('restart');
  });
  window.addEventListener('keyup', (event) => {
    const dir = KEY_DIRS[event.code];
    if (!dir) return;
    const i = held.indexOf(dir);
    if (i >= 0) held.splice(i, 1);
    setHeld();
  });
  window.addEventListener('blur', () => { held.length = 0; setHeld(); });

  const toCanvas = (event) => {
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((event.clientX - rect.left) / rect.width) * canvas.width,
      y: ((event.clientY - rect.top) / rect.height) * canvas.height,
    };
  };
  canvas.addEventListener('pointerdown', (event) => {
    canvas.focus();
    const point = toCanvas(event);
    handlers.onClickCell(point.x, point.y);
  });

  // Touch: a swipe steps toward the swipe; a tap is a click (walk there).
  let touchStart = null;
  canvas.addEventListener('touchstart', (event) => {
    const t = event.changedTouches[0];
    touchStart = { x: t.clientX, y: t.clientY };
  }, { passive: true });
  canvas.addEventListener('touchend', (event) => {
    if (!touchStart) return;
    const t = event.changedTouches[0];
    const dx = t.clientX - touchStart.x, dy = t.clientY - touchStart.y;
    touchStart = null;
    if (Math.hypot(dx, dy) < 24) return; // a tap: pointerdown already handled it
    const dir = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'east' : 'west') : (dy > 0 ? 'south' : 'north');
    handlers.onSwipe(dir);
  }, { passive: true });
}
