import { definePlugin, type Mission } from "@usechef/plugin-sdk/app";
import { Button } from "@usechef/ui/components/button";
import { useState } from "react";

function Branches({ mission }: { mission: Mission }) {
  const [copied, setCopied] = useState<string>();
  const branches = mission.workspaces.flatMap(({ branch }) => (branch ? [branch] : []));

  if (branches.length === 0) return <p className="branches">This mission has no branch yet.</p>;

  return (
    <ul className="branches">
      {branches.map((branch) => (
        <li key={branch}>
          <code>{branch}</code>
          <Button
            variant="outline"
            size="sm"
            onClick={async () => {
              await navigator.clipboard.writeText(branch);
              setCopied(branch);
            }}
          >
            {copied === branch ? "Copied" : "Copy"}
          </Button>
        </li>
      ))}
    </ul>
  );
}

export default definePlugin((chef) => {
  chef.missionTab({ id: "branches", title: "Branches", component: Branches });

  chef.styles(`
    .branches { padding: 16px; font-size: 14px; color: var(--muted-foreground); }
    .branches li { display: flex; align-items: center; gap: 8px; }
    .branches code { flex: 1; overflow-wrap: anywhere; }
  `);
});
