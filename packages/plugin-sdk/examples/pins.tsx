import { type ChefApp, definePlugin } from "@usechef/plugin-sdk/app";
import { Button } from "@usechef/ui/components/button";
import { useSyncExternalStore } from "react";

const key = "chef-pins";
const pins = new EventTarget();

const read = () => localStorage.getItem(key) ?? "";
const listed = (saved: string) => saved.split(",").filter((id) => id !== "");

function save(missionIds: ReadonlyArray<string>) {
  localStorage.setItem(key, missionIds.join(","));
  pins.dispatchEvent(new Event("change"));
}

function toggle(missionId: string) {
  const pinned = listed(read());

  save(
    pinned.includes(missionId) ? pinned.filter((id) => id !== missionId) : [...pinned, missionId],
  );
}

function listen(onChange: () => void) {
  pins.addEventListener("change", onChange);

  return () => pins.removeEventListener("change", onChange);
}

const usePinned = () => listed(useSyncExternalStore(listen, read));

const PinIcon = ({ className }: { className?: string }) => (
  <svg className={className} viewBox="0 0 16 16" fill="none" stroke="currentColor">
    <path d="M5 2.5h6M6 2.5v4L4 9h8l-2-2.5v-4M8 9v4.5" />
  </svg>
);

const pinnedMissions = (chef: ChefApp) =>
  function PinnedMissions() {
    const pinned = usePinned();
    const missions = chef.useMissions().filter(({ id }) => pinned.includes(id));

    if (missions.length === 0)
      return <p className="pins-empty">Pin a mission from its menu to keep it here.</p>;

    return (
      <ul className="pins">
        {missions.map(({ id, name }) => (
          <li key={id}>
            <a href={chef.href({ type: "mission", missionId: id })}>{name}</a>
          </li>
        ))}
      </ul>
    );
  };

function PinSettings() {
  const { length } = usePinned();

  return (
    <Button variant="outline" disabled={length === 0} onClick={() => save([])}>
      {length === 0 ? "No pinned missions" : `Unpin all (${length})`}
    </Button>
  );
}

export default definePlugin((chef) => {
  chef.button("mission-menu", {
    id: "pin",
    label: "Pin or unpin",
    icon: PinIcon,
    onPress: ({ mission }) => toggle(mission.id),
  });

  chef.missionBadge({
    id: "pinned",
    title: "Pin",
    useBadge: ({ id }) => (usePinned().includes(id) ? { label: "Pinned", icon: PinIcon } : null),
  });

  chef.section("sidebar", { id: "pinned", title: "Pinned", component: pinnedMissions(chef) });
  chef.section("settings", { id: "pins", title: "Pinned missions", component: PinSettings });

  chef.styles(`
    .pins a {
      display: block;
      overflow: hidden;
      padding: 6px 8px;
      border-radius: var(--radius);
      font-size: 12px;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .pins a:hover { background: var(--hover); }
    .pins-empty { padding: 4px 8px; font-size: 12px; color: var(--muted-foreground); }
  `);
});
