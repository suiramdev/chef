import { IconArrowLeft } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconArrowLeft";
import { IconArrowUpCircle } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconArrowUpCircle";
import { IconCheckmark1Small } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconCheckmark1Small";
import { IconPlugin1 } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconPlugin1";
import { IconPlusSmall } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconPlusSmall";
import type { AgentAvatarId, MarketplaceConnector } from "@chef/domain";
import { Alert, AlertAction, AlertDescription, AlertTitle } from "@chef/ui/components/alert";
import { Button } from "@chef/ui/components/button";
import { Skeleton } from "@chef/ui/components/skeleton";
import { Spinner } from "@chef/ui/components/spinner";
import { Elevated } from "@chef/ui/fluid/elevated";
import { useId, type ReactElement, type ReactNode } from "react";

import { AgentAvatarBadge } from "../../../shared/ui/agent-avatar";
import { connectorLogo, type packIcon } from "../config/icons";
import type { Resource } from "../model/store";

export function EntryIcon({ icon: Icon, large }: { icon: typeof packIcon; large?: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={`grid shrink-0 place-items-center rounded-lg border bg-background text-muted-foreground ${large ? "size-14 [&_svg]:size-6" : "size-9 [&_svg]:size-4.5"}`}
    >
      <Icon />
    </span>
  );
}

export function ConnectorIcon({
  connector,
  large,
}: {
  connector: MarketplaceConnector | undefined;
  large?: boolean;
}) {
  const logo = connectorLogo(connector);

  return logo ? (
    <img
      src={logo}
      alt=""
      className={`shrink-0 rounded-lg border ${large ? "size-14" : "size-9"}`}
    />
  ) : (
    <EntryIcon icon={IconPlugin1} large={large} />
  );
}

export function EntryAvatar({
  avatar,
  large = false,
  installing = false,
}: {
  avatar: AgentAvatarId;
  large?: boolean;
  installing?: boolean;
}) {
  return (
    <span
      aria-hidden="true"
      className={`grid shrink-0 place-items-center ${large ? "size-14" : "size-9"}`}
    >
      <AgentAvatarBadge
        avatar={avatar}
        mood={installing ? "moving" : "idle"}
        large={large}
        className={large ? "size-14" : "size-8"}
      />
    </span>
  );
}

export function EntryRow({
  media,
  name,
  badges,
  description,
  details,
  link,
  layout = "grid",
  children,
}: {
  media: ReactNode;
  name: string;
  badges?: ReactNode;
  description: ReactNode;
  details?: ReactNode;
  link?: (children: ReactNode, className: string) => ReactElement;
  layout?: "grid" | "list";
  children?: ReactNode;
}) {
  return (
    <li
      className={`relative flex min-w-0 items-center gap-3 ${layout === "grid" ? "rounded-lg p-2" : "min-h-15 px-4 py-3"} ${link ? "hover:bg-hover motion-safe:transition-colors motion-safe:duration-150" : ""}`}
    >
      {media}
      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 items-center gap-2">
          <span className="truncate text-sm font-medium">
            {link
              ? link(
                  name,
                  "outline-none after:absolute after:inset-0 after:rounded-lg focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-ring",
                )
              : name}
          </span>
          {badges}
        </div>
        <p className="truncate text-xs text-muted-foreground">{description}</p>
        {details && <div className="relative mt-1 text-xs text-muted-foreground">{details}</div>}
      </div>
      {children && <div className="relative flex shrink-0 items-center gap-1">{children}</div>}
    </li>
  );
}

export function EntryAction({
  name,
  installed,
  update,
  busy,
  onInstall,
  onUpdate,
}: {
  name: string;
  installed: boolean;
  update: boolean;
  busy: boolean;
  onInstall(): void;
  onUpdate(): void;
}) {
  if (busy)
    return (
      <Button type="button" variant="outline" size="sm" disabled aria-busy>
        <Spinner data-icon="inline-start" aria-hidden />
        {installed ? "Updating…" : "Installing…"}
      </Button>
    );

  if (update)
    return (
      <Button
        type="button"
        variant="secondary"
        size="sm"
        aria-label={`Update ${name}`}
        onClick={onUpdate}
      >
        <IconArrowUpCircle data-icon="inline-start" aria-hidden="true" />
        Update
      </Button>
    );

  if (installed)
    return (
      <span className="flex h-7 items-center gap-1 px-1.5 text-xs text-muted-foreground">
        <IconCheckmark1Small aria-hidden="true" className="size-4 text-gain" />
        Installed
      </span>
    );

  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      aria-label={`Install ${name}`}
      onClick={onInstall}
    >
      <IconPlusSmall data-icon="inline-start" aria-hidden="true" />
      Install
    </Button>
  );
}

