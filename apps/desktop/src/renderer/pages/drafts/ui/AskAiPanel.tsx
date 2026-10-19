import { IconSparklesTwo } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconSparklesTwo";
import { Button } from "@chef/ui/components/button";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "@chef/ui/components/input-group";
import { Spinner } from "@chef/ui/components/spinner";
import { useEffect, useRef, useState } from "react";

import { desktop, userMessage } from "../../../shared/api";
import { ResponseMarkdown } from "../../../shared/ui/markdown";

export type AskAiScope = { selection: string | null };

type Phase =
  | { kind: "compose" }
  | { kind: "running"; instruction: string; requestId: string }
  | { kind: "proposal"; instruction: string; markdown: string }
  | { kind: "error"; instruction: string; message: string };

const suggestions = [
  "Improve the writing",
  "Add acceptance criteria",
  "Make it more concise",
  "Ground it in the existing code",
];

export function AskAiPanel({
  scope,
  body,
  projectId,
  agentAccountId,
  onBusyChange,
  onAccept,
  onClose,
}: {
  scope: AskAiScope;
  body: string;
  projectId: string;
  agentAccountId: string | null;
  onBusyChange(busy: boolean): void;
  onAccept(markdown: string): void;
  onClose(): void;
}) {
  const [instruction, setInstruction] = useState("");
  const [phase, setPhase] = useState<Phase>({ kind: "compose" });
  const input = useRef<HTMLInputElement>(null);
  const active = useRef<string | null>(null);
  const target = scope.selection === null ? "the whole draft" : "the selection";

  useEffect(() => {
    onBusyChange(phase.kind === "running" || phase.kind === "proposal");

    return () => onBusyChange(false);
  }, [phase.kind, onBusyChange]);

  useEffect(
    () => () => {
      const requestId = active.current;
      active.current = null;

      if (requestId) void desktop.cancelDraftImprovement(requestId).catch(() => undefined);
    },
    [],
  );

  async function run(request: string) {
    if (!request.trim() || agentAccountId === null) return;
    const requestId = crypto.randomUUID();
    active.current = requestId;
    setPhase({ kind: "running", instruction: request, requestId });

    try {
      const markdown = await desktop.improveDraft({
        requestId,
        projectId,
        agentAccountId,
        body,
        selection: scope.selection,
        instruction: request,
      });

      if (active.current === requestId)
        setPhase({ kind: "proposal", instruction: request, markdown });
    } catch (failure) {
      if (active.current === requestId)
        setPhase({ kind: "error", instruction: request, message: userMessage(failure) });
    } finally {
      if (active.current === requestId) active.current = null;
    }
  }

  function stop() {
    const requestId = active.current;
    active.current = null;
    setPhase({ kind: "compose" });

    if (requestId) void desktop.cancelDraftImprovement(requestId).catch(() => undefined);
    requestAnimationFrame(() => input.current?.focus());
  }

  return (
    <section
      aria-label="Ask AI"
      className="flex flex-col gap-3 rounded-xl border border-border/70 bg-card p-3"
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        event.preventDefault();

        if (phase.kind === "running") stop();
        else onClose();
      }}
    >
      <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <IconSparklesTwo aria-hidden="true" className="size-3.5 text-chart-2" />
        {`Ask AI about ${target}. It can read this project’s code.`}
      </p>

      {phase.kind === "compose" || phase.kind === "error" ? (
        <>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void run(instruction);
            }}
          >
            <InputGroup>
              <InputGroupInput
                ref={input}
                autoFocus
                aria-label="Instruction"
                placeholder="What should change? For example: add edge cases"
                value={instruction}
                maxLength={2000}
                onChange={(event) => setInstruction(event.target.value)}
              />
              <InputGroupAddon align="inline-end">
                <InputGroupButton
                  type="submit"
                  size="xs"
                  disabled={!instruction.trim() || agentAccountId === null}
                >
                  Ask
                </InputGroupButton>
              </InputGroupAddon>
            </InputGroup>
          </form>
          {agentAccountId === null && (
            <p role="alert" className="text-sm text-destructive">
              Enable a Claude Code account in Provider settings to use AI on drafts.
            </p>
          )}
          {phase.kind === "error" && (
            <p role="alert" className="text-sm text-destructive">
              {phase.message}
            </p>
          )}
          <div className="flex flex-wrap gap-1.5">
            {suggestions.map((suggestion) => (
              <Button
                key={suggestion}
                variant="outline"
                size="xs"
                disabled={agentAccountId === null}
                onClick={() => {
                  setInstruction(suggestion);
                  void run(suggestion);
                }}
              >
                {suggestion}
              </Button>
            ))}
          </div>
        </>
      ) : phase.kind === "running" ? (
        <div role="status" className="flex items-center justify-between gap-3">
          <span className="flex min-w-0 items-center gap-2 text-sm text-muted-foreground">
            <Spinner />
            <span className="truncate">{`Working on “${phase.instruction}”…`}</span>
          </span>
          <Button variant="outline" size="sm" autoFocus onClick={stop}>
            Stop
          </Button>
        </div>
      ) : (
        <>
          <div
            role="region"
            aria-label="AI suggestion"
            className="max-h-96 overflow-y-auto rounded-lg bg-muted/50 px-3 py-2 text-sm"
          >
            <ResponseMarkdown text={phase.markdown} />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" autoFocus onClick={() => onAccept(phase.markdown)}>
              {scope.selection === null ? "Replace draft" : "Replace selection"}
            </Button>
            <Button variant="outline" size="sm" onClick={() => void run(phase.instruction)}>
              Try again
            </Button>
            <Button variant="ghost" size="sm" onClick={onClose}>
              Discard
            </Button>
          </div>
        </>
      )}
    </section>
  );
}
