// world.js — what a run is made of: the level ladder (bigger labyrinths,
// more and faster hush wisps, a shorter lantern reach) and the state of
// one level in play. Rules that change this state live in rules.js;
// drawing it lives in render.js.

import { generateMaze, placeLandmarks, bfsField, shortestPath, cellIndex } from './maze.js';
import { makeRandom, deriveSeed } from './random.js';

export const LEVEL_NAMES = [
  'The Doorstep', 'First Listening', 'The Low Halls', 'Candle Weather',
  'The Turning Stair', 'Where Echoes Pool', 'The Long Hush', 'Glass Corridors',
  'The Ninth Turning', 'Deep Listening',
];

/** Difficulty for a level (1-based). Later levels keep growing, gently. */
export function levelConfig(level) {
  const t = level - 1;
  return {
    level,
    name: LEVEL_NAMES[Math.min(t, LEVEL_NAMES.length - 1)] + (t >= LEVEL_NAMES.length ? ` ${level}` : ''),
    cols: Math.min(19 + t * 2, 33),
    rows: Math.min(13 + Math.floor(t * 1.4), 23),
    shards: Math.min(3 + Math.floor(t / 2), 5),
    wisps: Math.min(1 + Math.floor(t * 0.8), 5),
    wispStepMs: Math.max(620 - t * 45, 340), // ms between a wisp's steps
    wispSense: Math.min(5 + Math.floor(t / 2), 8), // chase range, in walking steps
    lantern: Math.max(3.4 - t * 0.12, 2.6), // reveal radius, in cells
    braid: Math.min(0.1 + t * 0.02, 0.26), // loops: more escape routes as chases harden
    pings: 3,
    lanterns: 3, // catches you can survive
  };
}

export function createRun(seed) {
  return {
    seed: String(seed),
    level: 1,
    totalScore: 0,
    totalTimeMs: 0,
    screen: 'title', // title | playing | levelDone | gameOver
    levelState: null,
    lastResult: null,
  };
}

/** Build the full state of one level: maze, landmarks, wisps, counters. */
export function createLevel(runSeed, level) {
  const cfg = levelConfig(level);
  const seed = deriveSeed(runSeed, `level-${level}`);
  const maze = generateMaze(cfg.cols, cfg.rows, seed, cfg.braid);
  const start = { x: 0, y: cfg.rows - 1 };
  const { gate, shards, solutionSteps } = placeLandmarks(maze, start, cfg.shards, seed);

  // Wisps start far from the player, spread out, so the opening is fair.
  const rng = makeRandom(`${seed}:wisps`);
  const { dist } = bfsField(maze, start.x, start.y);
  const farCells = [];
  for (let i = 0; i < dist.length; i++) if (dist[i] >= Math.floor(solutionSteps * 0.45)) farCells.push(i);
  rng.shuffle(farCells);
  const wisps = [];
  for (const idx of farCells) {
    if (wisps.length >= cfg.wisps) break;
    const cell = { x: idx % cfg.cols, y: Math.floor(idx / cfg.cols) };
    if (wisps.some((w) => Math.abs(w.x - cell.x) + Math.abs(w.y - cell.y) < 6)) continue;
    wisps.push({
      x: cell.x, y: cell.y, px: cell.x, py: cell.y, // px/py: smooth-draw position
      fromX: cell.x, fromY: cell.y, moveT: 1, stepTimer: rng.range(0, cfg.wispStepMs),
      chasing: false, wobble: rng.range(0, Math.PI * 2),
    });
  }

  const state = {
    cfg, maze, seed, start, gate, solutionSteps,
    shards: shards.map((s) => ({ ...s, taken: false })),
    wisps,
    player: { x: start.x, y: start.y, px: start.x, py: start.y, fromX: start.x, fromY: start.y, moveT: 1, facing: 'east', bumpT: 0, bumpDir: null },
    explored: new Uint8Array(cfg.cols * cfg.rows),
    chalk: new Set(),
    walkQueue: [], // click-to-walk route
    heldDir: null,
    timeMs: 0,
    moves: 0,
    pingsLeft: cfg.pings,
    pingsUsed: 0,
    pingPath: null,
    pingUntilMs: 0,
    lanterns: cfg.lanterns,
    catches: 0,
    graceUntilMs: 0, // brief safety after a catch
    message: '',
    messageUntilMs: 0,
    particles: [],
    finished: false,
    // Par: a brisk greedy tour — start, each shard nearest-first, then the
    // gate — at a steady walking pace with a little thinking room.
    parMs: Math.round(greedyTourSteps(maze, start, shards, gate) * 165),
  };
  revealAround(state, start.x, start.y);
  return state;
}

/**
 * Light the cells the lantern can reach along corridors (walking distance,
 * not through walls), so the charted map grows along the routes you have
 * actually travelled and the corridors you could see down.
 */
export function revealAround(state, cx, cy) {
  const { maze, cfg, explored } = state;
  const { dist } = bfsField(maze, cx, cy);
  const reach = cfg.lantern + 1.6;
  for (let i = 0; i < dist.length; i++) {
    if (dist[i] < 0 || dist[i] > reach) continue;
    const x = i % maze.cols, y = Math.floor(i / maze.cols);
    if (Math.hypot(x - cx, y - cy) <= reach) explored[i] = 1;
  }
}

export const exploredCount = (state) => state.explored.reduce((a, b) => a + b, 0);
export const shardsHeld = (state) => state.shards.filter((s) => s.taken).length;
export const gateOpen = (state) => shardsHeld(state) === state.shards.length;

/** Steps of a greedy shard tour ending at the gate (the par route). */
export function greedyTourSteps(maze, start, shards, gate) {
  let at = start, total = 0;
  const remaining = [...shards];
  while (remaining.length) {
    let bestI = 0, bestLen = Infinity;
    remaining.forEach((shard, i) => {
      const len = shortestPath(maze, at, shard)?.length ?? Infinity;
      if (len < bestLen) { bestLen = len; bestI = i; }
    });
    total += bestLen;
    at = remaining.splice(bestI, 1)[0];
  }
  return total + (shortestPath(maze, at, gate)?.length ?? 0);
}
