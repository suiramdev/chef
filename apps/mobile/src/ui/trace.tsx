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
import { Pressable, StyleSheet, View } from "react-native";

import { fonts, themed } from "../lib/theme";
import { Spinner } from "./controls";
import { Icon, type IconName } from "./icon";
import { Txt } from "./text";

const kindIcons = {
  thought: "reasoning",
  narration: "note",
  effort: "gauge",
  sent: "message-done",
  steered: "steer-agent",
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

function Block({ label, text }: { readonly label: string; readonly text: string }) {
  const styles = useStyles();

  return (
    <View style={styles.block}>
      <Txt variant="caption" tone="mutedForeground">
        {label}
      </Txt>
      <Txt variant="mono" selectable numberOfLines={40}>
        {text}
      </Txt>
    </View>
  );
}

function StepDetails({ step }: { readonly step: TraceStep }) {
  if (step.kind === "tool") {
    if (step.tool === "message")
      return <Block label={`To ${step.recipient ?? "another agent"}`} text={step.message ?? ""} />;

    return (
      <>
        {step.command ? (
          <Block label="Command" text={step.command} />
        ) : step.input ? (
          <Block label="Input" text={step.input} />
        ) : null}
        <Block
          label={step.status === "failed" ? "Error" : "Output"}
          text={step.output?.trim() || (step.note ?? "No output")}
        />
      </>
    );
  }

  if (step.kind === "effort")
    return (
      <Txt variant="small" tone="mutedForeground">
        {effortStepText(step.change)}
      </Txt>
    );

  if (step.kind === "entry")
    return (
      <Txt variant="small" tone="mutedForeground" selectable>
        {step.entry.kind === "delegation"
          ? step.entry.text || step.entry.mission
          : (step.summary ?? step.title)}
      </Txt>
    );

  return (
    <Txt variant="small" tone="mutedForeground" selectable>
      {step.text.trim() || "Nothing was kept."}
    </Txt>
  );
}

function Step({ step }: { readonly step: TraceStep }) {
  const styles = useStyles();
  const [open, setOpen] = useState(false);
  const active = step.status === "active";

  return (
    <View>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        hitSlop={4}
        onPress={() => setOpen((shown) => !shown)}
        style={styles.step}
      >
        <View style={styles.stepIcon}>
          {active ? (
            <Spinner size={15} />
          ) : (
            <Icon
              icon={step.status === "failed" ? "warning" : kindIcons[kindOf(step)]}
              size={17}
              tone={step.status === "failed" ? "removed" : "mutedForeground"}
            />
          )}
        </View>
        <View style={styles.fill}>
          <Txt variant="small" style={styles.stepTitle}>
            {step.title}
          </Txt>
          {step.summary && !open ? (
            <Txt variant="caption" tone="mutedForeground" numberOfLines={2}>
              {step.summary}
            </Txt>
          ) : null}
        </View>
      </Pressable>
      {open ? (
        <View style={styles.details}>
          <StepDetails step={step} />
        </View>
      ) : null}
    </View>
  );
}

export const WorkTrace = memo(function WorkTrace({
  activity,
}: {
  readonly activity: PrimaryActivity;
}) {
  const styles = useStyles();
  const [open, setOpen] = useState(false);
  const view = agentTrace(activity);
  const live = view.outcome === "working" || view.outcome === "waiting";
  const elapsed = useElapsed(view.startedAt, live);

  return (
    <View>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityHint="Shows each step"
        onPress={() => setOpen((shown) => !shown)}
        style={styles.summary}
      >
        {view.outcome === "working" ? (
          <Spinner size={15} />
        ) : view.outcome === "waiting" ? (
          <Icon icon="hourglass" size={16} tone="modified" />
        ) : view.outcome === "failed" ? (
          <Icon icon="warning" size={16} tone="removed" />
        ) : null}
        <Txt
          variant="small"
          tone={
            view.outcome === "waiting"
              ? "modified"
              : view.outcome === "failed"
                ? "removed"
                : "mutedForeground"
          }
          numberOfLines={1}
          style={styles.shrink}
        >
          {view.outcome === "waiting"
            ? "Waiting for your approval"
            : live
              ? `${view.current?.title ?? cookingPhrase(view.finished)} · ${elapsed}`
              : outcomeText(view)}
        </Txt>
        <Icon icon={open ? "disclosure" : "forward"} size={15} tone="mutedForeground" />
      </Pressable>
      {live && !open && view.thinking ? (
        <Txt variant="caption" tone="mutedForeground" numberOfLines={2} style={styles.thinking}>
          {view.thinking.slice(-240)}
        </Txt>
      ) : null}
      {open ? (
        <View style={styles.steps}>
          {view.steps.map((step) => (
            <Step key={step.id} step={step} />
          ))}
        </View>
      ) : null}
    </View>
  );
});

const useStyles = themed((colors) =>
  StyleSheet.create({
    fill: { flex: 1, minWidth: 0 },
    shrink: { flexShrink: 1 },
    summary: { minHeight: 36, flexDirection: "row", alignItems: "center", gap: 7 },
    thinking: { fontStyle: "italic", paddingBottom: 4 },
    steps: {
      marginLeft: 7,
      marginTop: 2,
      marginBottom: 10,
      paddingLeft: 14,
      borderLeftWidth: 1,
      borderLeftColor: colors.border,
      gap: 10,
    },
    step: { flexDirection: "row", gap: 9 },
    stepIcon: { width: 18, height: 20, alignItems: "center", justifyContent: "center" },
    stepTitle: { fontFamily: fonts.medium },
    details: { paddingLeft: 27, paddingTop: 6, gap: 6 },
    block: {
      padding: 10,
      gap: 2,
      borderRadius: 10,
      backgroundColor: colors.active,
    },
  }),
);
