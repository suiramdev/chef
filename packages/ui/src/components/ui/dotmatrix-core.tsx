// Adapted from the Dot Matrix shadcn registry (https://dotmatrix.zzzzshawn.cloud), 3×3 loaders only.
// Styles (`.dmx-*` classes and keyframes) live in src/styles/globals.css.
import type { ComponentProps, CSSProperties } from "react";
import { useMemo } from "react";
import { cn } from "../fluid/lib/utils";

import { useCyclePhase, useDotMatrixPhases, usePrefersReducedMotion } from "./dotmatrix-hooks";

export type MatrixPattern = "diamond" | "full" | "outline" | "rose" | "cross" | "rings";
export type DotShape = "circle" | "square" | "diamond" | "hearts";
export type DotMatrixPhase = "idle" | "collapse" | "hoverRipple" | "loadingRipple";
export type DotMatrixColorPreset =
  | "solid-theme"
  | "solid-mint"
  | "grad-sunset"
  | "grad-ocean"
  | "grad-neon"
  | "grad-aurora"
  | "grad-fire"
  | "grad-prism";

const DOT_MATRIX_COLOR_PRESETS: Record<
  DotMatrixColorPreset,
  {
    fill: string;
    glow: string;
  }
> = {
  "solid-theme": {
    fill: "currentColor",
    glow: "currentColor"
  },
  "solid-mint": {
    fill: "#34d399",
    glow: "#34d399"
  },
  "grad-sunset": {
    fill: "linear-gradient(135deg, #ff5f6d 0%, #ffc371 52%, #ffe29a 100%)",
    glow: "#ff8b73"
  },
  "grad-ocean": {
    fill: "linear-gradient(140deg, #00c6ff 0%, #0072ff 48%, #4facfe 100%)",
    glow: "#2f8fff"
  },
  "grad-neon": {
    fill: "linear-gradient(145deg, #b4ff39 0%, #39ffb6 46%, #00d4ff 100%)",
    glow: "#59ffc8"
  },
  "grad-aurora": {
    fill: "linear-gradient(145deg, #ff3cac 0%, #784ba0 45%, #2b86c5 100%)",
    glow: "#9c64bf"
  },
  "grad-fire": {
    fill: "linear-gradient(145deg, #ff512f 0%, #dd2476 45%, #ffb347 100%)",
    glow: "#f96a5f"
  },
  "grad-prism": {
    fill: "linear-gradient(145deg, #12c2e9 0%, #c471ed 45%, #f64f59 100%)",
    glow: "#9e7de8"
  }
};

function resolveDmxColorTokens(color: string, colorPreset?: DotMatrixColorPreset): {
  resolvedColor: string;
  dotFill: string;
} {
  if (!colorPreset) {
    return { resolvedColor: color, dotFill: color };
  }

  const preset = DOT_MATRIX_COLOR_PRESETS[colorPreset];
  if (!preset) {
    return { resolvedColor: color, dotFill: color };
  }

  return { resolvedColor: preset.glow, dotFill: preset.fill };
}

/** DOM attributes forwarded to the loader's root element (`role`, `aria-*`, `data-*`, `style`, `ref`, …). */
export type DotMatrixRootProps = Omit<
  ComponentProps<"span">,
  "children" | "color" | "onMouseEnter" | "onMouseLeave"
>;

export interface DotMatrixCommonProps extends DotMatrixRootProps {
  size?: number;
  dotSize?: number;
  color?: string;
  colorPreset?: DotMatrixColorPreset;
  speed?: number;
  ariaLabel?: string;
  className?: string;
  pattern?: MatrixPattern;
  muted?: boolean;
  /**
   * Adds a glow on dots from opacity 0.6 (weakest) through 1 (strongest), after remapping.
   */
  bloom?: boolean;
  /** Uniform glow on every active dot (0…1); slightly wider falloff than selective `bloom`. */
  halo?: number;
  animated?: boolean;
  hoverAnimated?: boolean;
  dotClassName?: string;
  dotShape?: DotShape;
  opacityBase?: number;
  opacityMid?: number;
  opacityPeak?: number;
  cellPadding?: number;
  boxSize?: number;
  minSize?: number;
  /**
   * Fill the box sized by `className` (e.g. `size-4`) instead of the fixed pixel `size`.
   * Dots and gaps keep the proportions given by `dotSize` and `cellPadding`.
   */
  fit?: boolean;
}

