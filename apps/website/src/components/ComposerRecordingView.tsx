import styles from "./ComposerRecording.module.css";

const onPhone = "(max-width: 760px)";
const reducedMotion = "(prefers-reduced-motion: reduce)";

export function ComposerRecordingView({
  recording,
  still,
  phone,
  phoneStill,
}: {
  recording: string;
  still: string;
  phone: string;
  phoneStill: string;
}) {
  return (
    <picture className={styles.recording}>
      <source
        media={`${onPhone} and ${reducedMotion}`}
        srcSet={phoneStill}
        width="716"
        height="742"
      />
      <source media={reducedMotion} srcSet={still} />
      <source media={onPhone} srcSet={phone} width="716" height="742" />
      <img
        className={styles.picture}
        loading="lazy"
        src={recording}
        width="1632"
        height="672"
        alt="In Chef’s composer, a rough note about recipe servings is typed, then Rephrase turns it into a clear request and keeps the file it mentions"
      />
    </picture>
  );
}
