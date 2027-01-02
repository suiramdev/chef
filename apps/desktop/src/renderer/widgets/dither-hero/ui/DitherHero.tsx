import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import type { Wallpaper } from "../../../shared/model";
import { DitherRenderer } from "../lib/dither";

const dotPitchInCssPixels = 4;

type Stop = () => void;

async function showPhoto(file: Blob, renderer: DitherRenderer, draw: () => void) {
  const bitmap = await createImageBitmap(file);
  renderer.setSource(bitmap, bitmap.width, bitmap.height);
  bitmap.close();
  draw();
}

function playGifPausedWhenHiddenOrReducedMotion(
  canvas: HTMLCanvasElement,
  file: Blob,
  renderer: DitherRenderer,
  draw: () => void,
  fail: (cause: unknown) => void,
): Stop {
  let stopped = false;
  let timer: number | undefined;
  let decoder: ImageDecoder | undefined;
  let frameIndex = 0;
  let frameCount = 1;
  let delay = 0;
  let onScreen = true;
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");

  const playing = () => !reducedMotion.matches && !document.hidden && onScreen && frameCount > 1;

  async function show() {
    if (!decoder || stopped) return;
    const { image } = await decoder.decode({ frameIndex });

    if (stopped) return image.close();
    frameCount = decoder.tracks.selectedTrack?.frameCount ?? 1;
    renderer.setSource(image, image.displayWidth, image.displayHeight);
    delay = Math.max((image.duration ?? 100_000) / 1000, 20);
    image.close();
    draw();
    schedule();
  }

  function schedule() {
    window.clearTimeout(timer);
    timer = undefined;

    if (stopped || !playing()) return;
    timer = window.setTimeout(() => {
      frameIndex = (frameIndex + 1) % frameCount;
      show().catch(fail);
    }, delay);
  }

  function resume() {
    if (reducedMotion.matches && frameIndex !== 0) {
      frameIndex = 0;
      show().catch(fail);
    } else if (timer === undefined) schedule();
  }

  const visibility = new IntersectionObserver(([entry]) => {
    onScreen = entry?.isIntersecting ?? true;
    resume();
  });

  visibility.observe(canvas);
  document.addEventListener("visibilitychange", resume);
  reducedMotion.addEventListener("change", resume);

  void (async () => {
    decoder = new ImageDecoder({ data: await file.arrayBuffer(), type: file.type });
    await decoder.completed;
    await show();
  })().catch(fail);

  return () => {
    stopped = true;
    window.clearTimeout(timer);
    visibility.disconnect();
    document.removeEventListener("visibilitychange", resume);
    reducedMotion.removeEventListener("change", resume);
    decoder?.close();
  };
}

export function DitherHero({
  wallpaper,
  cover = false,
}: {
  wallpaper: Wallpaper | undefined;
  cover?: boolean;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const element = canvas.current;

    if (!element || wallpaper === undefined) return;
    let renderer: DitherRenderer | null;

    try {
      renderer = DitherRenderer.create(element);
    } catch {
      renderer = null;
    }

    if (!renderer) return;
    const active = renderer;

    function draw() {
      active.draw(Math.max(2, Math.round(dotPitchInCssPixels * devicePixelRatio)));
      setReady(true);
    }

    const resize = new ResizeObserver(() => {
      element.width = Math.round(element.clientWidth * devicePixelRatio);
      element.height = Math.round(element.clientHeight * devicePixelRatio);
      draw();
    });

    let stopped = false;

    function fail() {
      if (stopped) return;
      active.setSource(null);
      draw();
      toast.error("Couldn’t show your wallpaper. Showing the default instead.");
    }

    let stop: Stop = () => {};

    if (wallpaper === null) active.setSource(null);
    else if (wallpaper.kind === "gif")
      stop = playGifPausedWhenHiddenOrReducedMotion(element, wallpaper.file, active, draw, fail);
    else showPhoto(wallpaper.file, active, draw).catch(fail);

    resize.observe(element);

    return () => {
      stopped = true;
      stop();
      resize.disconnect();
      active.dispose();
    };
  }, [wallpaper]);

  return (
    <div
      aria-hidden="true"
      className={`pointer-events-none absolute inset-x-0 top-0 ${cover ? "h-full" : "h-104 mask-b-from-25% mask-b-to-90%"}`}
    >
      <canvas
        ref={canvas}
        data-ready={ready || undefined}
        className="size-full opacity-0 transition-opacity duration-500 ease-out data-ready:opacity-100"
      />
    </div>
  );
}
