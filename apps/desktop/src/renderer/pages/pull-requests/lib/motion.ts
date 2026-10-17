const easeOut = "cubic-bezier(0.23, 1, 0.32, 1)";

const motions = {
  rise: { from: "translateY(4px)", duration: 280 },
  slide: { from: "translateX(8px)", duration: 200 },
} as const;

export function enter(element: HTMLElement, motion: keyof typeof motions, delay: number) {
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const { from, duration } = motions[motion];

  element.animate(
    reduced
      ? [{ opacity: 0 }, { opacity: 1 }]
      : [
          { opacity: 0, transform: from },
          { opacity: 1, transform: "none" },
        ],
    {
      duration: reduced ? 150 : duration,
      delay: reduced ? 0 : delay,
      easing: easeOut,
      fill: "backwards",
    },
  );
}
