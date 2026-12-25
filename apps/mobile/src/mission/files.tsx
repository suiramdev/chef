import type { Mission, Project } from "@chef/domain";
import { router } from "expo-router";
import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";

import { themed } from "../lib/theme";
import type { EnvironmentView } from "../model/environments";
import { forget, useRemote } from "../model/remote";
import { allows, environmentParam } from "../model/use-environments";
import { Button, Chip, ChipStrip, IconButton, Spinner } from "../ui/controls";
import { Empty } from "../ui/feedback";
import { Icon } from "../ui/icon";
import { Txt } from "../ui/text";

type Where = {
  readonly environment: EnvironmentView;
  readonly missionId: string;
  readonly repositoryId: string;
};

function Folder({
  path,
  depth,
  ...where
}: Where & { readonly path: string; readonly depth: number }) {
  const styles = useStyles();
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const { environment, missionId, repositoryId } = where;
  const remote = useRemote(
    environment.key,
    { type: "list-workspace-directory", missionId, repositoryId, path },
    "workspace-directory",
  );

  const entries = (remote.value?.entries ?? []).toSorted(
    (left, right) =>
      Number(right.kind === "folder") - Number(left.kind === "folder") ||
      left.name.localeCompare(right.name),
  );

  const indent = { paddingLeft: 16 + depth * 20 };

  if (remote.error && !remote.value)
    return (
      <View style={[styles.row, indent]}>
        <Txt variant="small" tone="removed" style={styles.fill}>
          {remote.error}
        </Txt>
        <Button
          label="Try again"
          size="sm"
          tone="secondary"
          onPress={() => void remote.refresh()}
        />
      </View>
    );

  if (!remote.value)
    return (
      <View style={[styles.row, indent]}>
        <Spinner />
      </View>
    );

  if (entries.length === 0)
    return (
      <View style={[styles.row, indent]}>
        <Txt variant="small" tone="mutedForeground">
          {path === "" ? "This workspace is empty." : "Empty folder"}
        </Txt>
      </View>
    );

  return entries.map((entry) => {
    const full = path === "" ? entry.name : `${path}/${entry.name}`;
    const folder = entry.kind === "folder";
    const shown = open.has(entry.name);

    return (
      <View key={entry.name}>
        <Pressable
          accessibilityRole="button"
          accessibilityState={folder ? { expanded: shown } : undefined}
          onPress={() => {
            if (!folder) {
              router.push({
                pathname: "/env/[environmentId]/mission/[missionId]/file",
                params: {
                  environmentId: environmentParam(environment),
                  missionId,
                  repositoryId,
                  path: full,
                },
              });

              return;
            }

            const next = new Set(open);

            if (!next.delete(entry.name)) next.add(entry.name);
            setOpen(next);
          }}
          style={({ pressed }) => [styles.row, indent, pressed && styles.pressed]}
        >
          <Icon icon={folder ? "folder-open" : "file"} size={20} tone="mutedForeground" />
          <Txt numberOfLines={1} style={styles.fill}>
            {entry.name}
          </Txt>
          {folder ? (
            <Icon icon={shown ? "disclosure" : "forward"} size={15} tone="mutedForeground" />
          ) : null}
        </Pressable>
        {folder && shown ? <Folder path={full} depth={depth + 1} {...where} /> : null}
      </View>
    );
  });
}

export function MissionFilesTab({
  environment,
  mission,
  project,
}: {
  readonly environment: EnvironmentView;
  readonly mission: Mission;
  readonly project: Project | null;
}) {
  const styles = useStyles();
  const [chosen, setChosen] = useState<string | null>(null);
  const [reading, setReading] = useState(0);
  const active =
    mission.workspaces.find((workspace) => workspace.repositoryId === chosen) ??
    mission.workspaces[0];

  const nameOf = (repositoryId: string) =>
    project?.repositories.find((repository) => repository.id === repositoryId)?.name ??
    "Repository";

  if (!active)
    return (
      <Empty icon="files" title="No files yet" detail="This mission has no repository to open." />
    );

  if (!allows(environment, "operate"))
    return (
      <Empty
        icon="lock"
        title="This phone can’t open files"
        detail="Pair it again with Operate access."
      />
    );

  return (
    <ScrollView contentContainerStyle={styles.content}>
      {mission.workspaces.length > 1 ? (
        <ChipStrip>
          {mission.workspaces.map(({ repositoryId }) => (
            <Chip
              key={repositoryId}
              label={nameOf(repositoryId)}
              active={repositoryId === active.repositoryId}
              onPress={() => setChosen(repositoryId)}
            />
          ))}
        </ChipStrip>
      ) : null}
      <View style={styles.head}>
        <Txt variant="mono" style={styles.fill}>
          {nameOf(active.repositoryId)}
        </Txt>
        <IconButton
          icon="regenerate"
          label="Refresh files"
          onPress={() => {
            forget(`${environment.key} {"type":"list-workspace-directory"`);
            setReading((count) => count + 1);
          }}
        />
      </View>
      <Folder
        key={`${active.repositoryId}:${reading}`}
        environment={environment}
        missionId={mission.id}
        repositoryId={active.repositoryId}
        path=""
        depth={0}
      />
    </ScrollView>
  );
}

const useStyles = themed((colors) =>
  StyleSheet.create({
    fill: { flex: 1, minWidth: 0 },
    content: { paddingBottom: 40 },
    head: { flexDirection: "row", alignItems: "center", paddingLeft: 16, paddingRight: 8 },
    row: { minHeight: 46, paddingRight: 16, flexDirection: "row", alignItems: "center", gap: 10 },
    pressed: { backgroundColor: colors.hover },
  }),
);
