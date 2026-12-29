import { withoutAtSign } from "@chef/client-runtime/mentions";
import type { AgentAvatarId } from "@chef/domain";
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

import { AgentAvatar } from "../../../shared/ui/agent-avatar";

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

export function SentMentionView({
  kind,
  label,
  icon,
  title,
  description,
}: {
  kind: ComposerMentionData["kind"];
  label: string;
  icon?: ReactNode;
  title?: string;
  description?: string;
}) {
  return (
    <MessageMention
      data-kind={kind}
      icon={icon ?? kindIcons[kind]}
      title={title}
      description={description}
    >
      {withoutAtSign(label)}
      {kind === "skill" ? <span className="font-normal"> skill</span> : null}
    </MessageMention>
  );
}

export function AgentMentionView({
  name,
  avatar,
  description,
}: {
  name: string;
  avatar?: AgentAvatarId;
  description?: string;
}) {
  return (
    <MessageMention
      data-kind="agent"
      avatar={avatar && <AgentAvatar avatar={avatar} className="size-full" />}
      title={name}
      description={description}
    >
      {name}
    </MessageMention>
  );
}
