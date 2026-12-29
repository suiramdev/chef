import type { ReactNode } from "react";
import { ScrollView } from "react-native";

import { Empty } from "../ui/feedback";
import { PlainRows, Row, SectionHeader } from "../ui/list";
import { RunStateView, type RunStatus } from "../ui/transcript-view";

export function NoActivityView() {
  return (
    <Empty
      icon="subagent"
      title="Nothing handed off yet"
      detail="Sub-agents and missions the agent starts show up here."
    />
  );
}

export function RunRowView({
  kind,
  title,
  status,
  onOpen,
}: {
  readonly kind: "subagent" | "handoff";
  readonly title: string;
  readonly status: RunStatus;
  readonly onOpen: () => void;
}) {
  return (
    <Row
      icon={kind}
      title={title}
      control={<RunStateView status={status} />}
      trail="forward"
      onPress={onOpen}
    />
  );
}

export function StartedMissionView({
  name,
  status,
  onOpen,
}: {
  readonly name?: string;
  readonly status?: RunStatus;
  readonly onOpen?: () => void;
}) {
  return (
    <Row
      icon="git-fork"
      title={name ?? "Deleted mission"}
      control={status ? <RunStateView status={status} /> : undefined}
      trail={onOpen ? "open" : undefined}
      onPress={onOpen}
    />
  );
}

export function WorkSectionView({
  title,
  count,
  children,
}: {
  readonly title: string;
  readonly count: number;
  readonly children: ReactNode;
}) {
  return (
    <>
      <SectionHeader title={title} count={count} />
      <PlainRows>{children}</PlainRows>
    </>
  );
}

export function MissionActivityView({ children }: { readonly children: ReactNode }) {
  return <ScrollView>{children}</ScrollView>;
}
