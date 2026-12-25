import { piAvatar } from "@chef/domain";

import { AgentAvatar, botAvatarById } from "../ui/agent-avatar";
import { liveData } from "./live-data";

const { useSnapshots } = liveData("");

export function PluginAgentAvatar({
  agentId,
  className = "inline-block size-6 shrink-0",
  ...props
}: {
  agentId: string | null;
  className?: string;
}) {
  const agents = useSnapshots().flatMap(({ bots }) => bots);

  return (
    <span {...props} className={className}>
      <AgentAvatar
        avatar={agentId === null ? piAvatar : botAvatarById(agents, agentId)}
        className="size-full"
      />
    </span>
  );
}
