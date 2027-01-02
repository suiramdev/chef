import {
  type AgentAvatarId,
  type AgentCredential,
  botAvatar,
  credentialLabelLimit,
  credentialNamePattern,
} from "@chef/domain";
import type { Snapshot } from "@chef/protocol";
import { useRef, useState } from "react";

import { desktop, localServerId, serverOf, userMessage } from "../../../shared/api";
import { AgentAvatar } from "../../../shared/ui/agent-avatar";
import {
  CredentialDialogView,
  CredentialForm,
  EveryAgentIcon,
  NoAgentIcon,
} from "./CredentialDialogView";

interface Machine {
  readonly id: string;
  readonly name: string;
  readonly snapshot: Snapshot;
  readonly connected: boolean;
}

interface HolderChoice {
  readonly value: string;
  readonly label: string;
  readonly avatar: AgentAvatarId | null;
}

type InputName = "label" | "name" | "value";

type FieldName = InputName | "holders";

type Problem = { readonly field: FieldName | null; readonly message: string };

const validName = new RegExp(credentialNamePattern);

const suggestedName = (label: string) =>
  label
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "_")
    .replace(/^[^A-Z]+/, "")
    .slice(0, 64)
    .replace(/_$/, "");

export function CredentialDialog({
  open,
  onOpenChange,
  credential,
  machines,
}: {
  open: boolean;
  onOpenChange(open: boolean): void;
  credential: AgentCredential | null;
  machines: ReadonlyArray<Machine>;
}) {
  const busy = useRef(false);

  return (
    <CredentialDialogView
      open={open}
      onOpenChange={(next) => {
        if (!busy.current) onOpenChange(next);
      }}
    >
      <CredentialEditor
        key={credential?.id ?? "new"}
        credential={credential}
        machines={machines}
        onBusy={(next) => {
          busy.current = next;
        }}
        onSaved={() => onOpenChange(false)}
      />
    </CredentialDialogView>
  );
}

function HolderIcon({ holder, avatar }: { holder: string; avatar: AgentAvatarId | null }) {
  if (avatar) return <AgentAvatar avatar={avatar} className="size-5 shrink-0" />;

  return holder === "all" ? <EveryAgentIcon /> : <NoAgentIcon />;
}

function CredentialEditor({
  credential: edited,
  machines,
  onBusy,
  onSaved,
}: {
  credential: AgentCredential | null;
  machines: ReadonlyArray<Machine>;
  onBusy(busy: boolean): void;
  onSaved(): void;
}) {
  const [label, setLabel] = useState(edited?.label ?? "");
  const [typedName, setTypedName] = useState(edited?.name ?? null);
  const [value, setValue] = useState("");
  const [machineId, setMachineId] = useState(edited ? serverOf(edited.id) : localServerId);
  const [holderIds, setHolderIds] = useState<ReadonlyArray<string>>(edited?.holderIds ?? ["all"]);
  const [pending, setPending] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  const inputs = useRef(new Map<InputName, HTMLInputElement>());
  const holdersTrigger = useRef<HTMLButtonElement>(null);
  const name = typedName ?? suggestedName(label);
  const snapshot = machines.find((machine) => machine.id === machineId)?.snapshot;
  const replaced = snapshot?.credentials?.find(
    (credential) =>
      credential.id !== edited?.id &&
      credential.name === name &&
      credential.holderIds.some((holderId) => holderIds.includes(holderId)),
  );

  const holders: ReadonlyArray<HolderChoice> = [
    { value: "all", label: "All agents", avatar: null },
    { value: "assistant", label: "No agent", avatar: null },
    ...(snapshot?.bots ?? [])
      .filter((bot) => bot.archivedAt === null || edited?.holderIds.includes(bot.id))
      .map((bot) => ({ value: bot.id, label: bot.name, avatar: botAvatar(bot) })),
  ];

  const holderNames = new Map(holders.map((holder) => [holder.value, holder.label]));
  const avatars = new Map(holders.map((holder) => [holder.value, holder.avatar]));
  const places = machines
    .filter((machine) => machine.connected && machine.snapshot.credentials !== undefined)
    .map((machine) => ({ value: machine.id, label: machine.name }));

  const register = (field: InputName) => (element: HTMLInputElement | null) => {
    if (element) inputs.current.set(field, element);
    else inputs.current.delete(field);
  };

  const messageFor = (field: FieldName) => (problem?.field === field ? problem.message : null);

  const invalid = (): Problem | null => {
    if (!label.trim()) return { field: "label", message: "Enter a label." };

    if (!validName.test(name))
      return {
        field: "name",
        message:
          "Use 3 to 64 capital letters, digits and underscores, starting with a letter, like STRIPE_API_KEY.",
      };

    if (!edited && !value.trim()) return { field: "value", message: "Enter the value." };

    return holderIds.length > 0
      ? null
      : { field: "holders", message: "Choose at least one agent." };
  };

  const save = async () => {
    if (pending) return;
    const found = invalid();
    setProblem(found);

    if (found) {
      if (found.field === "holders") holdersTrigger.current?.focus();
      else if (found.field) inputs.current.get(found.field)?.focus();

      return;
    }

    setPending(true);
    onBusy(true);

    try {
      await desktop.request(
        edited
          ? {
              type: "update-credential",
              credentialId: edited.id,
              name,
              label: label.trim(),
              value: value.trim() ? value : null,
              holderIds,
            }
          : { type: "save-credential", name, label: label.trim(), value, holderIds },
        machineId,
      );

      onSaved();
    } catch (cause) {
      setProblem({ field: null, message: userMessage(cause) });
    } finally {
      setPending(false);
      onBusy(false);
    }
  };

  return (
    <CredentialForm
      editing={edited !== null}
      label={label}
      labelLimit={credentialLabelLimit}
      name={name}
      value={value}
      replacedLabel={replaced?.label ?? null}
      places={places.map((place) => place.value)}
      placeName={(value) => places.find((place) => place.value === value)?.label ?? value}
      place={machineId}
      holders={holders.map((holder) => holder.value)}
      holderName={(holder) => holderNames.get(holder) ?? holder}
      holderIcon={(holder) => <HolderIcon holder={holder} avatar={avatars.get(holder) ?? null} />}
      chosenHolders={holderIds}
      pending={pending}
      labelProblem={messageFor("label")}
      nameProblem={messageFor("name")}
      valueProblem={messageFor("value")}
      holdersProblem={messageFor("holders")}
      problem={problem?.field === null ? problem.message : null}
      labelRef={register("label")}
      nameRef={register("name")}
      valueRef={register("value")}
      holdersRef={holdersTrigger}
      onLabelChange={(next) => {
        setLabel(next);
        setProblem(null);
      }}
      onNameChange={(next) => {
        setTypedName(next);
        setProblem(null);
      }}
      onValueChange={(next) => {
        setValue(next);
        setProblem(null);
      }}
      onPlaceChange={(next) => {
        setMachineId(next);
        setHolderIds(["all"]);
        setProblem(null);
      }}
      onHoldersChange={(next) => {
        setHolderIds(next);
        setProblem(null);
      }}
      onSubmit={() => void save()}
    />
  );
}
