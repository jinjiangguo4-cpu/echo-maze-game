// render.js — drawing Echo Maze on one 1280×720 canvas: the labyrinth
// board on the left (dim where uncharted, lantern-lit where you have been),
// and a side panel with the run's counters, the map that fills in as you
// explore, and the controls. Everything is drawn with paths and gradients;
// there are no image or font assets.

import { cellIndex } from './maze.js';
import { exploredCount, shardsHeld, gateOpen } from './world.js';
import { isMuted } from './audio.js';

export const VIEW = { w: 1280, h: 720 };
export const BOARD = { x: 26, y: 26, w: 872, h: 668 };
export const PANEL = { x: 922, y: 26, w: 332, h: 668 };

const INK = '#eef0ff';
const DIM = '#9aa3d0';
const GOLD = '#ffc95e';
const CYAN = '#7fe7ff';
const GREEN = '#8dffb0';
const VIOLET = '#c9a7ff';

export function cellSize(state) {
  return Math.min(BOARD.w / state.maze.cols, BOARD.h / state.maze.rows);
}
export function boardOrigin(state) {
  const s = cellSize(state);
  return {
    x: BOARD.x + (BOARD.w - s * state.maze.cols) / 2,
    y: BOARD.y + (BOARD.h - s * state.maze.rows) / 2,
    s,
  };
}
/** Which maze cell a canvas point falls in, or null outside the board. */
export function cellAtPoint(state, px, py) {
  const { x, y, s } = boardOrigin(state);
  const cx = Math.floor((px - x) / s), cy = Math.floor((py - y) / s);
  if (cx < 0 || cy < 0 || cx >= state.maze.cols || cy >= state.maze.rows) return null;
  return { x: cx, y: cy };
}

export const formatTime = (ms) => {
  const total = Math.floor(ms / 1000);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
};

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function text(ctx, str, x, y, { size = 16, color = INK, align = 'left', weight = 400, font = 'Georgia, serif', spacing = 0 } = {}) {
  ctx.fillStyle = color;
  ctx.font = `${weight} ${size}px ${font}`;
  ctx.textAlign = align;
  ctx.textBaseline = 'alphabetic';
  if (spacing && 'letterSpacing' in ctx) ctx.letterSpacing = `${spacing}px`;
  ctx.fillText(str, x, y);
  if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';
}

/** The whole frame: backdrop, board, panel, then any overlay screen. */
export function drawGame(ctx, run, nowMs) {
  const state = run.levelState;
  const bg = ctx.createLinearGradient(0, 0, 0, VIEW.h);
  bg.addColorStop(0, '#11163a');
  bg.addColorStop(1, '#0a0d20');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, VIEW.w, VIEW.h);
  drawStars(ctx, nowMs);
  if (!state) return;
  drawBoard(ctx, state, nowMs);
  drawPanel(ctx, run, state, nowMs);
  if (run.screen === 'title') drawTitle(ctx, run, state, nowMs);
  if (run.screen === 'levelDone') drawLevelDone(ctx, run, nowMs);
  if (run.screen === 'gameOver') drawGameOver(ctx, run, nowMs);
}

function drawStars(ctx, nowMs) {
  ctx.save();
  for (let i = 0; i < 70; i++) {
    const x = (i * 173.3) % VIEW.w, y = (i * 97.7) % VIEW.h;
    const tw = 0.25 + 0.55 * (0.5 + 0.5 * Math.sin(nowMs / 900 + i * 1.7));
    ctx.globalAlpha = tw * 0.5;
    ctx.fillStyle = '#cdd6ff';
    ctx.fillRect(x, y, 2, 2);
  }
  ctx.restore();
}

