import { Button } from "@chef/ui/components/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@chef/ui/components/empty";
import { LoadingText } from "@chef/ui/components/spinner";
import { Link } from "@tanstack/react-router";

export function MissionUnavailableView({
  title,
  description,
  onRetry,
}: {
  title: string;
  description: string;
  onRetry?(): void;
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
        {onRetry && (
          <Button type="button" onClick={onRetry}>
            Try again
          </Button>
        )}
        <Button variant="outline" render={<Link to="/settings/connections" />}>
          Connections settings
        </Button>
      </EmptyContent>
    </Empty>
  );
}

export function MissionConnectingView({ server }: { server: string }) {
  return (
    <div role="status" className="flex items-center justify-center p-6">
      <LoadingText>Connecting to {server}…</LoadingText>
    </div>
  );
}
