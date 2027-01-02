import { Button } from "@chef/ui/components/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@chef/ui/components/collapsible";
import { KbdGroup } from "@chef/ui/components/kbd";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
  useSidebar,
} from "@chef/ui/components/sidebar";
import { Tooltip, TooltipContent, TooltipTrigger } from "@chef/ui/components/tooltip";
import { IconEdit } from "@pixilui/icons/react/edit";
import { IconForward } from "@pixilui/icons/react/forward";
import { IconInbox } from "@pixilui/icons/react/inbox";
import { IconMore } from "@pixilui/icons/react/more";
import { IconNote } from "@pixilui/icons/react/note";
import { IconPullRequest } from "@pixilui/icons/react/pull-request";
import { IconSearch } from "@pixilui/icons/react/search";
import { IconSettings } from "@pixilui/icons/react/settings";
import { IconStore } from "@pixilui/icons/react/store";
import { Link } from "@tanstack/react-router";
import { createContext, type ReactNode, useContext, useMemo, useState } from "react";

import chefLogo from "../../../assets/chef.svg";

export function NavigationView({
  header,
  footer,
  children,
}: {
  header: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
}) {
  return (
    <Sidebar collapsible="icon">
      {header}
      {children}
      {footer}
    </Sidebar>
  );
}

export function ChefHeaderView({ onNavigate }: { onNavigate(): void }) {
  return (
    <SidebarHeader data-title-bar className="h-10 justify-center mac:h-18 mac:justify-end">
      <Link
        to="/"
        aria-label="Chef home"
        onClick={onNavigate}
        className="flex h-6 items-center gap-2 rounded-control px-1 text-title weight-semibold focus-visible:outline-2 focus-visible:outline-ring"
      >
        <img src={chefLogo} alt="" className="size-6 shrink-0 dark:invert" />
        <span className="group-data-[collapsible=icon]:hidden">chef.</span>
      </Link>
    </SidebarHeader>
  );
}

export function PageLinkView({
  title,
  path,
  icon,
  active,
  onNavigate,
}: {
  title: string;
  path: string;
  icon: ReactNode;
  active: boolean;
  onNavigate(): void;
}) {
  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        size="sm"
        tooltip={title}
        isActive={active}
        render={<Link to={path} onClick={onNavigate} />}
      >
        {icon}
        <span>{title}</span>
      </SidebarMenuButton>
    </SidebarMenuItem>
  );
}

export function MorePageLinkView({
  title,
  path,
  icon,
  active,
  onNavigate,
}: {
  title: string;
  path: string;
  icon: ReactNode;
  active: boolean;
  onNavigate(): void;
}) {
  return (
    <SidebarMenuSubItem>
      <SidebarMenuSubButton
        size="sm"
        isActive={active}
        render={<Link to={path} onClick={onNavigate} />}
      >
        {icon}
        <span>{title}</span>
      </SidebarMenuSubButton>
    </SidebarMenuSubItem>
  );
}

export function MoreNavigationView({
  open,
  children,
  onOpenChange,
}: {
  open: boolean;
  children: ReactNode;
  onOpenChange(open: boolean): void;
}) {
  return (
    <Collapsible open={open} onOpenChange={onOpenChange} render={<SidebarMenuItem />}>
      <SidebarMenuButton size="sm" tooltip="More" render={<CollapsibleTrigger />}>
        <IconMore aria-hidden="true" />
        <span>More</span>
        <IconForward
          aria-hidden="true"
          className="ml-auto size-2! text-sidebar-foreground group-data-[collapsible=icon]:hidden"
        />
      </SidebarMenuButton>
      <CollapsibleContent className="group-data-[collapsible=icon]:hidden">
        <SidebarMenuSub>{children}</SidebarMenuSub>
      </CollapsibleContent>
    </Collapsible>
  );
}

