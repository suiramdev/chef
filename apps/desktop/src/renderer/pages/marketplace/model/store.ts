import type { MarketplaceCatalog, PiExtensionCatalog, SkillCatalog } from "@chef/domain";
import type { MarketplaceCommand } from "@chef/protocol";
import { create } from "zustand";

import { desktop, userMessage } from "../../../shared/api";
import { environmentStore } from "../../../shared/model";
import { syncPlugins } from "../../../shared/plugins";
import type { ChangeSkills } from "../lib/skills";

export type Resource<Value> =
  | { readonly status: "loading" }
  | { readonly status: "error"; readonly message: string }
  | { readonly status: "ready"; readonly value: Value };

type Resources = {
  readonly catalog: MarketplaceCatalog;
  readonly skills: SkillCatalog;
  readonly plugins: PiExtensionCatalog;
};

type MarketplaceState = {
  readonly catalog: Resource<MarketplaceCatalog>;
  readonly skills: Resource<SkillCatalog>;
  readonly plugins: Resource<PiExtensionCatalog>;
  readonly running: ReadonlySet<string>;
  readonly query: string;
  searched(query: string): void;
  refreshCatalog(): void;
  retryCatalog(): void;
  refreshSkills(): void;
  refreshPlugins(): void;
  change(
    command: Exclude<MarketplaceCommand, { type: "marketplace" | "read-marketplace-file" }>,
  ): Promise<void>;
  changeSkills: ChangeSkills;
  changePlugins(work: () => Promise<PiExtensionCatalog>): Promise<void>;
  track(key: string, work: () => Promise<void>): Promise<void>;
};

export const ready = <Value>(resource: Resource<Value>): Value | undefined =>
  resource.status === "ready" ? resource.value : undefined;

export function hosted(catalog: Resource<MarketplaceCatalog>): Resource<MarketplaceCatalog> {
  if (catalog.status !== "ready") return catalog;

  if (catalog.value.hosted === "loading") return { status: "loading" };

  return catalog.value.hosted === "unavailable"
    ? {
        status: "error",
        message: "Chef couldn’t download it. Check your internet connection.",
      }
    : catalog;
}

export const useMarketplaceStore = create<MarketplaceState>()((set, get) => {
  const revisions = { catalog: 0, skills: 0, plugins: 0 };

  function write<Key extends keyof Resources>(key: Key, value: Resources[Key]) {
    revisions[key] += 1;
    set({ [key]: { status: "ready", value } });
  }

  function read<Key extends keyof Resources>(key: Key, load: () => Promise<Resources[Key]>) {
    const revision = ++revisions[key];

    void load().then(
      (value) => {
        if (revision === revisions[key]) write(key, value);
      },
      (cause: unknown) => {
        if (revision === revisions[key])
          set({ [key]: { status: "error", message: userMessage(cause) } });
      },
    );
  }

  return {
    catalog: { status: "loading" },
    skills: { status: "loading" },
    plugins: { status: "loading" },
    running: new Set(),
    query: "",

    searched: (query) => set({ query }),

    refreshCatalog: () => read("catalog", () => desktop.marketplace()),
    retryCatalog: () => {
      set({ catalog: { status: "loading" } });
      read("catalog", () => desktop.marketplace(true));
    },
    refreshSkills: () => read("skills", desktop.skillCatalog),
    refreshPlugins: () => read("plugins", desktop.piExtensionCatalog),

    async change(command) {
      try {
        write("catalog", await desktop.changeMarketplace(command));
      } catch (cause) {
        get().refreshCatalog();

        throw cause;
      } finally {
        get().refreshSkills();
      }
    },

    async changeSkills(command) {
      const skills = await desktop.changeSkills(command);

      write("skills", skills);

      return skills;
    },

    async changePlugins(work) {
      try {
        write("plugins", await work());
      } catch (cause) {
        get().refreshPlugins();

        throw cause;
      }

      const environment = environmentStore().getState();

      for (const id of Object.keys(environment.accountModels)) environment.refreshAccountModels(id);

      for (const id of Object.keys(environment.accountProviders))
        environment.refreshAccountProviders(id);

      void syncPlugins();
    },

    async track(key, work) {
      set(({ running }) => ({ running: new Set([...running, key]) }));

      try {
        await work();
      } finally {
        set(({ running }) => ({ running: new Set([...running].filter((item) => item !== key)) }));
      }
    },
  };
});