export interface DotAnimationContext {
  index: number;
  row: number;
  col: number;
  distanceFromCenter: number;
  angleFromCenter: number;
  radiusNormalized: number;
  manhattanDistance: number;
  phase: DotMatrixPhase;
  isActive: boolean;
  reducedMotion: boolean;
}

export interface DotAnimationState {
  className?: string;
  style?: CSSProperties;
}

export type DotAnimationResolver = (ctx: DotAnimationContext) => DotAnimationState;

const SOURCE_BASE_OPACITY = 0.08;
const SOURCE_MID_OPACITY = 0.34;
const SOURCE_PEAK_OPACITY = 0.94;

function clamp01Dmx(value: number | undefined): number | undefined {
  if (value == null || !Number.isFinite(value)) {
    return undefined;
  }
  return Math.min(1, Math.max(0, value));
}

/**
 * Piecewise-linear remap of a loader's logical opacity from the source base/mid/peak stops onto the
 * requested `opacityBase` / `opacityMid` / `opacityPeak` stops (already clamped to 0…1).
 */
function remapOpacityToTriplet(
  opacity: number,
  opacityBase: number | undefined,
  opacityMid: number | undefined,
  opacityPeak: number | undefined
): number {
  if (!Number.isFinite(opacity)) {
    return opacity;
  }

  const safeOpacity = Math.min(1, Math.max(0, opacity));
  if (opacityBase === undefined && opacityMid === undefined && opacityPeak === undefined) {
    return safeOpacity;
  }

  const from = [0, SOURCE_BASE_OPACITY, SOURCE_MID_OPACITY, SOURCE_PEAK_OPACITY, 1];
  const to = [
    0,
    opacityBase ?? SOURCE_BASE_OPACITY,
    opacityMid ?? SOURCE_MID_OPACITY,
    opacityPeak ?? SOURCE_PEAK_OPACITY,
    1
  ];
  let segment = 1;
  while (segment < from.length - 1 && safeOpacity > from[segment]!) {
    segment += 1;
  }
  const progress = (safeOpacity - from[segment - 1]!) / (from[segment]! - from[segment - 1]!);
  const remapped = to[segment - 1]! + (to[segment]! - to[segment - 1]!) * progress;
  return Math.min(1, Math.max(0, remapped));
}

/** Remapped opacity where bloom begins (weakest glow); scales linearly to full bloom at 1. */
const DMX_BLOOM_OPACITY_MIN = 0.6;

function resolveDmxBoxOuterDim(
  boxSize: number | undefined,
  minSize: number | undefined
): { outerDim: number; useWrapper: boolean } {
  if (boxSize == null || !(boxSize > 0) || !Number.isFinite(boxSize)) {
    return { outerDim: 0, useWrapper: false };
  }
  if (minSize != null && minSize > 0 && Number.isFinite(minSize)) {
    return { outerDim: Math.max(boxSize, minSize), useWrapper: true };
  }
  return { outerDim: boxSize, useWrapper: true };
}

const MATRIX_SIZE_3 = 3;

const CENTER_3 = Math.floor(MATRIX_SIZE_3 / 2);
const CELLS_3 = MATRIX_SIZE_3 * MATRIX_SIZE_3;
const RANGE_3 = Array.from({ length: MATRIX_SIZE_3 }, (_, index) => index);
const MAX_RADIUS_3 = Math.hypot(CENTER_3, CENTER_3);

export function rowMajorIndex3(row: number, col: number): number {
  return row * MATRIX_SIZE_3 + col;
}

function indexToCoord3(index: number): { row: number; col: number } {
  return {
    row: Math.floor(index / MATRIX_SIZE_3),
    col: index % MATRIX_SIZE_3
  };
}

