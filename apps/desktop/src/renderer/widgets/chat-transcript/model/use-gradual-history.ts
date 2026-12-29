import { startTransition, useEffect, useState } from "react";

const batch = 24;
const idleTimeoutMs = 200;

export function useGradualHistory(count: number): number {
  const [history, setHistory] = useState({ count, waiting: Math.max(0, count - batch) });

  if (history.count !== count)
    setHistory({
      count,
      waiting:
        history.count === 0 ? Math.max(0, count - batch) : Math.min(history.waiting, count - 1),
    });

  const waiting = Math.max(0, history.waiting);

  useEffect(() => {
    if (waiting === 0) return;

    const idle = requestIdleCallback(
      () =>
        startTransition(() =>
          setHistory((current) => ({ ...current, waiting: Math.max(0, current.waiting - batch) })),
        ),
      { timeout: idleTimeoutMs },
    );

    return () => cancelIdleCallback(idle);
  }, [waiting]);

  return waiting;
}
