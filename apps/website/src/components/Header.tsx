import { docs, repository } from "../lib/links";
import { Lockup } from "./Lockup";

import shared from "../styles/shared.module.css";
import styles from "./Header.module.css";

export function Header() {
  return (
    <header className={`${shared.wrap} ${styles.header}`}>
      <a className={styles.home} href={import.meta.env.BASE_URL} aria-label="Chef">
        <Lockup />
      </a>
      <nav className={styles.links} aria-label="Main">
        <a className={shared.link} href={docs}>
          Docs
        </a>
        <a className={shared.link} href={repository}>
          GitHub
        </a>
        <a className={`${shared.link} ${styles.download}`} href="#download">
          Download
        </a>
      </nav>
    </header>
  );
}
