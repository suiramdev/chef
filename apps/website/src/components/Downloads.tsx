import type { ReactNode } from "react";

import { downloads, type Platform } from "../lib/links";
import { ButtonLink } from "./ButtonLink";
import { PlatformIcon } from "./PlatformIcon";

import styles from "./Downloads.module.css";

const platforms: ReadonlyArray<{ id: Platform; name: string }> = [
  { id: "macos", name: "macOS" },
  { id: "windows", name: "Windows" },
  { id: "linux", name: "Linux" },
];

export function Downloads({ tone }: { tone: "ink" | "cotton" }) {
  return (
    <>
      {platforms.map(({ id, name }) => (
        <span key={id} className={`${styles.visitor} ${styles[id]}`}>
          <ButtonLink href={downloads[id]} tone={tone}>
            {`Download for ${name}`}
          </ButtonLink>
        </span>
      ))}
      <span className={styles.others}>
        {platforms.map(({ id, name }) => (
          <span key={id} className={`${styles.other} ${styles[id]}`}>
            <ButtonLink
              href={downloads[id]}
              tone="outline"
              icon={<PlatformIcon platform={id} />}
              iconOnly
            >
              {`Download for ${name}`}
            </ButtonLink>
          </span>
        ))}
      </span>
    </>
  );
}

export function PlatformNote({ notes }: { notes: Record<Platform, ReactNode> }) {
  return platforms.map(({ id }) => (
    <span key={id} className={`${styles.visitor} ${styles[id]}`}>
      {notes[id]}
    </span>
  ));
}
