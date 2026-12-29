import { ART_UNITS, INK, INK_WIDTH, RIM, RIM_WIDTH, type Art } from "../lib/fruit-art";

import "./teaser.css";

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

export function TeaserFruitView({
  stage,
  art,
  onSlice,
  onLeft,
  onSliced,
}: {
  stage: "peek" | "leaving" | "sliced";
  art: Art;
  onSlice(): void;
  onLeft(): void;
  onSliced(): void;
}) {
  return (
    <div className="pointer-events-none absolute right-16 bottom-full size-14 overflow-hidden">
      <button
        type="button"
        data-fruit-teaser={stage}
        aria-label="Slice the fruit"
        disabled={stage !== "peek"}
        onClick={onSlice}
        onTransitionEnd={(event) => {
          if (event.target === event.currentTarget && stage === "leaving") onLeft();
        }}
      >
        <span data-fruit-part="bob" aria-hidden>
          <span data-fruit-part="half-a">
            <FruitDrawing art={art} />
          </span>
          <span data-fruit-part="half-b" onAnimationEnd={onSliced}>
            <FruitDrawing art={art} />
          </span>
          <span data-fruit-part="flash" />
        </span>
      </button>
    </div>
  );
}
