import type { AgentAvatarId } from "@chef/domain";
import { PerspectiveCamera, Scene, WebGLRenderer } from "three";

import { Beast } from "./beast";
import { cast } from "./cast";
import { fieldOfView, frameBeast, weights } from "./framing";
import type { AgentMood } from "./moods";

const spread = 1.9;
const smallUpTo = 40;
const atlasWidth = 2048;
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
  beast: Beast;
  size: number;
  visible: boolean;
  drawn: boolean;
  left: number;
  top: number;
  span: number;
}

const seconds = () => performance.now() / 1000;

class Stage {
  private readonly renderer = new WebGLRenderer({
    alpha: true,
    antialias: true,
    preserveDrawingBuffer: true,
  });
  private readonly scene = new Scene();
  private readonly camera = new PerspectiveCamera(fieldOfView, 1, 0.1, 60);
  private readonly views = new Map<Element, View>();
  private readonly calm = matchMedia("(prefers-reduced-motion: reduce)");
  private request: number | undefined;
  private last = 0;
  private height = 0;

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
    this.renderer.setClearColor(0, 0);
    this.renderer.autoClear = false;
    this.calm.addEventListener("change", () => this.wake());
    this.renderer.domElement.addEventListener("webglcontextlost", () => this.clear());
    this.renderer.domElement.addEventListener("webglcontextrestored", () => this.wake());
  }

  seat(canvas: HTMLCanvasElement, role: Role): Seat | null {
    const context = canvas.getContext("2d");
    const place = canvas.parentElement;

    if (!context || !place) return null;
    context.imageSmoothingQuality = "high";

    const view: View = {
      canvas,
      context,
      beast: new Beast(role.avatar, role.mood, seconds()),
      size: 0,
      visible: false,
      drawn: false,
      left: 0,
      top: 0,
      span: 0,
    };

    const greet = () => view.beast.greet(seconds());
    const target = canvas.closest("a, button, li") ?? place;

    target.addEventListener("pointerenter", greet);
    this.views.set(place, view);
    this.resized.observe(place);
    this.seen.observe(place);

    return {
      play: ({ avatar, mood }) => {
        const now = seconds();

        if (avatar === view.beast.id) view.beast.feel(mood, now);
        else {
          view.beast.dispose();
          view.beast = new Beast(avatar, mood, now);
          view.beast.arrive(now);
        }

        this.wake();
      },
      leave: () => {
        target.removeEventListener("pointerenter", greet);
        this.resized.unobserve(place);
        this.seen.unobserve(place);
        this.views.delete(place);
        view.beast.dispose();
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

    if (this.calm.matches || views.length === 0 || this.renderer.getContext().isContextLost())
      return;

    this.request = requestAnimationFrame(this.tick);
    const now = time / 1000;
    const elapsed = now - this.last;

    if (elapsed < restingFrame && views.every((view) => view.drawn && view.beast.resting)) return;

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
      view.span = view.canvas.width * (view.size <= smallUpTo ? 2 : 1);

      if (left + view.span > atlasWidth) {
        left = 0;
        top += row;
        row = 0;
      }

      view.left = left;
      view.top = top;
      left += view.span;
      row = Math.max(row, view.span);
    }

    if (top + row > this.height) {
      this.height = top + row;
      this.renderer.setSize(atlasWidth, this.height, false);
    }

    this.renderer.setScissorTest(false);
    this.renderer.clear();
    this.renderer.setScissorTest(true);
  }

  private render({ beast, canvas, left, top, span, size }: View, now: number, elapsed: number) {
    const small = size <= smallUpTo;
    const look = cast[beast.id];
    const bottom = this.height - top - span;

    beast.tint(
      canvas.closest(".dark") ? look.dark : look.light,
      small ? weights.small : weights.large,
    );

    beast.advance(now, elapsed, small);
    frameBeast(this.camera, beast, spread);
    this.renderer.setViewport(left, bottom, span, span);
    this.renderer.setScissor(left, bottom, span, span);
    this.scene.add(beast.group);
    this.renderer.render(this.scene, this.camera);
    this.scene.remove(beast.group);
  }

  private show(view: View) {
    const { canvas, context, left, top, span } = view;

    context.clearRect(0, 0, canvas.width, canvas.height);
    context.drawImage(
      this.renderer.domElement,
      left,
      top,
      span,
      span,
      0,
      0,
      canvas.width,
      canvas.height,
    );

    if (view.drawn) return;
    view.drawn = true;
    canvas.dataset.live = "";
  }
}

let stage: Stage | null | undefined;

export function openStage(): Stage | null {
  if (stage !== undefined) return stage;

  try {
    stage = new Stage();
  } catch {
    stage = null;
  }

  return stage;
}
