import { listNames, skillEntries, skillsInstall } from "@chef/client-runtime/marketplace-entries";
import { botNameLimit, type MarketplaceAgent, type MarketplaceCatalog } from "@chef/domain";
import { useState } from "react";
import { toast } from "sonner";

import { RequestError, useDesktopState, userMessage } from "../../../shared/api";
import { entryKey } from "../model/actions";
import { useMarketplaceStore } from "../model/store";
import { InstallAgentDialogView, RequiredSkill } from "./InstallAgentDialogView";

export function InstallAgentDialog({
  agent,
  catalog,
  onClose,
}: {
  agent: MarketplaceAgent;
  catalog: MarketplaceCatalog;
  onClose(): void;
}) {
  const { view } = useDesktopState();
  const [name, setName] = useState<string>(agent.name);
  const [error, setError] = useState<{ field?: string; message: string }>();
  const pending = useMarketplaceStore((state) => state.running.has(entryKey("agent", agent.slug)));
  const trimmed = name.trim();
  const agents = view.status === "ready" ? view.snapshot.bots : [];
  const taken = agents.some(
    (bot) => bot.archivedAt === null && bot.name.toLowerCase() === trimmed.toLowerCase(),
  );

  const problem = taken
    ? `You already have an agent named ${trimmed}. Choose another name.`
    : trimmed.length === 0
      ? "Give the agent a name."
      : error?.field === "name"
        ? error.message
        : undefined;

  const required = skillEntries(catalog).filter((entry) => agent.requires.includes(entry.slug));
  const added = required.filter((entry) => !skillsInstall(catalog, entry.slug));

  async function submit() {
    if (pending || taken || trimmed.length === 0) return;
    setError(undefined);

    const store = useMarketplaceStore.getState();

    try {
      await store.track(entryKey("agent", agent.slug), () =>
        store.change({
          type: "install-marketplace-entry",
          kind: "agent",
          slug: agent.slug,
          name: trimmed,
        }),
      );
    } catch (cause) {
      setError({
        field: cause instanceof RequestError ? cause.field : undefined,
        message: userMessage(cause),
      });

      return;
    }

    onClose();
    toast.success(`Installed ${trimmed}`, { description: "Mention it with @ in a mission." });
  }

  return (
    <InstallAgentDialogView
      agent={agent.name}
      description={
        added.length > 0
          ? `Adds an agent you can edit, plus ${listNames(added.map((entry) => entry.slug))}, which it needs.`
          : "Adds an agent you can edit."
      }
      name={name}
      nameLimit={botNameLimit}
      problem={problem}
      error={error && error.field !== "name" ? error.message : undefined}
      pending={pending}
      onNameChange={(next) => {
        setName(next);
        setError(undefined);
      }}
      onSubmit={() => void submit()}
      onClose={onClose}
    >
      {required.length > 0 &&
        required.map((entry) => (
          <RequiredSkill
            key={entry.slug}
            kind={entry.kind}
            category={entry.category}
            name={entry.slug}
            summary={entry.summary}
            installed={skillsInstall(catalog, entry.slug) !== undefined}
          />
        ))}
    </InstallAgentDialogView>
  );
}
