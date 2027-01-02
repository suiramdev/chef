import { Option, Schema } from "effect";
import { create } from "zustand";

const storageKey = "chef.collapsed-missions";

const CollapsedMissions = Schema.fromJsonString(Schema.Array(Schema.String));

const readCollapsed = (): ReadonlySet<string> =>
  new Set(
    Option.getOrElse(
      Schema.decodeUnknownOption(CollapsedMissions)(localStorage.getItem(storageKey)),
      () => [],
    ),
  );

type CollapsedMissionsState = {
  collapsed: ReadonlySet<string>;
  collapseMission(missionId: string): void;
  expandMissions(missionIds: ReadonlyArray<string>): void;
};

export const useCollapsedMissionsStore = create<CollapsedMissionsState>()((set, get) => {
  function save(collapsed: ReadonlySet<string>) {
    localStorage.setItem(storageKey, JSON.stringify([...collapsed]));
    set({ collapsed });
  }

  return {
    collapsed: readCollapsed(),

    collapseMission(missionId) {
      save(new Set([...get().collapsed, missionId]));
    },

    expandMissions(missionIds) {
      const { collapsed } = get();

      if (!missionIds.some((id) => collapsed.has(id))) return;
      save(new Set([...collapsed].filter((id) => !missionIds.includes(id))));
    },
  };
});
