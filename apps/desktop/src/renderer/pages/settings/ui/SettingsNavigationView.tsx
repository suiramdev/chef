import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@chef/ui/components/collapsible";
import {
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuAction,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
  useSidebar,
} from "@chef/ui/components/sidebar";
import { IconArrowLeft } from "@pixilui/icons/react/arrow-left";
import { IconForward } from "@pixilui/icons/react/forward";
import { Link } from "@tanstack/react-router";
import type { ReactElement, ReactNode } from "react";

export function SettingsNavigationLink({
  label,
  icon,
  active,
  link,
}: {
  label: string;
  icon: ReactNode;
  active: boolean;
  link: ReactElement;
}) {
  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        size="sm"
        isActive={active}
        tooltip={label}
        aria-current={active ? "page" : undefined}
        render={link}
      >
        {icon}
        <span>{label}</span>
      </SidebarMenuButton>
    </SidebarMenuItem>
  );
}

export function SettingsNavigationPluginLink({
  name,
  icon,
  active,
  link,
}: {
  name: string;
  icon: ReactNode;
  active: boolean;
  link: ReactElement;
}) {
  return (
    <SidebarMenuItem>
      <SidebarMenuButton size="sm" isActive={active} tooltip={name} render={link}>
        {icon}
        <span className="truncate">{name}</span>
      </SidebarMenuButton>
    </SidebarMenuItem>
  );
}

export function SettingsSubmenuPage({
  label,
  active,
  link,
}: {
  label: string;
  active: boolean;
  link: ReactElement;
}) {
  return (
    <SidebarMenuSubItem>
      <SidebarMenuSubButton
        size="sm"
        isActive={active}
        aria-current={active ? "page" : undefined}
        render={link}
      >
        <span>{label}</span>
      </SidebarMenuSubButton>
    </SidebarMenuSubItem>
  );
}

export function SettingsSubmenuView({
  label,
  icon,
  active,
  open,
  onOpenChange,
  link,
  children,
}: {
  label: string;
  icon: ReactNode;
  active: boolean;
  open: boolean;
  onOpenChange(open: boolean): void;
  link: ReactElement;
  children: ReactNode;
}) {
  const { state, isMobile } = useSidebar();
  const showsPages = open && (state === "expanded" || isMobile);

  return (
    <Collapsible open={open} onOpenChange={onOpenChange} render={<SidebarMenuItem />}>
      <SidebarMenuButton
        size="sm"
        isActive={active && !showsPages}
        tooltip={label}
        aria-current={active && !showsPages ? "page" : undefined}
        render={link}
      >
        {icon}
        <span>{label}</span>
      </SidebarMenuButton>
      <SidebarMenuAction
        render={<CollapsibleTrigger />}
        aria-label={`${open ? "Hide" : "Show"} ${label} pages`}
      >
        <IconForward aria-hidden="true" />
      </SidebarMenuAction>
      <CollapsibleContent>
        <SidebarMenuSub>{children}</SidebarMenuSub>
      </CollapsibleContent>
    </Collapsible>
  );
}

export function SettingsNavigationGroup({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <SidebarGroup>
      <SidebarGroupLabel>{label}</SidebarGroupLabel>
      <SidebarGroupContent>
        <SidebarMenu>{children}</SidebarMenu>
      </SidebarGroupContent>
    </SidebarGroup>
  );
}

export function SettingsNavigationView({
  onExit,
  children,
}: {
  onExit(): void;
  children: ReactNode;
}) {
  return (
    <SidebarContent>
      <SidebarGroup>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton
              size="sm"
              tooltip="Exit settings"
              render={<Link to="/" aria-label="Exit settings" onClick={onExit} />}
            >
              <IconArrowLeft aria-hidden="true" />
              <span>Settings</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarGroup>
      <nav aria-label="Settings">{children}</nav>
    </SidebarContent>
  );
}
