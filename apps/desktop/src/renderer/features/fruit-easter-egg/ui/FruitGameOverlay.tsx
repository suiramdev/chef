import { IconCrossMedium } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconCrossMedium";
import { Button } from "@chef/ui/components/button";
import { useEffect, useRef, useState, type PointerEvent } from "react";
import { createPortal } from "react-dom";

import {
  ART_RADIUS,
  ART_UNITS,
  BOMB,
  FRUITS,
  FUSE_TIP,
  INK,
  INK_WIDTH,
  RIM,
  RIM_WIDTH,
  type Art,
} from "../lib/fruit-art";
import {
  createGame,
  pointerLeave,
  pointerMove,
  resize,
  STEP,
  step,
  trailAt,
  TRAIL_LIFE,
  type Game,
} from "../model/game";
import { readBest, recordBest } from "../model/high-score";

function sprite(art: Art, size: number) {
  const canvas = new OffscreenCanvas(size, size);
  const context = canvas.getContext("2d")!;
  const shapes = art.shapes.map((shape) => new Path2D(shape.d));
  const stems = art.stems.map((d) => new Path2D(d));
  context.scale(size / ART_UNITS, size / ART_UNITS);
  context.lineCap = context.lineJoin = "round";

  for (const [color, width] of [
    [RIM, RIM_WIDTH],
    [INK, INK_WIDTH],
  ] as const) {
    context.strokeStyle = color;
    context.lineWidth = width;

    for (const path of shapes) context.stroke(path);

    context.lineWidth = width - 3;

    for (const path of stems) context.stroke(path);
  }

  art.shapes.forEach((shape, index) => {
    context.fillStyle = shape.fill;
    context.fill(shapes[index]!);
  });

  for (const mark of art.marks) {
    context.strokeStyle = mark.color;
    context.lineWidth = mark.width;
    context.stroke(new Path2D(mark.d));
  }

  return canvas;
}

function sprites(radius: number, ratio: number) {
  const size = Math.ceil(((radius * ART_UNITS) / ART_RADIUS) * ratio);

  return {
    fruits: FRUITS.map((fruit) => sprite(fruit, size)),
    bomb: sprite(BOMB, size),
    size: size / ratio,
  };
}

