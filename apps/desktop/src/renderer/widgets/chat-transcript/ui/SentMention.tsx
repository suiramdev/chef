import { withoutAtSign } from "@chef/client-runtime/mentions";
import { defaultAgentName, type MentionTarget } from "@chef/domain";
import type { ComposerMentionData } from "@chef/ui/components/composer";

import { useDesktopState } from "../../../shared/api";
import { botAvatarById } from "../../../shared/ui/agent-avatar";
import { mentionIcon } from "../../../shared/ui/prompt-composer";
import { AgentMentionView, SentMentionView } from "./SentMentionView";

export function SentMention({ mention }: { mention: ComposerMentionData }) {
  return (
    <SentMentionView
      kind={mention.kind}
      label={mention.label}
      icon={mentionIcon(mention)}
      title={mention.title}
      description={mention.description}
    />
  );
}

type AgentTarget = Extract<MentionTarget, { type: "bot" } | { type: "pi" }>;

export function AgentMention({ target, text }: { target: AgentTarget; text: string }) {
  const { view } = useDesktopState();

  if (target.type === "pi") return <AgentMentionView name={defaultAgentName} />;

  const bots = view.status === "ready" ? view.snapshot.bots : [];
  const bot = bots.find((item) => item.id === target.botId);

  return (
    <AgentMentionView
      name={bot?.name ?? (withoutAtSign(text) || "Agent")}
      avatar={botAvatarById(bots, target.botId)}
      description={bot ? bot.title : view.status === "ready" ? "Deleted agent" : undefined}
    />
  );
}
