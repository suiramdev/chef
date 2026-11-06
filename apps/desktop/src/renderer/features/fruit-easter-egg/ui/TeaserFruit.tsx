import { lazy, Suspense, useCallback, useEffect, useState } from "react";

import { ART_UNITS, FRUITS, INK, INK_WIDTH, RIM, RIM_WIDTH, type Art } from "../lib/fruit-art";

import "./teaser.css";

const TEASER_DELAY_MS = 45_000;

function FruitDrawing({ art }: { art: Art }) {
  return (
    <svg viewBox={`0 0 ${ART_UNITS} ${ART_UNITS}`} strokeLinecap="round" strokeLinejoin="round">
      {(
        [
          [RIM, RIM_WIDTH],
          [INK, INK_WIDTH],
        ] as const
      ).map(([color, width]) => (
        <g key={color} fill="none" stroke={color}>
          {art.shapes.map((shape) => (
            <path key={shape.d} d={shape.d} strokeWidth={width} />
          ))}
          {art.stems.map((d) => (
            <path key={d} d={d} strokeWidth={width - 3} />
          ))}
        </g>
      ))}
      {art.shapes.map((shape) => (
        <path key={shape.d} d={shape.d} fill={shape.fill} />
      ))}
      {art.marks.map((mark) => (
        <path key={mark.d} d={mark.d} fill="none" stroke={mark.color} strokeWidth={mark.width} />
      ))}
    </svg>
  );
}

const loadOverlay = () => import("./FruitGameOverlay");

const FruitGameOverlay = lazy(() =>
  loadOverlay().then((module) => ({ default: module.FruitGameOverlay })),
);

type Stage = "hidden" | "peek" | "leaving" | "sliced";

export function TeaserFruit({ active, threadId }: { active: boolean; threadId: string }) {
  const [stage, setStage] = useState<Stage>("hidden");
  const [fruit, setFruit] = useState(FRUITS[0]!);
  const [playing, setPlaying] = useState(false);
  const close = useCallback(() => {
    setPlaying(false);
    setFruit(FRUITS[Math.floor(Math.random() * FRUITS.length)]!);
    setStage("peek");
  }, []);

  useEffect(() => {
    if (!active) {
      setStage((current) => (current === "peek" ? "leaving" : current));

      return;
    }

    setStage((current) => (current === "sliced" ? current : "hidden"));
    const timer = setTimeout(() => {
      setFruit(FRUITS[Math.floor(Math.random() * FRUITS.length)]!);
      setStage("peek");
    }, TEASER_DELAY_MS);

    return () => clearTimeout(timer);
  }, [active, threadId]);

  return (
    <>
      {stage !== "hidden" && (
        <div className="pointer-events-none absolute right-16 bottom-full size-14 overflow-hidden">
          <button
            type="button"
            data-fruit-teaser={stage}
            aria-label="Slice the fruit"
            disabled={stage !== "peek"}
            onClick={() => {
              void loadOverlay();
              setStage("sliced");
            }}
            onTransitionEnd={(event) => {
              if (event.target === event.currentTarget && stage === "leaving") setStage("hidden");
            }}
          >
            <span data-fruit-part="bob" aria-hidden>
              <span data-fruit-part="half-a">
                <FruitDrawing art={fruit} />
              </span>
              <span
                data-fruit-part="half-b"
                onAnimationEnd={() => {
                  setPlaying(true);
                }}
              >
                <FruitDrawing art={fruit} />
              </span>
              <span data-fruit-part="flash" />
            </span>
          </button>
        </div>
      )}
      {playing && (
        <Suspense fallback={null}>
          <FruitGameOverlay onClose={close} />
        </Suspense>
      )}
    </>
  );
}
