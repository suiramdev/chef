import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@chef/ui/components/collapsible";
import { SidebarGroup, SidebarGroupContent, SidebarGroupLabel } from "@chef/ui/components/sidebar";
import { IconForward } from "@pixilui/icons/react/forward";
import type { ReactNode } from "react";

export function PluginSectionFailedView({
  title,
  pluginName,
}: {
  title: string;
  pluginName: string;
}) {
  return (
    <p className="px-2 py-1 text-caption text-sidebar-foreground/60">
      {title} stopped working. The error is on {pluginName}’s row in Marketplace › Plug-ins.
    </p>
  );
}

export function PluginSectionView({
  title,
  open,
  onOpenChange,
  children,
}: {
  title: string;
  open: boolean;
  onOpenChange(open: boolean): void;
  children: ReactNode;
}) {
  return (
    <Collapsible
      open={open}
      onOpenChange={onOpenChange}
      render={
        <SidebarGroup
          role="group"
          aria-label={title}
          className="group-data-[collapsible=icon]:hidden"
        />
      }
    >
      <SidebarGroupLabel
        className="group/section-trigger h-7 w-full"
        render={<CollapsibleTrigger />}
      >
        <span className="min-w-0 truncate">{title}</span>
        <IconForward aria-hidden="true" className="ml-auto size-2! text-sidebar-foreground" />
      </SidebarGroupLabel>
      <CollapsibleContent render={<SidebarGroupContent />}>{children}</CollapsibleContent>
    </Collapsible>
  );
}
