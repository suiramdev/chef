import { IconArrowRotateCounterClockwise } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconArrowRotateCounterClockwise";
import { IconCheckmark1 } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconCheckmark1";
import { IconCrossMedium } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconCrossMedium";
import { IconSparklesTwo } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconSparklesTwo";
import type { Project } from "@chef/domain";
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
import { desktop, userMessage } from "../../../shared/api";
import {
  emptyComposerValue,
  promptContext,
  PromptComposer,
  PromptSubmit,
  type ComposerAttachment,
  type PromptComposerHandle,
} from "../../../shared/ui/prompt-composer";
import { assistsDrafts, type AssistantChoice } from "../model/drafts";

type Phase =
  | { kind: "compose"; error: string | null }
  | { kind: "working"; instruction: string }
  | { kind: "applied"; instruction: string; retitled: boolean };

export type AskAiResult = { markdown: string; title: string | null };

export function AskAiBar({
  selection,
  title,
  body,
  project,
  assistant,
  onAssistantChange,
  onWorkingChange,
  onApply,
  onUndo,
  onClose,
}: {
  selection: string | null;
  title: string;
  body: string;
  project: Project;
  assistant: AssistantChoice | null;
  onAssistantChange(next: AssistantChoice): void;
  onWorkingChange(working: boolean): void;
  onApply(result: AskAiResult): void;
  onUndo(): void;
  onClose(): void;
}) {
  const composer = useRef<PromptComposerHandle>(null);
  const done = useRef<HTMLButtonElement>(null);
  const active = useRef<string | null>(null);
  const [instruction, setInstruction] = useState(emptyComposerValue);
  const [attachments, setAttachments] = useState<ReadonlyArray<ComposerAttachment>>([]);
  const [phase, setPhase] = useState<Phase>({ kind: "compose", error: null });
  const target = selection === null ? "the whole draft" : "the selection";
  const catalog = useAccountModels(assistant?.agentAccountId ?? null);
  const selected =
    assistant?.model == null
      ? catalog.default.model
      : catalog.all.find((item) => item.id === assistant.model);

  const withoutFastMode = selected && { ...selected, fastMode: false };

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

  async function run() {
    const request = instruction.text;

    if (!request.trim() || assistant === null || active.current) return;
    const requestId = crypto.randomUUID();
    active.current = requestId;
    setPhase({ kind: "working", instruction: request });

    try {
      const result = await desktop.improveDraft({
        requestId,
        projectId: project.id,
        agentAccountId: assistant.agentAccountId,
        model: assistant.model,
        effort: assistant.effort,
        title,
        body,
        selection,
        instruction: request,
        context: promptContext(instruction, attachments),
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
      requestAnimationFrame(() => composer.current?.focus());
    }
  }

  function stop() {
    const requestId = active.current;
    active.current = null;
    setPhase({ kind: "compose", error: null });

    if (requestId) void desktop.cancelDraftImprovement(requestId).catch(() => undefined);
    requestAnimationFrame(() => composer.current?.focus());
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
        <PromptComposer
          ref={composer}
          value={instruction}
          onValueChange={(next) => {
            setInstruction(next);

            if (phase.kind === "compose" && phase.error) setPhase({ kind: "compose", error: null });
          }}
          attachments={attachments}
          onAttachmentsChange={setAttachments}
          projectId={project.id}
          missionId={null}
          agentAccountId={assistant?.agentAccountId ?? null}
          repositories={project.repositories}
          onSubmit={() => void run()}
          formLabel="Ask AI about the draft"
          label="Instruction"
          placeholder="What should change? @ for files, for example: cover the edge cases"
          disabled={working}
          blocked={assistant === null}
          error={
            assistant === null
              ? "Enable a provider in Provider settings to use AI on drafts."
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
                      fastMode: false,
                    }).effort,
                  })
                }
                accountFilter={assistsDrafts}
                placeholder="No available provider"
                disabled={working}
              />
              {hasTraits(withoutFastMode) && <ComposerControlSeparator />}
              <TraitsControl
                model={withoutFastMode}
                value={{ effort: assistant?.effort ?? null, fastMode: false }}
                defaultEffort={assistant?.model == null ? catalog.default.effort : null}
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
                onStop={stop}
                disabled={!working && (!instruction.text.trim() || assistant === null)}
              />
            </>
          }
        />
      )}
    </section>
  );
}
