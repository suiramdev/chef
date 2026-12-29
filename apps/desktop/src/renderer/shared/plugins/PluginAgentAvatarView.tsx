import type { AgentAvatarId } from "@chef/domain";

import { AgentAvatar } from "../ui/agent-avatar";

export function PluginAgentAvatarView({
  avatar,
  className,
  ...props
}: {
  avatar: AgentAvatarId;
  className: string;
}) {
  return (
    <span {...props} className={className}>
      <AgentAvatar avatar={avatar} className="size-full" />
    </span>
  );
}
