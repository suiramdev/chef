import { ThinkingShimmer } from "@chef/ui/agentui/thinking-shimmer";
import { Button } from "@chef/ui/components/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@chef/ui/components/empty";
import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { toast } from "sonner";

import { desktop, userMessage } from "../shared/api";
import { ServerScope } from "../shared/ui/server-scope";
import { useServerOf } from "./ServerScope";

function Unavailable({
  title,
  description,
  serverId,
}: {
  title: string;
  description: string;
  serverId?: string;
}) {
  return (
    <Empty role="region" aria-labelledby="mission-server-title">
      <EmptyHeader>
        <EmptyTitle>
          <h1 id="mission-server-title">{title}</h1>
        </EmptyTitle>
        <EmptyDescription>{description}</EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        {serverId && (
          <Button
            type="button"
            onClick={() =>
              void desktop
                .retryServer(serverId)
                .catch((cause: unknown) => toast.error(userMessage(cause)))
            }
          >
            Try again
          </Button>
        )}
        <Button variant="outline" render={<Link to="/settings/servers" />}>
          Servers settings
        </Button>
      </EmptyContent>
    </Empty>
  );
}

export function RemoteMissionPage({
  missionId,
  children,
}: {
  missionId: string;
  children: ReactNode;
}) {
  const server = useServerOf(missionId);

  if (server === null) return children;

  if (server === undefined)
    return (
      <Unavailable
        title="Mission not found"
        description="This Mission's server isn't in Chef anymore. Add the server again in Settings to reach its Missions."
      />
    );

  const { info } = server;

  if (info.status === "off")
    return (
      <Unavailable
        title={`${info.name} is off`}
        description="Turn the server on in Settings to open its Missions."
      />
    );

  if (info.status === "incompatible" || info.status === "refused")
    return (
      <Unavailable
        title={`Chef can't open Missions on ${info.name}`}
        description={info.detail ?? "Check the server in Settings."}
      />
    );

  if (server.snapshot === null)
    return info.status === "connecting" ? (
      <div role="status" className="flex items-center justify-center p-6">
        <ThinkingShimmer>Connecting to {info.name}…</ThinkingShimmer>
      </div>
    ) : (
      <Unavailable
        title={`${info.name} is offline`}
        description={info.detail ?? "Chef can't reach this server."}
        serverId={info.id}
      />
    );

  return <ServerScope server={server}>{children}</ServerScope>;
}
