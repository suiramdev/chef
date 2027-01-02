import { type ChefApp, definePlugin } from "@usechef/plugin-sdk/app";
import { Skeleton } from "@usechef/ui/components/skeleton";
import { useEffect, useState } from "react";

import type { Decision, DecisionsApi } from "./api";

const page = (chef: ChefApp<DecisionsApi>) =>
  function Decisions() {
    const [decisions, setDecisions] = useState<ReadonlyArray<Decision>>();
    const [problem, setProblem] = useState<string>();

    useEffect(() => {
      const load = () =>
        chef.call("list").then(setDecisions, (cause: Error) => setProblem(cause.message));

      void load();

      return chef.on("recorded", () => void load());
    }, []);

    if (problem) return <p className="decisions">{problem}</p>;
    if (!decisions)
      return (
        <div className="decisions" role="group" aria-busy="true" aria-label="Decisions">
          <Skeleton />
          <Skeleton />
          <Skeleton />
        </div>
      );

    if (decisions.length === 0)
      return <p className="decisions">No decisions yet. Ask an agent to record one.</p>;

    return (
      <ul className="decisions">
        {decisions.toReversed().map(({ text, reason, at }) => (
          <li key={at}>
            <strong>{text}</strong> {reason}
          </li>
        ))}
      </ul>
    );
  };

export default definePlugin<DecisionsApi>((chef) => {
  chef.page({ id: "decisions", title: "Decisions", sidebar: true, component: page(chef) });

  chef.toolCard({
    tool: "record_decision",
    component: ({ call }) => <p className="decision">{call.output ?? "Recording a decision…"}</p>,
  });

  chef.styles(`
    .decisions { display: grid; align-content: start; gap: 12px; padding: 24px; font-size: 14px; }
    .decisions [data-slot="skeleton"] { height: 20px; }
    .decision { font-size: 14px; color: var(--muted-foreground); }
  `);
});
