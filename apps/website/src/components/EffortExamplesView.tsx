import type { ReactNode } from "react";

import shared from "../styles/shared.module.css";
import styles from "./EffortExamples.module.css";

const bars = [10, 15, 21, 26, 32];

export function EffortExamplesView({ children }: { children: ReactNode }) {
  return <ul className={`${shared.pane} ${styles.examples}`}>{children}</ul>;
}

export function EffortExampleView({
  request,
  effort,
  level,
}: {
  request: string;
  effort: string;
  level: number;
}) {
  return (
    <li className={styles.example}>
      <p className={styles.request}>{request}</p>
      <svg className={styles.bars} viewBox="0 0 70 32" aria-hidden="true">
        {bars.map((height, index) => (
          <rect
            key={height}
            className={index < level ? styles.on : styles.off}
            x={index * 15}
            y={32 - height}
            width="10"
            height={height}
            rx="3"
          />
        ))}
      </svg>
      <p className={styles.effort}>{effort}</p>
    </li>
  );
}
