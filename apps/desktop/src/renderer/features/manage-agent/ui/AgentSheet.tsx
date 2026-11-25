import { IconLoader } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconLoader";
import {
  botAvatar,
  botDescriptionLimit,
  botInstructionsLimit,
  botTitleLimit,
  type Bot,
} from "@chef/domain";
import { Button } from "@chef/ui/components/button";
import { Input } from "@chef/ui/components/input";
import { ScrollArea } from "@chef/ui/components/scroll-area";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@chef/ui/components/sheet";
import { Switch } from "@chef/ui/components/switch";
import { Textarea } from "@chef/ui/components/textarea";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { toast } from "sonner";

import { desktop, RequestError, useDesktopState, userMessage } from "../../../shared/api";
import { AvatarPicker, randomAvatar } from "./AvatarPicker";

const nameLimit = 64;

type Field = "name" | "title" | "description" | "instructions";

export type AgentModelControl = (control: {
  model: string | null;
  onModelChange(model: string | null): void;
  disabled: boolean;
}) => ReactNode;

export function AgentSheet({
  agent,
  open,
  onOpenChange,
  modelControl,
}: {
  agent?: Bot;
  open: boolean;
  onOpenChange(open: boolean): void;
  modelControl: AgentModelControl;
}) {
  const [session, setSession] = useState(0);
  const current = useRef({ open, session });

  current.current = { open, session };

  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        if (next) setSession((value) => value + 1);
        onOpenChange(next);
      }}
    >
      <SheetContent
        side="right"
        closeLabel="Close"
        className="data-[side=right]:w-full data-[side=right]:sm:max-w-lg"
      >
        {open && (
          <AgentForm
            key={`${agent?.id ?? "new"}:${session}`}
            agent={agent}
            modelControl={modelControl}
            isCurrent={() => current.current.open && current.current.session === session}
            onDone={() => onOpenChange(false)}
          />
        )}
      </SheetContent>
    </Sheet>
  );
}

