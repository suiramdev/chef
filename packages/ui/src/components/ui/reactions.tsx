"use client";

import * as React from "react";
import {
  AnimatePresence,
  motion,
  useAnimationControls,
  type TargetAndTransition,
} from "motion/react";
import { createPortal } from "react-dom";

import { spring } from "../fluid/lib/springs";
import { SURFACE_BG } from "../fluid/lib/surface-classes";
import { useSurface } from "../fluid/lib/surface-context";
import { cn } from "../fluid/lib/utils";

type ReactionGesture = "tip" | "dip" | "beat" | "shake" | "rock" | "look" | "launch" | "pop";

const reactionMotion = {
  gesture: { duration: 0.6, ease: "easeInOut" },
  burst: { duration: 0.7, ease: [0.2, 0.7, 0.3, 1] },
  landing: { type: "spring", duration: 0.4, bounce: 0.45 },
  stagger: 0.025,
} as const;

const gestures: Record<ReactionGesture, TargetAndTransition> = {
  tip: { rotate: [0, -18, 8, 0], y: [0, -2, 0, 0] },
  dip: { rotate: [0, 14, -6, 0], y: [0, 3, 0, 0] },
  beat: { scale: [1, 1.25, 0.95, 1.18, 1] },
  shake: { rotate: [0, -14, 12, -6, 0], scale: [1, 1.1, 1.15, 1.05, 1] },
  rock: { rotate: [0, -12, 12, -8, 6, 0], y: [0, 0, -2, 0, 0, 0] },
  look: { x: [0, -3, -3, 3, 3, 0] },
  launch: { x: [0, -2, 5, 0], y: [0, 2, -6, 0], scale: [1, 1, 1.1, 1] },
  pop: { scale: [1, 1.25, 1] },
};

function useGesture(gesture: ReactionGesture) {
  const controls = useAnimationControls();
  const play = React.useCallback(
    (delay = 0) => void controls.start(gestures[gesture], { ...reactionMotion.gesture, delay }),
    [controls, gesture],
  );

  return { controls, play };
}

const particles = Array.from({ length: 7 }, (_, index) => {
  const angle = -Math.PI * (0.12 + (0.76 * index) / 6);
  const reach = 44 + (index % 2) * 14;

  return {
    x: Math.cos(angle) * reach,
    y: Math.sin(angle) * reach,
    rotate: (index - 3) * 14,
    delay: (index % 3) * 0.03,
  };
});

function ReactionBurst({
  emoji,
  origin,
  onDone,
}: {
  emoji: string;
  origin: { left: number; top: number };
  onDone(): void;
}) {
  return createPortal(
    <div
      aria-hidden="true"
      data-slot="reaction-burst"
      className="pointer-events-none fixed z-50 motion-reduce:hidden"
      style={origin}
    >
      {particles.map(({ x, y, rotate, delay }, index) => (
        <motion.span
          key={rotate}
          className="absolute -translate-x-1/2 -translate-y-1/2 text-sm leading-none"
          initial={{ opacity: 0, scale: 0.4, x: 0, y: 0 }}
          animate={{ opacity: [0, 1, 1, 0], scale: 0.9, x, y, rotate }}
          transition={{ ...reactionMotion.burst, delay }}
          onAnimationComplete={index === particles.length - 1 ? onDone : undefined}
        >
          {emoji}
        </motion.span>
      ))}
    </div>,
    document.body,
  );
}

function Reactions({
  align = "start",
  children,
}: {
  align?: "start" | "end";
  children: React.ReactNode;
}) {
  return (
    <div
      role="group"
      aria-label="Reactions"
      data-slot="reactions"
      className={cn(
        "relative z-10 -mt-2.5 flex flex-wrap gap-1 px-2.5 empty:hidden",
        align === "end" ? "justify-end self-end" : "self-start",
      )}
    >
      <AnimatePresence initial={false}>
        {children}
      </AnimatePresence>
    </div>
  );
}

