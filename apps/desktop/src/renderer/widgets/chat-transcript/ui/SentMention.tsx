import { withoutAtSign } from "@chef/client-runtime/mentions";
import { defaultAgentName, type MentionTarget } from "@chef/domain";
import type { ComposerMentionData } from "@chef/ui/components/composer";
import { MessageMention } from "@chef/ui/components/message-mention";
import { IconAddImage } from "@pixilui/icons/react/add-image";
import { IconAgent } from "@pixilui/icons/react/agent";
import { IconAi } from "@pixilui/icons/react/ai";
import { IconChat } from "@pixilui/icons/react/chat";
import { IconConnector } from "@pixilui/icons/react/connector";
import { IconFile } from "@pixilui/icons/react/file";
import { IconFolderOpen } from "@pixilui/icons/react/folder-open";
import { IconFolders } from "@pixilui/icons/react/folders";
import { IconIssue } from "@pixilui/icons/react/issue";
import { IconKnowledge } from "@pixilui/icons/react/knowledge";
import { IconPullRequest } from "@pixilui/icons/react/pull-request";
import { IconReply } from "@pixilui/icons/react/reply";
import type { ReactNode } from "react";

import { useDesktopState } from "../../../shared/api";
import { AgentAvatar, botAvatarById } from "../../../shared/ui/agent-avatar";
import { mentionIcon } from "../../../shared/ui/prompt-composer";

const kindIcons: Record<ComposerMentionData["kind"], ReactNode> = {
  project: <IconFolders />,
  repository: <IconKnowledge />,
  folder: <IconFolderOpen />,
  file: <IconFile />,
  skill: <IconAi />,
  connector: <IconConnector />,
  mission: <IconChat />,
  message: <IconReply />,
  image: <IconAddImage />,
  agent: <IconAgent />,
  issue: <IconIssue />,
  "pull-request": <IconPullRequest />,
};

export function SentMention({ mention }: { mention: ComposerMentionData }) {
  return (
    <MessageMention
      data-kind={mention.kind}
      icon={mentionIcon(mention) ?? kindIcons[mention.kind]}
      title={mention.title}
      description={mention.description}
    >
      {withoutAtSign(mention.label)}
      {mention.kind === "skill" ? <span className="font-normal"> skill</span> : null}
    </MessageMention>
  );
}

type AgentTarget = Extract<MentionTarget, { type: "bot" } | { type: "pi" }>;

export function AgentMention({ target, text }: { target: AgentTarget; text: string }) {
  const { view } = useDesktopState();

  if (target.type === "pi")
    return (
      <MessageMention data-kind="agent" title={defaultAgentName}>
        {defaultAgentName}
      </MessageMention>
    );

  const bots = view.status === "ready" ? view.snapshot.bots : [];
  const bot = bots.find((item) => item.id === target.botId);
  const name = bot?.name ?? (withoutAtSign(text) || "Agent");

  return (
    <MessageMention
      data-kind="agent"
      avatar={<AgentAvatar avatar={botAvatarById(bots, target.botId)} className="size-full" />}
      title={name}
      description={bot ? bot.title : view.status === "ready" ? "Deleted agent" : undefined}
    >
      {name}
    </MessageMention>
  );
}
