import { FRUITS } from "../lib/fruit-art";

export const MAX_OBJECTS = 8;
export const MAX_HALVES = 16;
export const MAX_PARTICLES = 60;
export const MAX_TRAIL = 20;
export const MAX_LABELS = 4;
export const STEP = 1 / 120;
export const TRAIL_LIFE = 0.2;
export const COMBO_MIN = 3;
const COMBO_GAP = 0.25;

export type Body = {
  live: boolean;
  bomb: boolean;
  fruit: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
  spin: number;
};

export type Half = Body & { cut: number; side: 1 | -1 };

export type Particle = {
  life: number;
  max: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  color: string;
};

export type Label = { life: number; x: number; y: number; text: string };

export type Game = {
  width: number;
  height: number;
  radius: number;
  gravity: number;
  rand: () => number;
  time: number;
  nextWave: number;
  runStart: number;
  score: number;
  runs: number;
  lastRunScore: number;
  version: number;
  shake: number;
  objects: Body[];
  halves: Half[];
  particles: Particle[];
  labels: Label[];
  trail: { x: number; y: number; t: number }[];
  trailHead: number;
  trailCount: number;
  swipeHits: number;
  lastHit: number;
};

const body = (): Body => ({
  live: false,
  bomb: false,
  fruit: 0,
  x: 0,
  y: 0,
  vx: 0,
  vy: 0,
  angle: 0,
  spin: 0,
});

export function createGame(width: number, height: number, rand: () => number = Math.random) {
  const game: Game = {
    width: 0,
    height: 0,
    radius: 0,
    gravity: 0,
    rand,
    time: 0,
    nextWave: 0,
    runStart: 0,
    score: 0,
    runs: 0,
    lastRunScore: 0,
    version: 0,
    shake: 0,
    objects: Array.from({ length: MAX_OBJECTS }, body),
    halves: Array.from({ length: MAX_HALVES }, () => ({ ...body(), cut: 0, side: 1 as const })),
    particles: Array.from({ length: MAX_PARTICLES }, () => ({
      life: 0,
      max: 1,
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      color: "",
    })),
    labels: Array.from({ length: MAX_LABELS }, () => ({ life: 0, x: 0, y: 0, text: "" })),
    trail: Array.from({ length: MAX_TRAIL }, () => ({ x: 0, y: 0, t: 0 })),
    trailHead: 0,
    trailCount: 0,
    swipeHits: 0,
    lastHit: 0,
  };

  resize(game, width, height);
  game.nextWave = 0.6;

  return game;
}

export function resize(game: Game, width: number, height: number) {
  game.width = width;
  game.height = height;
  game.radius = Math.min(48, Math.max(28, Math.min(width, height) * 0.055));
  game.gravity = height * 1.4;
}

export function launch(game: Game, bomb: boolean) {
  const slot = game.objects.find((item) => !item.live);

  if (!slot) return undefined;
  const { width, height, radius, gravity, rand } = game;
  const x = width * (0.15 + rand() * 0.7);
  const apex = height * (0.45 + rand() * 0.35);
  const flight = Math.sqrt((2 * apex) / gravity) * 2;
  const target = width * (0.25 + rand() * 0.5);
  Object.assign(slot, {
    live: true,
    bomb,
    fruit: Math.floor(rand() * FRUITS.length),
    x,
    y: height + radius,
    vx: (target - x) / flight,
    vy: -Math.sqrt(2 * gravity * apex),
    angle: rand() * Math.PI * 2,
    spin: (rand() - 0.5) * 6,
  });

  return slot;
}

function wave(game: Game) {
  const { rand } = game;
  const time = game.time - game.runStart;
  const free = game.objects.filter((item) => !item.live).length;
  const size = Math.min(free, 1 + Math.floor(time / 18 + rand() * 2));
  const bombChance = time < 6 ? 0 : Math.min(0.28, 0.1 + time / 400);

  for (let index = 0; index < size; index++) launch(game, rand() < bombChance);
  game.nextWave = game.time + Math.max(0.75, 2.2 - time * 0.02) + rand() * 0.5;
}

function emit(game: Game, x: number, y: number, color: string, count: number, speed: number) {
  for (const item of game.particles) {
    if (count === 0) return;
    if (item.life > 0) continue;
    const angle = game.rand() * Math.PI * 2;
    const velocity = speed * (0.3 + game.rand() * 0.7);
    item.max = item.life = 0.4 + game.rand() * 0.4;
    item.x = x;
    item.y = y;
    item.vx = Math.cos(angle) * velocity;
    item.vy = Math.sin(angle) * velocity - speed * 0.3;
    item.color = color;
    count--;
  }
}

function label(game: Game, x: number, y: number, text: string) {
  const slot = game.labels.reduce((oldest, item) => (item.life < oldest.life ? item : oldest));
  Object.assign(slot, { life: 1, x, y, text });
}

