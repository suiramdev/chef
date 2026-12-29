import type { ReactNode } from "react";

import shared from "../styles/shared.module.css";
import styles from "./ModelOrder.module.css";

export function ModelOrderView({ children }: { children: ReactNode }) {
  return (
    <div className={`${shared.pane} ${styles.pane}`}>
      <ol className={styles.models}>{children}</ol>
    </div>
  );
}

export function OrderedModelView({
  order,
  name,
  detail,
  state,
  logo,
}: {
  order: number;
  name: string;
  detail: string;
  state?: string | null;
  logo: string;
}) {
  return (
    <li className={styles.model} data-used-up={state === "Used up" || undefined}>
      <span className={styles.order} aria-hidden="true">
        {order}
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
  );
}
