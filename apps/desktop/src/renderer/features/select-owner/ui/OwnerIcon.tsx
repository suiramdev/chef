import { IconCircleDashed } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconCircleDashed";
import { botAvatar, type Bot } from "@chef/domain";

import { AgentAvatarBadge } from "../../../shared/ui/agent-avatar";

export function OwnerIcon({
  owner,
  className,
}: {
  owner: Pick<Bot, "id" | "avatar"> | undefined;
  className: string;
}) {
  return owner ? (
    <AgentAvatarBadge avatar={botAvatar(owner)} className={className} />
  ) : (
    <IconCircleDashed aria-hidden="true" className={className} />
  );
}
