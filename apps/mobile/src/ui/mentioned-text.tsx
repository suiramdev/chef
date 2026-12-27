import {
  type MentionKind,
  payloadOf,
  sentMention,
  withoutAtSign,
} from "@chef/client-runtime/mentions";
import {
  botAvatar,
  defaultAgentName,
  type MentionTarget,
  type MessageAttachment,
  type PromptMention,
} from "@chef/domain";
import type { Snapshot } from "@chef/protocol";
import { Image } from "expo-image";
import type { ReactNode } from "react";
import { Platform, StyleSheet, View } from "react-native";

import { type Colors, fonts } from "../lib/theme";
import { AvatarImage } from "./avatar";
import { Icon, type IconName } from "./icon";
import { Txt } from "./text";

const kindIcons = {
  project: "folders",
  repository: "knowledge",
  folder: "folder-open",
  file: "file",
  skill: "ai",
  connector: "connector",
  mission: "chat",
  message: "reply",
  image: "add-image",
  agent: "agent",
  issue: "issue",
  "pull-request": "pull-request",
} as const satisfies Record<MentionKind, IconName>;

type ForgeItem = Extract<MentionTarget, { type: "forge-item" }>;

function forgeIcon({ kind, state, draft }: ForgeItem): { icon: IconName; tone: keyof Colors } {
  if (kind === "issue")
    return { icon: "issue", tone: state === "open" ? "added" : "mutedForeground" };

  if (state === "merged") return { icon: "git-merge", tone: "chart2" };
  if (state === "closed") return { icon: "pull-request-closed", tone: "destructive" };

  return { icon: "pull-request", tone: draft ? "mutedForeground" : "added" };
}

function mediaOf(target: MentionTarget, kind: MentionKind, snapshot: Snapshot | null): ReactNode {
  if (target.type === "pi") return null;
  if (target.type === "forge-item") return <Icon size={17} {...forgeIcon(target)} />;

  if (target.type === "bot") {
    const bot = snapshot?.bots.find(({ id }) => id === target.botId);

    if (bot?.image)
      return <Image source={{ uri: bot.image }} style={styles.portrait} contentFit="cover" />;

    if (bot) return <AvatarImage avatar={botAvatar(bot)} size={18} />;
  }

  return <Icon icon={kindIcons[kind]} size={17} />;
}

export function MentionedText({
  text,
  mentions,
  attachments,
  snapshot,
  renderAttachment,
}: {
  readonly text: string;
  readonly mentions: ReadonlyArray<PromptMention>;
  readonly attachments: ReadonlyArray<MessageAttachment>;
  readonly snapshot: Snapshot | null;
  readonly renderAttachment: (attachment: MessageAttachment) => ReactNode;
}) {
  const repositories = snapshot?.projects.flatMap((project) => project.repositories) ?? [];
  const parts: Array<ReactNode> = [];
  let cursor = 0;

  for (const { start, end, target } of mentions.toSorted((a, b) => a.start - b.start)) {
    if (start < cursor || end > text.length || start >= end) continue;
    if (start > cursor) parts.push(text.slice(cursor, start));
    cursor = end;

    const words = text.slice(start, end);
    const attachment =
      target.type === "attachment"
        ? attachments.find(({ id }) => id === target.attachmentId)
        : undefined;

    if (attachment) {
      parts.push(
        <View key={start} style={styles.attachment}>
          {renderAttachment(attachment)}
        </View>,
      );

      continue;
    }

    const mention = sentMention(target, words, repositories);
    const media = mediaOf(payloadOf(mention).target, mention.kind, snapshot);

    parts.push(
      <Txt key={start} style={styles.mention}>
        {media ? <View style={styles.media}>{media}</View> : null}
        {target.type === "pi" ? defaultAgentName : withoutAtSign(mention.label)}
        {mention.kind === "skill" ? <Txt> skill</Txt> : null}
      </Txt>,
    );
  }

  parts.push(text.slice(cursor));

  return <Txt>{parts}</Txt>;
}

const loweredToTextBaseline = (offset: number) =>
  Platform.OS === "web"
    ? ({ verticalAlign: "middle" } as const)
    : { transform: [{ translateY: offset }] };

const styles = StyleSheet.create({
  mention: { fontFamily: fonts.medium },
  media: { width: 21, height: 17, ...loweredToTextBaseline(2) },
  portrait: { width: 18, height: 18, borderRadius: 4 },
  attachment: loweredToTextBaseline(5),
});