function settleCombo(game: Game) {
  const hits = game.swipeHits;
  game.swipeHits = 0;

  if (hits < COMBO_MIN) return;
  game.score += hits;
  game.version++;
  game.shake = Math.max(game.shake, 0.35);
  const last = trailAt(game, game.trailCount - 1);
  label(game, last.x, last.y, `+${hits} combo`);
}

function fail(game: Game, x: number, text: string) {
  settleCombo(game);
  game.lastRunScore = game.score;
  game.runs++;
  game.score = 0;
  game.runStart = game.time;
  game.nextWave = game.time + 1.2;
  game.shake = Math.max(game.shake, 0.6);
  game.version++;
  label(game, x, game.height * 0.75, text);

  for (const item of game.objects) {
    if (!item.live) continue;
    item.live = false;
    emit(
      game,
      item.x,
      item.y,
      item.bomb ? "#64748b" : FRUITS[item.fruit]!.juice,
      3,
      game.radius * 4,
    );
  }
}

export function segmentHitsCircle(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
  radius: number,
) {
  const dx = bx - ax;
  const dy = by - ay;
  const length = dx * dx + dy * dy;
  const t = length === 0 ? 0 : Math.max(0, Math.min(1, ((cx - ax) * dx + (cy - ay) * dy) / length));
  const px = ax + dx * t - cx;
  const py = ay + dy * t - cy;

  return px * px + py * py <= radius * radius;
}

function slice(game: Game, item: Body, cut: number) {
  item.live = false;
  const { radius } = game;

  if (item.bomb) {
    game.shake = 1;
    emit(game, item.x, item.y, "#fbbf24", 18, radius * 9);
    emit(game, item.x, item.y, "#1f2937", 10, radius * 6);
    fail(game, item.x, "Boom");

    return;
  }

  const nx = -Math.sin(cut);
  const ny = Math.cos(cut);

  for (const side of [1, -1] as const) {
    const half = game.halves.find((entry) => !entry.live);

    if (!half) break;
    Object.assign(half, {
      ...item,
      live: true,
      cut: cut - item.angle,
      side,
      vx: item.vx * 0.5 + nx * side * radius * 2.5,
      vy: Math.min(item.vy, 0) * 0.3 + ny * side * radius * 2.5,
      spin: side * (2 + game.rand() * 2),
    });
  }

  emit(game, item.x, item.y, FRUITS[item.fruit]!.juice, 10, radius * 7);
  game.score++;
  game.swipeHits++;
  game.lastHit = game.time;
  game.version++;
}

function pushTrail(game: Game, x: number, y: number) {
  const point = game.trail[game.trailHead]!;
  point.x = x;
  point.y = y;
  point.t = game.time;
  game.trailHead = (game.trailHead + 1) % MAX_TRAIL;
  game.trailCount = Math.min(MAX_TRAIL, game.trailCount + 1);
}

export function pointerMove(game: Game, x: number, y: number) {
  const last = game.trailCount > 0 ? trailAt(game, game.trailCount - 1) : undefined;

  if (!last || game.time - last.t > TRAIL_LIFE) {
    game.trailCount = 0;

    return pushTrail(game, x, y);
  }

  const { x: ax, y: ay } = last;

  if ((ax - x) ** 2 + (ay - y) ** 2 < 4) return;
  pushTrail(game, x, y);
  const cut = Math.atan2(y - ay, x - ax);

  for (const item of game.objects)
    if (item.live && segmentHitsCircle(ax, ay, x, y, item.x, item.y, game.radius))
      slice(game, item, cut);
}

export function pointerLeave(game: Game) {
  settleCombo(game);
  game.trailCount = 0;
}

export function trailAt(game: Game, index: number) {
  return game.trail[(game.trailHead + MAX_TRAIL - game.trailCount + index) % MAX_TRAIL]!;
}

function move(item: Body, gravity: number, dt: number) {
  item.vy += gravity * dt;
  item.x += item.vx * dt;
  item.y += item.vy * dt;
  item.angle += item.spin * dt;
}

export function step(game: Game, dt = STEP) {
  game.time += dt;
  game.shake = Math.max(0, game.shake - dt * 2.5);
  const { gravity, height, radius } = game;

  if (game.time >= game.nextWave) wave(game);
  if (game.swipeHits > 0 && game.time - game.lastHit > COMBO_GAP) settleCombo(game);

  for (const item of game.objects) {
    if (!item.live) continue;
    move(item, gravity, dt);

    if (item.vy > 0 && item.y - radius > height) {
      item.live = false;

      if (!item.bomb) fail(game, item.x, "Missed");
    }
  }

  for (const item of game.halves) {
    if (!item.live) continue;
    move(item, gravity, dt);

    if (item.y - radius > height) item.live = false;
  }

  for (const item of game.particles) {
    if (item.life <= 0) continue;
    item.life -= dt;
    item.vy += gravity * 0.6 * dt;
    item.x += item.vx * dt;
    item.y += item.vy * dt;
  }

  for (const item of game.labels) {
    if (item.life <= 0) continue;
    item.life -= dt * 1.2;
    item.y -= 40 * dt;
  }
}
