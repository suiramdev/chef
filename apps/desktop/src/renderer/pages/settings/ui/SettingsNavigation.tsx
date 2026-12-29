import { useSidebar } from "@chef/ui/components/sidebar";
import { IconPuzzle } from "@pixilui/icons/react/puzzle";
import { Link } from "@tanstack/react-router";
import { useEffect, useState, type ReactElement } from "react";

import { useDesktopState } from "../../../shared/api";
import { usePluginHost } from "../../../shared/plugins";
import { forgePages, settingsGroups, settingsItems, type SettingsItem } from "../config/sections";
import {
  SettingsNavigationGroup,
  SettingsNavigationLink,
  SettingsNavigationPluginLink,
  SettingsNavigationView,
  SettingsSubmenuPage,
  SettingsSubmenuView,
} from "./SettingsNavigationView";

type SubmenuItem = Extract<SettingsItem, { submenu: string }>;

type Submenu = SubmenuItem["submenu"];

type SubmenuLink = { key: string; label: string; active: boolean; link: ReactElement };

const inSection = (pathname: string, to: string) =>
  pathname === to || pathname.startsWith(`${to}/`);

export function SettingsNavigation({ pathname }: { pathname: string }) {
  const { setOpenMobile } = useSidebar();
  const { view } = useDesktopState();
  const [expanded, setExpanded] = useState<Partial<Record<Submenu, boolean>>>({});
  const pluginSections = usePluginHost((state) => state.additions.sections.settings);
  const plugins = [
    ...new Map(pluginSections.map(({ pluginId, pluginName }) => [pluginId, pluginName])),
  ];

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
    <SettingsNavigationView onExit={close}>
      {settingsGroups.map((group) => (
        <SettingsNavigationGroup key={group.label} label={group.label}>
          {group.items.map((item) =>
            item.submenu !== null ? (
              <SettingsSubmenuView
                key={item.to}
                label={item.label}
                icon={<item.icon aria-hidden="true" />}
                active={inSection(pathname, item.to)}
                open={expanded[item.submenu] ?? inSection(pathname, item.to)}
                onOpenChange={(open) =>
                  setExpanded((current) => ({ ...current, [item.submenu]: open }))
                }
                link={<Link to={item.to} onClick={close} />}
              >
                {submenus[item.submenu].map(({ key, label, active, link }) => (
                  <SettingsSubmenuPage key={key} label={label} active={active} link={link} />
                ))}
              </SettingsSubmenuView>
            ) : (
              <SettingsNavigationLink
                key={item.to}
                label={item.label}
                icon={<item.icon aria-hidden="true" />}
                active={inSection(pathname, item.to)}
                link={<Link to={item.to} onClick={close} />}
              />
            ),
          )}
        </SettingsNavigationGroup>
      ))}
      {plugins.length > 0 && (
        <SettingsNavigationGroup label="Plug-ins">
          {plugins.map(([pluginId, name]) => {
            const active = pathname === `/settings/plugins/${pluginId}`;

            return (
              <SettingsNavigationPluginLink
                key={pluginId}
                name={name}
                icon={<IconPuzzle aria-hidden="true" />}
                active={active}
                link={
                  <Link
                    to="/settings/plugins/$pluginId"
                    params={{ pluginId }}
                    aria-current={active ? "page" : undefined}
                    onClick={close}
                  />
                }
              />
            );
          })}
        </SettingsNavigationGroup>
      )}
    </SettingsNavigationView>
  );
}
