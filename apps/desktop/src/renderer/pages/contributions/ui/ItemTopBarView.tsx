import { Button } from "@chef/ui/components/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@chef/ui/components/dropdown-menu";
import { Speck } from "@chef/ui/components/speck";
import { WithTooltip } from "@chef/ui/components/tooltip";
import { IconArrowLeft } from "@pixilui/icons/react/arrow-left";
import { IconArrowUpRight } from "@pixilui/icons/react/arrow-up-right";
import { IconChevronUp } from "@pixilui/icons/react/chevron-up";
import { IconDisclosure } from "@pixilui/icons/react/disclosure";
import { IconEdit } from "@pixilui/icons/react/edit";
import { IconLink } from "@pixilui/icons/react/link";
import { IconMore } from "@pixilui/icons/react/more";
import { IconRegenerate } from "@pixilui/icons/react/regenerate";
import { Link } from "@tanstack/react-router";
import type { ComponentProps, ReactNode } from "react";

import { copyText, ForgeLogo } from "./item-parts";

function Neighbour({
  itemId,
  label,
  pageTab,
  children,
}: {
  itemId: string | undefined;
  label: string;
  pageTab: string | null;
  children: ReactNode;
}) {
  if (!itemId)
    return (
      <WithTooltip label={label}>
        <Button variant="ghost" size="icon-sm" aria-label={label} disabled>
          {children}
        </Button>
      </WithTooltip>
    );

  return (
    <WithTooltip label={label}>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={label}
        render={
          <Link
            to="/contributions/$itemId"
            params={{ itemId }}
            state={() => (pageTab ? { replacesTab: pageTab } : {})}
          />
        }
      >
        {children}
      </Button>
    </WithTooltip>
  );
}

export function PositionView({
  position,
  total,
  previous,
  next,
  pageTab,
}: {
  position: number;
  total: number;
  previous: string | undefined;
  next: string | undefined;
  pageTab: string | null;
}) {
  return (
    <div
      role="group"
      aria-label="Position in the list"
      className="flex shrink-0 items-center gap-1"
    >
      <span className="px-1 text-caption text-muted-foreground tabular-nums">
        {`${position} of ${total}`}
      </span>
      <Neighbour itemId={previous} label="Previous item" pageTab={pageTab}>
        <IconChevronUp aria-hidden="true" />
      </Neighbour>
      <Neighbour itemId={next} label="Next item" pageTab={pageTab}>
        <IconDisclosure aria-hidden="true" />
      </Neighbour>
    </div>
  );
}

export function ItemTopBarView({
  kind,
  provider,
  repository,
  reference,
  forgeName,
  url,
  loading,
  position,
  onRefresh,
  onEdit,
}: Pick<ComponentProps<typeof ForgeLogo>, "provider"> & {
  kind: "pull-request" | "issue";
  repository: string;
  reference: string;
  forgeName: string;
  url?: string;
  loading: boolean;
  position?: ReactNode;
  onRefresh(): void;
  onEdit?(): void;
}) {
  return (
    <div className="flex min-h-11 min-w-0 shrink-0 items-center gap-2 border-b px-2">
      <WithTooltip label="Back to contributions">
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Back to contributions"
          render={<Link to="/contributions" search={{ kind }} />}
        >
          <IconArrowLeft aria-hidden="true" />
        </Button>
      </WithTooltip>
      <p className="flex min-w-0 flex-1 items-center gap-2 text-body">
        <ForgeLogo provider={provider} />
        <span className="truncate weight-semibold">{repository}</span>
        <span className="shrink-0 text-muted-foreground tabular-nums">{reference}</span>
      </p>
      {loading && <Speck state="busy" label="Refreshing" />}
      {position}
      {url && (
        <Button
          variant="ghost"
          size="sm"
          render={<a href={url} target="_blank" rel="noopener noreferrer" />}
        >
          <IconArrowUpRight aria-hidden="true" data-icon="inline-start" />
          {`Open on ${forgeName}`}
        </Button>
      )}
      <DropdownMenu>
        <WithTooltip label="More actions">
          <DropdownMenuTrigger
            render={<Button variant="ghost" size="icon-sm" aria-label="More actions" />}
          >
            <IconMore aria-hidden="true" />
          </DropdownMenuTrigger>
        </WithTooltip>
        <DropdownMenuContent align="end" className="w-56">
          {onEdit && (
            <DropdownMenuItem onClick={onEdit}>
              <IconEdit aria-hidden="true" />
              Edit title and description
            </DropdownMenuItem>
          )}
          {url && (
            <DropdownMenuItem data-sound="off" onClick={() => copyText(url, "Link copied")}>
              <IconLink aria-hidden="true" />
              Copy link
            </DropdownMenuItem>
          )}
          <DropdownMenuItem disabled={loading} onClick={onRefresh}>
            <IconRegenerate aria-hidden="true" />
            Refresh
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
