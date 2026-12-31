import { plural } from "@chef/client-runtime/plural";
import {
  agentMemoryFileCountLimit,
  agentMemoryFileLimit,
  type Bot,
  botNameLimit,
} from "@chef/domain";
import { requestPayloadLimit } from "@chef/protocol";
import { useNavigate } from "@tanstack/react-router";
import { useId, useState } from "react";
import { toast } from "sonner";

import {
  desktop,
  localServerId,
  serverOf,
  serverStatusLabels,
  useDesktopState,
  userMessage,
} from "../../../shared/api";
import { ServerScope } from "../../../shared/ui/server-scope";
import { SettingsCard } from "../../../shared/ui/settings-card";
import { useProjectChoices } from "../model/choices";
import {
  copyRequest,
  isReady,
  thisComputer,
  useCopyAgentStore,
  useCopyCheck,
} from "../model/copy-agent";
import { failedField, requiredText } from "../model/editor";
import { CheckList } from "./CheckList";
import {
  CheckFailedView,
  CheckingView,
  CopiedView,
  CopyAgentDialogView,
  CopyContentsView,
  CopyFormView,
  LeftOutView,
  TargetFieldView,
  TargetOption,
} from "./CopyAgentDialogView";
import { TextInputView } from "./TextInputView";

const payloadMargin = 64 * 1024;

type Target = { readonly id: string; readonly name: string; readonly status: string | null };

function useTargets(sourceId: string): ReadonlyArray<Target> {
  const { servers, local } = useDesktopState();
  const all: ReadonlyArray<Target> = [
    {
      id: localServerId,
      name: thisComputer,
      status: local.connectionLost ? serverStatusLabels.offline : null,
    },
    ...servers.map((server) => ({
      id: server.info.id,
      name: server.info.name,
      status: isReady(server)
        ? null
        : serverStatusLabels[
            server.info.status === "connected" ? "connecting" : server.info.status
          ],
    })),
  ];

  return all.filter((target) => target.id !== sourceId);
}

function useServerName(serverId: string) {
  const { servers } = useDesktopState();

  return servers.find(({ info }) => info.id === serverId)?.info.name ?? thisComputer;
}

export function CopyAgentDialog() {
  const { view, servers } = useDesktopState();
  const visit = useCopyAgentStore((state) => state.visit);
  const agentId = useCopyAgentStore((state) => state.agentId);
  const agent = [
    ...(view.status === "ready" ? view.snapshot.bots : []),
    ...servers.flatMap(({ snapshot }) => snapshot?.bots ?? []),
  ].find((bot) => bot.id === agentId);

  const [shown, setShown] = useState<{ visit: number; agent: Bot }>();

  if (agent && shown?.visit !== visit) setShown({ visit, agent });

  return shown ? (
    <CopyAgent key={shown.visit} agent={agent ?? shown.agent} open={agentId !== null} />
  ) : null;
}

function CopyAgent({ agent, open }: { agent: Bot; open: boolean }) {
  const { servers } = useDesktopState();
  const close = useCopyAgentStore((state) => state.close);
  const sourceId = serverOf(agent.id);
  const source = useServerName(sourceId);
  const targets = useTargets(sourceId);
  const [picked, setPicked] = useState(
    () => (targets.find((target) => target.status === null) ?? targets[0])?.id ?? localServerId,
  );

  const [name, setName] = useState(agent.name);
  const [busy, setBusy] = useState(false);
  const [copy, setCopy] = useState<Bot>();
  const target = useServerName(picked);
  const id = useId();

  if (copy)
    return (
      <CopyAgentDialogView
        open={open}
        title={`${copy.name} is on ${target}`}
        description={`Archiving the original removes it from your agents on ${source}. Its missions stay, without an owner.`}
        onClose={close}
      >
        <Copied agent={agent} copy={copy} source={source} onClose={close} />
      </CopyAgentDialogView>
    );

  return (
    <CopyAgentDialogView
      open={open}
      title={`Copy ${agent.name} to a server`}
      description="The two agents are independent: later changes to one don’t reach the other."
      busy={busy}
      onClose={close}
    >
      <TargetFieldView
        id={`${id}-target`}
        value={picked}
        name={target}
        disabled={busy}
        onValueChange={setPicked}
      >
        {targets.map(({ id: serverId, name: serverName, status }) => (
          <TargetOption
            key={serverId}
            value={serverId}
            name={serverName}
            status={status ?? serverStatusLabels.connected}
            disabled={status !== null}
          />
        ))}
      </TargetFieldView>
      <ServerScope server={servers.find(({ info }) => info.id === picked) ?? null}>
        <CopyForm
          key={picked}
          agent={agent}
          source={source}
          target={target}
          targetId={picked}
          name={name}
          busy={busy}
          onNameChange={setName}
          onBusyChange={setBusy}
          onCancel={close}
          onCopied={setCopy}
        />
      </ServerScope>
    </CopyAgentDialogView>
  );
}

