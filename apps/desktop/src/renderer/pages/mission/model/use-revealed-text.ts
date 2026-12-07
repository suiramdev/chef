import { useEffect, useState } from "react";

const leastPace = 0.06;
const catchUp = 200;

const reducedMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

export function useRevealedText(text: string, streaming: boolean) {
  const [state, setState] = useState(() => ({
    text,
    shown: streaming && !reducedMotion() ? 0 : text.length,
  }));

  if (state.text !== text)
    setState({
      text,
      shown: text.startsWith(state.text.slice(0, state.shown)) ? state.shown : 0,
    });

  const behind = Math.min(state.shown, text.length) < text.length;

  useEffect(() => {
    if (!behind) return;

    const reduce = reducedMotion();
    let previous = performance.now();
    let frame = requestAnimationFrame(function advance(now) {
      const elapsed = Math.max(0, now - previous);

      previous = now;
      setState((current) => {
        const end = current.text.length;
        const shown = reduce
          ? end
          : Math.min(
              end,
              current.shown +
                Math.max(
                  elapsed * leastPace,
                  (end - current.shown) * Math.min(1, elapsed / catchUp),
                ),
            );

        return shown === current.shown ? current : { text: current.text, shown };
      });

      frame = requestAnimationFrame(advance);
    });

    return () => cancelAnimationFrame(frame);
  }, [behind]);

  return text.slice(0, Math.floor(state.shown));
}
