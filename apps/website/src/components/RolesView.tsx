import type { ReactNode, Ref } from "react";

import shared from "../styles/shared.module.css";
import styles from "./Roles.module.css";

export function RolesView({
  name,
  request,
  color,
  picture,
  onHold,
  showcaseRef,
  roleRef,
  requestRef,
  cookRef,
  children,
}: {
  name: string;
  request: string;
  color: "violet" | "yellow" | "pink" | "green" | "orange";
  picture: string;
  onHold: (held: boolean) => void;
  showcaseRef?: Ref<HTMLDivElement>;
  roleRef?: Ref<HTMLParagraphElement>;
  requestRef?: Ref<HTMLParagraphElement>;
  cookRef?: Ref<HTMLImageElement>;
  children: ReactNode;
}) {
  return (
    <section className={`${shared.wrap} ${shared.section}`}>
      <h2>One hat, any job</h2>
      <p className={`${shared.lead} ${styles.intro}`}>
        Tell Recruiter what you need. It asks a question or two, then makes an agent with its own
        name, job and look.
      </p>
      <div ref={showcaseRef} className={styles.showcase}>
        <div className={styles.stage} data-color={color}>
          <p ref={roleRef} className={styles.role}>
            {name}
          </p>
          <div className={styles.brief}>
            <p className={`${shared.note} ${styles.briefLabel}`}>You tell Recruiter</p>
            <p ref={requestRef} className={shared.lead}>
              “{request}”
            </p>
          </div>
          <img
            ref={cookRef}
            className={styles.cook}
            loading="lazy"
            src={picture}
            width="640"
            height="640"
            alt=""
          />
        </div>
        <div
          className={styles.picks}
          role="group"
          aria-label="Example agents"
          onPointerEnter={() => onHold(true)}
          onPointerLeave={() => onHold(false)}
          onFocus={() => onHold(true)}
          onBlur={() => onHold(false)}
        >
          {children}
        </div>
      </div>
      <p className={styles.examples}>
        These five are examples. Yours can be anything. Correct an agent in its chat, and it
        remembers.
      </p>
    </section>
  );
}

export function RolePickView({
  name,
  thumbnail,
  shown,
  onPick,
}: {
  name: string;
  thumbnail: string;
  shown: boolean;
  onPick: () => void;
}) {
  return (
    <button type="button" className={styles.pick} aria-pressed={shown} onClick={onPick}>
      <img className={styles.thumbnail} src={thumbnail} width="52" height="52" alt="" />
      <span className={styles.pickName}>{name}</span>
    </button>
  );
}
