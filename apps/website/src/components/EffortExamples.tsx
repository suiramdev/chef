import shared from "../styles/shared.module.css";
import styles from "./EffortExamples.module.css";

const bars = [10, 15, 21, 26, 32];

const examples = [
  { request: "Rename this button to “Servings”", effort: "Low", level: 1 },
  { request: "Find the line that breaks the scaling test", effort: "Medium", level: 2 },
  { request: "Choose how people share a recipe by link", effort: "High", level: 3 },
  { request: "Login fails sometimes, and nobody knows why", effort: "Extra high", level: 4 },
];

export function EffortExamples() {
  return (
    <ul className={`${shared.pane} ${styles.examples}`}>
      {examples.map(({ request, effort, level }) => (
        <li key={effort} className={styles.example}>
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
      ))}
    </ul>
  );
}
