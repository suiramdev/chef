import type { AgentAvatarId } from "@chef/domain";

import { lookOf } from "./cast";
import { drawFace, drawSign } from "./face";
import { type Felt, openFelt } from "./felt";
import { Figure, type Moment } from "./figure";
import { layoutOf } from "./layout";
import type { AgentMood } from "./moods";

const spread = 1.9;
const finelyDrawnUpTo = 90;
const restingFrame = 1 / 31;

export interface Role {
  readonly avatar: AgentAvatarId;
  readonly mood: AgentMood;
}

export interface Seat {
  play(role: Role): void;
  leave(): void;
}

interface View {
  readonly canvas: HTMLCanvasElement;
  readonly context: CanvasRenderingContext2D;
  figure: Figure;
  moment: Moment | null;
  size: number;
  visible: boolean;
  drawn: boolean;
  left: number;
  top: number;
  span: number;
}

const seconds = () => performance.now() / 1000;

class Stage {
  private readonly views = new Map<Element, View>();
  private readonly calm = matchMedia("(prefers-reduced-motion: reduce)");
  private request: number | undefined;
  private last = 0;

  private readonly resized = new ResizeObserver((entries) => {
    for (const { target, contentRect } of entries) {
      const view = this.views.get(target);

      if (view) this.fit(view, Math.min(contentRect.width, contentRect.height));
    }

    this.wake();
  });

  private readonly seen = new IntersectionObserver((entries) => {
    for (const { target, isIntersecting } of entries) {
      const view = this.views.get(target);

      if (view) view.visible = isIntersecting;
    }

    this.wake();
  });

  constructor(private readonly felt: Felt) {
    this.calm.addEventListener("change", () => this.wake());
    this.felt.canvas.addEventListener("webglcontextlost", (event) => {
      event.preventDefault();
      this.clear();
    });

    this.felt.canvas.addEventListener("webglcontextrestored", () => {
      this.felt.restore();
      this.wake();
    });
  }

  seat(canvas: HTMLCanvasElement, role: Role): Seat | null {
    const context = canvas.getContext("2d");
    const place = canvas.parentElement;

    if (!context || !place) return null;
    context.imageSmoothingQuality = "high";

    const view: View = {
      canvas,
      context,
      figure: new Figure(role.avatar, role.mood, seconds()),
      moment: null,
      size: 0,
      visible: false,
      drawn: false,
      left: 0,
      top: 0,
      span: 0,
    };

    const greet = () => view.figure.greet(seconds());
    const target = canvas.closest("a, button, li") ?? place;

    target.addEventListener("pointerenter", greet);
    this.views.set(place, view);
    this.resized.observe(place);
    this.seen.observe(place);

    return {
      play: ({ avatar, mood }) => {
        const now = seconds();

        if (avatar === view.figure.avatar) view.figure.feel(mood, now);
        else if (lookOf(avatar).shape === lookOf(view.figure.avatar).shape) {
          view.figure.avatar = avatar;
          view.figure.feel(mood, now);
        } else {
          view.figure = new Figure(avatar, mood, now);
          view.figure.arrive(now);
        }

        this.wake();
      },
      leave: () => {
        target.removeEventListener("pointerenter", greet);
        this.resized.unobserve(place);
        this.seen.unobserve(place);
        this.views.delete(place);
      },
    };
  }

  private fit(view: View, size: number) {
    if (size === view.size) return;
    view.size = size;
    const pixels = Math.round(size * spread * devicePixelRatio);

    view.canvas.width = pixels;
    view.canvas.height = pixels;
    view.canvas.style.width = `${size * spread}px`;
    view.canvas.style.height = `${size * spread}px`;
    view.context.imageSmoothingQuality = "high";
  }

  private onStage(): View[] {
    return [...this.views.values()].filter((view) => view.visible && view.size > 0);
  }

  private wake() {
    if (this.calm.matches) this.clear();
    else this.request ??= requestAnimationFrame(this.tick);
  }

  private clear() {
    for (const view of this.views.values()) {
      view.drawn = false;
      delete view.canvas.dataset.live;
    }
  }

  private readonly tick = (time: number) => {
    this.request = undefined;
    const views = this.onStage();

    if (this.calm.matches || views.length === 0 || this.felt.lost) return;

    this.request = requestAnimationFrame(this.tick);
    const now = time / 1000;
    const elapsed = now - this.last;

    if (elapsed < restingFrame && views.every((view) => view.drawn && view.figure.resting)) return;

    this.last = now;
    this.arrange(views);

    for (const view of views) this.render(view, now, Math.min(0.05, elapsed));

    for (const view of views) this.show(view);
  };

  private arrange(views: ReadonlyArray<View>) {
    let left = 0;
    let top = 0;
    let row = 0;

    for (const view of views) {
      view.span = Math.round(view.canvas.width * (view.size <= finelyDrawnUpTo ? 2 : 1.3));

      if (left + view.span > this.felt.width) {
        left = 0;
        top += row;
        row = 0;
      }

      view.left = left;
      view.top = top;
      left += view.span;
      row = Math.max(row, view.span);
    }

    this.felt.clear(top + row);
  }

  private render(view: View, now: number, elapsed: number) {
    const { left, top, span, size } = view;
    const bottom = this.felt.canvas.height - top - span;

    view.moment = view.figure.advance(now, elapsed);
    this.felt.draw(view.moment, layoutOf(view.moment), size, { left, bottom, span, room: spread });
  }

  private show(view: View) {
    const { canvas, context, left, top, span, size, moment } = view;

    if (!moment) return;
    const scale = canvas.width / (100 * spread);
    const margin = (canvas.width - 100 * scale) / 2;

    context.setTransform(1, 0, 0, 1, 0, 0);
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.drawImage(this.felt.canvas, left, top, span, span, 0, 0, canvas.width, canvas.height);

    context.setTransform(scale, 0, 0, scale, margin, margin);
    drawFace(context, moment, layoutOf(moment), size);
    drawSign(context, moment, size);

    if (view.drawn) return;
    view.drawn = true;
    canvas.dataset.live = "";
  }
}

let stage: Stage | null | undefined;

export function openStage(): Stage | null {
  if (stage !== undefined) return stage;
  const felt = openFelt();

  stage = felt && new Stage(felt);

  return stage;
}
