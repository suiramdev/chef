import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";

import { exampleAgents } from "../lib/example-agents";

import shared from "../styles/shared.module.css";
import styles from "./Roles.module.css";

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
    <section className={`${shared.wrap} ${shared.section}`}>
      <h2>One hat, any job</h2>
      <p className={`${shared.lead} ${styles.intro}`}>
        Tell Recruiter what you need. It asks a question or two, then makes an agent with its own
        name, job and look.
      </p>
      <div ref={showcase} className={styles.showcase}>
        <div className={styles.stage} data-color={agent.color}>
          <p ref={role} className={styles.role}>
            {agent.name}
          </p>
          <div className={styles.brief}>
            <p className={`${shared.note} ${styles.briefLabel}`}>You tell Recruiter</p>
            <p ref={request} className={shared.lead}>
              “{agent.request}”
            </p>
          </div>
          <img
            ref={cook}
            className={styles.cook}
            loading="lazy"
            src={agent.picture}
            width="640"
            height="640"
            alt=""
          />
        </div>
        <div
          className={styles.picks}
          role="group"
          aria-label="Example agents"
          onPointerEnter={() => setHeld(true)}
          onPointerLeave={() => setHeld(false)}
          onFocus={() => setHeld(true)}
          onBlur={() => setHeld(false)}
        >
          {exampleAgents.map(({ name, thumbnail }, index) => (
            <button
              key={name}
              type="button"
              className={styles.pick}
              aria-pressed={index === shown}
              onClick={() => {
                setChosen(true);
                void show(index);
              }}
            >
              <img className={styles.thumbnail} src={thumbnail} width="52" height="52" alt="" />
              <span className={styles.pickName}>{name}</span>
            </button>
          ))}
        </div>
      </div>
      <p className={styles.examples}>
        These five are examples. Yours can be anything. Correct an agent in its chat, and it
        remembers.
      </p>
    </section>
  );
}