export function MainNavigationView({
  disabled,
  current,
  inbox,
  pages,
  children,
  onNavigate,
  onSearch,
}: {
  disabled: boolean;
  current?: "new-mission" | "inbox" | "contributions" | "drafts";
  inbox: number;
  pages?: ReactNode;
  children?: ReactNode;
  onNavigate(): void;
  onSearch(): void;
}) {
  return (
    <SidebarContent>
      <nav aria-label="Main">
        <SidebarGroup>
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton
                size="sm"
                tooltip="Search"
                aria-haspopup="dialog"
                aria-keyshortcuts="Control+K Meta+K"
                onClick={onSearch}
              >
                <IconSearch aria-hidden="true" />
                <span>Search</span>
                <KbdGroup
                  keys="mod+k"
                  aria-hidden="true"
                  className="mr-2 ml-auto group-data-[collapsible=icon]:hidden"
                />
              </SidebarMenuButton>
            </SidebarMenuItem>
            <SidebarMenuItem>
              <SidebarMenuButton
                size="sm"
                tooltip="New mission"
                isActive={current === "new-mission"}
                disabled={disabled}
                render={
                  <Link
                    to="/"
                    search={{}}
                    state={() => ({ newMissionDraft: crypto.randomUUID() })}
                    onClick={onNavigate}
                  />
                }
              >
                <IconEdit aria-hidden="true" />
                <span>New mission</span>
              </SidebarMenuButton>
            </SidebarMenuItem>
            <SidebarMenuItem>
              <SidebarMenuButton
                size="sm"
                tooltip="Inbox"
                isActive={current === "inbox"}
                render={<Link to="/inbox" onClick={onNavigate} />}
              >
                <IconInbox aria-hidden="true" />
                <span>Inbox</span>
              </SidebarMenuButton>
              {inbox > 0 && (
                <SidebarMenuBadge>
                  <span className="sr-only">Waiting for you: </span>
                  {inbox}
                </SidebarMenuBadge>
              )}
            </SidebarMenuItem>
            <SidebarMenuItem>
              <SidebarMenuButton
                size="sm"
                tooltip="Contributions"
                isActive={current === "contributions"}
                render={<Link to="/contributions" onClick={onNavigate} />}
              >
                <IconPullRequest aria-hidden="true" />
                <span>Contributions</span>
              </SidebarMenuButton>
            </SidebarMenuItem>
            <SidebarMenuItem>
              <SidebarMenuButton
                size="sm"
                tooltip="Drafts"
                isActive={current === "drafts"}
                render={<Link to="/drafts" onClick={onNavigate} />}
              >
                <IconNote aria-hidden="true" />
                <span>Drafts</span>
              </SidebarMenuButton>
            </SidebarMenuItem>
            {pages}
          </SidebarMenu>
        </SidebarGroup>
        {children}
      </nav>
    </SidebarContent>
  );
}

const FooterExpansion = createContext<{
  title: string | null;
  expand(title: string): void;
}>({ title: null, expand: () => undefined });

export function FooterLinkView({
  title,
  path,
  icon,
  active = false,
  updates = 0,
  onNavigate,
}: {
  title: string;
  path: string;
  icon: ReactNode;
  active?: boolean;
  updates?: number;
  onNavigate(): void;
}) {
  const { state, isMobile } = useSidebar();
  const expansion = useContext(FooterExpansion);
  const collapsed = state === "collapsed" && !isMobile;
  const expanded = !collapsed && (expansion.title === null ? active : expansion.title === title);

  return (
    <div
      className={`relative flex h-7 w-7 min-w-0 shrink-0 basis-7 transition-grow duration-160 ease-out motion-reduce:transition-none ${expanded ? "grow" : "grow-0"}`}
      onPointerEnter={() => expansion.expand(title)}
      onFocus={() => expansion.expand(title)}
    >
      <Tooltip disabled={!collapsed}>
        <TooltipTrigger
          render={
            <Button
              variant="ghost"
              size="icon-sm"
              active={active}
              className="w-full justify-start pl-1.5"
              render={<Link to={path} onClick={onNavigate} />}
            />
          }
        >
          {icon}
          <span
            className={`pointer-events-none min-w-0 flex-1 overflow-hidden pl-2 text-left text-caption transition-opacity duration-160 ease-out motion-reduce:transition-none ${expanded ? "opacity-100" : "opacity-0"}`}
          >
            {title}
          </span>
        </TooltipTrigger>
        <TooltipContent side="right">{title}</TooltipContent>
      </Tooltip>
      {updates > 0 && (
        <span className="pointer-events-none absolute top-1 left-4.5 size-1.5 rounded-full bg-foreground">
          <span className="sr-only">Updates available: {updates}</span>
        </span>
      )}
    </div>
  );
}

export function FooterNavigationView({
  updates,
  children,
  onNavigate,
}: {
  updates: number;
  children?: ReactNode;
  onNavigate(): void;
}) {
  const [title, setTitle] = useState<string | null>(null);
  const expansion = useMemo(() => ({ title, expand: setTitle }), [title]);

  return (
    <SidebarFooter>
      <nav
        aria-label="Shortcuts"
        className="flex items-start gap-1 pl-0.5 group-data-[collapsible=icon]:flex-col"
        onPointerLeave={() => setTitle(null)}
        onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget)) setTitle(null);
        }}
      >
        <FooterExpansion value={expansion}>
          <FooterLinkView
            title="Marketplace"
            path="/marketplace/agents"
            icon={<IconStore aria-hidden="true" className="size-4" />}
            updates={updates}
            onNavigate={onNavigate}
          />
          <FooterLinkView
            title="Settings"
            path="/settings/general"
            icon={<IconSettings aria-hidden="true" className="size-4" />}
            onNavigate={onNavigate}
          />
          {children}
        </FooterExpansion>
      </nav>
    </SidebarFooter>
  );
}
