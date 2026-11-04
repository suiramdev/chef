import { IconArrowRotateCounterClockwise } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconArrowRotateCounterClockwise";
import { IconCheckmark1 } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconCheckmark1";
import { IconCode } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconCode";
import { IconCrossMedium } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconCrossMedium";
import { IconListBullets } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconListBullets";
import { IconPencil } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconPencil";
import { IconSparklesTwo } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconSparklesTwo";
import { IconText1 } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconText1";
import { ThinkingShimmer } from "@chef/ui/agentui/thinking-shimmer";
import { Button } from "@chef/ui/components/button";
import {
  Composer,
  ComposerControl,
  ComposerFooter,
  ComposerFooterEnd,
  ComposerFooterStart,
  ComposerSubmit,
} from "@chef/ui/components/composer";
import { ComposerEditor, type ComposerEditorHandle } from "@chef/ui/components/composer-editor";
import { Kbd } from "@chef/ui/components/kbd";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { desktop, userMessage } from "../../../shared/api";

type Phase =
  | { kind: "compose"; error: string | null }
  | { kind: "working"; instruction: string }
  | { kind: "applied"; instruction: string; retitled: boolean };

export type AskAiResult = { markdown: string; title: string | null };

const suggestions: ReadonlyArray<{ label: string; icon: ReactNode }> = [
  { label: "Improve writing", icon: <IconPencil /> },
  { label: "Acceptance criteria", icon: <IconListBullets /> },
  { label: "Ground in the code", icon: <IconCode /> },
  { label: "Retitle", icon: <IconText1 /> },
];

export function AskAiBar({
  selection,
  title,
  body,
  projectId,
  agentAccountId,
  onWorkingChange,
  onApply,
  onUndo,
  onClose,
}: {
  selection: string | null;
  title: string;
  body: string;
  projectId: string;
  agentAccountId: string | null;
  onWorkingChange(working: boolean): void;
  onApply(result: AskAiResult): void;
  onUndo(): void;
  onClose(): void;
}) {
  const editor = useRef<ComposerEditorHandle>(null);
  const done = useRef<HTMLButtonElement>(null);
  const active = useRef<string | null>(null);
  const [instruction, setInstruction] = useState("");
  const [phase, setPhase] = useState<Phase>({ kind: "compose", error: null });
  const target = selection === null ? "the whole draft" : "the selection";

  useEffect(() => {
    onWorkingChange(phase.kind === "working");

    return () => onWorkingChange(false);
  }, [phase.kind, onWorkingChange]);

  useEffect(
    () => () => {
      const requestId = active.current;
      active.current = null;

      if (requestId) void desktop.cancelDraftImprovement(requestId).catch(() => undefined);
    },
    [],
  );

  async function run(request: string) {
    if (!request.trim() || agentAccountId === null || active.current) return;
    const requestId = crypto.randomUUID();
    active.current = requestId;
    setPhase({ kind: "working", instruction: request });

    try {
      const result = await desktop.improveDraft({
        requestId,
        projectId,
        agentAccountId,
        title,
        body,
        selection,
        instruction: request,
      });

      if (active.current !== requestId) return;
      active.current = null;
      onApply(result);
      setPhase({ kind: "applied", instruction: request, retitled: result.title !== null });
      requestAnimationFrame(() => done.current?.focus());
    } catch (failure) {
      if (active.current !== requestId) return;
      active.current = null;
      setPhase({ kind: "compose", error: userMessage(failure) });
      requestAnimationFrame(() => editor.current?.focus());
    }
  }

  function stop() {
    const requestId = active.current;
    active.current = null;
    setPhase({ kind: "compose", error: null });

    if (requestId) void desktop.cancelDraftImprovement(requestId).catch(() => undefined);
    requestAnimationFrame(() => editor.current?.focus());
  }

  const working = phase.kind === "working";

  useEffect(() => {
    if (!working) return;

    function escape(event: KeyboardEvent) {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      event.preventDefault();
      stop();
    }

    window.addEventListener("keydown", escape);

    return () => window.removeEventListener("keydown", escape);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [working]);

  return (
    <section
      aria-label="Ask AI"
      className="motion-safe:animate-in motion-safe:fade-in-0 motion-safe:slide-in-from-bottom-2 motion-safe:duration-200 motion-safe:ease-out"
      onKeyDown={(event) => {
        if (event.key !== "Escape" || event.defaultPrevented) return;
        event.preventDefault();

        if (working) stop();
        else onClose();
      }}
    >
      {phase.kind === "applied" ? (
        <Composer>
          <div className="flex min-h-14 flex-wrap items-center gap-2 px-4 py-2.5">
            <span className="flex min-w-0 flex-1 items-center gap-2 text-sm">
              <IconCheckmark1 aria-hidden="true" className="size-4 shrink-0 text-chart-2" />
              <span className="truncate" role="status">
                {`Applied “${phase.instruction}” to ${target}${phase.retitled ? " and title" : ""}`}
              </span>
            </span>
            <Button variant="ghost" size="sm" onClick={onUndo}>
              <IconArrowRotateCounterClockwise aria-hidden="true" />
              Undo
            </Button>
            <Button ref={done} variant="outline" size="sm" onClick={onClose}>
              Done
              <Kbd>Esc</Kbd>
            </Button>
          </div>
        </Composer>
      ) : (
        <Composer
          render={
            <form
              aria-label="Ask AI about the draft"
              onSubmit={(event) => {
                event.preventDefault();
                void run(instruction);
              }}
            />
          }
        >
          <p className="flex items-center gap-1.5 px-4 pt-3 text-xs text-muted-foreground">
            <IconSparklesTwo aria-hidden="true" className="size-3.5 text-chart-2" />
            {working ? (
              <ThinkingShimmer>{`Working on ${target}…`}</ThinkingShimmer>
            ) : (
              `Ask AI about ${target}. It can read this project’s code.`
            )}
          </p>
          <ComposerEditor
            ref={editor}
            autoFocus
            disabled={working || agentAccountId === null}
            aria-label="Instruction"
            placeholder="What should change? For example: cover the edge cases"
            onChange={(value) => setInstruction(value.text)}
            onSubmit={() => void run(instruction)}
          />
          {(phase.kind === "compose" && phase.error) || agentAccountId === null ? (
            <p role="alert" className="px-4 pb-1 text-sm text-destructive">
              {agentAccountId === null
                ? "Enable a Claude Code account in Provider settings to use AI on drafts."
                : phase.kind === "compose" && phase.error}
            </p>
          ) : null}
          <ComposerFooter>
            <ComposerFooterStart>
              {suggestions.map(({ label, icon }) => (
                <ComposerControl
                  key={label}
                  icon={icon}
                  disabled={working || agentAccountId === null}
                  onClick={() => {
                    editor.current?.setValue({ text: label, mentions: [] });
                    void run(label);
                  }}
                >
                  {label}
                </ComposerControl>
              ))}
            </ComposerFooterStart>
            <ComposerFooterEnd>
              <ComposerControl icon={<IconCrossMedium />} aria-label="Close" onClick={onClose} />
              <ComposerSubmit
                mode={working ? "stop" : "send"}
                label={working ? "Stop" : "Ask AI"}
                onStop={stop}
                disabled={!working && (!instruction.trim() || agentAccountId === null)}
              />
            </ComposerFooterEnd>
          </ComposerFooter>
        </Composer>
      )}
    </section>
  );
}
