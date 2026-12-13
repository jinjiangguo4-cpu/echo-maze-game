// rules.js — how a level plays: lantern movement, hush-wisp hunting,
// echo shards, the sonar ping, chalk marks, catches, and scoring.
// updateLevel returns the events that happened so main.js can play sounds
// and announce them; this file itself touches no DOM and no audio.

import { DIRS, canWalk, openDirs, shortestPath, bfsField, cellIndex } from './maze.js';
import { revealAround, shardsHeld, gateOpen } from './world.js';
import { makeRandom } from './random.js';

export const STEP_MS = 118; // one cell of player movement
const CATCH_PENALTY_MS = 10000;
const PING_SCORE_COST = 150;

const dirByName = (name) => DIRS.find((d) => d.name === name);

/** Score for a finished level: brisk, direct, uncaught, unpinged wins. */
export function levelScore(state) {
  const seconds = state.timeMs / 1000;
  const base = 1000 + state.cfg.level * 250 + state.shards.length * 200;
  const timeBonus = Math.max(0, Math.round((state.parMs / 1000 - seconds) * 6));
  const moveBonus = Math.max(0, (state.solutionSteps * 3 - state.moves) * 2);
  const pingCost = state.pingsUsed * PING_SCORE_COST;
  const catchCost = state.catches * 300;
  return Math.max(50, base + timeBonus + moveBonus - pingCost - catchCost);
}

/** Stars for the finish card: 3 for a clean fast tour, 1 for simply arriving. */
export function levelStars(state) {
  if (state.catches === 0 && state.timeMs <= state.parMs) return 3;
  if (state.timeMs <= state.parMs * 1.8) return 2;
  return 1;
}

function say(state, text, nowMs, holdMs = 2600) {
  state.message = text;
  state.messageUntilMs = nowMs + holdMs;
}

function burst(state, x, y, color, count = 16) {
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2 + Math.random() * 0.4;
    state.particles.push({
      x, y, vx: Math.cos(a) * (0.8 + Math.random() * 1.6), vy: Math.sin(a) * (0.8 + Math.random() * 1.6) - 0.6,
      life: 1, color, size: 2 + Math.random() * 3,
    });
  }
}

/** Try to step the player one cell; returns 'moved', 'bump', or 'busy'. */
export function tryStep(state, dirName, events, nowMs) {
  const p = state.player;
  if (p.moveT < 1) return 'busy';
  const dir = dirByName(dirName);
  p.facing = dirName;
  if (!canWalk(state.maze, p.x, p.y, dir)) {
    p.bumpT = 1;
    p.bumpDir = dir;
    events.push({ type: 'bump' });
    return 'bump';
  }
  p.fromX = p.x; p.fromY = p.y;
  p.x += dir.dx; p.y += dir.dy;
  p.moveT = 0;
  state.moves++;
  revealAround(state, p.x, p.y);
  events.push({ type: 'step' });
  arrive(state, events, nowMs);
  return 'moved';
}

/** What happens on entering a cell: shard pickup, the gate, a waiting wisp. */
function arrive(state, events, nowMs) {
  const p = state.player;
  for (const shard of state.shards) {
    if (!shard.taken && shard.x === p.x && shard.y === p.y) {
      shard.taken = true;
      burst(state, p.x + 0.5, p.y + 0.5, '#7fe7ff', 22);
      const held = shardsHeld(state);
      events.push({ type: 'shard', nth: held - 1 });
      if (gateOpen(state)) {
        events.push({ type: 'gateOpen' });
        say(state, 'The gate is open — follow the green light!', nowMs, 3400);
      } else {
        say(state, `Echo shard ${held} of ${state.shards.length}. The gate still listens for ${state.shards.length - held} more.`, nowMs);
      }
    }
  }
  if (p.x === state.gate.x && p.y === state.gate.y) {
    if (gateOpen(state)) {
      state.finished = true;
      burst(state, p.x + 0.5, p.y + 0.5, '#8dffb0', 42);
      events.push({ type: 'win' });
    } else if (!state.gateHinted) {
      state.gateHinted = true;
      say(state, `The gate is sealed. It opens for ${state.shards.length} echo shards — you hold ${shardsHeld(state)}.`, nowMs, 3400);
      events.push({ type: 'bump' });
    }
  }
  checkCatch(state, events, nowMs);
}

/** A wisp sharing your cell snuffs a lantern and sends you back to the door. */
function checkCatch(state, events, nowMs) {
  if (state.finished || nowMs < state.graceUntilMs) return false;
  const p = state.player;
  const caught = state.wisps.some((w) => w.x === p.x && w.y === p.y);
  if (!caught) return false;
  state.catches++;
  state.lanterns--;
  state.timeMs += CATCH_PENALTY_MS;
  burst(state, p.x + 0.5, p.y + 0.5, '#c9a7ff', 30);
  events.push({ type: 'caught' });
  if (state.lanterns <= 0) {
    state.finished = true;
    state.failed = true;
    events.push({ type: 'lose' });
    return true;
  }
  p.x = state.start.x; p.y = state.start.y;
  p.fromX = p.x; p.fromY = p.y; p.px = p.x; p.py = p.y; p.moveT = 1;
  state.walkQueue = [];
  state.graceUntilMs = nowMs + 2500;
  revealAround(state, p.x, p.y);
  say(state, `A hush wisp snuffed your lantern! Back to the door, +10s. ${state.lanterns} lantern${state.lanterns === 1 ? '' : 's'} left.`, nowMs, 3600);
  return true;
}

