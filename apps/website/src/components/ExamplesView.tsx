import type { ReactNode } from "react";

import styles from "./Examples.module.css";

export function ExamplesView({ children }: { children: ReactNode }) {
  return <ul className={styles.examples}>{children}</ul>;
}

export function ExampleView({ name, detail }: { name: string; detail: string }) {
  return (
    <li>
      <strong className={styles.name}>{name}.</strong> {detail}
    </li>
  );
}
