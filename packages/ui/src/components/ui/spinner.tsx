import type { ComponentProps } from "react";
import { IconPan } from "@central-icons-react/round-filled-radius-3-stroke-2/IconPan";
import { cn } from "cn";

// Chef's loading indicator: the pan tosses its contents (animation in styles/globals.css, still under reduced motion).
function Spinner({ className, ...props }: ComponentProps<typeof IconPan>) {
  return (
    <IconPan
      data-slot="spinner"
      role="status"
      aria-hidden={false}
      aria-label="Loading"
      mode="raw"
      className={cn("size-4 shrink-0 overflow-visible", className)}
      {...props}
    />
  );
}

const spinnerAnimations = new Set([
  "spinner-pan-toss",
  "spinner-pan-hop",
  "spinner-pan-flip",
  "spin",
]);

function syncSpinners(target: Document) {
  const align = (event: AnimationEvent) => {
    if (!spinnerAnimations.has(event.animationName)) return;
    if (!(event.target instanceof Element)) return;

    for (const animation of event.target.getAnimations()) {
      if (animation instanceof CSSAnimation && animation.animationName === event.animationName) {
        animation.startTime = 0;
      }
    }
  };

  target.addEventListener("animationstart", align);

  return () => target.removeEventListener("animationstart", align);
}

export { Spinner, syncSpinners };
