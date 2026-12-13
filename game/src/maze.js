// maze.js — labyrinth generation and pathfinding. A maze is a grid of cells;
// each cell records which of its four walls stand. Generation carves a
// perfect maze (exactly one route between any two cells) with an iterative
// recursive backtracker, then braids in a few loops so a chase can be
// escaped and a wrong turn is a detour, not always a dead end.

import { makeRandom } from './random.js';

export const DIRS = [
  { name: 'north', dx: 0, dy: -1, wall: 'n', opposite: 's' },
  { name: 'east', dx: 1, dy: 0, wall: 'e', opposite: 'w' },
  { name: 'south', dx: 0, dy: 1, wall: 's', opposite: 'n' },
  { name: 'west', dx: -1, dy: 0, wall: 'w', opposite: 'e' },
];

export const cellIndex = (maze, x, y) => y * maze.cols + x;
export const inBounds = (maze, x, y) => x >= 0 && y >= 0 && x < maze.cols && y < maze.rows;

/** Carve a maze of cols × rows from a seed. braid = fraction of dead ends opened into loops. */
export function generateMaze(cols, rows, seed, braid = 0.12) {
  const rng = makeRandom(seed);
  const cells = [];
  for (let i = 0; i < cols * rows; i++) cells.push({ n: true, e: true, s: true, w: true, visited: false });
  const maze = { cols, rows, cells, seed: String(seed) };

  // Iterative recursive backtracker from a random cell.
  const stack = [{ x: rng.int(cols), y: rng.int(rows) }];
  cells[cellIndex(maze, stack[0].x, stack[0].y)].visited = true;
  while (stack.length) {
    const cur = stack[stack.length - 1];
    const options = DIRS.filter((d) => {
      const nx = cur.x + d.dx, ny = cur.y + d.dy;
      return inBounds(maze, nx, ny) && !cells[cellIndex(maze, nx, ny)].visited;
    });
    if (!options.length) { stack.pop(); continue; }
    const dir = rng.pick(options);
    const nx = cur.x + dir.dx, ny = cur.y + dir.dy;
    cells[cellIndex(maze, cur.x, cur.y)][dir.wall] = false;
    cells[cellIndex(maze, nx, ny)][dir.opposite] = false;
    cells[cellIndex(maze, nx, ny)].visited = true;
    stack.push({ x: nx, y: ny });
  }

  braidDeadEnds(maze, rng, braid);
  for (const cell of cells) delete cell.visited;
  return maze;
}

/** Open one extra wall at a fraction of the dead ends, making escape loops. */
export function braidDeadEnds(maze, rng, fraction) {
  const deadEnds = [];
  for (let y = 0; y < maze.rows; y++)
    for (let x = 0; x < maze.cols; x++)
      if (openDirs(maze, x, y).length === 1) deadEnds.push({ x, y });
  rng.shuffle(deadEnds);
  const toOpen = Math.floor(deadEnds.length * fraction);
  for (let i = 0; i < toOpen; i++) {
    const { x, y } = deadEnds[i];
    const closed = DIRS.filter((d) => {
      const nx = x + d.dx, ny = y + d.dy;
      return inBounds(maze, nx, ny) && maze.cells[cellIndex(maze, x, y)][d.wall];
    });
    if (!closed.length) continue;
    const dir = rng.pick(closed);
    maze.cells[cellIndex(maze, x, y)][dir.wall] = false;
    maze.cells[cellIndex(maze, x + dir.dx, y + dir.dy)][dir.opposite] = false;
  }
  return maze;
}

/** The directions you can actually walk from a cell (no wall in the way). */
export function openDirs(maze, x, y) {
  const cell = maze.cells[cellIndex(maze, x, y)];
  return DIRS.filter((d) => !cell[d.wall] && inBounds(maze, x + d.dx, y + d.dy));
}

export const canWalk = (maze, x, y, dir) => openDirs(maze, x, y).includes(dir);

/**
 * Breadth-first distances from a cell to everywhere reachable.
 * Returns { dist, prev } as flat arrays indexed by cellIndex; dist is -1
 * for unreachable (which a carved maze never produces, but callers check).
 */
export function bfsField(maze, startX, startY) {
  const dist = new Int32Array(maze.cols * maze.rows).fill(-1);
  const prev = new Int32Array(maze.cols * maze.rows).fill(-1);
  const queue = [cellIndex(maze, startX, startY)];
  dist[queue[0]] = 0;
  for (let head = 0; head < queue.length; head++) {
    const idx = queue[head];
    const x = idx % maze.cols, y = Math.floor(idx / maze.cols);
    for (const dir of openDirs(maze, x, y)) {
      const nIdx = cellIndex(maze, x + dir.dx, y + dir.dy);
      if (dist[nIdx] !== -1) continue;
      dist[nIdx] = dist[idx] + 1;
      prev[nIdx] = idx;
      queue.push(nIdx);
    }
  }
  return { dist, prev };
}

/** Shortest walking route between two cells, as a list of {x, y} steps (start excluded). */
export function shortestPath(maze, from, to) {
  const { dist, prev } = bfsField(maze, from.x, from.y);
  let idx = cellIndex(maze, to.x, to.y);
  if (dist[idx] < 0) return null;
  const path = [];
  while (idx !== cellIndex(maze, from.x, from.y)) {
    path.push({ x: idx % maze.cols, y: Math.floor(idx / maze.cols) });
    idx = prev[idx];
  }
  return path.reverse();
}

/** The reachable cell farthest (by walking distance) from a start cell. */
export function farthestCell(maze, from, taken = new Set()) {
  const { dist } = bfsField(maze, from.x, from.y);
  let best = null, bestDist = -1;
  for (let i = 0; i < dist.length; i++) {
    if (dist[i] > bestDist && !taken.has(i)) {
      bestDist = dist[i];
      best = { x: i % maze.cols, y: Math.floor(i / maze.cols), dist: dist[i] };
    }
  }
  return best;
}

/**
 * Place the level's landmarks so the route tells a story: the gate at the
 * far end of the labyrinth from the start, and the echo shards spread into
 * distant corners, each far from the start and from each other — collecting
 * them is the tour of the maze, and the gate only opens once you hold them all.
 */
export function placeLandmarks(maze, start, shardCount, seed) {
  const rng = makeRandom(`${seed}:landmarks`);
  const taken = new Set([cellIndex(maze, start.x, start.y)]);
  const gate = farthestCell(maze, start, taken);
  taken.add(cellIndex(maze, gate.x, gate.y));

  const { dist: fromStart } = bfsField(maze, start.x, start.y);
  const shards = [];
  for (let s = 0; s < shardCount; s++) {
    // Score every free cell by its distance from the start, the gate and the
    // shards already placed; take one of the best few at random for variety.
    const anchors = [start, gate, ...shards];
    const fields = anchors.map((a) => bfsField(maze, a.x, a.y).dist);
    const scored = [];
    for (let i = 0; i < maze.cells.length; i++) {
      if (taken.has(i) || fromStart[i] < 6) continue;
      const nearest = Math.min(...fields.map((f) => f[i]));
      scored.push({ i, score: nearest + fromStart[i] * 0.35 });
    }
    scored.sort((a, b) => b.score - a.score);
    const choice = scored[rng.int(Math.min(6, scored.length))];
    const cell = { x: choice.i % maze.cols, y: Math.floor(choice.i / maze.cols) };
    shards.push(cell);
    taken.add(choice.i);
  }
  return { gate: { x: gate.x, y: gate.y }, shards, solutionSteps: gate.dist };
}
