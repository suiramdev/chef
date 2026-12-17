import { type Bot, noAgentLabel } from "@chef/domain";
import { ComposerControl } from "@chef/ui/components/composer";
import { Link } from "@tanstack/react-router";

import { OwnerIcon } from "./OwnerIcon";

export function MissionOwner({
  owner,
}: {
  owner: Pick<Bot, "id" | "name" | "avatar"> | undefined;
}) {
  return owner ? (
    <ComposerControl
      render={<Link to="/agents/$agentId" params={{ agentId: owner.id }} />}
      icon={<OwnerIcon owner={owner} className="size-5" />}
      aria-label={`Agent: ${owner.name}`}
      title={`${owner.name} answers in this mission`}
    >
      {owner.name}
    </ComposerControl>
  ) : (
    <ComposerControl
      render={<span role="img" />}
      icon={<OwnerIcon owner={undefined} className="size-5" />}
      aria-label={`Agent: ${noAgentLabel}`}
      title="No agent owns this mission"
    >
      {noAgentLabel}
    </ComposerControl>
  );
}
