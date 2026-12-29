import { lazy, Suspense, useCallback, useEffect, useState } from "react";

import { FRUITS } from "../lib/fruit-art";
import { TeaserFruitView } from "./TeaserFruitView";

const TEASER_DELAY_MS = 45_000;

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
        <TeaserFruitView
          stage={stage}
          art={fruit}
          onSlice={() => {
            void loadOverlay();
            setStage("sliced");
          }}
          onLeft={() => setStage("hidden")}
          onSliced={() => setPlaying(true)}
        />
      )}
      {playing && (
        <Suspense fallback={null}>
          <FruitGameOverlay onClose={close} />
        </Suspense>
      )}
    </>
  );
}