function ReactionChip({
  ref,
  emoji,
  label,
  gesture = "pop",
  waiting = false,
  celebrate = false,
  onRemove,
}: {
  ref?: React.Ref<HTMLButtonElement>;
  emoji: string;
  label: string;
  gesture?: ReactionGesture;
  waiting?: boolean;
  celebrate?: boolean;
  onRemove?: () => void;
}) {
  const { controls, play } = useGesture(gesture);
  const chip = React.useRef<HTMLButtonElement>(null);
  const celebrating = React.useRef(celebrate);
  const [origin, setOrigin] = React.useState<{ left: number; top: number } | null>(null);
  const level = Math.min(useSurface() + 2, 8);

  React.useImperativeHandle(ref, () => chip.current!, []);

  React.useEffect(() => {
    if (!celebrating.current || !chip.current) return;
    celebrating.current = false;
    const box = chip.current.getBoundingClientRect();

    setOrigin({ left: box.left + box.width / 2, top: box.top + box.height / 2 });
    play(0.2);
  }, [play]);

  return (
    <motion.button
      ref={chip}
      type="button"
      data-slot="reaction"
      data-waiting={waiting || undefined}
      aria-label={onRemove ? `${label}. Take back this reaction` : label}
      aria-disabled={onRemove ? undefined : true}
      initial={{ opacity: 0, scale: 0.4 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 0.6, transition: spring.moderate.exit }}
      transition={reactionMotion.landing}
      onPointerEnter={() => play()}
      onClick={onRemove}
      className={cn(
        "flex h-7 min-w-9 items-center justify-center rounded-full px-2 shadow-surface-2 outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--focus-ring)] aria-disabled:cursor-default",
        SURFACE_BG[level],
      )}
    >
      <motion.span
        aria-hidden="true"
        animate={controls}
        className={cn("block text-base leading-none", waiting && "opacity-55")}
      >
        {emoji}
      </motion.span>
      {origin && <ReactionBurst emoji={emoji} origin={origin} onDone={() => setOrigin(null)} />}
    </motion.button>
  );
}

const steps: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1 };

function ReactionOptions({
  label,
  columns,
  children,
}: {
  label: string;
  columns?: 8;
  children: React.ReactNode;
}) {
  const move = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const step =
      steps[event.key] ??
      (columns && event.key === "ArrowDown" ? columns : undefined) ??
      (columns && event.key === "ArrowUp" ? -columns : undefined);

    if (step === undefined) return;
    const buttons = [...event.currentTarget.querySelectorAll("button")];
    const from = buttons.findIndex((button) => button === document.activeElement);
    const next = buttons[from + step];

    event.preventDefault();
    next?.focus();
  };

  return (
    <div
      role="group"
      aria-label={label}
      data-slot="reaction-options"
      onKeyDown={move}
      className={columns ? "grid grid-cols-8" : "flex items-center"}
    >
      {children}
    </div>
  );
}

function ReactionOption({
  emoji,
  label,
  gesture = "pop",
  index = 0,
  pressed = false,
  onPick,
}: {
  emoji: string;
  label: string;
  gesture?: ReactionGesture;
  index?: number;
  pressed?: boolean;
  onPick(): void;
}) {
  const { controls, play } = useGesture(gesture);

  return (
    <motion.button
      type="button"
      data-slot="reaction-option"
      aria-label={label}
      aria-pressed={pressed}
      initial={{ opacity: 0, scale: 0.5, y: 6 }}
      animate={{ opacity: 1, scale: 1, y: 0 }}
      transition={{ ...spring.slow, delay: Math.min(index, 8) * reactionMotion.stagger }}
      whileTap={{ scale: 0.85 }}
      onPointerEnter={() => play()}
      onFocus={() => play()}
      onClick={onPick}
      className="flex size-9 items-center justify-center rounded-full outline-none hover:bg-hover focus-visible:ring-2 focus-visible:ring-[color:var(--focus-ring)] aria-pressed:bg-active"
    >
      <motion.span aria-hidden="true" animate={controls} className="block text-xl leading-none">
        {emoji}
      </motion.span>
    </motion.button>
  );
}

export { ReactionChip, ReactionOption, ReactionOptions, Reactions, type ReactionGesture };
