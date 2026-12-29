import { Button } from "@chef/ui/components/button";
import { IconClose } from "@pixilui/icons/react/close";
import type { PointerEvent, Ref } from "react";
import { createPortal } from "react-dom";

export function FruitGameOverlayView({
  canvasRef,
  score,
  best,
  onPointerMove,
  onPointerLeave,
  onClose,
}: {
  canvasRef?: Ref<HTMLCanvasElement>;
  score: number;
  best: number;
  onPointerMove(event: PointerEvent<HTMLCanvasElement>): void;
  onPointerLeave(event: PointerEvent<HTMLCanvasElement>): void;
  onClose(): void;
}) {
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
        onPointerMove={onPointerMove}
        onPointerLeave={onPointerLeave}
        onPointerCancel={onPointerLeave}
      />
      <Button
        type="button"
        variant="ghost"
        size="icon"
        aria-label="Close game"
        className="absolute top-6 right-6"
        onClick={onClose}
      >
        <IconClose />
      </Button>
      <div className="pointer-events-none absolute inset-x-0 bottom-10 flex flex-col items-center gap-1 text-center">
        <p className="text-6xl font-semibold text-foreground tabular-nums">{score}</p>
        <p className="text-xs text-muted-foreground tabular-nums">Best {best}</p>
      </div>
    </div>,
    document.body,
  );
}
