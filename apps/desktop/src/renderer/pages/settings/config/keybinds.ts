import type { KeybindAction } from "../../../shared/model";

export const keybindCategories: ReadonlyArray<{
  title: string;
  actions: ReadonlyArray<{ id: KeybindAction; label: string; description: string }>;
}> = [
  {
    title: "Missions",
    actions: [
      {
        id: "quickArchive",
        label: "Archive without confirmation",
        description:
          "Click Archive in the sidebar or a mission menu. A plain click still asks first.",
      },
    ],
  },
];