/** Sonar ping: briefly light the true route to the nearest thing you need. */
export function ping(state, events, nowMs) {
  if (state.pingsLeft <= 0) {
    say(state, 'No pings left this level — trust your chalk and your map.', nowMs);
    events.push({ type: 'bump' });
    return false;
  }
  const targets = gateOpen(state)
    ? [state.gate]
    : state.shards.filter((s) => !s.taken);
  let best = null;
  for (const target of targets) {
    const path = shortestPath(state.maze, state.player, target);
    if (path && (!best || path.length < best.length)) best = path;
  }
  if (!best) return false;
  state.pingsLeft--;
  state.pingsUsed++;
  state.pingPath = best;
  state.pingUntilMs = nowMs + 2800;
  events.push({ type: 'ping' });
  say(state, `Ping! The lit route leads to ${gateOpen(state) ? 'the gate' : 'the nearest shard'} (${best.length} steps).`, nowMs);
  return true;
}

/** Drop or lift a chalk mark on your cell, to sign a corridor as explored. */
export function toggleChalk(state, events, nowMs) {
  const idx = cellIndex(state.maze, state.player.x, state.player.y);
  if (state.chalk.has(idx)) state.chalk.delete(idx);
  else if (state.chalk.size >= 16) { say(state, 'Your chalk is spent (16 marks). Lift one to move it.', nowMs); return false; }
  else state.chalk.add(idx);
  events.push({ type: 'chalk' });
  return true;
}

/** Click-to-walk: queue the shortest route to a clicked cell. */
export function walkTo(state, cell, events, nowMs) {
  const path = shortestPath(state.maze, state.player, cell);
  if (!path || !path.length) return false;
  state.walkQueue = path;
  say(state, `Walking there — ${path.length} steps. Any arrow key takes back control.`, nowMs, 1600);
  return true;
}

/** One wisp step: hunt by shortest path when it can sense you, else drift. */
function stepWisp(state, wisp, rng, events, nowMs) {
  const { dist, prev } = bfsField(state.maze, state.player.x, state.player.y);
  const here = cellIndex(state.maze, wisp.x, wisp.y);
  const sensed = dist[here] >= 0 && dist[here] <= state.cfg.wispSense && nowMs >= state.graceUntilMs;
  wisp.chasing = sensed;
  let next = null;
  if (sensed && prev[here] >= 0) {
    const idx = prev[here];
    next = { x: idx % state.maze.cols, y: Math.floor(idx / state.maze.cols) };
  } else {
    const options = openDirs(state.maze, wisp.x, wisp.y)
      .map((d) => ({ x: wisp.x + d.dx, y: wisp.y + d.dy }))
      .filter((c) => !(c.x === state.gate.x && c.y === state.gate.y));
    if (options.length) next = rng.pick(options);
  }
  if (!next) return;
  wisp.fromX = wisp.x; wisp.fromY = wisp.y;
  wisp.x = next.x; wisp.y = next.y;
  wisp.moveT = 0;
  if (sensed && dist[here] === state.cfg.wispSense) events.push({ type: 'wispNear' });
  checkCatch(state, events, nowMs);
}

const wispRng = makeRandom('wisps-drift');

/** Advance a level by dtMs of real time. Returns the events that happened. */
export function updateLevel(state, dtMs, nowMs) {
  const events = [];
  if (state.finished) { updateParticles(state, dtMs); return events; }
  state.timeMs += dtMs;
  const p = state.player;

  // Smooth movement: glide between cells, then keep going while held/queued.
  if (p.moveT < 1) {
    p.moveT = Math.min(1, p.moveT + dtMs / STEP_MS);
    const e = easeOut(p.moveT);
    p.px = p.fromX + (p.x - p.fromX) * e;
    p.py = p.fromY + (p.y - p.fromY) * e;
  }
  if (p.bumpT > 0) p.bumpT = Math.max(0, p.bumpT - dtMs / 160);
  if (p.moveT >= 1 && !state.finished) {
    if (state.heldDir) tryStep(state, state.heldDir, events, nowMs);
    else if (state.walkQueue.length) {
      const next = state.walkQueue[0];
      const dir = DIRS.find((d) => p.x + d.dx === next.x && p.y + d.dy === next.y);
      state.walkQueue.shift();
      if (dir) tryStep(state, dir.name, events, nowMs);
      else state.walkQueue = [];
    }
  }

  for (const wisp of state.wisps) {
    if (wisp.moveT < 1) {
      wisp.moveT = Math.min(1, wisp.moveT + dtMs / (state.cfg.wispStepMs * 0.8));
      const e = easeOut(wisp.moveT);
      wisp.px = wisp.fromX + (wisp.x - wisp.fromX) * e;
      wisp.py = wisp.fromY + (wisp.y - wisp.fromY) * e;
    }
    wisp.stepTimer -= dtMs;
    if (wisp.stepTimer <= 0) {
      wisp.stepTimer = state.cfg.wispStepMs;
      stepWisp(state, wisp, wispRng, events, nowMs);
      if (state.finished) break;
    }
  }

  updateParticles(state, dtMs);
  return events;
}

function updateParticles(state, dtMs) {
  const dt = dtMs / 1000;
  for (const pt of state.particles) {
    pt.x += pt.vx * dt;
    pt.y += pt.vy * dt;
    pt.vy += 2.2 * dt;
    pt.life -= dt * 1.4;
  }
  state.particles = state.particles.filter((pt) => pt.life > 0);
}

const easeOut = (t) => 1 - Math.pow(1 - t, 2);