const FULL_INDEXES_3 = RANGE_3.flatMap((row) => RANGE_3.map((col) => rowMajorIndex3(row, col)));

const PATTERN_INDEXES_3: Record<MatrixPattern, ReadonlySet<number>> = {
  full: new Set(FULL_INDEXES_3),
  outline: new Set(
    FULL_INDEXES_3.filter((index) => {
      const { row, col } = indexToCoord3(index);
      return row === 0 || row === MATRIX_SIZE_3 - 1 || col === 0 || col === MATRIX_SIZE_3 - 1;
    })
  ),
  diamond: new Set(
    FULL_INDEXES_3.filter((index) => {
      const { row, col } = indexToCoord3(index);
      return Math.abs(row - CENTER_3) + Math.abs(col - CENTER_3) <= 1;
    })
  ),
  cross: new Set(
    FULL_INDEXES_3.filter((index) => {
      const { row, col } = indexToCoord3(index);
      return row === CENTER_3 || col === CENTER_3;
    })
  ),
  rings: new Set(
    FULL_INDEXES_3.filter((index) => {
      const { row, col } = indexToCoord3(index);
      return Math.round(Math.hypot(row - CENTER_3, col - CENTER_3)) === 1;
    })
  ),
  rose: new Set(
    FULL_INDEXES_3.filter((index) => {
      const { row, col } = indexToCoord3(index);
      const dx = col - CENTER_3;
      const dy = row - CENTER_3;
      const rose = Math.abs(Math.sin(3 * Math.atan2(dy, dx)));
      return rose > 0.55 && Math.hypot(dx, dy) >= 0.75;
    })
  )
};

const MAX_DIAGONAL_3 = (MATRIX_SIZE_3 - 1) * 2;

export type DiagonalWave3Direction = "tr-bl" | "tl-br" | "br-tl" | "bl-tr";

const DIAGONAL_PATH_3: Record<DiagonalWave3Direction, (row: number, col: number) => number> = {
  "tr-bl": (row, col) => (row + (MATRIX_SIZE_3 - 1 - col)) / MAX_DIAGONAL_3,
  "tl-br": (row, col) => (row + col) / MAX_DIAGONAL_3,
  "br-tl": (row, col) => (MAX_DIAGONAL_3 - row - col) / MAX_DIAGONAL_3,
  "bl-tr": (row, col) => (MAX_DIAGONAL_3 - row - (MATRIX_SIZE_3 - 1 - col)) / MAX_DIAGONAL_3
};

function buildSpiralInwardOrder3(): number[] {
  const order = new Array<number>(CELLS_3);
  let top = 0;
  let bottom = MATRIX_SIZE_3 - 1;
  let left = 0;
  let right = MATRIX_SIZE_3 - 1;
  let t = 0;

  while (top <= bottom && left <= right) {
    for (let col = left; col <= right; col += 1) {
      order[rowMajorIndex3(top, col)] = t;
      t += 1;
    }

    for (let row = top + 1; row <= bottom; row += 1) {
      order[rowMajorIndex3(row, right)] = t;
      t += 1;
    }

    if (top < bottom) {
      for (let col = right - 1; col >= left; col -= 1) {
        order[rowMajorIndex3(bottom, col)] = t;
        t += 1;
      }
    }

    if (left < right) {
      for (let row = bottom - 1; row > top; row -= 1) {
        order[rowMajorIndex3(row, left)] = t;
        t += 1;
      }
    }

    top += 1;
    bottom -= 1;
    left += 1;
    right -= 1;
  }

  return order;
}

const SPIRAL_INWARD_ORDER_3: readonly number[] = buildSpiralInwardOrder3();

export function spiralInward3NormFromIndex(index: number): number {
  return SPIRAL_INWARD_ORDER_3[index]! / (CELLS_3 - 1);
}

export function spiralInward3OrderValue(index: number): number {
  return SPIRAL_INWARD_ORDER_3[index]!;
}

