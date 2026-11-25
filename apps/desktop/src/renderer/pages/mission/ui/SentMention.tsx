import { IconAgent } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconAgent";
import { IconArrowShareLeft } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconArrowShareLeft";
import { IconBubbleText } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconBubbleText";
import { IconFileText } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconFileText";
import { IconFolder1 } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconFolder1";
import { IconFolderOpen } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconFolderOpen";
import { IconImages1 } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconImages1";
import { IconSparklesTwo } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconSparklesTwo";
import { botAvatar, defaultAgentName, piAvatar, type MentionTarget } from "@chef/domain";
import type { ComposerMentionData } from "@chef/ui/components/composer";
import { MessageMention } from "@chef/ui/components/message-mention";
import type { ReactNode } from "react";

import { useDesktopState } from "../../../shared/api";
import { AgentAvatar } from "../../../shared/ui/agent-avatar";

const kindIcons: Record<ComposerMentionData["kind"], ReactNode> = {
  repository: <IconFolder1 />,
  folder: <IconFolderOpen />,
  file: <IconFileText />,
  skill: <IconSparklesTwo />,
  mission: <IconBubbleText />,
  message: <IconArrowShareLeft />,
  image: <IconImages1 />,
  agent: <IconAgent />,
};

export function SentMention({ mention }: { mention: ComposerMentionData }) {
  return (
    <MessageMention
      data-kind={mention.kind}
      icon={kindIcons[mention.kind]}
      title={mention.title}
      description={mention.description}
    >
      {mention.label.replace(/^@/, "")}
      {mention.kind === "skill" ? <span className="font-normal"> skill</span> : null}
    </MessageMention>
  );
}

type AgentTarget = Extract<MentionTarget, { type: "bot" } | { type: "pi" }>;

// SAFETY: an agent mention shows who the agent is now, so a renamed agent reads under its current name; a deleted one keeps the name it was sent with.
export function AgentMention({ target, text }: { target: AgentTarget; text: string }) {
  const { view } = useDesktopState();

  if (target.type === "pi")
    return (
      <MessageMention
        data-kind="agent"
        avatar={<AgentAvatar avatar={piAvatar} className="size-full" />}
        title={defaultAgentName}
        description="Default agent"
      >
        {defaultAgentName}
      </MessageMention>
    );

  const bots = view.status === "ready" ? view.snapshot.bots : [];
  const bot = bots.find((item) => item.id === target.botId);
  const name = bot?.name ?? (text.replace(/^@/, "") || "Agent");

  return (
    <MessageMention
      data-kind="agent"
      avatar={
        <AgentAvatar
          avatar={botAvatar(bot ?? { id: target.botId, avatar: null })}
          className="size-full"
        />
      }
      title={name}
      description={bot ? bot.title : view.status === "ready" ? "Deleted agent" : undefined}
    >
      {name}
    </MessageMention>
  );
}
