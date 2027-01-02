import { assistsDrafts, type AssistantChoice } from "@chef/client-runtime/drafts";
import type { Project } from "@chef/domain";
import type { ImproveDraftCommand } from "@chef/protocol";
import { useEffect, useRef, useState } from "react";

import { ModelSelector } from "../../../features/select-model";
import {
  emptyComposerValue,
  promptContext,
  PromptComposer,
  PromptSubmit,
  type ComposerAttachment,
  type PromptComposerHandle,
} from "../../../shared/ui/prompt-composer";
import { AppliedView, AskAiActionsView, AskAiBarView, AskAiHintView } from "./AskAiBarView";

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
    <AskAiBarView working={working} onStop={onStop} onClose={onClose}>
      {phase.kind === "applied" ? (
        <AppliedView
          doneRef={done}
          instruction={phase.instruction}
          target={target}
          retitled={phase.retitled}
          onUndo={onUndo}
          onClose={onClose}
        />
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
              ? "Connect Claude Code, Codex or another agent in Settings → Models to use AI on drafts."
              : phase.kind === "compose" && phase.error
                ? phase.error
                : undefined
          }
          autoFocus
          header={<AskAiHintView working={working} target={target} />}
          controls={
            <>
              <ModelSelector
                value={assistant}
                traits={{ effort: assistant?.effort ?? null, auto: false }}
                allowAuto={false}
                onValueChange={(choice, _entry, traits) =>
                  onAssistantChange({ ...choice, effort: traits.effort })
                }
                accountFilter={assistsDrafts}
                placeholder="No available provider"
                disabled={working}
              />
            </>
          }
          submit={
            <AskAiActionsView onClose={onClose}>
              <PromptSubmit
                mode={working ? "stop" : "send"}
                label={working ? "Stop" : "Ask AI"}
                onStop={onStop}
                disabled={!working && (!instruction.text.trim() || assistant === null)}
              />
            </AskAiActionsView>
          }
        />
      )}
    </AskAiBarView>
  );
}
