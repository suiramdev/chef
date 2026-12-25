import type { ReactNode } from "react";

import shared from "../styles/shared.module.css";
import styles from "./Features.module.css";

export function Features({
  title,
  lead,
  children,
}: {
  title: string;
  lead: string;
  children: ReactNode;
}) {
  return (
    <section className={`${shared.wrap} ${shared.section}`}>
      <h2>{title}</h2>
      <p className={`${shared.lead} ${styles.intro}`}>{lead}</p>
      <div className={styles.rows}>{children}</div>
    </section>
  );
}

export function Feature({
  title,
  text,
  note,
  children,
}: {
  title: string;
  text: string;
  note?: string;
  children: ReactNode;
}) {
  return (
    <div className={styles.row}>
      <div className={styles.words}>
        <h3 className={styles.title}>{title}</h3>
        <p className={styles.text}>{text}</p>
        {note && <p className={`${shared.note} ${styles.note}`}>{note}</p>}
      </div>
      <div className={styles.demo}>{children}</div>
    </div>
  );
}
