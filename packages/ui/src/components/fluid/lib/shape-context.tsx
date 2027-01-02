"use client";

import {
  createContext,
  useContext,
  useState,
  useEffect,
  useRef,
  useCallback,
  useMemo,
  type ReactNode,
} from "react";

type ShapeVariant = "pill" | "rounded" | "sharp";

interface ShapeClasses {
  variant: ShapeVariant;
  item: string;
  bg: string;
  focusRing: string;
  mergedBg: string;
  container: string;
  button: string;
  input: string;
  bgRadius: number;
  containerRadius: number;
  mergedRadius: number;
}

function nestedRadius(outerRadius: number, inset: number, borderWidth = 0) {
  return Math.max(0, outerRadius - inset - borderWidth);
}

const shapeMap: Record<ShapeVariant, ShapeClasses> = {
  pill: {
    variant: "pill",
    item: "rounded-[20px]",
    bg: "rounded-[20px]",
    focusRing: "rounded-[22px]",
    mergedBg: "rounded-2xl",
    container: "rounded-3xl",
    button: "rounded-[20px]",
    input: "rounded-[20px]",
    bgRadius: 20,
    containerRadius: 24,
    mergedRadius: 16,
  },
  rounded: {
    variant: "rounded",
    item: "rounded-lg",
    bg: "rounded-lg",
    focusRing: "rounded-[10px]",
    mergedBg: "rounded-lg",
    container: "rounded-xl",
    button: "rounded-lg",
    input: "rounded-lg",
    bgRadius: 8,
    containerRadius: 12,
    mergedRadius: 8,
  },
  sharp: {
    variant: "sharp",
    item: "rounded-[1px]",
    bg: "rounded-[1px]",
    focusRing: "rounded-[3px]",
    mergedBg: "rounded-[1px]",
    container: "rounded-[1px]",
    button: "rounded-[1px]",
    input: "rounded-[1px]",
    bgRadius: 1,
    containerRadius: 1,
    mergedRadius: 1,
  },
};

interface ShapeContextValue {
  shape: ShapeVariant;
  setShape: (shape: ShapeVariant) => void;
  classes: ShapeClasses;
}

const ShapeContext = createContext<ShapeContextValue | null>(null);

function useShape(): ShapeClasses {
  const ctx = useContext(ShapeContext);
  if (!ctx) return shapeMap.rounded;
  return ctx.classes;
}

function usePopupShape(): ShapeClasses {
  return useShape().variant === "sharp" ? shapeMap.sharp : shapeMap.rounded;
}

function useShapeContext() {
  const ctx = useContext(ShapeContext);
  if (!ctx) throw new Error("useShapeContext must be used within a ShapeProvider");
  return ctx;
}

function ShapeProvider({
  children,
  defaultShape = "rounded",
}: {
  children: ReactNode;
  defaultShape?: ShapeVariant;
}) {
  const [shape, setShapeState] = useState<ShapeVariant>(defaultShape);
  const nested = useContext(ShapeContext) !== null;
  const transitionTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const transitionShape = useCallback((callback: () => void) => {
    const root = document.documentElement;
    root.classList.add("transitioning");
    void root.offsetHeight;
    callback();
    if (transitionTimeoutRef.current) clearTimeout(transitionTimeoutRef.current);
    transitionTimeoutRef.current = setTimeout(() => root.classList.remove("transitioning"), 200);
  }, []);

  const setShape = useCallback(
    (next: ShapeVariant) => {
      transitionShape(() => setShapeState(next));
    },
    [transitionShape],
  );

  useEffect(() => {
    if (nested) return;
    document.documentElement.style.setProperty(
      "--shape-input-radius",
      `${shapeMap[shape].bgRadius}px`,
    );
    document.documentElement.style.setProperty(
      "--shape-container-radius",
      `${shapeMap[shape].containerRadius}px`,
    );
  }, [shape, nested]);

  const value = useMemo(() => ({ shape, setShape, classes: shapeMap[shape] }), [shape, setShape]);

  return <ShapeContext.Provider value={value}>{children}</ShapeContext.Provider>;
}

export { ShapeProvider, useShape, usePopupShape, useShapeContext, shapeMap, nestedRadius };
export type { ShapeVariant, ShapeClasses };