/** Boustrophedon path: row 0 left→right, row 1 right→left, row 2 left→right. */
function buildSnakeOrder3(): number[] {
  const order = new Array<number>(CELLS_3);
  let t = 0;
  for (let row = 0; row < MATRIX_SIZE_3; row += 1) {
    for (let step = 0; step < MATRIX_SIZE_3; step += 1) {
      const col = row % 2 === 0 ? step : MATRIX_SIZE_3 - 1 - step;
      order[rowMajorIndex3(row, col)] = t;
      t += 1;
    }
  }
  return order;
}

const SNAKE_ORDER_3: readonly number[] = buildSnakeOrder3();

export function snakePath3OrderValue(index: number): number {
  return SNAKE_ORDER_3[index]!;
}

export function snakePath3NormFromIndex(index: number): number {
  return SNAKE_ORDER_3[index]! / (CELLS_3 - 1);
}

function buildOuterRingClockwiseOrder3(): number[] {
  const order = new Array<number>(CELLS_3).fill(-1);
  const path: ReadonlyArray<readonly [number, number]> = [
    [0, 0],
    [0, 1],
    [0, 2],
    [1, 2],
    [2, 2],
    [2, 1],
    [2, 0],
    [1, 0]
  ];

  path.forEach(([row, col], step) => {
    order[rowMajorIndex3(row, col)] = step;
  });

  return order;
}

const OUTER_RING_CLOCKWISE_ORDER_3: readonly number[] = buildOuterRingClockwiseOrder3();

export function outerRingClockwise3OrderValue(index: number): number {
  return OUTER_RING_CLOCKWISE_ORDER_3[index]!;
}

export function outerRingClockwise3NormFromIndex(index: number): number {
  const order = OUTER_RING_CLOCKWISE_ORDER_3[index]!;
  if (order < 0) {
    return 0;
  }
  return order / 7;
}

export function isCenterCell3(row: number, col: number): boolean {
  return row === CENTER_3 && col === CENTER_3;
}

export function rowWave3NormFromRow(row: number): number {
  return row / (MATRIX_SIZE_3 - 1);
}

export function colWave3NormFromCol(col: number): number {
  return col / (MATRIX_SIZE_3 - 1);
}

export function colWave3NormFromColReverse(col: number): number {
  return (MATRIX_SIZE_3 - 1 - col) / (MATRIX_SIZE_3 - 1);
}

export function wave3PathOpacityFromNorm(norm: number, base = 0.06, mid = 0.38, peak = 0.88): number {
  const t = Math.min(1, Math.max(0, norm));
  if (t <= 0.5) {
    return base + (t / 0.5) * (mid - base);
  }
  return mid + ((t - 0.5) / 0.5) * (peak - mid);
}

function getMatrix3Layout(
  size: number,
  dotSize: number,
  cellPadding?: number
): { gap: number; matrixSpan: number } {
  const n = MATRIX_SIZE_3;
  if (cellPadding != null) {
    const g = Math.max(0, cellPadding);
    return { gap: g, matrixSpan: dotSize * n + g * (n - 1) };
  }
  const g = Math.max(0, Math.floor((size - dotSize * n) / (n - 1)));
  return { gap: g, matrixSpan: size };
}

interface DotMatrix3BaseProps extends DotMatrixCommonProps {
  phase: DotMatrixPhase;
  reducedMotion?: boolean;
  onMouseEnter?: () => void;
  onMouseLeave?: () => void;
  animationResolver?: DotAnimationResolver;
}

