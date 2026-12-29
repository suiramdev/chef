import { botAvailableIn, defaultAgentName, isMissionUnread, piAvatar } from "@chef/domain";
import { useState } from "react";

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
import { Row } from "./list";
import {
  DeleteMissionsView,
  HandOffView,
  MissionMenuView,
  RenameMissionView,
} from "./mission-sheets-view";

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

  const typed = name ?? only?.mission.name ?? "";
  const archive = () => void run(setArchived(targets, true), "archive");

  return (
    <>
      <MissionMenuView
        open={sheet === "menu"}
        title={title}
        single={only !== undefined}
        unread={unread}
        canDelete={allows(environment, "admin")}
        extra={extra}
        onClose={close}
        onRename={() => onSheet("rename")}
        onToggleRead={() => void run(setRead(targets, unread), "other")}
        onHandOff={() => onSheet("hand-off")}
        onArchive={archive}
        onDelete={() => onSheet("delete")}
      />
      <RenameMissionView
        open={sheet === "rename"}
        name={typed}
        busy={busy}
        onClose={close}
        onName={setName}
        onSave={() => only && void run(renameMission(only, typed.trim()), "other")}
      />
      <HandOffView open={sheet === "hand-off"} onClose={close}>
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
      </HandOffView>
      <DeleteMissionsView
        open={sheet === "delete"}
        name={only?.mission.name}
        count={targets.length}
        worktrees={worktrees}
        server={environment?.label ?? "the server"}
        busy={busy}
        onClose={close}
        onDelete={() => void run(deleteMissions(targets), "delete")}
        onArchive={archive}
      />
    </>
  );
}
