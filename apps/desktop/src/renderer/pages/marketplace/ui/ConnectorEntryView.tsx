import { Button } from "@chef/ui/components/button";
import { Spinner } from "@chef/ui/components/spinner";
import { IconAdd } from "@pixilui/icons/react/add";
import { IconArrowUpRight } from "@pixilui/icons/react/arrow-up-right";
import { IconCheck } from "@pixilui/icons/react/check";
import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";

import { ConnectorIcon, EntryRow } from "./MarketplaceLayout";

export function ConnectorEntryView({
  slug,
  logo,
  name,
  description,
  children,
}: {
  slug: string;
  logo: string | undefined;
  name: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <EntryRow
      media={<ConnectorIcon logo={logo} />}
      name={name}
      description={description}
      link={(label, className) => (
        <Link to="/marketplace/connectors/$slug" params={{ slug }} className={className}>
          {label}
        </Link>
      )}
    >
      {children}
    </EntryRow>
  );
}

export function ReviewConnectorUpdate({ slug, name }: { slug: string; name: string }) {
  return (
    <Button
      variant="secondary"
      size="sm"
      nativeButton={false}
      aria-label={`Review the ${name} update`}
      render={<Link to="/marketplace/connectors/$slug" params={{ slug }} />}
    >
      Review update
    </Button>
  );
}

export function ConnectorActionView({
  name,
  state,
  signInUrl,
  offline,
  onSignIn,
  onRetry,
  onConnect,
}: {
  name: string;
  state:
    | "off"
    | "connected"
    | "waiting-for-sign-in"
    | "connecting"
    | "sign-in-required"
    | "failed"
    | "not-connected";
  signInUrl?: string;
  offline: boolean;
  onSignIn(): void;
  onRetry(): void;
  onConnect(): void;
}) {
  if (state === "off") return <span className="px-1.5 text-xs text-muted-foreground">Off</span>;

  if (state === "connected")
    return (
      <span className="flex h-7 items-center gap-1 px-1.5 text-xs text-muted-foreground">
        <IconCheck aria-hidden="true" className="size-4 text-gain" />
        Connected
      </span>
    );

  if (state === "waiting-for-sign-in")
    return (
      <Button
        variant="outline"
        size="sm"
        nativeButton={false}
        aria-label={`Open the ${name} sign-in page`}
        render={<a href={signInUrl} target="_blank" rel="noreferrer" />}
      >
        Finish sign-in
        <IconArrowUpRight data-icon="inline-end" aria-hidden="true" />
      </Button>
    );

  if (state === "connecting")
    return (
      <Button type="button" variant="outline" size="sm" disabled aria-busy>
        <Spinner data-icon="inline-start" aria-hidden />
        Connecting…
      </Button>
    );

  if (state === "sign-in-required")
    return (
      <Button
        type="button"
        variant="secondary"
        size="sm"
        disabled={offline}
        aria-label={`Sign in to ${name}`}
        onClick={onSignIn}
      >
        Sign in
      </Button>
    );

  if (state === "failed")
    return (
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={offline}
        aria-label={`Try ${name} again`}
        onClick={onRetry}
      >
        Try again
      </Button>
    );

  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      disabled={offline}
      aria-label={`Connect ${name}`}
      onClick={onConnect}
    >
      <IconAdd data-icon="inline-start" aria-hidden="true" />
      Connect
    </Button>
  );
}
