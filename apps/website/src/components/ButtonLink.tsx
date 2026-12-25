import type { ReactNode } from "react";

import styles from "./ButtonLink.module.css";

export function ButtonLink({
  href,
  tone = "ink",
  icon,
  iconOnly = false,
  children,
}: {
  href: string;
  tone?: "ink" | "cotton" | "outline";
  icon?: ReactNode;
  iconOnly?: boolean;
  children: string;
}) {
  if (iconOnly)
    return (
      <a
        className={`${styles.button} ${styles.square} ${styles[tone]}`}
        href={href}
        aria-label={children}
        title={children}
      >
        {icon}
      </a>
    );

  return (
    <a className={`${styles.button} ${styles[tone]}`} href={href}>
      {icon}
      {children}
    </a>
  );
}