export function EntrySection({
  title,
  description,
  count,
  action,
  layout = "grid",
  children,
}: {
  title: string;
  description?: string;
  count?: number;
  action?: ReactNode;
  layout?: "grid" | "list";
  children: ReactNode;
}) {
  const id = useId();

  return (
    <section aria-labelledby={id}>
      <div className="mb-2 flex min-h-7 items-center gap-2">
        <h2 id={id} className="text-sm font-medium">
          {title}
        </h2>
        {count !== undefined && (
          <span className="text-xs text-muted-foreground tabular-nums">{count}</span>
        )}
        {action && <div className="ml-auto flex items-center gap-1">{action}</div>}
      </div>
      {description && <p className="-mt-2 mb-3 text-xs text-muted-foreground">{description}</p>}
      {layout === "grid" ? (
        <ul aria-labelledby={id} className="-mx-2 grid grid-cols-1 gap-x-6 gap-y-1 md:grid-cols-2">
          {children}
        </ul>
      ) : (
        <Elevated
          offset={2}
          shadowLevel={2}
          className="divide-y overflow-hidden rounded-lg"
          render={<ul aria-labelledby={id} />}
        >
          {children}
        </Elevated>
      )}
    </section>
  );
}

export function DetailPage({
  back,
  media,
  name,
  badges,
  summary,
  actions,
  notice,
  facts,
  children,
}: {
  back: ReactElement;
  media: ReactNode;
  name: string;
  badges?: ReactNode;
  summary: string;
  actions?: ReactNode;
  notice?: ReactNode;
  facts: ReadonlyArray<readonly [string, ReactNode]>;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-1 flex-col">
      <div className="px-4 pt-3">
        <Button variant="ghost" size="sm" render={back} />
      </div>
      <article className="mx-auto w-full max-w-4xl px-6 pt-5 pb-16">
        <header className="flex flex-wrap items-start gap-4">
          {media}
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl font-semibold tracking-tight break-words">{name}</h1>
              {badges}
            </div>
            <p className="text-sm text-muted-foreground">{summary}</p>
          </div>
          {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
        </header>
        {notice && <div className="mt-6">{notice}</div>}
        <div className="mt-8 flex flex-col gap-x-12 gap-y-8 lg:flex-row">
          <div className="min-w-0 flex-1 space-y-8">{children}</div>
          <dl className="grid shrink-0 grid-cols-2 content-start gap-3.5 text-xs lg:w-58 lg:grid-cols-1">
            {facts.map(([label, value]) => (
              <div key={label} className="min-w-0">
                <dt className="text-muted-foreground">{label}</dt>
                <dd className="mt-0.5 text-sm break-words">{value}</dd>
              </div>
            ))}
          </dl>
        </div>
      </article>
    </div>
  );
}

export function BackLabel({ children }: { children: ReactNode }) {
  return (
    <>
      <IconArrowLeft data-icon="inline-start" aria-hidden="true" />
      {children}
    </>
  );
}

export function DetailSection({
  title,
  action,
  children,
}: {
  title: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  const id = useId();

  return (
    <section aria-labelledby={id}>
      <div className="mb-2 flex min-h-7 items-center justify-between gap-2">
        <h2 id={id} className="text-sm font-medium">
          {title}
        </h2>
        {action}
      </div>
      {children}
    </section>
  );
}

export function UpdateNotice({
  title,
  action,
  children,
}: {
  title: string;
  action: ReactNode;
  children: ReactNode;
}) {
  return (
    <Alert role="status">
      <IconArrowUpCircle aria-hidden="true" />
      <AlertTitle>{title}</AlertTitle>
      <AlertDescription>
        {children}
        <div className="mt-2">{action}</div>
      </AlertDescription>
    </Alert>
  );
}

export function Loaded<Value>({
  resource,
  title,
  retry,
  children,
}: {
  resource: Resource<Value>;
  title: string;
  retry(): void;
  children(value: Value): ReactNode;
}) {
  if (resource.status === "ready") return children(resource.value);

  if (resource.status === "error")
    return (
      <Alert variant="destructive">
        <AlertTitle>{title}</AlertTitle>
        <AlertDescription>{resource.message} What you installed still works.</AlertDescription>
        <AlertAction>
          <Button type="button" variant="outline" size="sm" onClick={retry}>
            Try again
          </Button>
        </AlertAction>
      </Alert>
    );

  return (
    <div
      aria-busy="true"
      aria-label="Loading"
      className="grid grid-cols-1 gap-x-6 gap-y-1 md:grid-cols-2"
    >
      {[0, 1, 2, 3, 4, 5].map((index) => (
        <div key={index} className="flex items-center gap-3 py-2">
          <Skeleton className="size-9" />
          <div className="flex-1 space-y-2">
            <Skeleton className="h-3.5 w-32" />
            <Skeleton className="h-3 w-52" />
          </div>
        </div>
      ))}
    </div>
  );
}
