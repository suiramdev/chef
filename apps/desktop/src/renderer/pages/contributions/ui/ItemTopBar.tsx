import { forgeCopy } from "@chef/client-runtime/forge-copy";
import { forgeItemReference } from "@chef/client-runtime/forge-item-id";
import type { ForgeItemTarget } from "@chef/domain";
import { Button } from "@chef/ui/components/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@chef/ui/components/dropdown-menu";
import { Spinner } from "@chef/ui/components/spinner";
import { IconArrowLeft } from "@pixilui/icons/react/arrow-left";
import { IconArrowUpRight } from "@pixilui/icons/react/arrow-up-right";
import { IconChevronUp } from "@pixilui/icons/react/chevron-up";
import { IconDisclosure } from "@pixilui/icons/react/disclosure";
import { IconEdit } from "@pixilui/icons/react/edit";
import { IconLink } from "@pixilui/icons/react/link";
import { IconMore } from "@pixilui/icons/react/more";
import { IconRegenerate } from "@pixilui/icons/react/regenerate";
import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";

import { usePageTab } from "../../../shared/model";
import type { ListPosition } from "../model/list-position";
import { copyText, ForgeLogo } from "./item-parts";

function Neighbour({
  itemId,
  label,
  children,
}: {
  itemId: string | undefined;
  label: string;
  children: ReactNode;
}) {
  const tab = usePageTab();

  if (!itemId)
    return (
      <Button variant="ghost" size="icon-sm" aria-label={label} disabled>
        {children}
      </Button>
    );

  return (
    <Button
      variant="ghost"
      size="icon-sm"
      aria-label={label}
      render={
        <Link
          to="/contributions/$itemId"
          params={{ itemId }}
          state={() => (tab ? { replacesTab: tab } : {})}
        />
      }
    >
      {children}
    </Button>
  );
}

export function ItemTopBar({
  target,
  url,
  position,
  loading,
  onRefresh,
  onEdit,
}: {
  target: ForgeItemTarget;
  url: string | undefined;
  position: ListPosition | undefined;
  loading: boolean;
  onRefresh(): void;
  onEdit: (() => void) | undefined;
}) {
  const copy = forgeCopy(target.provider);

  return (
    <div className="flex min-h-11 min-w-0 shrink-0 items-center gap-2 border-b px-2">
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label="Back to contributions"
        render={<Link to="/contributions" search={{ kind: target.kind }} />}
      >
        <IconArrowLeft aria-hidden="true" />
      </Button>
      <p className="flex min-w-0 flex-1 items-center gap-2 text-sm">
        <ForgeLogo provider={target.provider} />
        <span className="truncate font-medium">{target.repository}</span>
        <span className="shrink-0 text-muted-foreground tabular-nums">
          {forgeItemReference(target)}
        </span>
      </p>
      {loading && <Spinner aria-label="Refreshing" className="size-3.5" />}
      {position && (
        <div
          role="group"
          aria-label="Position in the list"
          className="flex shrink-0 items-center gap-1"
        >
          <span className="px-1 text-xs text-muted-foreground tabular-nums">
            {`${position.index + 1} of ${position.total}`}
          </span>
          <Neighbour itemId={position.previous} label="Previous item">
            <IconChevronUp aria-hidden="true" />
          </Neighbour>
          <Neighbour itemId={position.next} label="Next item">
            <IconDisclosure aria-hidden="true" />
          </Neighbour>
        </div>
      )}
      {url && (
        <Button
          variant="ghost"
          size="sm"
          render={<a href={url} target="_blank" rel="noopener noreferrer" />}
        >
          <IconArrowUpRight aria-hidden="true" data-icon="inline-start" />
          {`Open on ${copy.name}`}
        </Button>
      )}
      <DropdownMenu>
        <DropdownMenuTrigger
          render={<Button variant="ghost" size="icon-sm" aria-label="More actions" />}
        >
          <IconMore aria-hidden="true" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-56">
          {onEdit && (
            <DropdownMenuItem onClick={onEdit}>
              <IconEdit aria-hidden="true" />
              Edit title and description
            </DropdownMenuItem>
          )}
          {url && (
            <DropdownMenuItem onClick={() => copyText(url, "Link copied")}>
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
