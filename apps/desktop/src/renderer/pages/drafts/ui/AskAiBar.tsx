import { IconArrowRotateCounterClockwise } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconArrowRotateCounterClockwise";
import { IconCheckmark1 } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconCheckmark1";
import { IconCrossMedium } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconCrossMedium";
import { IconSparklesTwo } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconSparklesTwo";
import type { Project } from "@chef/domain";
import type { ImproveDraftCommand } from "@chef/protocol";
import { ThinkingShimmer } from "@chef/ui/agentui/thinking-shimmer";
import { Button } from "@chef/ui/components/button";
import { Composer, ComposerControl, ComposerControlSeparator } from "@chef/ui/components/composer";
import { Kbd } from "@chef/ui/components/kbd";
import { useEffect, useRef, useState } from "react";

import {
  hasTraits,
  ModelSelector,
  supportedTraits,
  TraitsControl,
  useAccountModels,
} from "../../../features/select-model";
import {
  emptyComposerValue,
  promptContext,
  PromptComposer,
  PromptSubmit,
  type ComposerAttachment,
  type PromptComposerHandle,
} from "../../../shared/ui/prompt-composer";
import { assistsDrafts, type AssistantChoice } from "../model/drafts";

export type AskAiPhase =
  | { kind: "compose"; error: string | null }
  | { kind: "working"; instruction: string }
  | { kind: "applied"; instruction: string; retitled: boolean };

export type AskAiRequest = { instruction: string; context: ImproveDraftCommand["context"] };

export function AskAiBar({
  phase,
  instruction: initialInstruction,
  selection,
  project,
  assistant,
  onAssistantChange,
  onRun,
  onStop,
  onDismissError,
  onUndo,
  onClose,
}: {
  phase: AskAiPhase;
  instruction: string;
  selection: string | null;
  project: Project;
  assistant: AssistantChoice | null;
  onAssistantChange(next: AssistantChoice): void;
  onRun(request: AskAiRequest): void;
  onStop(): void;
  onDismissError(): void;
  onUndo(): void;
  onClose(): void;
}) {
  const composer = useRef<PromptComposerHandle>(null);
  const done = useRef<HTMLButtonElement>(null);
  const [instruction, setInstruction] = useState(() =>
    initialInstruction ? { text: initialInstruction, mentions: [] } : emptyComposerValue,
  );

  const [attachments, setAttachments] = useState<ReadonlyArray<ComposerAttachment>>([]);
  const target = selection === null ? "the whole draft" : "the selection";
  const catalog = useAccountModels(assistant?.agentAccountId ?? null);
  const selected =
    assistant?.model == null
      ? catalog.default.model
      : catalog.all.find((item) => item.id === assistant.model);

  const working = phase.kind === "working";
  const previous = useRef(phase.kind);

  useEffect(() => {
    const from = previous.current;
    previous.current = phase.kind;

    if (from !== "working" || phase.kind === "working") return;
    requestAnimationFrame(() =>
      (phase.kind === "applied" ? done.current : composer.current)?.focus(),
    );
  }, [phase.kind]);

  function run() {
    if (!instruction.text.trim() || assistant === null || working) return;
    onRun({ instruction: instruction.text, context: promptContext(instruction, attachments) });
  }

  useEffect(() => {
    if (!working) return;

    function escape(event: KeyboardEvent) {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      event.preventDefault();
      onStop();
    }

    window.addEventListener("keydown", escape);

    return () => window.removeEventListener("keydown", escape);
  }, [working, onStop]);

  return (
    <section
      aria-label="Ask AI"
      className="motion-safe:animate-in motion-safe:fade-in-0 motion-safe:slide-in-from-bottom-2 motion-safe:duration-200 motion-safe:ease-out"
      onKeyDown={(event) => {
        if (event.key !== "Escape" || event.defaultPrevented) return;
        event.preventDefault();

        if (working) onStop();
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
        <PromptComposer
          ref={composer}
          value={instruction}
          onValueChange={(next) => {
            setInstruction(next);

            if (phase.kind === "compose" && phase.error) onDismissError();
          }}
          attachments={attachments}
          onAttachmentsChange={setAttachments}
          projectId={project.id}
          missionId={null}
          agentAccountId={assistant?.agentAccountId ?? null}
          repositories={project.repositories}
          onSubmit={run}
          formLabel="Ask AI about the draft"
          label="Instruction"
          placeholder="What should change? @ for files, for example: cover the edge cases"
          disabled={working}
          blocked={assistant === null}
          error={
            assistant === null
              ? "Connect a model provider in Settings → Models to use AI on drafts."
              : phase.kind === "compose" && phase.error
                ? phase.error
                : undefined
          }
          autoFocus
          header={
            <p className="flex items-center gap-1.5 px-4 pt-3 text-xs text-muted-foreground">
              <IconSparklesTwo aria-hidden="true" className="size-3.5 text-chart-2" />
              {working ? (
                <ThinkingShimmer>{`Working on ${target}…`}</ThinkingShimmer>
              ) : (
                `Ask AI about ${target}. It can read this project’s code.`
              )}
            </p>
          }
          controls={
            <>
              <ModelSelector
                value={assistant}
                onValueChange={(choice, entry) =>
                  onAssistantChange({
                    ...choice,
                    effort: supportedTraits(entry, {
                      effort: assistant?.effort ?? null,
                      auto: false,
                    }).effort,
                  })
                }
                accountFilter={assistsDrafts}
                placeholder="No available provider"
                disabled={working}
              />
              {hasTraits(selected) && <ComposerControlSeparator />}
              <TraitsControl
                model={selected}
                value={{ effort: assistant?.effort ?? null, auto: false }}
                defaultEffort={assistant?.model == null ? catalog.default.effort : null}
                allowAuto={false}
                onValueChange={(traits) =>
                  assistant && onAssistantChange({ ...assistant, effort: traits.effort })
                }
                disabled={working}
              />
            </>
          }
          submit={
            <>
              <ComposerControl icon={<IconCrossMedium />} aria-label="Close" onClick={onClose} />
              <PromptSubmit
                mode={working ? "stop" : "send"}
                label={working ? "Stop" : "Ask AI"}
                onStop={onStop}
                disabled={!working && (!instruction.text.trim() || assistant === null)}
              />
            </>
          }
        />
      )}
    </section>
  );
}
