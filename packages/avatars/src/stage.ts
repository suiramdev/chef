import type { AgentAvatarId } from "@chef/domain";

import { Figure } from "./figure";
import type { AgentMood } from "./moods";
import { drawToque } from "./toque";

const spread = 1.9;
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
  readonly figure: Figure;
  size: number;
  visible: boolean;
  drawn: boolean;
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

  constructor() {
    this.calm.addEventListener("change", () => this.wake());
  }

  seat(canvas: HTMLCanvasElement, role: Role): Seat | null {
    const context = canvas.getContext("2d");
    const place = canvas.parentElement;

    if (!context || !place) return null;

    const view: View = {
      canvas,
      context,
      figure: new Figure(role.avatar, role.mood, seconds()),
      size: 0,
      visible: false,
      drawn: false,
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

        view.figure.wear(avatar, now);
        view.figure.feel(mood, now);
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

    if (this.calm.matches || views.length === 0) return;

    this.request = requestAnimationFrame(this.tick);
    const now = time / 1000;
    const elapsed = now - this.last;

    if (elapsed < restingFrame && views.every((view) => view.drawn && view.figure.resting)) return;

    this.last = now;

    for (const view of views) this.render(view, now, Math.min(0.05, elapsed));
  };

  private render(view: View, now: number, elapsed: number) {
    const { canvas, context, size } = view;
    const scale = canvas.width / (100 * spread);
    const margin = (canvas.width - 100 * scale) / 2;

    context.setTransform(1, 0, 0, 1, 0, 0);
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.setTransform(scale, 0, 0, scale, margin, margin);
    drawToque(context, view.figure.advance(now, elapsed), size);

    if (view.drawn) return;
    view.drawn = true;
    canvas.dataset.live = "";
  }
}

let stage: Stage | undefined;

export const openStage = (): Stage => (stage ??= new Stage());
