import anthropic from "../assets/logos/anthropic.svg";
import openai from "../assets/logos/openai.svg";
import openrouter from "../assets/logos/openrouter.svg";

import shared from "../styles/shared.module.css";
import styles from "./ModelOrder.module.css";

const models = [
  { name: "Claude Opus 5.5", detail: "Anthropic", state: "Used up", logo: anthropic },
  { name: "GPT-6.3 Astra", detail: "OpenAI", state: "In use", logo: openai },
  {
    name: "Claude Sonnet 5.5",
    detail: "OpenRouter · billed per use, asks first",
    state: null,
    logo: openrouter,
  },
];

export function ModelOrder() {
  return (
    <div className={`${shared.pane} ${styles.pane}`}>
      <ol className={styles.models}>
        {models.map(({ name, detail, state, logo }, index) => (
          <li key={name} className={styles.model} data-used-up={state === "Used up" || undefined}>
            <span className={styles.order} aria-hidden="true">
              {index + 1}
            </span>
            <span className={styles.logo}>
              <img src={logo} width="20" height="20" alt="" />
            </span>
            <div>
              <p className={styles.heading}>
                <span className={styles.name}>{name}</span>
                {state && <span className={styles.state}>{state}</span>}
              </p>
              <p className={styles.detail}>{detail}</p>
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}
