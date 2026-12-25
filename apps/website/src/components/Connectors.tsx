import confluence from "../assets/logos/confluence.svg";
import figma from "../assets/logos/figma.svg";
import jira from "../assets/logos/jira.svg";
import linear from "../assets/logos/linear.svg";
import notion from "../assets/logos/notion.svg";
import sentry from "../assets/logos/sentry.svg";
import supabase from "../assets/logos/supabase.svg";
import vercel from "../assets/logos/vercel.svg";

import styles from "./Connectors.module.css";

const connectors = [
  { name: "Linear", logo: linear },
  { name: "Notion", logo: notion },
  { name: "Jira", logo: jira },
  { name: "Confluence", logo: confluence },
  { name: "Figma", logo: figma },
  { name: "Sentry", logo: sentry },
  { name: "Vercel", logo: vercel },
  { name: "Supabase", logo: supabase },
];

export function Connectors() {
  return (
    <ul className={styles.connectors}>
      {connectors.map(({ name, logo }) => (
        <li key={name} className={styles.connector}>
          <img className={styles.logo} src={logo} width="32" height="32" alt="" />
          {name}
        </li>
      ))}
    </ul>
  );
}
