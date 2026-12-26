import { awaitsConsent, serverConnector } from "@chef/client-runtime/marketplace-connectors";
import {
  agentInstall,
  outdated,
  pluginState,
  skillEntries,
  skillsInstall,
  updateCount,
} from "@chef/client-runtime/marketplace-entries";
import { botAvatar } from "@chef/domain";
import {
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "@chef/ui/components/sidebar";
import { IconAgent } from "@pixilui/icons/react/agent";
import { IconAi } from "@pixilui/icons/react/ai";
import { IconArrowLeft } from "@pixilui/icons/react/arrow-left";
import { IconConnector } from "@pixilui/icons/react/connector";
import { IconPuzzle } from "@pixilui/icons/react/puzzle";
import { Link } from "@tanstack/react-router";
import type { ReactElement, ReactNode } from "react";

import { useDesktopState } from "../../../shared/api";
import { AgentAvatar } from "../../../shared/ui/agent-avatar";
import { connectorLogo, packIcon, pluginIcon, skillIcon } from "../config/icons";
import { ready, useMarketplaceStore } from "../model/store";

const sections = [
  {
    id: "agents",
    to: "/marketplace/agents",
    label: "Agents",
    yours: "Your agents",
    icon: IconAgent,
  },
  {
    id: "skills",
    to: "/marketplace/skills",
    label: "Skills",
    yours: "Your skills",
    icon: IconAi,
  },
  {
    id: "connectors",
    to: "/marketplace/connectors",
    label: "Connectors",
    yours: "Your connectors",
    icon: IconConnector,
  },
  {
    id: "plugins",
    to: "/marketplace/plugins",
    label: "Plug-ins",
    yours: "Your plug-ins",
    icon: IconPuzzle,
  },
] as const;

type Item = {
  key: string;
  label: string;
  media: ReactNode;
  link: ReactElement;
  active: boolean;
  update: boolean;
};

export function useMarketplaceUpdates(): number {
  const catalog = ready(useMarketplaceStore((state) => state.catalog));
  const plugins = ready(useMarketplaceStore((state) => state.plugins));

  const { view } = useDesktopState();
  const servers = view.status === "ready" ? view.snapshot.mcpServers : [];

  return updateCount(catalog, plugins) + servers.filter(awaitsConsent).length;
}

function useItems(section: (typeof sections)[number]["id"], pathname: string): ReadonlyArray<Item> {
  const { view } = useDesktopState();
  const catalog = ready(useMarketplaceStore((state) => state.catalog));
  const skills = ready(useMarketplaceStore((state) => state.skills));
  const plugins = ready(useMarketplaceStore((state) => state.plugins));

  if (section === "agents") {
    const agents =
      view.status === "ready" ? view.snapshot.bots.filter((bot) => bot.archivedAt === null) : [];

    return agents.map((bot) => {
      const install = catalog?.installs.find(
        (item) => item.kind === "agent" && item.botId === bot.id,
      );

      const entry = catalog?.agents.find((agent) => agent.slug === install?.slug);

      return {
        key: bot.id,
        label: bot.name,
        media: <AgentAvatar avatar={botAvatar(bot)} className="size-4 shrink-0" />,
        link: entry ? (
          <Link to="/marketplace/agents/$slug" params={{ slug: entry.slug }} />
        ) : (
          <Link to="/settings/agents/$agentId" params={{ agentId: bot.id }} />
        ),
        active: entry !== undefined && pathname === `/marketplace/agents/${entry.slug}`,
        update:
          catalog !== undefined &&
          entry !== undefined &&
          outdated(entry, agentInstall(catalog, entry.slug)),
      };
    });
  }

  if (section === "connectors") {
    const servers = view.status === "ready" ? view.snapshot.mcpServers : [];

    return servers.map((server) => {
      const connector = serverConnector(server, catalog);
      const logo = connectorLogo(connector);

      return {
        key: server.name,
        label: connector?.name ?? server.name,
        media: logo ? (
          <img src={logo} alt="" className="size-4 shrink-0 rounded-sm" />
        ) : (
          <IconConnector aria-hidden="true" />
        ),
        link: connector ? (
          <Link to="/marketplace/connectors/$slug" params={{ slug: connector.slug }} />
        ) : (
          <Link to="/marketplace/connectors" search={{ view: "installed" }} />
        ),
        active: connector !== undefined && pathname === `/marketplace/connectors/${connector.slug}`,
        update: awaitsConsent(server),
      };
    });
  }

  if (!catalog) return [];

  if (section === "skills") {
    const installed = skillEntries(catalog).flatMap((entry): ReadonlyArray<Item> => {
      const install = skillsInstall(catalog, entry.slug);
      const Icon = entry.kind === "pack" ? packIcon : skillIcon(entry.category);

      return install
        ? [
            {
              key: entry.slug,
              label: entry.slug,
              media: <Icon aria-hidden="true" />,
              link: <Link to="/marketplace/skills/$name" params={{ name: entry.slug }} />,
              active: pathname === `/marketplace/skills/${entry.slug}`,
              update: outdated(entry, install),
            },
          ]
        : [];
    });

    const own = (skills?.skills ?? []).flatMap((skill): ReadonlyArray<Item> => {
      if (skill.source.type !== "local" && skill.source.type !== "skills.sh") return [];
      const Icon = skillIcon();

      return [
        {
          key: skill.directory,
          label: skill.name,
          media: <Icon aria-hidden="true" />,
          link: <Link to="/marketplace/skills" search={{ view: "installed" }} />,
          active: false,
          update: false,
        },
      ];
    });

    return [...installed, ...own];
  }

  const listed = catalog.plugins.flatMap((plugin): ReadonlyArray<Item> => {
    const { pkg, installed } = pluginState(plugin, plugins);
    const Icon = pluginIcon(plugin.slug);

    return installed
      ? [
          {
            key: plugin.slug,
            label: plugin.name ?? plugin.slug,
            media: <Icon aria-hidden="true" />,
            link: <Link to="/marketplace/plugins/$slug" params={{ slug: plugin.slug }} />,
            active: pathname === `/marketplace/plugins/${plugin.slug}`,
            update: pkg?.updateAvailable ?? false,
          },
        ]
      : [];
  });

  const known = new Set(
    catalog.plugins.flatMap((plugin) =>
      pluginState(plugin, plugins).extensions.map((extension) => extension.path),
    ),
  );

  const own = (plugins?.extensions ?? []).flatMap((extension): ReadonlyArray<Item> => {
    const Icon = pluginIcon();

    return known.has(extension.path)
      ? []
      : [
          {
            key: extension.path,
            label: extension.name,
            media: <Icon aria-hidden="true" />,
            link: <Link to="/marketplace/plugins" search={{ view: "installed" }} />,
            active: false,
            update: false,
          },
        ];
  });

  return [...listed, ...own];
}

export function MarketplaceNavigation({ pathname }: { pathname: string }) {
  const { setOpenMobile } = useSidebar();
  const close = () => setOpenMobile(false);
  const section = sections.find((item) => pathname.startsWith(item.to)) ?? sections[0];
  const items = useItems(section.id, pathname);
  const onItem = items.some((item) => item.active);

  return (
    <SidebarContent
      onClick={(event) => {
        if (event.target instanceof Element && event.target.closest("a")) close();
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
            <SidebarMenu>
              {sections.map((item) => {
                const active = item === section && !onItem;

                return (
                  <SidebarMenuItem key={item.id}>
                    <SidebarMenuButton
                      size="sm"
                      isActive={active}
                      tooltip={item.label}
                      render={<Link to={item.to} aria-current={active ? "page" : undefined} />}
                    >
                      <item.icon aria-hidden="true" />
                      <span>{item.label}</span>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                );
              })}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
        {items.length > 0 && (
          <SidebarGroup>
            <SidebarGroupLabel>{section.yours}</SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu aria-label={section.yours}>
                {items.map((item) => (
                  <SidebarMenuItem key={item.key}>
                    <SidebarMenuButton
                      size="sm"
                      isActive={item.active}
                      tooltip={item.label}
                      render={item.link}
                    >
                      {item.media}
                      <span className="flex-1 truncate">{item.label}</span>
                      {item.update && <span className="text-xs text-muted-foreground">Update</span>}
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                ))}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        )}
      </nav>
    </SidebarContent>
  );
}
