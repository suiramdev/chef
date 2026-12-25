import { botAvailableIn, defaultAgentName, isMissionUnread, piAvatar } from "@chef/domain";
import { useState } from "react";
import { StyleSheet, View } from "react-native";

import type { EnvironmentView } from "../model/environments";
import { allows, liveBots } from "../model/use-environments";
import {
  deleteMissions,
  handOff,
  type MissionTarget,
  renameMission,
  setArchived,
  setRead,
} from "../model/use-mission-actions";
import { AvatarImage, BotAvatar } from "./avatar";
import { Button } from "./controls";
import { Field } from "./field";
import { Group, Note, Row } from "./list";
import { Sheet } from "./sheet";
import { Txt } from "./text";

export type MissionSheet = "menu" | "rename" | "hand-off" | "delete";

export function MissionSheets({
  sheet,
  environment,
  targets,
  onSheet,
  onDone,
  extra,
}: {
  readonly sheet: MissionSheet | null;
  readonly environment: EnvironmentView | null;
  readonly targets: ReadonlyArray<MissionTarget>;
  readonly onSheet: (sheet: MissionSheet | null) => void;
  readonly onDone?: (action: "archive" | "delete" | "other") => void;
  readonly extra?: React.ReactNode;
}) {
  const [name, setName] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const only = targets.length === 1 ? targets[0] : undefined;
  const title = only ? only.mission.name : `${targets.length} missions`;
  const close = () => {
    setName(null);
    onSheet(null);
  };

  const unread =
    only !== undefined && isMissionUnread(only.mission, environment?.snapshot?.threads ?? []);

  const run = async (work: Promise<boolean>, action: "archive" | "delete" | "other") => {
    setBusy(true);
    const done = await work;
    setBusy(false);

    if (!done) return;
    close();
    onDone?.(action);
  };

  const bots = liveBots(environment?.snapshot ?? null).filter((bot) =>
    targets.every(({ mission }) => botAvailableIn(bot, mission.projectId)),
  );

  const worktrees = targets.reduce(
    (count, { mission }) => count + (mission.mode === "worktree" ? mission.workspaces.length : 0),
    0,
  );

  return (
    <>
      <Sheet open={sheet === "menu"} title={title} onClose={close}>
        <Group>
          {only ? <Row icon="edit" title="Rename" onPress={() => onSheet("rename")} /> : null}
          {only ? (
            <Row
              icon={unread ? "message-done" : "unread"}
              title={unread ? "Mark as read" : "Mark as unread"}
              onPress={() => void run(setRead(targets, unread), "other")}
            />
          ) : null}
          <Row
            icon="handoff"
            title="Hand off"
            trail="forward"
            onPress={() => onSheet("hand-off")}
          />
          {extra}
        </Group>
        <View style={styles.gap} />
        <Group>
          <Row
            icon="archive"
            title="Archive"
            onPress={() => void run(setArchived(targets, true), "archive")}
          />
          {allows(environment, "admin") ? (
            <Row
              icon="delete"
              title="Delete"
              tone="destructive"
              onPress={() => onSheet("delete")}
            />
          ) : null}
        </Group>
      </Sheet>
      <Sheet
        open={sheet === "rename"}
        title="Rename mission"
        onClose={close}
        footer={
          <Button
            label="Save"
            busy={busy}
            disabled={(name ?? only?.mission.name ?? "").trim() === ""}
            onPress={() =>
              only && void run(renameMission(only, (name ?? only.mission.name).trim()), "other")
            }
          />
        }
      >
        <View style={styles.form}>
          <Field
            label="Name"
            autoFocus
            value={name ?? only?.mission.name ?? ""}
            onChangeText={setName}
            returnKeyType="done"
          />
        </View>
      </Sheet>
      <Sheet open={sheet === "hand-off"} title="Hand off to" onClose={close}>
        <Group>
          <Row
            media={<AvatarImage avatar={piAvatar} size={32} />}
            title={defaultAgentName}
            detail="No specialist"
            trail={only && only.mission.ownerBotId === null ? "check" : undefined}
            onPress={() => void run(handOff(targets, null), "other")}
          />
          {bots.map((bot) => (
            <Row
              key={bot.id}
              media={<BotAvatar bot={bot} size={32} />}
              title={bot.name}
              detail={bot.title}
              trail={only?.mission.ownerBotId === bot.id ? "check" : undefined}
              onPress={() => void run(handOff(targets, bot.id), "other")}
            />
          ))}
        </Group>
        <Note>The new owner answers in the mission from now on.</Note>
      </Sheet>
      <Sheet
        open={sheet === "delete"}
        title={only ? `Delete “${only.mission.name}”?` : `Delete ${targets.length} missions?`}
        onClose={close}
        footer={
          <>
            <Button
              label="Delete permanently"
              tone="destructive"
              busy={busy}
              onPress={() => void run(deleteMissions(targets), "delete")}
            />
            <Button
              label="Archive instead"
              tone="secondary"
              disabled={busy}
              onPress={() => void run(setArchived(targets, true), "archive")}
            />
          </>
        }
      >
        <Txt tone="mutedForeground" style={styles.words}>
          {worktrees > 0
            ? `Deletes the conversations and any uncommitted changes in ${worktrees === 1 ? "the worktree" : `the ${worktrees} worktrees`} Chef created.`
            : "Deletes the conversations."}{" "}
          Branches stay on {environment?.label ?? "the server"}. This can’t be undone.
        </Txt>
      </Sheet>
    </>
  );
}

const styles = StyleSheet.create({
  gap: { height: 12 },
  form: { paddingHorizontal: 16, paddingVertical: 4 },
  words: { paddingHorizontal: 20, paddingBottom: 12 },
});
