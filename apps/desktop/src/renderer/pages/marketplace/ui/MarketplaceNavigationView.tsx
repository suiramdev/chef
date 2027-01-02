import {
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from "@chef/ui/components/sidebar";
import { IconArrowLeft } from "@pixilui/icons/react/arrow-left";
import { IconConnector } from "@pixilui/icons/react/connector";
import { Link } from "@tanstack/react-router";
import type { ReactElement, ReactNode } from "react";

export function ConnectorNavigationIcon({ logo }: { logo: string | undefined }) {
  return logo ? (
    <img src={logo} alt="" className="size-4 shrink-0 rounded-sm" />
  ) : (
    <IconConnector aria-hidden="true" />
  );
}

export function MarketplaceSectionLink({
  section,
  label,
  icon,
  active,
}: {
  section: "agents" | "skills" | "connectors" | "plugins";
  label: string;
  icon: ReactNode;
  active: boolean;
}) {
  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        size="sm"
        isActive={active}
        tooltip={label}
        render={<Link to={`/marketplace/${section}`} aria-current={active ? "page" : undefined} />}
      >
        {icon}
        <span>{label}</span>
      </SidebarMenuButton>
    </SidebarMenuItem>
  );
}

export function MarketplaceItemLink({
  label,
  media,
  active,
  update,
  link,
}: {
  label: string;
  media: ReactNode;
  active: boolean;
  update: boolean;
  link: ReactElement;
}) {
  return (
    <SidebarMenuItem>
      <SidebarMenuButton size="sm" isActive={active} tooltip={label} render={link}>
        {media}
        <span className="flex-1 truncate">{label}</span>
        {update && <span className="text-caption text-muted-foreground">Update</span>}
      </SidebarMenuButton>
    </SidebarMenuItem>
  );
}

export function MarketplaceItems({ label, children }: { label: string; children: ReactNode }) {
  return (
    <SidebarGroup>
      <SidebarGroupLabel>{label}</SidebarGroupLabel>
      <SidebarGroupContent>
        <SidebarMenu aria-label={label}>{children}</SidebarMenu>
      </SidebarGroupContent>
    </SidebarGroup>
  );
}

export function MarketplaceNavigationView({
  sections,
  onFollowLink,
  children,
}: {
  sections: ReactNode;
  onFollowLink(): void;
  children?: ReactNode;
}) {
  return (
    <SidebarContent
      onClick={(event) => {
        if (event.target instanceof Element && event.target.closest("a")) onFollowLink();
      }}
    >
      <SidebarGroup>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton
              size="sm"
              tooltip="Exit Marketplace"
              render={<Link to="/" aria-label="Exit Marketplace" />}
            >
              <IconArrowLeft aria-hidden="true" />
              <span>Marketplace</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarGroup>
      <nav aria-label="Marketplace">
        <SidebarGroup>
          <SidebarGroupLabel>Browse</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>{sections}</SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
        {children}
      </nav>
    </SidebarContent>
  );
}
