// shots.js — screenshot staging: ?shot=title|play|deep|win&seed=N puts the
// real game into a representative moment (by actually walking the lantern
// through the maze with the game's own rules) so the entry's screenshots
// are honest renders of play, taken the same way every time.

import { createLevel } from './world.js';
import { updateLevel, ping, toggleChalk, levelScore, levelStars } from './rules.js';
import { shortestPath } from './maze.js';
import { exploredCount } from './world.js';

/** Walk the lantern to a cell using the real movement rules, tick by tick. */
function walkSim(state, target, clock) {
  state.graceUntilMs = Number.POSITIVE_INFINITY; // staging: no catch mid-walk
  state.walkQueue = shortestPath(state.maze, state.player, target) || [];
  let guard = 0;
  while ((state.walkQueue.length || state.player.moveT < 1) && guard++ < 4000) {
    clock.now += 50;
    updateLevel(state, 50, clock.now);
  }
  state.graceUntilMs = 0;
  return clock;
}

function nearestShard(state) {
  let best = null, bestLen = Infinity;
  for (const shard of state.shards) {
    if (shard.taken) continue;
    const path = shortestPath(state.maze, state.player, shard);
    if (path && path.length < bestLen) { best = shard; bestLen = path.length; }
  }
  return best;
}

/**
 * Stage a run for a screenshot. Returns true when a shot was staged
 * (the caller then freezes the clock so the frame is stable).
 */
export function stageShot(run, shot) {
  const clock = { now: 100000 };
  if (shot === 'title') {
    run.level = 1;
    run.levelState = createLevel(run.seed, 1);
    run.screen = 'title';
    return true;
  }
  if (shot === 'play') {
    // Mid-tour on level 1: one shard held, chalk down, ping lit to the next.
    run.level = 1;
    const state = createLevel(run.seed, 1);
    run.levelState = state;
    run.screen = 'playing';
    walkSim(state, nearestShard(state), clock);
    toggleChalk(state, [], clock.now);
    const next = nearestShard(state);
    const path = shortestPath(state.maze, state.player, next);
    walkSim(state, path[Math.floor(path.length * 0.45)], clock);
    toggleChalk(state, [], clock.now);
    ping(state, [], clock.now);
    state.message = 'Echo shard 1 of 3 — ping lit to the next. Dodge the violet wisp!';
    state.messageUntilMs = clock.now + 60000;
    run.stagedNow = clock.now;
    return true;
  }
  if (shot === 'deep') {
    // A later, larger hall: two shards held, a wisp hunting close behind.
    run.level = 4;
    run.totalScore = 4120;
    const state = createLevel(run.seed, 4);
    run.levelState = state;
    run.screen = 'playing';
    walkSim(state, nearestShard(state), clock);
    walkSim(state, nearestShard(state), clock);
    const next = nearestShard(state);
    const path = shortestPath(state.maze, state.player, next);
    walkSim(state, path[Math.floor(path.length * 0.35)], clock);
    toggleChalk(state, [], clock.now);
    ping(state, [], clock.now);
    // Bring a wisp onto the corridor behind the player, mid-hunt.
    const behind = shortestPath(state.maze, state.player, state.start);
    const spot = behind[Math.min(4, behind.length - 1)];
    if (state.wisps[0] && spot) {
      Object.assign(state.wisps[0], { x: spot.x, y: spot.y, px: spot.x, py: spot.y, fromX: spot.x, fromY: spot.y, moveT: 1, chasing: true });
    }
    state.message = 'A hush wisp has your scent — keep moving!';
    state.messageUntilMs = clock.now + 60000;
    run.stagedNow = clock.now;
    return true;
  }
  if (shot === 'win') {
    // The full tour, finished: every shard, then through the gate.
    run.level = 1;
    const state = createLevel(run.seed, 1);
    run.levelState = state;
    let shard;
    while ((shard = nearestShard(state))) walkSim(state, shard, clock);
    walkSim(state, state.gate, clock);
    run.totalScore = levelScore(state);
    run.lastResult = {
      level: 1, name: state.cfg.name, timeMs: state.timeMs, parMs: state.parMs,
      moves: state.moves, shards: state.shards.length, pingsUsed: state.pingsUsed,
      catches: state.catches, score: run.totalScore, stars: levelStars(state),
      chartedPct: Math.round((exploredCount(state) / (state.maze.cols * state.maze.rows)) * 100),
    };
    run.screen = 'levelDone';
    run.stagedNow = clock.now;
    return true;
  }
  return false;
}
