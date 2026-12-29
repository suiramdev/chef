import type { ReactNode } from "react";

import shared from "../styles/shared.module.css";
import styles from "./Facts.module.css";

export function FactsView({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className={`${shared.wrap} ${shared.section} ${styles.facts}`}>
      <h2>{title}</h2>
      <dl>{children}</dl>
    </section>
  );
}

export function FactView({ name, detail }: { name: string; detail: string }) {
  return (
    <div className={styles.fact}>
      <dt className={styles.name}>{name}</dt>
      <dd className={styles.detail}>{detail}</dd>
    </div>
  );
}
