import { Option, Schema } from "effect";
import { create } from "zustand";

const storageKey = "chef.hidden-projects";

const HiddenProjects = Schema.fromJsonString(Schema.Array(Schema.String));

const readHidden = (): ReadonlySet<string> =>
  new Set(
    Option.getOrElse(
      Schema.decodeUnknownOption(HiddenProjects)(localStorage.getItem(storageKey)),
      () => [],
    ),
  );

type HiddenProjectsState = {
  hidden: ReadonlySet<string>;
  hideProject(projectId: string): void;
  showProject(projectId: string): void;
};

export const useHiddenProjectsStore = create<HiddenProjectsState>()((set, get) => {
  function save(hidden: ReadonlySet<string>) {
    localStorage.setItem(storageKey, JSON.stringify([...hidden]));
    set({ hidden });
  }

  return {
    hidden: readHidden(),

    hideProject(projectId) {
      save(new Set([...get().hidden, projectId]));
    },

    showProject(projectId) {
      save(new Set([...get().hidden].filter((id) => id !== projectId)));
    },
  };
});
