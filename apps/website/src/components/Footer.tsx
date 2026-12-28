import wokStill from "../assets/wok-still.png";
import wok from "../assets/wok.gif";
import { docs, newIssue, releases, repository } from "../lib/links";
import { ButtonLink } from "./ButtonLink";
import { Downloads, PlatformNote } from "./Downloads";
import { GitHubIcon } from "./GitHubIcon";
import { Lockup } from "./Lockup";

import shared from "../styles/shared.module.css";
import styles from "./Footer.module.css";

export function Footer() {
  return (
    <footer className={styles.footer} id="download">
      <div className={styles.kitchen}>
        <picture className={styles.picture}>
          <source media="(prefers-reduced-motion: reduce)" srcSet={wokStill} />
          <img
            className={`${shared.dots} ${styles.wok}`}
            loading="lazy"
            src={wok}
            width="876"
            height="720"
            alt="A chef tossing fried rice in a flaming wok"
          />
        </picture>
        <div className={`${shared.wrap} ${styles.pitch}`}>
          <h2 className={styles.title}>
            Let your
            <br />
            coding agents
            <br />
            cook
          </h2>
          <p className={`${shared.lead} ${styles.lead}`}>
            Chef is ready for macOS on Apple silicon, and for Windows and Linux on x86-64.
          </p>
          <div className={`${shared.actions} ${styles.actions}`}>
            <Downloads tone="cotton" />
            <ButtonLink href={repository} tone="outline" icon={<GitHubIcon />}>
              View on GitHub
            </ButtonLink>
          </div>
          <p className={`${shared.note} ${styles.note}`}>
            <PlatformNote
              notes={{
                macos:
                  "macOS blocks Chef the first time, because the app isn’t notarized yet. Go to System Settings, then Privacy & Security, and click Open Anyway.",
                windows:
                  "Windows may block Chef the first time, because the app isn’t signed yet. Click More info, then Run anyway. Agents also need Git for Windows.",
                linux: "Needs glibc 2.35 or later, such as Ubuntu 22.04.",
              }}
            />
          </p>
        </div>
      </div>
      <div className={`${shared.wrap} ${styles.foot}`}>
        <Lockup light />
        <nav className={`${shared.note} ${styles.links}`} aria-label="More">
          <a className={shared.link} href={docs}>
            Documentation
          </a>
          <a className={shared.link} href={releases}>
            Release notes
          </a>
          <a className={shared.link} href={newIssue}>
            Report a problem
          </a>
        </nav>
      </div>
    </footer>
  );
}
