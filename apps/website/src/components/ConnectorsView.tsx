import type { ReactNode } from "react";

import styles from "./Connectors.module.css";

export function ConnectorsView({ children }: { children: ReactNode }) {
  return <ul className={styles.connectors}>{children}</ul>;
}

export function ConnectorView({ name, logo }: { name: string; logo: string }) {
  return (
    <li className={styles.connector}>
      <img className={styles.logo} src={logo} width="32" height="32" alt="" />
      {name}
    </li>
  );
}
