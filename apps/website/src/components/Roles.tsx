import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";

import { exampleAgents } from "../lib/example-agents";
import { RolePickView, RolesView } from "./RolesView";

const turnEveryMs = 3200;

const prefersReducedMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

export function Roles() {
  const [shown, setShown] = useState(0);
  const [chosen, setChosen] = useState(false);
  const [held, setHeld] = useState(false);
  const [onScreen, setOnScreen] = useState(false);
  const showcase = useRef<HTMLDivElement>(null);
  const cook = useRef<HTMLImageElement>(null);
  const role = useRef<HTMLParagraphElement>(null);
  const request = useRef<HTMLParagraphElement>(null);
  const change = useRef(0);
  const agent = exampleAgents[shown] ?? exampleAgents[0];

  async function show(index: number) {
    const image = cook.current;
    const mine = ++change.current;

    if (!image || prefersReducedMotion()) return setShown(index);

    await image.animate(
      [{ transform: getComputedStyle(image).transform }, { transform: "scale(1.12, 0.7)" }],
      { duration: 140, easing: "cubic-bezier(0.4, 0, 1, 1)", fill: "forwards" },
    ).finished;

    if (mine !== change.current) return;
    flushSync(() => setShown(index));

    image.animate(
      [
        { transform: "scale(1.12, 0.7)" },
        { transform: "scale(0.95, 1.07)", offset: 0.45 },
        { transform: "scale(1.02, 0.98)", offset: 0.72 },
        { transform: "none" },
      ],
      { duration: 480, easing: "ease-out", fill: "forwards" },
    );

    for (const text of [role.current, request.current])
      text?.animate(
        [
          { opacity: 0, transform: "translateY(14px)" },
          { opacity: 1, transform: "none" },
        ],
        { duration: 260, easing: "cubic-bezier(0.2, 0.8, 0.2, 1)" },
      );
  }

  useEffect(() => {
    if (!showcase.current) return;

    const visibility = new IntersectionObserver(([entry]) =>
      setOnScreen(entry?.isIntersecting ?? false),
    );

    visibility.observe(showcase.current);

    return () => visibility.disconnect();
  }, []);

  useEffect(() => {
    if (onScreen) for (const { picture } of exampleAgents) new Image().src = picture;
  }, [onScreen]);

  useEffect(() => {
    if (chosen || held || !onScreen) return;

    const timer = window.setTimeout(() => {
      if (!prefersReducedMotion()) void show((shown + 1) % exampleAgents.length);
    }, turnEveryMs);

    return () => window.clearTimeout(timer);
  }, [chosen, held, onScreen, shown]);

  return (
    <RolesView
      name={agent.name}
      request={agent.request}
      color={agent.color}
      picture={agent.picture}
      onHold={setHeld}
      showcaseRef={showcase}
      roleRef={role}
      requestRef={request}
      cookRef={cook}
    >
      {exampleAgents.map(({ name, thumbnail }, index) => (
        <RolePickView
          key={name}
          name={name}
          thumbnail={thumbnail}
          shown={index === shown}
          onPick={() => {
            setChosen(true);
            void show(index);
          }}
        />
      ))}
    </RolesView>
  );
}