function drawBoard(ctx, state, nowMs) {
  const { maze } = state;
  const { x: ox, y: oy, s } = boardOrigin(state);
  const bw = s * maze.cols, bh = s * maze.rows;

  ctx.save();
  roundRect(ctx, BOARD.x - 6, BOARD.y - 6, BOARD.w + 12, BOARD.h + 12, 14);
  ctx.fillStyle = '#141a3d';
  ctx.fill();
  ctx.strokeStyle = '#2c3468';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.clip();

  // Floors: charted cells glow warm; uncharted stay in blue shadow, but the
  // labyrinth's shape is never fully hidden — you navigate by lantern and map.
  for (let cy = 0; cy < maze.rows; cy++) {
    for (let cx = 0; cx < maze.cols; cx++) {
      const seen = state.explored[cellIndex(maze, cx, cy)];
      ctx.fillStyle = seen ? ((cx + cy) % 2 ? '#2b3160' : '#272d58') : ((cx + cy) % 2 ? '#171c3d' : '#151a38');
      ctx.fillRect(ox + cx * s, oy + cy * s, s + 0.5, s + 0.5);
    }
  }

  drawPingPath(ctx, state, ox, oy, s, nowMs);
  drawChalk(ctx, state, ox, oy, s);
  drawGate(ctx, state, ox, oy, s, nowMs);
  for (const shard of state.shards) if (!shard.taken) drawShard(ctx, shard, ox, oy, s, nowMs);
  drawWalls(ctx, state, ox, oy, s);
  for (const wisp of state.wisps) drawWisp(ctx, wisp, ox, oy, s, nowMs);
  drawPlayer(ctx, state, ox, oy, s, nowMs);
  drawParticles(ctx, state, ox, oy, s);

  // Lantern vignette: darkness pools at the edges of your light.
  const p = state.player;
  const lx = ox + (p.px + 0.5) * s, ly = oy + (p.py + 0.5) * s;
  const glow = ctx.createRadialGradient(lx, ly, s * 1.2, lx, ly, s * (state.cfg.lantern + 2.6));
  glow.addColorStop(0, 'rgba(255,201,94,0.16)');
  glow.addColorStop(0.55, 'rgba(10,13,32,0)');
  glow.addColorStop(1, 'rgba(6,8,24,0.42)');
  ctx.fillStyle = glow;
  ctx.fillRect(BOARD.x - 6, BOARD.y - 6, BOARD.w + 12, BOARD.h + 12);
  ctx.restore();
}

function drawWalls(ctx, state, ox, oy, s) {
  const { maze } = state;
  ctx.lineCap = 'round';
  // Two passes: a dark under-stroke for depth, then the lit stone face.
  for (const [width, seenColor, unseenColor, dy] of [
    [Math.max(5, s * 0.24), '#0d1130', '#0d1130', 2.5],
    [Math.max(3.4, s * 0.17), '#8d9be8', '#3d4783', 0],
  ]) {
    ctx.lineWidth = width;
    for (let cy = 0; cy < maze.rows; cy++) {
      for (let cx = 0; cx < maze.cols; cx++) {
        const cell = maze.cells[cellIndex(maze, cx, cy)];
        const seen = state.explored[cellIndex(maze, cx, cy)];
        ctx.strokeStyle = seen ? seenColor : unseenColor;
        const x = ox + cx * s, y = oy + cy * s;
        ctx.beginPath();
        if (cell.n) { ctx.moveTo(x, y + dy); ctx.lineTo(x + s, y + dy); }
        if (cell.w) { ctx.moveTo(x, y + dy); ctx.lineTo(x, y + s + dy); }
        if (cx === maze.cols - 1 && cell.e) { ctx.moveTo(x + s, y + dy); ctx.lineTo(x + s, y + s + dy); }
        if (cy === maze.rows - 1 && cell.s) { ctx.moveTo(x, y + s + dy); ctx.lineTo(x + s, y + s + dy); }
        ctx.stroke();
      }
    }
  }
}

