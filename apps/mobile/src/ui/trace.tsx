import {
  type AgentTraceView,
  agentTrace,
  formatClock,
  formatDuration,
  type TraceKind,
  kindOf,
  type TraceStep,
} from "@chef/client-runtime/agent-trace";
import { cookingPhrase } from "@chef/client-runtime/cooking-phrases";
import { effortStepText } from "@chef/client-runtime/effort-step";
import type { PrimaryActivity } from "@chef/client-runtime/thread-projection";
import { memo, useEffect, useState } from "react";

import type { IconName } from "./icon";
import { TraceBlockView, TraceNoteView, TraceStepView, WorkTraceView } from "./trace-view";

const kindIcons = {
  thought: "reasoning",
  narration: "note",
  effort: "gauge",
  mission: "git-fork",
  learned: "memory-add",
  notice: "info",
  stopped: "stop-circle",
  command: "terminal",
  read: "file-code",
  edit: "file-edit",
  write: "file-add",
  search: "search-code",
  list: "folder-open",
  web: "globe-stand",
  plan: "checklist",
  skill: "skill",
  agent: "agent",
  message: "agent-chat",
  interface: "artifact",
  delegate: "handoff",
  subagent: "subagent",
  tool: "tool",
} as const satisfies Record<TraceKind, IconName>;

function useElapsed(startedAt: number, live: boolean): string {
  const [now, setNow] = useState(Date.now);

  useEffect(() => {
    if (!live) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);

    return () => clearInterval(timer);
  }, [live]);

  return formatClock((now - startedAt) / 1000);
}

function outcomeText(view: AgentTraceView): string {
  const took = formatDuration(((view.endedAt ?? view.startedAt) - view.startedAt) / 1000);

  if (view.outcome === "failed") return `Failed after ${took}`;
  if (view.outcome === "stopped") return `Stopped after ${took}`;
  if (view.outcome === "interrupted") return `Interrupted after ${took}`;

  return `Worked for ${took}`;
}

function StepDetails({ step }: { readonly step: TraceStep }) {
  if (step.kind === "tool") {
    if (step.tool === "message")
      return (
        <TraceBlockView
          label={`To ${step.recipient ?? "another agent"}`}
          text={step.message ?? ""}
        />
      );

    return (
      <>
        {step.command ? (
          <TraceBlockView label="Command" text={step.command} />
        ) : step.input ? (
          <TraceBlockView label="Input" text={step.input} />
        ) : null}
        <TraceBlockView
          label={step.status === "failed" ? "Error" : "Output"}
          text={step.output?.trim() || (step.note ?? "No output")}
        />
      </>
    );
  }

  if (step.kind === "effort") return <TraceNoteView>{effortStepText(step.change)}</TraceNoteView>;

  if (step.kind === "entry")
    return (
      <TraceNoteView selectable>
        {step.entry.kind === "delegation"
          ? step.entry.text || step.entry.mission
          : (step.summary ?? step.title)}
      </TraceNoteView>
    );

  return <TraceNoteView selectable>{step.text.trim() || "Nothing was kept."}</TraceNoteView>;
}

function Step({ step }: { readonly step: TraceStep }) {
  return (
    <TraceStepView
      title={step.title}
      summary={step.summary}
      icon={kindIcons[kindOf(step)]}
      state={step.status === "active" || step.status === "failed" ? step.status : "done"}
    >
      <StepDetails step={step} />
    </TraceStepView>
  );
}

export const WorkTrace = memo(function WorkTrace({
  activity,
}: {
  readonly activity: PrimaryActivity;
}) {
  const [open, setOpen] = useState(false);
  const view = agentTrace(activity);
  const live = view.outcome === "working" || view.outcome === "waiting";
  const elapsed = useElapsed(view.startedAt, live);

  return (
    <WorkTraceView
      outcome={
        view.outcome === "working" || view.outcome === "waiting" || view.outcome === "failed"
          ? view.outcome
          : "ended"
      }
      label={
        view.outcome === "waiting"
          ? "Waiting for your approval"
          : live
            ? `${view.current?.title ?? cookingPhrase(view.finished)} · ${elapsed}`
            : outcomeText(view)
      }
      thinking={live ? view.thinking?.slice(-240) : null}
      open={open}
      onToggle={() => setOpen((shown) => !shown)}
    >
      {open ? view.steps.map((step) => <Step key={step.id} step={step} />) : null}
    </WorkTraceView>
  );
});
