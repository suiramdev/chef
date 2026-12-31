import type { ForgeItemTarget, ReadingGuide } from "@chef/domain";
import { useCallback, useEffect, useMemo, useState } from "react";

import { desktop, userMessage, type ReadingGuideCommand } from "../../../shared/api";
import { sameItem } from "./use-ai-reviews";

export type GuideReading = {
  guide: ReadingGuide | null;
  loading: boolean;
  error?: string;
  retry(): void;
  run(command: ReadingGuideCommand): Promise<void>;
};

export function useReadingGuide(target: ForgeItemTarget): GuideReading {
  const [guide, setGuide] = useState<ReadingGuide | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string>();
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let current = true;
    let changed = false;

    const stop = desktop.onReadingGuideChange((next) => {
      if (!sameItem(next.item, target)) return;
      changed = true;
      setGuide(next);
    });

    setLoading(true);
    desktop.readingGuide({ type: "reading-guide", item: target }).then(
      (loaded) => {
        if (!current) return;
        if (!changed) setGuide(loaded);
        setError(undefined);
        setLoading(false);
      },
      (failure) => {
        if (!current) return;
        setError(userMessage(failure));
        setLoading(false);
      },
    );

    return () => {
      current = false;
      stop();
    };
  }, [target, attempt]);

  const run = useCallback(async (command: ReadingGuideCommand) => {
    await desktop.readingGuide(command);
  }, []);

  const retry = useCallback(() => setAttempt((value) => value + 1), []);

  return useMemo(
    () => ({ guide, loading, error, retry, run }),
    [guide, loading, error, retry, run],
  );
}
