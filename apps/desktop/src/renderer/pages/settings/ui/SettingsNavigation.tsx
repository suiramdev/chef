import { IconArrowLeft } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconArrowLeft";
import { IconChevronRight } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconChevronRight";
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
import { Link } from "@tanstack/react-router";
import { useEffect, useState, type ReactElement } from "react";

import { useDesktopState } from "../../../shared/api";
import {
  forgePages,
  modelPages,
  settingsGroups,
  settingsItems,
  type SettingsItem,
} from "../config/sections";

type SubmenuItem = Extract<SettingsItem, { submenu: string }>;

type Submenu = SubmenuItem["submenu"];

type SubmenuLink = { key: string; label: string; active: boolean; link: ReactElement };

const inSection = (pathname: string, to: string) =>
  pathname === to || pathname.startsWith(`${to}/`);

export function SettingsNavigation({ pathname }: { pathname: string }) {
  const { setOpenMobile } = useSidebar();
  const { view } = useDesktopState();
  const [expanded, setExpanded] = useState<Partial<Record<Submenu, boolean>>>({});
  const close = () => setOpenMobile(false);

  // SAFETY: entering a section always reveals its pages, even if the user collapsed them earlier.
  useEffect(() => {
    setExpanded((current) => {
      const entered = settingsItems.flatMap(({ to, submenu }) =>
        submenu !== null && inSection(pathname, to) && current[submenu] === false ? [submenu] : [],
      );

      if (entered.length === 0) return current;

      return Object.fromEntries(
        Object.entries(current).filter(([key]) => !entered.some((submenu) => submenu === key)),
      );
    });
  }, [pathname]);

  const projects =
    view.status === "ready"
      ? view.snapshot.projects.filter((project) => project.archivedAt === null)
      : [];

  const agents =
    view.status === "ready" ? view.snapshot.bots.filter((bot) => bot.archivedAt === null) : [];

  const submenus: Record<Submenu, ReadonlyArray<SubmenuLink>> = {
    agents: [
      {
        key: "all",
        label: "All agents",
        active: pathname === "/settings/agents",
        link: <Link to="/settings/agents" onClick={close} />,
      },
      ...agents.map((agent) => ({
        key: agent.id,
        label: agent.name,
        active: pathname === `/settings/agents/${agent.id}`,
        link: (
          <Link to="/settings/agents/$agentId" params={{ agentId: agent.id }} onClick={close} />
        ),
      })),
    ],
    models: modelPages.map(({ to, label }) => ({
      key: to,
      label,
      active: pathname === to,
      link: <Link to={to} onClick={close} />,
    })),
    projects: [
      {
        key: "all",
        label: "All projects",
        active: pathname === "/settings/projects",
        link: <Link to="/settings/projects" onClick={close} />,
      },
      ...projects.map((project) => ({
        key: project.id,
        label: project.name,
        active: pathname === `/settings/projects/${project.id}`,
        link: (
          <Link
            to="/settings/projects/$projectId"
            params={{ projectId: project.id }}
            onClick={close}
          />
        ),
      })),
    ],
    "source-control": [
      {
        key: "overview",
        label: "Overview",
        active: pathname === "/settings/source-control",
        link: <Link to="/settings/source-control" onClick={close} />,
      },
      ...forgePages.map(({ forge, label }) => ({
        key: forge,
        label,
        active: pathname === `/settings/source-control/${forge}`,
        link: <Link to="/settings/source-control/$forge" params={{ forge }} onClick={close} />,
      })),
    ],
  };

  return (
    <SidebarContent>
      <SidebarGroup>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton
              size="sm"
              tooltip="Exit settings"
              render={<Link to="/" aria-label="Exit settings" onClick={close} />}
            >
              <IconArrowLeft aria-hidden="true" />
              <span>Settings</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarGroup>
      <nav aria-label="Settings">
        {settingsGroups.map((group) => (
          <SidebarGroup key={group.label}>
            <SidebarGroupLabel>{group.label}</SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu>
                {group.items.map((item) =>
                  item.submenu !== null ? (
                    <SettingsSubmenu
                      key={item.to}
                      item={item}
                      active={inSection(pathname, item.to)}
                      open={expanded[item.submenu] ?? inSection(pathname, item.to)}
                      onOpenChange={(open) =>
                        setExpanded((current) => ({ ...current, [item.submenu]: open }))
                      }
                      links={submenus[item.submenu]}
                      onNavigate={close}
                    />
                  ) : (
                    <SidebarMenuItem key={item.to}>
                      <SidebarMenuButton
                        size="sm"
                        isActive={inSection(pathname, item.to)}
                        tooltip={item.label}
                        render={
                          <Link
                            to={item.to}
                            aria-current={inSection(pathname, item.to) ? "page" : undefined}
                            onClick={close}
                          />
                        }
                      >
                        <item.icon aria-hidden="true" />
                        <span>{item.label}</span>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  ),
                )}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        ))}
      </nav>
    </SidebarContent>
  );
}

function SettingsSubmenu({
  item,
  active,
  open,
  onOpenChange,
  links,
  onNavigate,
}: {
  item: SubmenuItem;
  active: boolean;
  open: boolean;
  onOpenChange(open: boolean): void;
  links: ReadonlyArray<SubmenuLink>;
  onNavigate(): void;
}) {
  const { state, isMobile } = useSidebar();
  const showsPages = open && (state === "expanded" || isMobile);

  return (
    <Collapsible open={open} onOpenChange={onOpenChange} render={<SidebarMenuItem />}>
      <SidebarMenuButton
        size="sm"
        isActive={active && !showsPages}
        tooltip={item.label}
        render={
          <Link
            to={item.to}
            aria-current={active && !showsPages ? "page" : undefined}
            onClick={onNavigate}
          />
        }
      >
        <item.icon aria-hidden="true" />
        <span>{item.label}</span>
      </SidebarMenuButton>
      <SidebarMenuAction
        render={<CollapsibleTrigger />}
        aria-label={`${open ? "Hide" : "Show"} ${item.label} pages`}
      >
        <IconChevronRight
          aria-hidden="true"
          className={`transition-transform motion-reduce:transition-none${open ? " rotate-90" : ""}`}
        />
      </SidebarMenuAction>
      <CollapsibleContent>
        <SidebarMenuSub>
          {links.map(({ key, label, active: current, link }) => (
            <SidebarMenuSubItem key={key}>
              <SidebarMenuSubButton
                size="sm"
                isActive={current}
                aria-current={current ? "page" : undefined}
                render={link}
              >
                <span>{label}</span>
              </SidebarMenuSubButton>
            </SidebarMenuSubItem>
          ))}
        </SidebarMenuSub>
      </CollapsibleContent>
    </Collapsible>
  );
}
