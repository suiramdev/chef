import { botAvatarById } from "../ui/agent-avatar";
import { liveData } from "./live-data";
import { PluginAgentAvatarView } from "./PluginAgentAvatarView";

export function PluginAgentAvatar({
  agentId,
  className = "inline-block size-6 shrink-0",
  ...props
}: {
  agentId: string | null;
  className?: string;
}) {
  const agents = liveData.useSnapshots().flatMap(({ bots }) => bots);

  if (agentId === null) return null;

  return (
    <PluginAgentAvatarView
      {...props}
      avatar={botAvatarById(agents, agentId)}
      className={className}
    />
  );
}
