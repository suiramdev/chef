import {
  type ChefApp,
  definePlugin,
  type Mission,
  type MissionStatus,
  type RunResult,
} from "@usechef/plugin-sdk/app";
import { Badge } from "@usechef/ui/components/badge";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@usechef/ui/components/empty";

const columns: ReadonlyArray<{ title: string; status: MissionStatus }> = [
  { title: "Needs you", status: "waiting" },
  { title: "Working", status: "working" },
  { title: "Done", status: "idle" },
];

const results: Record<RunResult, string> = {
  completed: "Finished",
  failed: "Failed",
  stopped: "Stopped",
  interrupted: "Interrupted",
};

function detail({ status, preparing, lastRun }: Mission) {
  if (preparing) return "Getting ready…";

  return status === "idle" && lastRun ? results[lastRun.result] : null;
}

const board = (chef: ChefApp) =>
  function Board() {
    const missions = chef.useMissions().filter(({ archived }) => !archived);

    if (missions.length === 0)
      return (
        <Empty>
          <EmptyHeader>
            <EmptyTitle>No missions yet</EmptyTitle>
            <EmptyDescription>Each mission you start shows up here.</EmptyDescription>
          </EmptyHeader>
        </Empty>
      );

    return (
      <div className="board">
        {columns.map(({ title, status }) => {
          const found = missions.filter((mission) => mission.status === status);

          return (
            <section key={title} aria-label={title}>
              <h2>
                {title} <Badge variant="secondary">{found.length}</Badge>
              </h2>
              {found.map((mission) => (
                <a key={mission.id} href={chef.href({ type: "mission", missionId: mission.id })}>
                  {mission.name}
                  <span>{detail(mission)}</span>
                </a>
              ))}
            </section>
          );
        })}
      </div>
    );
  };

export default definePlugin((chef) => {
  chef.page({ id: "board", title: "Board", sidebar: true, component: board(chef) });

  chef.styles(`
    .board {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 24px;
      padding: 24px;
    }
    .board section { display: grid; align-content: start; gap: 8px; }
    .board h2 { font-size: 14px; font-weight: 500; }
    .board a {
      display: grid;
      gap: 4px;
      padding: 12px;
      border: 1px solid var(--border);
      border-radius: var(--radius);
      background: var(--card);
      font-size: 14px;
    }
    .board a span { color: var(--muted-foreground); }
    .board a:hover { background: var(--hover); }
  `);
});