export function DotMatrix3Base({
  size = 24,
  dotSize = 3,
  color = "currentColor",
  colorPreset,
  speed = 1,
  ariaLabel = "Loading",
  className,
  pattern = "full",
  dotShape = "circle",
  muted = false,
  bloom = false,
  halo = 0,
  animated: _animated,
  hoverAnimated: _hoverAnimated,
  dotClassName,
  phase,
  reducedMotion = false,
  onMouseEnter,
  onMouseLeave,
  animationResolver,
  opacityBase = 0.06,
  opacityMid,
  opacityPeak,
  cellPadding = 1,
  boxSize,
  minSize,
  fit = false,
  style,
  ...rootProps
}: DotMatrix3BaseProps) {
  const patternIndexes = PATTERN_INDEXES_3[pattern];
  const safeSpeed = speed > 0 ? speed : 1;
  const { gap, matrixSpan } = getMatrix3Layout(size, dotSize, cellPadding);
  const { outerDim, useWrapper: hasBox } = resolveDmxBoxOuterDim(boxSize, minSize);
  const useWrapper = hasBox && !fit;
  const scale = useWrapper && matrixSpan > 0 ? outerDim / matrixSpan : 1;
  const ob = clamp01Dmx(opacityBase);
  const om = clamp01Dmx(opacityMid);
  const op = clamp01Dmx(opacityPeak);
  const haloLevel = clamp01Dmx(halo) ?? 0;
  const { resolvedColor, dotFill } = resolveDmxColorTokens(color, colorPreset);

  // Gaps and dots are proportional to the matrix span so the grid scales with whatever box the
  // root ends up in (fixed pixels by default, the `className` box when `fit` is set).
  const cell = (matrixSpan - gap * (MATRIX_SIZE_3 - 1)) / MATRIX_SIZE_3;
  const gapPercent = matrixSpan > 0 ? (gap / matrixSpan) * 100 : 0;
  const dotPercent = cell > 0 ? (dotSize / cell) * 100 : 100;

  const dmxVarStyle: CSSProperties & Record<`--${string}`, string | number> = {
    ...(!fit && { width: matrixSpan, height: matrixSpan }),
    "--dmx-speed": 1 / safeSpeed,
    "--dmx-dot-size": `${dotSize}px`,
    "--dmx-halo-level": haloLevel,
    "--dmx-dot-fill": dotFill,
    color: resolvedColor,
    ...(ob !== undefined && { "--dmx-opacity-base": ob }),
    ...(om !== undefined && { "--dmx-opacity-mid": om }),
    ...(op !== undefined && { "--dmx-opacity-peak": op }),
    ...(useWrapper
      ? { transform: `scale(${scale})`, transformOrigin: "center center" }
      : !fit && { minWidth: minSize, minHeight: minSize })
  };

  const dots = FULL_INDEXES_3.map((index) => {
    const { row, col } = indexToCoord3(index);
    const isActive = patternIndexes.has(index);
    const dx = col - CENTER_3;
    const dy = row - CENTER_3;
    const distance = Math.hypot(dx, dy);

    const animationState = animationResolver
      ? animationResolver({
          index,
          row,
          col,
          distanceFromCenter: distance,
          angleFromCenter: Math.atan2(dy, dx),
          radiusNormalized: distance / MAX_RADIUS_3,
          manhattanDistance: Math.abs(dx) + Math.abs(dy),
          phase,
          isActive,
          reducedMotion
        })
      : {};

    let stylePatch = animationState.style;
    const rawOpacity = stylePatch?.opacity;
    if (isActive && typeof rawOpacity === "number") {
      const opacity = remapOpacityToTriplet(rawOpacity, ob, om, op);
      const bloomLevel = bloom
        ? Math.max(0, Math.min(1, (opacity - DMX_BLOOM_OPACITY_MIN) / (1 - DMX_BLOOM_OPACITY_MIN)))
        : 0;
      stylePatch = { ...stylePatch, opacity, "--dmx-bloom-level": bloomLevel } as CSSProperties;
    }

    const dotStyle = {
      width: `${dotPercent}%`,
      height: `${dotPercent}%`,
      "--dmx-distance": distance,
      ...stylePatch,
      ...(!isActive && {
        opacity: 0,
        visibility: "hidden" as const,
        pointerEvents: "none" as const,
        animation: "none"
      })
    } as CSSProperties;

    return (
      <span
        key={index}
        aria-hidden="true"
        className={cn("dmx-dot", !isActive && "dmx-inactive", dotClassName, animationState.className)}
        style={dotStyle}
      />
    );
  });

  const matrixClassName = cn(
    "dmx-root",
    `dmx-dot-shape-${dotShape}`,
    muted && "dmx-muted",
    (bloom || haloLevel > 0) && "dmx-bloom",
    // Halo widens the drop-shadow falloff for a softer, more diffuse glow.
    haloLevel > 0 && "dmx-bloom-halo"
  );
  const grid = (
    <span className="dmx-grid" style={{ gap: `${gapPercent}%` }}>
      {dots}
    </span>
  );

  if (useWrapper) {
    return (
      <span
        role="status"
        aria-live="polite"
        aria-label={ariaLabel}
        {...rootProps}
        className={className}
        style={{
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          width: outerDim,
          height: outerDim,
          minWidth: minSize,
          minHeight: minSize,
          overflow: "hidden",
          ...style
        }}
        onMouseEnter={onMouseEnter}
        onMouseLeave={onMouseLeave}
      >
        <span className={matrixClassName} style={dmxVarStyle}>
          {grid}
        </span>
      </span>
    );
  }

  return (
    <span
      role="status"
      aria-live="polite"
      aria-label={ariaLabel}
      {...rootProps}
      className={cn(matrixClassName, className)}
      style={{ ...dmxVarStyle, ...style }}
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
    >
      {grid}
    </span>
  );
}

