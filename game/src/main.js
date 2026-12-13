// main.js — Echo Maze boot and frame loop: wires input to rules, rules
// events to sound, and state to the renderer. Screens: title → playing →
// levelDone → next level, or gameOver when the last lantern is snuffed.

import { createRun, createLevel, exploredCount } from './world.js';
import { updateLevel, tryStep, ping, toggleChalk, walkTo, levelScore, levelStars } from './rules.js';
import { drawGame, cellAtPoint, VIEW } from './render.js';
import { attachInput } from './input.js';
import { unlockAudio, setMuted, isMuted, sounds } from './audio.js';
import { stageShot } from './shots.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const status = document.getElementById('status');

const params = new URLSearchParams(location.search);
const seed = params.get('seed') || String(Math.floor(Math.random() * 1e9));
const run = createRun(seed);
run.levelState = createLevel(seed, 1);
let paused = false;
let frozenNow = null; // screenshot staging freezes the clock

if (params.get('shot') && stageShot(run, params.get('shot'))) {
  frozenNow = run.stagedNow ?? 100000;
}

function announce(text) { status.textContent = text; }

function startLevel(level) {
  run.level = level;
  run.levelState = createLevel(run.seed, level);
  run.screen = 'playing';
  paused = false;
  const s = run.levelState;
  s.message = `Level ${level} · ${s.cfg.name} — gather ${s.shards.length} echo shards to open the gate.`;
  s.messageUntilMs = performance.now() + 3600;
  announce(s.message);
}

function finishLevel(nowMs) {
  const s = run.levelState;
  if (s.failed) {
    run.screen = 'gameOver';
    announce('The hush wins. Press Enter to light a new lantern.');
    return;
  }
  const score = levelScore(s);
  run.totalScore += score;
  run.totalTimeMs += s.timeMs;
  run.lastResult = {
    level: run.level, name: s.cfg.name, timeMs: s.timeMs, parMs: s.parMs,
    moves: s.moves, shards: s.shards.length, pingsUsed: s.pingsUsed,
    catches: s.catches, score, stars: levelStars(s),
    chartedPct: Math.round((exploredCount(s) / (s.maze.cols * s.maze.rows)) * 100),
  };
  run.screen = 'levelDone';
  announce(`Gate reached! Level score ${score}. Press Enter for level ${run.level + 1}.`);
}

function playEvents(events) {
  for (const event of events) {
    if (event.type === 'shard') sounds.shard(event.nth);
    else if (sounds[event.type]) sounds[event.type]();
  }
}

function confirm() {
  unlockAudio();
  if (run.screen === 'title') startLevel(1);
  else if (run.screen === 'levelDone') startLevel(run.level + 1);
  else if (run.screen === 'gameOver') { run.totalScore = 0; run.totalTimeMs = 0; startLevel(1); }
}

attachInput(canvas, {
  onDir(dir) {
    unlockAudio();
    const s = run.levelState;
    if (run.screen !== 'playing' || paused) return;
    if (dir) s.walkQueue = []; // an arrow key takes back control
    s.heldDir = dir;
    if (dir && s.player.moveT >= 1) {
      const events = [];
      tryStep(s, dir, events, performance.now());
      playEvents(events);
    }
  },
  onSwipe(dir) {
    unlockAudio();
    if (run.screen !== 'playing' || paused) return;
    run.levelState.walkQueue = [];
    const events = [];
    tryStep(run.levelState, dir, events, performance.now());
    playEvents(events);
  },
  onAction(name) {
    unlockAudio();
    const s = run.levelState;
    const now = performance.now();
    if (name === 'confirm') confirm();
    else if (name === 'mute') { setMuted(!isMuted()); announce(isMuted() ? 'Sound off.' : 'Sound on.'); }
    else if (name === 'pause' && run.screen === 'playing') {
      paused = !paused;
      s.message = paused ? 'Paused — P to resume.' : 'Resumed.';
      s.messageUntilMs = now + 2000;
    } else if (name === 'restart' && run.screen === 'playing') startLevel(run.level);
    else if (name === 'ping' && run.screen === 'playing' && !paused) {
      const events = [];
      ping(s, events, now);
      playEvents(events);
      announce(s.message);
    } else if (name === 'chalk' && run.screen === 'playing' && !paused) {
      const events = [];
      toggleChalk(s, events, now);
      playEvents(events);
    }
  },
  onClickCell(px, py) {
    unlockAudio();
    if (run.screen !== 'playing') { confirm(); return; }
    if (paused) return;
    const cell = cellAtPoint(run.levelState, px, py);
    if (cell) walkTo(run.levelState, cell, [], performance.now());
  },
});

function fitCanvas() {
  const scale = Math.min(window.innerWidth / VIEW.w, window.innerHeight / VIEW.h);
  canvas.style.width = `${Math.floor(VIEW.w * scale)}px`;
  canvas.style.height = `${Math.floor(VIEW.h * scale)}px`;
}
window.addEventListener('resize', fitCanvas);
fitCanvas();
canvas.focus();

let lastMs = performance.now();
function frame(nowMs) {
  requestAnimationFrame(frame);
  const dt = Math.min(100, nowMs - lastMs);
  lastMs = nowMs;
  const drawNow = frozenNow ?? nowMs;
  if (run.screen === 'playing' && !paused && frozenNow === null) {
    const events = updateLevel(run.levelState, dt, nowMs);
    playEvents(events);
    if (run.levelState.finished && run.screen === 'playing') finishLevel(nowMs);
  }
  drawGame(ctx, run, drawNow);
  if (paused && run.screen === 'playing') {
    ctx.fillStyle = 'rgba(8,10,28,0.45)';
    ctx.fillRect(0, 0, VIEW.w, VIEW.h);
  }
}
requestAnimationFrame(frame);

// A small handle for play-testing and debugging from the console.
window.__echoMaze = { run, startLevel };
