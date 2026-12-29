import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";

import { Button } from "../ui/controls";
import { Banner, Empty } from "../ui/feedback";
import { Group, Row, SectionHeader } from "../ui/list";
import { goBack, NavBar, Screen } from "../ui/screen";
import { Sheet } from "../ui/sheet";
import { Txt } from "../ui/text";

const modes = [
  {
    id: "worktree",
    label: "New worktree",
    detail: "Its own copy and branch. Nothing else changes.",
  },
  { id: "branch", label: "Existing branch", detail: "A worktree on a branch you pick" },
  {
    id: "checkout",
    label: "Existing checkout",
    detail: "Works in the folder already open on the server",
  },
] as const;

export type WorkspaceMode = (typeof modes)[number]["id"];

export function NoServerView({ onAdd }: { readonly onAdd: () => void }) {
  return (
    <Screen modal header={<NavBar title="New mission" close />}>
      <Empty
        icon="server"
        title="No server yet"
        detail="Pair this phone with a computer running Chef first."
        action={<Button label="Add a server" onPress={onAdd} />}
      />
    </Screen>
  );
}

export function NewMissionView({
  headline,
  server,
  connected,
  allowed,
  project,
  projectIcon,
  mode,
  onServer,
  onProject,
  onWorkspace,
  composer,
  branches,
  sheets,
}: {
  readonly headline: string;
  readonly server: string;
  readonly connected: boolean;
  readonly allowed: boolean;
  readonly project: string | null;
  readonly projectIcon: ReactNode;
  readonly mode: WorkspaceMode;
  readonly onServer?: () => void;
  readonly onProject: () => void;
  readonly onWorkspace?: () => void;
  readonly composer: ReactNode;
  readonly branches?: ReactNode;
  readonly sheets?: ReactNode;
}) {
  return (
    <Screen modal header={<NavBar title="New mission" close onBack={() => goBack()} />}>
      <Txt variant="display" accessibilityRole="header" style={styles.headline}>
        {headline}?
      </Txt>
      {connected ? null : (
        <View style={styles.banner}>
          <Banner
            icon="server-off"
            title={`${server} isn’t connected`}
            detail="Pick another server, or wait for this one."
          />
        </View>
      )}
      {connected && !allowed ? (
        <View style={styles.banner}>
          <Banner
            icon="lock"
            title="This phone can only read"
            detail={`Pair it again with Operate access to start missions on ${server}.`}
          />
        </View>
      ) : null}
      {composer}
      <View style={styles.gap} />
      <Group>
        {onServer ? (
          <Row icon="laptop" title="Server" value={server} trail="choose" onPress={onServer} />
        ) : null}
        <Row
          media={projectIcon}
          title="Project"
          value={project ?? "No project"}
          trail="choose"
          onPress={onProject}
        />
        {onWorkspace ? (
          <Row
            icon="git-branch"
            title="Workspace"
            value={modes.find(({ id }) => id === mode)?.label}
            trail="choose"
            onPress={onWorkspace}
          />
        ) : null}
        {branches}
      </Group>
      {sheets}
    </Screen>
  );
}

export function BranchRowView({
  title,
  branch,
  onPress,
}: {
  readonly title: string;
  readonly branch: string;
  readonly onPress: () => void;
}) {
  return (
    <Row
      title={title}
      media={<View style={styles.indent} />}
      value={branch}
      trail="choose"
      onPress={onPress}
    />
  );
}

export function WorkspaceSheet({
  open,
  mode,
  onClose,
  onMode,
}: {
  readonly open: boolean;
  readonly mode: WorkspaceMode;
  readonly onClose: () => void;
  readonly onMode: (mode: WorkspaceMode) => void;
}) {
  return (
    <Sheet open={open} title="Workspace" onClose={onClose}>
      <Group>
        {modes.map(({ id, label, detail }) => (
          <Row
            key={id}
            title={label}
            detail={detail}
            trail={mode === id ? "check" : undefined}
            onPress={() => onMode(id)}
          />
        ))}
      </Group>
      <SectionHeader title="" />
    </Sheet>
  );
}

const styles = StyleSheet.create({
  headline: { paddingHorizontal: 16, paddingTop: 8, paddingBottom: 12 },
  banner: { paddingHorizontal: 16, paddingBottom: 8 },
  gap: { height: 14 },
  indent: { width: 22 },
});