function drawGate(ctx, state, ox, oy, s, nowMs) {
  const open = gateOpen(state);
  const cx = ox + (state.gate.x + 0.5) * s, cy = oy + (state.gate.y + 0.5) * s;
  const pulse = 0.5 + 0.5 * Math.sin(nowMs / 420);
  // Beacon: the way out is always findable, even before it opens.
  const beacon = ctx.createRadialGradient(cx, cy, 2, cx, cy, s * (1.6 + pulse * 0.5));
  beacon.addColorStop(0, open ? 'rgba(141,255,176,0.55)' : 'rgba(141,255,176,0.28)');
  beacon.addColorStop(1, 'rgba(141,255,176,0)');
  ctx.fillStyle = beacon;
  ctx.beginPath(); ctx.arc(cx, cy, s * 2.1, 0, Math.PI * 2); ctx.fill();
  // Arch.
  ctx.strokeStyle = open ? GREEN : '#5f9e78';
  ctx.lineWidth = Math.max(3, s * 0.14);
  ctx.beginPath();
  ctx.arc(cx, cy + s * 0.18, s * 0.34, Math.PI, 0);
  ctx.moveTo(cx - s * 0.34, cy + s * 0.18); ctx.lineTo(cx - s * 0.34, cy + s * 0.42);
  ctx.moveTo(cx + s * 0.34, cy + s * 0.18); ctx.lineTo(cx + s * 0.34, cy + s * 0.42);
  ctx.stroke();
  if (open) {
    ctx.fillStyle = 'rgba(200,255,220,0.9)';
    ctx.beginPath(); ctx.arc(cx, cy + s * 0.05, s * 0.13 + pulse * 2, 0, Math.PI * 2); ctx.fill();
    text(ctx, 'EXIT', cx, cy - s * 0.52, { size: Math.max(11, s * 0.34), color: GREEN, align: 'center', weight: 700, spacing: 2 });
  } else {
    const missing = state.shards.length - shardsHeld(state);
    text(ctx, `🔒 ${missing}`, cx, cy + s * 0.12, { size: Math.max(12, s * 0.42), color: '#dfffe9', align: 'center', weight: 700 });
    text(ctx, 'GATE', cx, cy - s * 0.52, { size: Math.max(11, s * 0.34), color: '#9fd8b4', align: 'center', weight: 700, spacing: 2 });
  }
}