function CopyForm({
  agent,
  source,
  target,
  targetId,
  name,
  busy,
  onNameChange,
  onBusyChange,
  onCancel,
  onCopied,
}: {
  agent: Bot;
  source: string;
  target: string;
  targetId: string;
  name: string;
  busy: boolean;
  onNameChange(name: string): void;
  onBusyChange(busy: boolean): void;
  onCancel(): void;
  onCopied(copy: Bot): void;
}) {
  const { view, connectionLost } = useDesktopState();
  const check = useCopyCheck(agent, targetId);
  const [availability, setAvailability] = useState<Bot["availability"]>({ type: "everywhere" });
  const [refused, setRefused] = useState<{ name: string; message: string }>();
  const [failure, setFailure] = useState<string>();
  const id = useId();
  const trimmed = name.trim();
  const taken =
    view.status === "ready" &&
    view.snapshot.bots.some(
      (bot) => bot.archivedAt === null && bot.name.toLowerCase() === trimmed.toLowerCase(),
    );

  const problem = !trimmed
    ? requiredText.name
    : taken
      ? `${target} already has an agent named ${trimmed}. Choose another name.`
      : refused?.name === trimmed
        ? refused.message
        : undefined;

  const projects = useProjectChoices({
    value: { availability },
    change: (patch) => setAvailability(patch.availability),
  });

  async function copy() {
    if (check.status !== "ready") return;

    if (problem !== undefined) {
      document.getElementById(`${id}-name`)?.focus();

      return;
    }

    onBusyChange(true);
    setFailure(undefined);

    try {
      const request = await copyRequest(agent, check, { name: trimmed, availability });

      if (
        new TextEncoder().encode(JSON.stringify(request)).length >
        requestPayloadLimit - payloadMargin
      )
        setFailure(`${agent.name} has too much memory to copy. Delete some of it in its settings.`);
      else onCopied(await desktop.createBot(request, targetId));
    } catch (cause) {
      if (cause instanceof Error && failedField(cause) === "name")
        setRefused({ name: trimmed, message: userMessage(cause) });
      else setFailure(userMessage(cause));
    } finally {
      onBusyChange(false);
    }
  }

  const memory = check.status === "ready" ? check.memory : undefined;
  const oversized = memory?.filter((file) => file.content === null).map((file) => file.name) ?? [];
  const leftBehind = [
    oversized.length > 0 && `Over ${agentMemoryFileLimit / 1024} KB: ${oversized.join(", ")}.`,
    memory?.length === agentMemoryFileCountLimit &&
      `Chef copies the last ${plural(agentMemoryFileCountLimit, "memory file")} by name.`,
  ].filter((part) => part !== false);

  return (
    <CopyFormView
      failure={failure}
      busy={busy}
      ready={check.status === "ready" && !connectionLost}
      onCancel={onCancel}
      onCopy={() => void copy()}
    >
      <TextInputView
        id={`${id}-name`}
        label="Name"
        value={name}
        disabled={busy}
        problem={problem}
        maxLength={botNameLimit}
        placeholder="For example, Dev"
        onValueChange={onNameChange}
      />
      {projects.items.length > 0 && (
        <SettingsCard>
          <CheckList label={`Projects on ${target}`} choices={projects} disabled={busy} />
        </SettingsCard>
      )}
      <CopyContentsView source={source} memories={memory && memory.length - oversized.length} />
      {check.status === "loading" ? (
        <CheckingView server={target} />
      ) : check.status === "error" ? (
        <CheckFailedView message={check.message} onRetry={check.retry} />
      ) : (
        <LeftOutView
          server={target}
          model={check.model ?? undefined}
          skills={check.skills.join(", ")}
          connectors={check.connectors.join(", ")}
          memories={leftBehind.join(" ")}
        />
      )}
    </CopyFormView>
  );
}

function Copied({
  agent,
  copy,
  source,
  onClose,
}: {
  agent: Bot;
  copy: Bot;
  source: string;
  onClose(): void;
}) {
  const { view, servers } = useDesktopState();
  const navigate = useNavigate();
  const [archived, setArchived] = useState(false);
  const [archiving, setArchiving] = useState(false);
  const [failure, setFailure] = useState<string>();
  const targetId = serverOf(copy.id);
  const snapshot =
    targetId === localServerId
      ? view.status === "ready" && view.snapshot
      : servers.find(({ info }) => info.id === targetId)?.snapshot;

  function restore() {
    desktop.changeBot({ type: "archive-bot", botId: agent.id, archived: false }).then(
      () => toast.success(`${agent.name} restored`),
      (cause: unknown) => toast.error(userMessage(cause)),
    );
  }

  function archive() {
    setArchiving(true);
    setFailure(undefined);
    desktop
      .changeBot({ type: "archive-bot", botId: agent.id, archived: true })
      .then(
        () => {
          setArchived(true);
          toast.success(`${agent.name} archived on ${source}`, {
            action: { label: "Undo", onClick: restore },
          });
        },
        (cause: unknown) => setFailure(userMessage(cause)),
      )
      .finally(() => setArchiving(false));
  }

  return (
    <CopiedView
      name={copy.name}
      opens={snapshot ? snapshot.bots.some((bot) => bot.id === copy.id) : false}
      archived={archived}
      archiving={archiving}
      failure={failure}
      onOpen={() => {
        onClose();
        void navigate({ to: "/agents/$agentId", params: { agentId: copy.id } });
      }}
      onArchive={archive}
      onDone={onClose}
    />
  );
}
