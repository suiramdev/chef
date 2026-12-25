import styles from "./Examples.module.css";

export function Examples({
  examples,
}: {
  examples: ReadonlyArray<{ name: string; detail: string }>;
}) {
  return (
    <ul className={styles.examples}>
      {examples.map(({ name, detail }) => (
        <li key={name}>
          <strong className={styles.name}>{name}.</strong> {detail}
        </li>
      ))}
    </ul>
  );
}
