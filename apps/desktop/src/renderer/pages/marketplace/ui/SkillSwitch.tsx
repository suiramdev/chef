import type { InstalledSkill } from "@chef/domain";
import { toast } from "sonner";

import { userMessage } from "../../../shared/api";
import { useMarketplaceStore } from "../model/store";
import { EntrySwitch } from "./MarketplaceLayout";

export function SkillSwitch({ skill }: { skill: InstalledSkill }) {
  const busy = useMarketplaceStore((state) => state.running.has("skills:toggle"));

  function toggle(enabled: boolean) {
    const store = useMarketplaceStore.getState();

    store
      .track("skills:toggle", async () => {
        await store.changeSkills({
          type: "set-skill-enabled",
          directory: skill.directory,
          enabled,
        });
      })
      .catch((cause: unknown) => toast.error(userMessage(cause)));
  }

  return <EntrySwitch name={skill.name} enabled={skill.enabled} busy={busy} onToggle={toggle} />;
}