function drawShard(ctx, shard, ox, oy, s, nowMs) {
  const cx = ox + (shard.x + 0.5) * s;
  const cy = oy + (shard.y + 0.5) * s + Math.sin(nowMs / 380 + shard.x) * s * 0.06;
  const r = s * 0.3;
  const halo = ctx.createRadialGradient(cx, cy, 1, cx, cy, s * 0.95);
  halo.addColorStop(0, 'rgba(127,231,255,0.5)');
  halo.addColorStop(1, 'rgba(127,231,255,0)');
  ctx.fillStyle = halo;
  ctx.beginPath(); ctx.arc(cx, cy, s * 0.95, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = CYAN;
  ctx.strokeStyle = '#e6fbff';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(cx, cy - r); ctx.lineTo(cx + r * 0.62, cy); ctx.lineTo(cx, cy + r); ctx.lineTo(cx - r * 0.62, cy);
  ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.fillStyle = '#ffffff';
  ctx.beginPath(); ctx.arc(cx, cy, r * 0.22, 0, Math.PI * 2); ctx.fill();
}

function drawChalk(ctx, state, ox, oy, s) {
  ctx.strokeStyle = 'rgba(238,240,255,0.75)';
  ctx.lineWidth = 2.2;
  ctx.lineCap = 'round';
  for (const idx of state.chalk) {
    const cx = ox + ((idx % state.maze.cols) + 0.5) * s;
    const cy = oy + (Math.floor(idx / state.maze.cols) + 0.5) * s;
    const r = s * 0.18;
    ctx.beginPath();
    ctx.moveTo(cx - r, cy - r); ctx.lineTo(cx + r, cy + r);
    ctx.moveTo(cx + r, cy - r); ctx.lineTo(cx - r, cy + r);
    ctx.stroke();
  }
}

function drawPingPath(ctx, state, ox, oy, s, nowMs) {
  if (!state.pingPath || nowMs > state.pingUntilMs) return;
  const fade = Math.min(1, (state.pingUntilMs - nowMs) / 700);
  ctx.save();
  ctx.globalAlpha = 0.85 * fade;
  ctx.strokeStyle = GOLD;
  ctx.lineWidth = Math.max(3, s * 0.16);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.setLineDash([s * 0.34, s * 0.24]);
  ctx.lineDashOffset = -nowMs / 28;
  ctx.beginPath();
  ctx.moveTo(ox + (state.player.px + 0.5) * s, oy + (state.player.py + 0.5) * s);
  for (const step of state.pingPath) ctx.lineTo(ox + (step.x + 0.5) * s, oy + (step.y + 0.5) * s);
  ctx.stroke();
  ctx.restore();
}

function drawPlayer(ctx, state, ox, oy, s, nowMs) {
  const p = state.player;
  let cx = ox + (p.px + 0.5) * s, cy = oy + (p.py + 0.5) * s;
  if (p.bumpT > 0 && p.bumpDir) { // the little thud you feel at a dead end
    const k = Math.sin(p.bumpT * Math.PI) * s * 0.14;
    cx += p.bumpDir.dx * k; cy += p.bumpDir.dy * k;
  }
  const bob = Math.sin(nowMs / 240) * s * 0.03;
  const grace = nowMs < state.graceUntilMs && Math.floor(nowMs / 160) % 2 === 0;
  ctx.save();
  if (grace) ctx.globalAlpha = 0.45;
  // Cloak.
  ctx.fillStyle = '#e2574c';
  ctx.beginPath();
  ctx.moveTo(cx, cy - s * 0.34 + bob);
  ctx.quadraticCurveTo(cx + s * 0.34, cy + s * 0.05, cx + s * 0.26, cy + s * 0.4);
  ctx.lineTo(cx - s * 0.26, cy + s * 0.4);
  ctx.quadraticCurveTo(cx - s * 0.34, cy + s * 0.05, cx, cy - s * 0.34 + bob);
  ctx.fill();
  // Hood and face.
  ctx.fillStyle = '#ffd9b0';
  ctx.beginPath(); ctx.arc(cx, cy - s * 0.14 + bob, s * 0.19, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#b83a32';
  ctx.beginPath(); ctx.arc(cx, cy - s * 0.2 + bob, s * 0.22, Math.PI * 0.95, Math.PI * 2.05); ctx.fill();
  ctx.fillStyle = '#33231d';
  const look = { east: [1, 0], west: [-1, 0], north: [0, -1], south: [0, 1] }[p.facing] || [1, 0];
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.arc(cx + side * s * 0.07 + look[0] * s * 0.04, cy - s * 0.13 + bob + look[1] * s * 0.04, Math.max(1.6, s * 0.035), 0, Math.PI * 2);
    ctx.fill();
  }
  // The lantern, held toward the facing side.
  const lx = cx + look[0] * s * 0.34, ly = cy + s * 0.16 + bob;
  const flame = ctx.createRadialGradient(lx, ly, 1, lx, ly, s * 0.75);
  flame.addColorStop(0, 'rgba(255,220,140,0.95)');
  flame.addColorStop(0.35, 'rgba(255,180,80,0.45)');
  flame.addColorStop(1, 'rgba(255,160,60,0)');
  ctx.fillStyle = flame;
  ctx.beginPath(); ctx.arc(lx, ly, s * 0.75, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#5a3a1a';
  ctx.lineWidth = 2;
  ctx.strokeRect(lx - s * 0.09, ly - s * 0.12, s * 0.18, s * 0.24);
  ctx.fillStyle = '#ffe9a8';
  ctx.fillRect(lx - s * 0.055, ly - s * 0.08, s * 0.11, s * 0.16);
  ctx.restore();
}

function drawWisp(ctx, wisp, ox, oy, s, nowMs) {
  const cx = ox + (wisp.px + 0.5) * s;
  const cy = oy + (wisp.py + 0.5) * s + Math.sin(nowMs / 300 + wisp.wobble) * s * 0.07;
  const r = s * 0.32;
  const halo = ctx.createRadialGradient(cx, cy, 1, cx, cy, s * 0.9);
  halo.addColorStop(0, wisp.chasing ? 'rgba(255,110,140,0.5)' : 'rgba(160,120,255,0.4)');
  halo.addColorStop(1, 'rgba(160,120,255,0)');
  ctx.fillStyle = halo;
  ctx.beginPath(); ctx.arc(cx, cy, s * 0.9, 0, Math.PI * 2); ctx.fill();
  // Sheet-ghost body with a wavy hem.
  ctx.fillStyle = wisp.chasing ? '#e8b7ff' : '#cdb4ff';
  ctx.beginPath();
  ctx.arc(cx, cy - r * 0.25, r, Math.PI, 0);
  const hemY = cy + r * 0.95;
  ctx.lineTo(cx + r, hemY);
  for (let i = 1; i <= 4; i++) {
    const hx = cx + r - (i * 2 * r) / 4;
    ctx.quadraticCurveTo(hx + r / 4, hemY - r * 0.42, hx, hemY);
  }
  ctx.closePath();
  ctx.fill();
  // Eyes: hollow when drifting, angry slits when hunting.
  ctx.fillStyle = '#2a1450';
  for (const side of [-1, 1]) {
    ctx.beginPath();
    if (wisp.chasing) ctx.ellipse(cx + side * r * 0.38, cy - r * 0.3, r * 0.16, r * 0.07, side * 0.5, 0, Math.PI * 2);
    else ctx.ellipse(cx + side * r * 0.36, cy - r * 0.28, r * 0.13, r * 0.2, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.beginPath();
  ctx.ellipse(cx, cy + r * 0.12, r * (wisp.chasing ? 0.2 : 0.11), r * 0.16, 0, 0, Math.PI * 2);
  ctx.fill();
}

function drawParticles(ctx, state, ox, oy, s) {
  for (const pt of state.particles) {
    ctx.save();
    ctx.globalAlpha = Math.max(0, pt.life);
    ctx.fillStyle = pt.color;
    ctx.beginPath();
    ctx.arc(ox + pt.x * s, oy + pt.y * s, pt.size, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}

function drawPanel(ctx, run, state, nowMs) {
  const { x, y, w } = PANEL;
  roundRect(ctx, x, y, w, PANEL.h, 14);
  ctx.fillStyle = 'rgba(20,26,61,0.92)';
  ctx.fill();
  ctx.strokeStyle = '#2c3468';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  text(ctx, 'ECHO MAZE', x + w / 2, y + 44, { size: 30, color: GOLD, align: 'center', weight: 700, spacing: 4 });
  text(ctx, 'the listening labyrinth', x + w / 2, y + 68, { size: 15, color: DIM, align: 'center' });
  text(ctx, `Level ${state.cfg.level} · ${state.cfg.name}`, x + w / 2, y + 96, { size: 17, align: 'center', weight: 700 });

  // The run, timed and counted.
  const stats = [
    ['⏱ Time', formatTime(state.timeMs), `par ${formatTime(state.parMs)}`],
    ['👣 Steps', String(state.moves), `route ${state.solutionSteps}+`],
    ['◆ Shards', `${shardsHeld(state)} / ${state.shards.length}`, gateOpen(state) ? 'gate OPEN' : 'gate sealed'],
    ['🪔 Lanterns', '●'.repeat(state.lanterns) + '○'.repeat(Math.max(0, state.cfg.lanterns - state.lanterns)), state.catches ? `caught ×${state.catches}` : 'uncaught'],
    ['◎ Pings', String(state.pingsLeft), state.pingsUsed ? `used ${state.pingsUsed}` : 'Space to ping'],
    ['★ Score', String(run.totalScore), run.level > 1 ? `level ${run.level}` : 'this run'],
  ];
  let sy = y + 126;
  for (const [label, value, note] of stats) {
    text(ctx, label, x + 22, sy, { size: 16, color: DIM });
    text(ctx, value, x + w - 118, sy, { size: 19, align: 'right', weight: 700, color: label.includes('Shards') ? CYAN : INK });
    text(ctx, note, x + w - 16, sy, { size: 13, align: 'right', color: note === 'gate OPEN' ? GREEN : DIM });
    sy += 30;
  }

  drawMinimap(ctx, state, x + 22, sy + 6, w - 44, nowMs);

  const cy = y + PANEL.h - 118;
  text(ctx, 'HOW TO PLAY', x + 22, cy, { size: 13, color: GOLD, weight: 700, spacing: 2 });
  const lines = [
    'Arrows / WASD — walk · click — walk there',
    'Space — sonar ping to the nearest shard',
    'C — chalk mark · P pause · M sound ' + (isMuted() ? '(off)' : '(on)'),
    'Gather every ◆, reach the gate, dodge wisps.',
  ];
  lines.forEach((line, i) => text(ctx, line, x + 22, cy + 24 + i * 21, { size: 14.5, color: '#c6cdf5' }));

  if (state.message && nowMs < state.messageUntilMs) drawToast(ctx, state.message);
}

/** The chart that fills in as you explore: only lantern-seen cells appear. */
function drawMinimap(ctx, state, x, y, w, nowMs) {
  const { maze } = state;
  const s = Math.min(w / maze.cols, 196 / maze.rows);
  const mw = s * maze.cols, mh = s * maze.rows;
  const mx = x + (w - mw) / 2;
  const pct = Math.round((exploredCount(state) / (maze.cols * maze.rows)) * 100);
  text(ctx, `MAP · ${pct}% charted`, x, y + 4, { size: 13, color: GOLD, weight: 700, spacing: 2 });
  roundRect(ctx, mx - 5, y + 12, mw + 10, mh + 10, 8);
  ctx.fillStyle = '#0d1130';
  ctx.fill();
  ctx.strokeStyle = '#2c3468';
  ctx.stroke();
  for (let cy = 0; cy < maze.rows; cy++) {
    for (let cx = 0; cx < maze.cols; cx++) {
      if (!state.explored[cellIndex(maze, cx, cy)]) continue;
      ctx.fillStyle = (cx + cy) % 2 ? '#39417c' : '#333b73';
      ctx.fillRect(mx + cx * s, y + 17 + cy * s, s + 0.5, s + 0.5);
    }
  }
  // Charted walls, so the map reads as corridors, not a blob.
  ctx.strokeStyle = '#aeb9f5';
  ctx.lineWidth = Math.max(1, s * 0.16);
  ctx.lineCap = 'round';
  for (let cy = 0; cy < maze.rows; cy++) {
    for (let cx = 0; cx < maze.cols; cx++) {
      if (!state.explored[cellIndex(maze, cx, cy)]) continue;
      const cell = maze.cells[cellIndex(maze, cx, cy)];
      const x0 = mx + cx * s, y0 = y + 17 + cy * s;
      ctx.beginPath();
      if (cell.n) { ctx.moveTo(x0, y0); ctx.lineTo(x0 + s, y0); }
      if (cell.w) { ctx.moveTo(x0, y0); ctx.lineTo(x0, y0 + s); }
      if (cx === maze.cols - 1 && cell.e) { ctx.moveTo(x0 + s, y0); ctx.lineTo(x0 + s, y0 + s); }
      if (cy === maze.rows - 1 && cell.s) { ctx.moveTo(x0, y0 + s); ctx.lineTo(x0 + s, y0 + s); }
      ctx.stroke();
    }
  }
  const dot = (cell, color, r) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(mx + (cell.x + 0.5) * s, y + 17 + (cell.y + 0.5) * s, r, 0, Math.PI * 2);
    ctx.fill();
  };
  for (const shard of state.shards) if (!shard.taken) dot(shard, CYAN, Math.max(2.4, s * 0.3));
  dot(state.gate, GREEN, Math.max(3, s * 0.38));
  for (const wisp of state.wisps) dot(wisp, VIOLET, Math.max(2.2, s * 0.28));
  const pulse = 1 + 0.25 * Math.sin(nowMs / 220);
  dot(state.player, GOLD, Math.max(3, s * 0.36) * pulse);
  ctx.strokeStyle = '#fff3d6';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.arc(mx + (state.player.px + 0.5) * s, y + 17 + (state.player.py + 0.5) * s, Math.max(3, s * 0.36) * pulse + 2, 0, Math.PI * 2);
  ctx.stroke();
}

function drawToast(ctx, message) {
  ctx.font = '600 19px Georgia, serif';
  const w = Math.min(820, ctx.measureText(message).width + 44);
  const x = BOARD.x + (BOARD.w - w) / 2, y = BOARD.y + BOARD.h - 58;
  roundRect(ctx, x, y, w, 42, 21);
  ctx.fillStyle = 'rgba(10,13,32,0.88)';
  ctx.fill();
  ctx.strokeStyle = GOLD;
  ctx.lineWidth = 1.4;
  ctx.stroke();
  text(ctx, message, x + w / 2, y + 28, { size: 19, align: 'center', weight: 600, color: '#ffe9a8' });
}

function overlayCard(ctx, title, titleColor) {
  ctx.fillStyle = 'rgba(8,10,28,0.62)';
  ctx.fillRect(0, 0, VIEW.w, VIEW.h);
  const w = 640, h = 470, x = (VIEW.w - w) / 2 - 90, y = (VIEW.h - h) / 2;
  roundRect(ctx, x, y, w, h, 18);
  ctx.fillStyle = 'rgba(17,22,58,0.97)';
  ctx.fill();
  ctx.strokeStyle = GOLD;
  ctx.lineWidth = 2;
  ctx.stroke();
  text(ctx, title, x + w / 2, y + 78, { size: 52, color: titleColor, align: 'center', weight: 700, spacing: 3 });
  return { x, y, w, h };
}

function drawTitle(ctx, run, state, nowMs) {
  const { x, y, w } = overlayCard(ctx, 'ECHO MAZE', GOLD);
  const cx = x + w / 2;
  text(ctx, 'the listening labyrinth', cx, y + 112, { size: 20, color: DIM, align: 'center' });
  const lines = [
    'Carry your lantern through the dark halls.',
    'Gather every ◆ echo shard to unseal the green gate,',
    'chart the map as you go, and stay ahead of the',
    'hush wisps — a catch snuffs a lantern and costs 10s.',
    '',
    'Arrows / WASD walk · click a corridor to walk there',
    'Space sonar-pings the way · C drops a chalk mark',
  ];
  lines.forEach((line, i) => text(ctx, line, cx, y + 158 + i * 30, { size: 20, align: 'center', color: '#dfe4ff' }));
  const blink = Math.floor(nowMs / 550) % 2 === 0;
  if (blink) text(ctx, 'Press ENTER or click to begin', cx, y + 408, { size: 24, color: GREEN, align: 'center', weight: 700 });
  text(ctx, `Level 1 · ${state.cfg.name} · ${state.cfg.cols}×${state.cfg.rows} · ${state.shards.length} shards · ${state.wisps.length} wisp`, cx, y + 440, { size: 15, color: DIM, align: 'center' });
}

function drawLevelDone(ctx, run, nowMs) {
  const r = run.lastResult;
  const { x, y, w } = overlayCard(ctx, 'GATE REACHED!', GREEN);
  const cx = x + w / 2;
  text(ctx, '★'.repeat(r.stars) + '☆'.repeat(3 - r.stars), cx, y + 140, { size: 54, color: GOLD, align: 'center' });
  const rows = [
    [`Level ${r.level} · ${r.name}`, ''],
    ['Time', `${formatTime(r.timeMs)}  (par ${formatTime(r.parMs)})`],
    ['Steps', `${r.moves}  ·  map ${r.chartedPct}% charted`],
    ['Shards', `${r.shards} gathered · pings used ${r.pingsUsed} · caught ×${r.catches}`],
    ['Level score', `+${r.score}`],
    ['Run total', String(run.totalScore)],
  ];
  rows.forEach(([label, value], i) => {
    text(ctx, label, x + 90, y + 192 + i * 34, { size: 20, color: DIM });
    text(ctx, value, x + w - 90, y + 192 + i * 34, { size: 20, align: 'right', weight: 700 });
  });
  if (Math.floor(nowMs / 550) % 2 === 0)
    text(ctx, `ENTER — descend to level ${run.level + 1}`, cx, y + 432, { size: 23, color: GREEN, align: 'center', weight: 700 });
}

function drawGameOver(ctx, run, nowMs) {
  const { x, y, w } = overlayCard(ctx, 'THE HUSH WINS', VIOLET);
  const cx = x + w / 2;
  const lines = [
    'Your last lantern is snuffed, and the halls',
    'close their ears. The echoes keep your map.',
    '',
    `You reached level ${run.level}.`,
    `Run score ${run.totalScore} · time ${formatTime(run.totalTimeMs)}`,
  ];
  lines.forEach((line, i) => text(ctx, line, cx, y + 168 + i * 34, { size: 21, align: 'center', color: '#dfe4ff' }));
  if (Math.floor(nowMs / 550) % 2 === 0)
    text(ctx, 'ENTER — light a new lantern', cx, y + 420, { size: 23, color: GREEN, align: 'center', weight: 700 });
}
