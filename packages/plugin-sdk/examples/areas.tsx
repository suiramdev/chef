import { type AreaProps, type ChefApp, definePlugin } from "@usechef/plugin-sdk/app";
import { Button } from "@usechef/ui/components/button";
import { useState } from "react";

const focusedSidebar = (chef: ChefApp) =>
  function FocusedSidebar({ collapsed, Original }: AreaProps<"sidebar">) {
    const [focused, setFocused] = useState(true);
    const missions = chef
      .useMissions()
      .filter(({ archived, status }) => !archived && status !== "idle");

    if (collapsed) return <Original />;

    return (
      <>
        {focused ? (
          <nav className="focus" aria-label="Active missions">
            <h2>Active missions</h2>
            {missions.length === 0 && <p>Nothing is running.</p>}
            {missions.map(({ id, name, status }) => (
              <a key={id} href={chef.href({ type: "mission", missionId: id })}>
                {name} · {status === "waiting" ? "Needs you" : "Working"}
              </a>
            ))}
          </nav>
        ) : (
          <Original />
        )}
        <Button variant="ghost" size="sm" onClick={() => setFocused(!focused)}>
          {focused ? "Show everything" : "Focus"}
        </Button>
      </>
    );
  };

const homeWithSummary = (chef: ChefApp) =>
  function HomeWithSummary({ Original }: AreaProps<"home">) {
    const waiting = chef.useMissions().filter(({ status }) => status === "waiting").length;

    return (
      <>
        <p className="focus-summary">
          {waiting === 0 ? "Nothing needs you." : `Missions that need you: ${waiting}`}
        </p>
        <Original />
      </>
    );
  };

function QuietHeader({ mission, sidebarOpen, setSidebarOpen }: AreaProps<"mission-header">) {
  return (
    <header className="focus-header">
      <h1>{mission.name}</h1>
      <Button
        variant="ghost"
        size="sm"
        aria-expanded={sidebarOpen}
        onClick={() => setSidebarOpen(!sidebarOpen)}
      >
        Details
      </Button>
    </header>
  );
}

export default definePlugin((chef) => {
  chef.area("sidebar", { component: focusedSidebar(chef) });
  chef.area("home", { component: homeWithSummary(chef) });
  chef.area("mission-header", { component: QuietHeader });

  chef.styles(`
    .focus { flex: 1; min-height: 0; overflow-y: auto; padding: 16px; font-size: 12px; }
    .focus h2, .focus p { color: var(--muted-foreground); }
    .focus a { display: block; padding: 6px 0; }
    .focus a:hover { text-decoration: underline; }
    .focus-summary { padding: 8px 16px; font-size: 14px; }
    .focus-header { display: flex; align-items: center; padding: 6px 16px; }
    .focus-header h1 {
      flex: 1;
      min-width: 0;
      overflow: hidden;
      font-size: 14px;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
  `);
});
