import { listNames, skillEntries, skillsInstall } from "@chef/client-runtime/marketplace-entries";
import { botNameLimit, type MarketplaceAgent, type MarketplaceCatalog } from "@chef/domain";
import { Badge } from "@chef/ui/components/badge";
import { Button } from "@chef/ui/components/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@chef/ui/components/dialog";
import { Field, FieldDescription, FieldError, FieldLabel } from "@chef/ui/components/field";
import { Input } from "@chef/ui/components/input";
import { Spinner } from "@chef/ui/components/spinner";
import { IconCheck } from "@pixilui/icons/react/check";
import { useId, useState, type FormEvent } from "react";
import { toast } from "sonner";

import { RequestError, useDesktopState, userMessage } from "../../../shared/api";
import { CommandError } from "../../../shared/ui/command-error";
import { packIcon, skillIcon } from "../config/icons";
import { entryKey } from "../model/actions";
import { useMarketplaceStore } from "../model/store";
import { EntryIcon, EntryRow } from "./MarketplaceLayout";

export function InstallAgentDialog({
  agent,
  catalog,
  onClose,
}: {
  agent: MarketplaceAgent;
  catalog: MarketplaceCatalog;
  onClose(): void;
}) {
  const id = useId();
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

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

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
    <Dialog open onOpenChange={(next) => !next && !pending && onClose()}>
      <DialogContent className="max-h-full overflow-y-auto sm:max-w-lg" showCloseButton={!pending}>
        <form
          className="grid min-w-0 gap-4"
          aria-label={`Install ${agent.name}`}
          noValidate
          onSubmit={(event) => void submit(event)}
        >
          <DialogHeader>
            <DialogTitle>Install {agent.name}?</DialogTitle>
            <DialogDescription>
              {added.length > 0
                ? `Adds an agent you can edit, plus ${listNames(added.map((entry) => entry.slug))}, which it needs.`
                : "Adds an agent you can edit."}
            </DialogDescription>
          </DialogHeader>
          <Field data-invalid={problem !== undefined || undefined}>
            <FieldLabel htmlFor={`${id}-name`}>Name</FieldLabel>
            <Input
              id={`${id}-name`}
              value={name}
              disabled={pending}
              maxLength={botNameLimit}
              autoComplete="off"
              spellCheck={false}
              aria-invalid={problem !== undefined || undefined}
              onChange={(event) => {
                setName(event.target.value);
                setError(undefined);
              }}
            />
            {problem ? (
              <FieldError>{problem}</FieldError>
            ) : (
              <FieldDescription>Mention it as @{trimmed}.</FieldDescription>
            )}
          </Field>
          {required.length > 0 && (
            <div className="min-w-0">
              <h3 className="mb-2 text-sm font-medium">Installed with it</h3>
              <ul className="divide-y overflow-hidden rounded-lg border">
                {required.map((entry) => (
                  <EntryRow
                    key={entry.slug}
                    layout="list"
                    media={
                      <EntryIcon
                        icon={entry.kind === "pack" ? packIcon : skillIcon(entry.category)}
                      />
                    }
                    name={entry.slug}
                    description={entry.summary}
                  >
                    {skillsInstall(catalog, entry.slug) ? (
                      <span className="flex items-center gap-1 text-xs text-muted-foreground">
                        <IconCheck aria-hidden="true" className="size-4 text-gain" />
                        Already installed
                      </span>
                    ) : (
                      <Badge variant="outline">New</Badge>
                    )}
                  </EntryRow>
                ))}
              </ul>
            </div>
          )}
          {error && error.field !== "name" && <CommandError message={error.message} />}
          <DialogFooter>
            <Button type="button" variant="outline" disabled={pending} onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={pending || problem !== undefined}>
              {pending && <Spinner data-icon="inline-start" aria-hidden />}
              {pending ? "Installing…" : "Install"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