function AgentForm({
  agent,
  modelControl,
  isCurrent,
  onDone,
}: {
  agent?: Bot;
  modelControl: AgentModelControl;
  isCurrent(): boolean;
  onDone(): void;
}) {
  const { view } = useDesktopState();
  const taken =
    view.status === "ready"
      ? view.snapshot.bots.flatMap((bot) => (bot.id === agent?.id ? [] : [botAvatar(bot)]))
      : [];

  const [avatar, setAvatar] = useState(() => (agent ? botAvatar(agent) : randomAvatar(taken)));
  const [name, setName] = useState(agent?.name ?? "");
  const [title, setTitle] = useState(agent?.title ?? "");
  const [description, setDescription] = useState(agent?.description ?? "");
  const [instructions, setInstructions] = useState(agent?.instructions ?? "");
  const [model, setModel] = useState(agent?.model ?? null);
  const [alwaysAsk, setAlwaysAsk] = useState(agent?.approvalMode === "ask");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ message: string; field?: Field }>();
  useEffect(() => {
    if (error?.field) document.getElementById(`agent-${error.field}`)?.focus();
  }, [error]);

  const invalid = (field: Field) => error?.field === field;
  const describedBy = (field: Field) => (invalid(field) ? "agent-error" : `agent-${field}-hint`);

  const edit = (field: Field, update: (value: string) => void) => (value: string) => {
    update(value);

    if (error?.field === field) setError(undefined);
  };

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (busy) return;

    if (!name.trim()) return setError({ message: "Give this agent a name.", field: "name" });

    if (!title.trim())
      return setError({
        message: "Give this agent a title, for example Software developer.",
        field: "title",
      });

    setBusy(true);
    setError(undefined);
    const fields = {
      name,
      title,
      description: description.trim(),
      instructions: instructions.trim(),
      avatar,
      model,
      approvalMode: alwaysAsk ? ("ask" as const) : ("auto" as const),
    };

    try {
      if (agent) await desktop.changeBot({ type: "update-bot", botId: agent.id, ...fields });
      else
        await desktop.createBot({
          type: "create-bot",
          ...fields,
          harnessId: "pi",
          availability: { type: "everywhere" },
        });

      toast.success(agent ? `${name.trim()} saved` : `${name.trim()} added`);

      if (isCurrent()) onDone();
    } catch (failure) {
      if (!isCurrent()) {
        toast.error(userMessage(failure));

        return;
      }

      const field =
        failure instanceof RequestError && (failure.field === "name" || failure.field === "title")
          ? failure.field
          : undefined;

      setError({ message: userMessage(failure), field });
    } finally {
      if (isCurrent()) setBusy(false);
    }
  }

  return (
    <form onSubmit={(event) => void submit(event)} className="flex min-h-0 flex-1 flex-col">
      <SheetHeader>
        <SheetTitle>{agent ? `Edit ${agent.name}` : "Add agent"}</SheetTitle>
        <SheetDescription>
          Mention an agent with @ in a mission to give it the message. Agents also ask each other
          for help.
        </SheetDescription>
      </SheetHeader>

      <ScrollArea className="min-h-0 min-w-0 flex-1">
        <fieldset disabled={busy} className="min-w-0 space-y-6 px-4 pb-4">
          <AvatarPicker value={avatar} taken={taken} onValueChange={setAvatar} />

          <div className="space-y-2">
            <label htmlFor="agent-name" className="text-sm font-medium">
              Name
            </label>
            <Input
              id="agent-name"
              value={name}
              maxLength={nameLimit}
              autoComplete="off"
              aria-invalid={invalid("name")}
              aria-describedby={describedBy("name")}
              onChange={(event) => edit("name", setName)(event.target.value)}
              placeholder="For example, Dev"
            />
            <p id="agent-name-hint" className="text-xs text-muted-foreground">
              What you type after @ to address it. Each agent has its own name.
            </p>
          </div>

          <div className="space-y-2">
            <label htmlFor="agent-title" className="text-sm font-medium">
              Title
            </label>
            <Input
              id="agent-title"
              value={title}
              maxLength={botTitleLimit}
              autoComplete="off"
              aria-invalid={invalid("title")}
              aria-describedby={invalid("title") ? "agent-error" : undefined}
              onChange={(event) => edit("title", setTitle)(event.target.value)}
              placeholder="For example, Software developer"
            />
          </div>

          <div className="space-y-2">
            <label htmlFor="agent-description" className="text-sm font-medium">
              Description
            </label>
            <Textarea
              id="agent-description"
              value={description}
              maxLength={botDescriptionLimit}
              rows={2}
              aria-invalid={invalid("description")}
              aria-describedby={describedBy("description")}
              onChange={(event) => edit("description", setDescription)(event.target.value)}
              placeholder="For example, Implements features and fixes bugs across the codebase."
            />
            <p id="agent-description-hint" className="text-xs text-muted-foreground">
              Other agents read it to decide when to ask this one for help.
            </p>
          </div>

          <div className="space-y-2">
            <label htmlFor="agent-instructions" className="text-sm font-medium">
              Instructions
            </label>
            <Textarea
              id="agent-instructions"
              value={instructions}
              maxLength={botInstructionsLimit}
              rows={8}
              className="max-h-80"
              aria-invalid={invalid("instructions")}
              aria-describedby={describedBy("instructions")}
              onChange={(event) => edit("instructions", setInstructions)(event.target.value)}
              placeholder="How it works, what it should always or never do."
            />
            <p id="agent-instructions-hint" className="text-xs text-muted-foreground">
              Added to the agent’s system prompt for every message it answers.
            </p>
          </div>

          <div className="space-y-2">
            <span id="agent-model-label" className="block text-sm font-medium">
              Model
            </span>
            {modelControl({ model, onModelChange: setModel, disabled: busy })}
            <p className="text-xs text-muted-foreground">Default follows Pi’s default model.</p>
          </div>

          <div className="flex items-start justify-between gap-4">
            <div className="space-y-1">
              <label htmlFor="agent-always-ask" className="text-sm font-medium">
                Always ask before acting
              </label>
              <p id="agent-always-ask-hint" className="text-xs text-muted-foreground">
                Asks you before every command or file edit, even when the thread approves
                automatically.
              </p>
            </div>
            <Switch
              id="agent-always-ask"
              checked={alwaysAsk}
              aria-describedby="agent-always-ask-hint"
              onCheckedChange={setAlwaysAsk}
            />
          </div>
        </fieldset>
      </ScrollArea>

      <SheetFooter>
        {error && (
          <p id="agent-error" role="alert" className="text-sm leading-6 text-destructive">
            {error.message}
          </p>
        )}
        <Button type="submit" disabled={busy} size="lg" className="w-full">
          {busy && <IconLoader aria-hidden="true" className="motion-safe:animate-spin" />}
          {agent ? "Save agent" : "Add agent"}
        </Button>
      </SheetFooter>
    </form>
  );
}