export function FruitGameOverlay({ onClose }: { onClose: () => void }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const gameRef = useRef<Game | null>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const [hud, setHud] = useState(() => ({ score: 0, best: readBest() }));

  useEffect(() => {
    const canvas = canvasRef.current!;
    const context = canvas.getContext("2d")!;
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const styles = getComputedStyle(document.documentElement);
    const ink = styles.getPropertyValue("--foreground").trim() || "#fff";
    const glow = styles.getPropertyValue("--primary").trim() || "#38bdf8";
    const font = getComputedStyle(document.body).fontFamily;
    const game = createGame(innerWidth, innerHeight);
    const previousFocus = document.activeElement;
    let ratio = 1;
    let art = sprites(game.radius, ratio);
    const bodies = FRUITS.map((fruit) => new Path2D(fruit.shapes[0]!.d));
    let frame = 0;
    let last = 0;
    let carry = 0;
    let seen = -1;
    let runs = 0;
    gameRef.current = game;

    function fit() {
      ratio = Math.min(2, devicePixelRatio || 1);
      canvas.width = Math.round(innerWidth * ratio);
      canvas.height = Math.round(innerHeight * ratio);
      resize(game, innerWidth, innerHeight);
      art = sprites(game.radius, ratio);
      wake();
    }

    function sync() {
      seen = game.version;

      if (game.runs !== runs) {
        runs = game.runs;
        recordBest(game.lastRunScore);
      }

      setHud((current) => ({
        score: game.score,
        best: Math.max(current.best, game.score, game.lastRunScore),
      }));
    }

    function draw() {
      const { radius } = game;
      const size = art.size;
      const shake = reduced ? 0 : game.shake * game.shake * 14;
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      context.clearRect(0, 0, game.width, game.height);
      context.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);

      for (const item of game.halves) {
        if (!item.live) continue;
        context.save();
        context.translate(item.x, item.y);
        context.rotate(item.angle + item.cut);
        context.beginPath();
        context.rect(-size, item.side > 0 ? 0 : -size, size * 2, size);
        context.clip();
        context.rotate(-item.cut);
        context.drawImage(art.fruits[item.fruit]!, -size / 2, -size / 2, size, size);
        context.rotate(item.cut);
        const unit = radius / ART_RADIUS;
        const body = bodies[item.fruit]!;

        for (const [color, depth, outline] of [
          [FRUITS[item.fruit]!.flesh, 16, 0],
          [INK, RIM_WIDTH / 2, INK_WIDTH],
          [RIM, (RIM_WIDTH - INK_WIDTH) / 2, RIM_WIDTH],
        ] as const) {
          context.save();
          context.beginPath();
          context.rect(-size, item.side > 0 ? 0 : -depth * unit, size * 2, depth * unit);
          context.clip();
          context.rotate(-item.cut);
          context.scale(unit, unit);
          context.translate(-ART_UNITS / 2, -ART_UNITS / 2);
          context.fillStyle = context.strokeStyle = color;
          context.fill(body);

          if (outline > 0) {
            context.lineWidth = outline;
            context.lineJoin = "round";
            context.stroke(body);
          }

          context.restore();
        }

        context.restore();
      }

      for (const item of game.objects) {
        if (!item.live) continue;
        context.save();
        context.translate(item.x, item.y);
        context.rotate(item.angle);
        context.drawImage(
          item.bomb ? art.bomb : art.fruits[item.fruit]!,
          -size / 2,
          -size / 2,
          size,
          size,
        );

        if (item.bomb) {
          const flicker = 0.5 + Math.random() * 0.5;
          const x = ((FUSE_TIP.x - ART_UNITS / 2) / ART_RADIUS) * radius;
          const y = ((FUSE_TIP.y - ART_UNITS / 2) / ART_RADIUS) * radius;
          context.fillStyle = `rgba(251,146,60,${0.45 * flicker})`;
          context.beginPath();
          context.arc(x, y, radius * 0.26 * flicker, 0, Math.PI * 2);
          context.fill();
          context.fillStyle = "#fef9c3";
          context.beginPath();
          context.arc(x, y, radius * 0.09 * flicker, 0, Math.PI * 2);
          context.fill();
        }

        context.restore();
      }

      for (const item of game.particles) {
        if (item.life <= 0) continue;
        context.globalAlpha = item.life / item.max;
        context.fillStyle = item.color;
        context.beginPath();
        context.arc(item.x, item.y, 2.5 + 4 * (item.life / item.max), 0, Math.PI * 2);
        context.fill();
      }

      context.lineCap = "round";

      for (const [color, width, alpha] of [
        [glow, 3, 0.35],
        [ink, 1, 1],
      ] as const) {
        context.strokeStyle = color;

        for (let index = 1; index < game.trailCount; index++) {
          const from = trailAt(game, index - 1);
          const to = trailAt(game, index);
          const fade = 1 - (game.time - to.t) / TRAIL_LIFE;

          if (fade <= 0) continue;
          const taper = index / game.trailCount;
          context.globalAlpha = alpha * fade * taper;
          context.lineWidth = radius * 0.24 * width * taper * fade + 1;
          context.beginPath();
          context.moveTo(from.x, from.y);
          context.lineTo(to.x, to.y);
          context.stroke();
        }
      }

      context.font = `600 22px ${font}`;
      context.textAlign = "center";
      context.fillStyle = ink;

      for (const item of game.labels) {
        if (item.life <= 0) continue;
        context.globalAlpha = Math.min(1, item.life * 2);
        context.fillText(item.text, item.x, item.y - radius);
      }

      context.globalAlpha = 1;
    }

    function tick(now: number) {
      carry += Math.min(0.1, (now - last) / 1000);
      last = now;

      while (carry >= STEP) {
        step(game);
        carry -= STEP;
      }

      draw();

      if (game.version !== seen) sync();
      frame = requestAnimationFrame(tick);
    }

    function wake() {
      if (frame || document.hidden) return;
      last = performance.now();
      frame = requestAnimationFrame(tick);
    }

    function visibility() {
      if (!document.hidden) return wake();
      cancelAnimationFrame(frame);
      frame = 0;
    }

    function keydown(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      closeRef.current();
    }

    fit();
    canvas.parentElement?.focus();
    addEventListener("resize", fit);
    addEventListener("keydown", keydown, true);
    document.addEventListener("visibilitychange", visibility);

    return () => {
      cancelAnimationFrame(frame);
      removeEventListener("resize", fit);
      removeEventListener("keydown", keydown, true);
      document.removeEventListener("visibilitychange", visibility);
      recordBest(game.score);
      gameRef.current = null;
      canvas.width = canvas.height = 0;

      if (previousFocus instanceof HTMLElement && previousFocus.isConnected) previousFocus.focus();
    };
  }, []);

  function handle(action: (game: Game, x: number, y: number) => void) {
    return (event: PointerEvent<HTMLCanvasElement>) => {
      const game = gameRef.current;

      if (game) action(game, event.clientX, event.clientY);
    };
  }

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Fruit slicing minigame"
      tabIndex={-1}
      className="fixed inset-0 z-9999 bg-background/60 outline-none backdrop-blur-md transition-opacity duration-300 select-none starting:opacity-0"
    >
      <canvas
        ref={canvasRef}
        className="absolute inset-0 size-full cursor-crosshair touch-none"
        onPointerMove={handle(pointerMove)}
        onPointerLeave={handle(pointerLeave)}
        onPointerCancel={handle(pointerLeave)}
      />
      <Button
        type="button"
        variant="ghost"
        size="icon"
        aria-label="Close game"
        className="absolute top-6 right-6"
        onClick={onClose}
      >
        <IconCrossMedium />
      </Button>
      <div className="pointer-events-none absolute inset-x-0 bottom-10 flex flex-col items-center gap-1 text-center">
        <p className="text-6xl font-semibold text-foreground tabular-nums">{hud.score}</p>
        <p className="text-xs text-muted-foreground tabular-nums">Best {hud.best}</p>
      </div>
    </div>,
    document.body,
  );
}