function createDiagonalWave3Resolver(direction: DiagonalWave3Direction): DotAnimationResolver {
  return ({ isActive, row, col, reducedMotion, phase }) => {
    if (!isActive) {
      return { className: "dmx-inactive" };
    }

    const path = DIAGONAL_PATH_3[direction](row, col);
    const style = { "--dmx-path": path } as CSSProperties;

    if (reducedMotion || phase === "idle") {
      return {
        style: {
          ...style,
          opacity: path * 0.88
        }
      };
    }

    return { className: "dmx-path-3", style };
  };
}

export function createDiagonalWave3Component(displayName: string, direction: DiagonalWave3Direction) {
  const resolve = createDiagonalWave3Resolver(direction);

  function DiagonalWave3Component({
    pattern = "full",
    animated = true,
    hoverAnimated = false,
    speed = 1.15,
    ...rest
  }: DotMatrixCommonProps) {
    const reducedMotion = usePrefersReducedMotion();
    const { phase: matrixPhase, onMouseEnter, onMouseLeave } = useDotMatrixPhases({
      animated: Boolean(animated && !reducedMotion),
      hoverAnimated: Boolean(hoverAnimated && !reducedMotion),
      speed
    });

    return (
      <DotMatrix3Base
        {...rest}
        speed={speed}
        pattern={pattern}
        phase={matrixPhase}
        onMouseEnter={onMouseEnter}
        onMouseLeave={onMouseLeave}
        reducedMotion={reducedMotion}
        animationResolver={resolve}
      />
    );
  }

  DiagonalWave3Component.displayName = displayName;
  return DiagonalWave3Component;
}

export function createDotm3x3Component(
  displayName: string,
  animationResolver: DotAnimationResolver,
  defaultSpeed = 1.15
) {
  function Dotm3x3Component({
    pattern = "full",
    dotShape = "circle",
    animated = true,
    hoverAnimated = false,
    speed = defaultSpeed,
    ...rest
  }: DotMatrixCommonProps) {
    const reducedMotion = usePrefersReducedMotion();
    const { phase: matrixPhase, onMouseEnter, onMouseLeave } = useDotMatrixPhases({
      animated: Boolean(animated && !reducedMotion),
      hoverAnimated: Boolean(hoverAnimated && !reducedMotion),
      speed
    });

    return (
      <DotMatrix3Base
        {...rest}
        speed={speed}
        pattern={pattern}
        dotShape={dotShape}
        phase={matrixPhase}
        onMouseEnter={onMouseEnter}
        onMouseLeave={onMouseLeave}
        reducedMotion={reducedMotion}
        animationResolver={animationResolver}
      />
    );
  }

  Dotm3x3Component.displayName = displayName;
  return Dotm3x3Component;
}

