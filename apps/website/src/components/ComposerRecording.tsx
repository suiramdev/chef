import composerPhoneStill from "../assets/app/composer-phone-still.webp";
import composerPhone from "../assets/app/composer-phone.gif";
import composerStill from "../assets/app/composer-still.webp";
import composer from "../assets/app/composer.gif";

import styles from "./ComposerRecording.module.css";

const phone = "(max-width: 760px)";
const still = "(prefers-reduced-motion: reduce)";

export function ComposerRecording() {
  return (
    <picture className={styles.recording}>
      <source
        media={`${phone} and ${still}`}
        srcSet={composerPhoneStill}
        width="716"
        height="742"
      />
      <source media={still} srcSet={composerStill} />
      <source media={phone} srcSet={composerPhone} width="716" height="742" />
      <img
        className={styles.picture}
        loading="lazy"
        src={composer}
        width="1632"
        height="672"
        alt="In Chef’s composer, a rough note about recipe servings is typed, then Rephrase turns it into a clear request and keeps the file it mentions"
      />
    </picture>
  );
}
