import {
  type AgentInstall,
  skillsInstall,
  skillUsers,
} from "@chef/client-runtime/marketplace-entries";
import type { Bot, MarketplaceCatalog } from "@chef/domain";

import { useDesktopState } from "../../../shared/api";
import { RemoveEntryDialog } from "./RemoveEntryDialog";

export function RemoveAgentDialog({
  bot,
  install,
  catalog,
  onClose,
  onRemoved,
}: {
  bot: Bot;
  install: AgentInstall;
  catalog: MarketplaceCatalog;
  onClose(): void;
  onRemoved?(): void;
}) {
  const { view } = useDesktopState();
  const others =
    view.status === "ready" ? view.snapshot.bots.filter((item) => item.id !== bot.id) : [];

  const requires = catalog.agents.find((agent) => agent.slug === install.slug)?.requires ?? [];
  const unused = requires.filter((slug) => {
    const skills = skillsInstall(catalog, slug);

    return skills && skillUsers(others, skills.skills).length === 0;
  });

  return (
    <RemoveEntryDialog
      kind="agent"
      slug={install.slug}
      name={bot.name}
      description="Its chat with you is deleted too. Its replies stay in your missions."
      unused={unused}
      onClose={onClose}
      onRemoved={onRemoved}
    />
  );
}