const GLYPH_SPIN_BASE_OPACITY = 0.09;
const GLYPH_SPIN_PEAK_OPACITY = 0.88;
const GLYPH_SPIN_STEP_MS = 180;
const GLYPH_SPIN_ROTATION_STEPS = 4;
const GLYPH_SPIN_CYCLE_MS_BASE = GLYPH_SPIN_STEP_MS * GLYPH_SPIN_ROTATION_STEPS;

function glyphSpinSmoothstep(value: number): number {
  const t = Math.min(1, Math.max(0, value));
  return t * t * (3 - 2 * t);
}

/** Rotate a row-major 3×3 glyph clockwise by `turns` quarter turns. */
function rotate3x3(pattern: readonly number[], turns: number): readonly number[] {
  const t = ((turns % GLYPH_SPIN_ROTATION_STEPS) + GLYPH_SPIN_ROTATION_STEPS) % GLYPH_SPIN_ROTATION_STEPS;
  let out = pattern;
  for (let k = 0; k < t; k += 1) {
    const next = new Array<number>(CELLS_3).fill(0);
    for (let i = 0; i < CELLS_3; i += 1) {
      const { row, col } = indexToCoord3(i);
      next[rowMajorIndex3(col, MATRIX_SIZE_3 - 1 - row)] = out[i]!;
    }
    out = next;
  }
  return out;
}

function glyphSpinOpacity(current: readonly number[], next: readonly number[], index: number, t: number): number {
  const weight = (current[index] ?? 0) * (1 - t) + (next[index] ?? 0) * t;
  return GLYPH_SPIN_BASE_OPACITY + weight * (GLYPH_SPIN_PEAK_OPACITY - GLYPH_SPIN_BASE_OPACITY);
}

export function createGlyphSpin3Component(displayName: string, glyph: readonly number[], defaultSpeed = 1) {
  function GlyphSpin3Component({
    speed = defaultSpeed,
    pattern = "full",
    dotShape = "circle",
    animated = true,
    hoverAnimated = false,
    ...rest
  }: DotMatrixCommonProps) {
    const reducedMotion = usePrefersReducedMotion();
    const { phase: matrixPhase, onMouseEnter, onMouseLeave } = useDotMatrixPhases({
      animated: Boolean(animated && !reducedMotion),
      hoverAnimated: Boolean(hoverAnimated && !reducedMotion),
      speed
    });
    const cyclePhase = useCyclePhase({
      active: !reducedMotion && matrixPhase !== "idle",
      cycleMsBase: GLYPH_SPIN_CYCLE_MS_BASE,
      speed
    });

    const animationResolver = useMemo<DotAnimationResolver>(() => {
      const scaledPhase = cyclePhase * GLYPH_SPIN_ROTATION_STEPS;
      const turns = Math.floor(scaledPhase) % GLYPH_SPIN_ROTATION_STEPS;
      const segmentT = glyphSpinSmoothstep(scaledPhase - Math.floor(scaledPhase));
      const current = rotate3x3(glyph, turns);
      const next = rotate3x3(glyph, turns + 1);

      return ({ isActive, index, reducedMotion: rm, phase }) => {
        if (!isActive) {
          return { className: "dmx-inactive" };
        }

        if (rm || phase === "idle") {
          return { style: { opacity: glyphSpinOpacity(glyph, glyph, index, 0) } };
        }

        return { style: { opacity: glyphSpinOpacity(current, next, index, segmentT) } };
      };
    }, [cyclePhase]);

    return (
      <DotMatrix3Base
        {...rest}
        speed={speed}
        pattern={pattern}
        dotShape={dotShape}
        phase={matrixPhase}
        onMouseEnter={onMouseEnter}
        onMouseLeave={onMouseLeave}
        reducedMotion={reducedMotion}
        animationResolver={animationResolver}
      />
    );
  }

  GlyphSpin3Component.displayName = displayName;
  return GlyphSpin3Component;
}
