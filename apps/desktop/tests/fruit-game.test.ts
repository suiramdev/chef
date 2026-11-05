/// <reference types="bun-types" />

import { describe, expect, test } from "bun:test";

import {
  createGame,
  launch,
  MAX_OBJECTS,
  MAX_PARTICLES,
  MAX_TRAIL,
  pointerLeave,
  pointerMove,
  segmentHitsCircle,
  step,
  type Game,
} from "../src/renderer/features/fruit-easter-egg/model/game";

function seeded(seed = 1) {
  return () => {
    seed = (seed * 16807) % 2147483647;

    return (seed - 1) / 2147483646;
  };
}

function place(game: Game, x: number, y: number, bomb = false) {
  const item = launch(game, bomb)!;
  Object.assign(item, { x, y, vx: 0, vy: 0 });

  return item;
}

function swipe(game: Game, from: [number, number], to: [number, number]) {
  pointerMove(game, ...from);
  pointerMove(game, ...to);
  pointerLeave(game);
}

const live = (game: Game) => game.objects.filter((item) => item.live).length;

describe("segmentHitsCircle", () => {
  test("hits a circle crossed by the segment", () => {
    expect(segmentHitsCircle(0, 50, 100, 50, 50, 55, 10)).toBe(true);
  });

  test("misses a circle beyond the segment end", () => {
    expect(segmentHitsCircle(0, 0, 10, 0, 40, 0, 10)).toBe(false);
  });

  test("misses a circle beside the segment", () => {
    expect(segmentHitsCircle(0, 0, 100, 0, 50, 20, 10)).toBe(false);
  });

  test("handles a zero-length segment inside the circle", () => {
    expect(segmentHitsCircle(5, 5, 5, 5, 0, 0, 10)).toBe(true);
  });
});

describe("slicing and scoring", () => {
  test("a swipe across a fruit slices it into two halves with juice", () => {
    const game = createGame(800, 600, seeded());
    const fruit = place(game, 400, 300);
    swipe(game, [300, 300], [500, 300]);

    expect(fruit.live).toBe(false);
    expect(game.score).toBe(1);
    expect(game.halves.filter((item) => item.live)).toHaveLength(2);
    expect(game.particles.some((item) => item.life > 0)).toBe(true);
  });

  test("moving the cursor across a fruit slices it without any press", () => {
    const game = createGame(800, 600, seeded());
    const fruit = place(game, 400, 300);
    pointerMove(game, 300, 300);
    pointerMove(game, 500, 300);

    expect(fruit.live).toBe(false);
    expect(game.score).toBe(1);
  });

  test("a cursor that rested or left the window does not cut across the jump", () => {
    const game = createGame(800, 600, seeded());
    game.nextWave = Infinity;
    const fruit = place(game, 400, 300);
    pointerMove(game, 300, 300);
    game.time += 1;
    pointerMove(game, 500, 300);

    expect(fruit.live).toBe(true);

    pointerLeave(game);
    pointerMove(game, 300, 300);

    expect(fruit.live).toBe(true);
  });

  test("three fruits in one swipe earn a combo bonus and a label", () => {
    const game = createGame(800, 600, seeded());

    for (const x of [200, 400, 600]) place(game, x, 300);
    swipe(game, [100, 300], [700, 300]);

    expect(game.score).toBe(6);
    expect(game.labels.some((item) => item.life > 0 && item.text === "+3 combo")).toBe(true);
  });

  test("two fruits in one swipe earn no bonus", () => {
    const game = createGame(800, 600, seeded());

    for (const x of [200, 400]) place(game, x, 300);
    swipe(game, [100, 300], [700, 300]);

    expect(game.score).toBe(2);
    expect(game.labels.every((item) => item.life <= 0)).toBe(true);
  });
});

describe("failing resets the score", () => {
  test("a fruit that falls off-screen resets the score and ends the run", () => {
    const game = createGame(800, 600, seeded());
    game.nextWave = Infinity;
    game.score = 5;
    const fruit = place(game, 400, 650);
    fruit.vy = 10;
    step(game);

    expect(fruit.live).toBe(false);
    expect(game.score).toBe(0);
    expect(game.runs).toBe(1);
    expect(game.lastRunScore).toBe(5);
  });

  test("a bomb that falls off-screen costs nothing", () => {
    const game = createGame(800, 600, seeded());
    game.nextWave = Infinity;
    game.score = 5;
    const bomb = place(game, 400, 650, true);
    bomb.vy = 10;
    step(game);

    expect(bomb.live).toBe(false);
    expect(game.score).toBe(5);
    expect(game.runs).toBe(0);
  });

  test("slicing a bomb resets the score and clears the other objects", () => {
    const game = createGame(800, 600, seeded());
    place(game, 200, 300);
    place(game, 400, 300, true);
    const other = place(game, 700, 100);
    swipe(game, [100, 300], [500, 300]);

    expect(game.score).toBe(0);
    expect(game.runs).toBe(1);
    expect(game.lastRunScore).toBe(1);
    expect(other.live).toBe(false);
  });

  test("play continues after a fail and difficulty restarts", () => {
    const game = createGame(800, 600, seeded());

    for (let index = 0; index < 120 * 60; index++) step(game);

    place(game, 400, 300, true);
    swipe(game, [300, 300], [500, 300]);

    expect(game.runStart).toBe(game.time);

    for (let index = 0; index < 120 * 3; index++) step(game);

    expect(live(game)).toBeGreaterThan(0);

    const fruit = place(game, 400, 300);
    swipe(game, [300, 290], [500, 290]);

    expect(fruit.live).toBe(false);
  });
});

describe("caps", () => {
  test("launching stops at the object cap", () => {
    const game = createGame(800, 600, seeded());

    for (let index = 0; index < MAX_OBJECTS; index++) expect(launch(game, false)).toBeDefined();

    expect(launch(game, false)).toBeUndefined();
    expect(game.objects).toHaveLength(MAX_OBJECTS);
  });

  test("long play keeps objects, particles and trail within their pools", () => {
    const game = createGame(1200, 800, seeded(7));
    let peak = 0;

    for (let frame = 0; frame < 120 * 180; frame++) {
      step(game);
      peak = Math.max(peak, live(game));

      if (frame % 2 === 0) {
        const y = 200 + ((frame / 2) % 400);

        if (frame % 60 === 0) pointerLeave(game);
        pointerMove(game, (frame * 37) % 1200, y);
      }
    }

    expect(peak).toBeLessThanOrEqual(MAX_OBJECTS);
    expect(peak).toBeGreaterThan(1);
    expect(game.particles).toHaveLength(MAX_PARTICLES);
    expect(game.trail).toHaveLength(MAX_TRAIL);
    expect(game.trailCount).toBeLessThanOrEqual(MAX_TRAIL);
    expect(game.score).toBeGreaterThan(0);
  });

  test("a burst of slices never grows the particle pool", () => {
    const game = createGame(800, 600, seeded());

    for (let index = 0; index < MAX_OBJECTS; index++) place(game, 50 + index * 90, 300);
    swipe(game, [0, 300], [800, 300]);

    expect(game.particles).toHaveLength(MAX_PARTICLES);
    expect(game.particles.filter((item) => item.life > 0).length).toBeLessThanOrEqual(
      MAX_PARTICLES,
    );
  });
});
