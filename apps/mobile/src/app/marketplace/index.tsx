import {
  connectorMatches,
  connectorServer,
  serverConnector,
} from "@chef/client-runtime/marketplace-connectors";
import {
  agentInstall,
  agentMatches,
  matches,
  outdated,
  pluginMatches,
  pluginState,
  skillEntries,
  skillMatches,
  skillsInstall,
} from "@chef/client-runtime/marketplace-entries";
import { packageName } from "@chef/client-runtime/pi-package-name";
import { router } from "expo-router";
import { type ReactNode, useState } from "react";

import { ConnectorSheet, PluginSheet, SkillSheet } from "../../marketplace/add-sheet";
import {
  examplePill,
  partNames,
  partsOf,
  pluginOf,
  pluginPill,
  unlistedPlugins,
} from "../../marketplace/plugin-state";
import { SafeModeBanner } from "../../marketplace/safe-mode";
import { type Section, serverState, useMarketplace } from "../../marketplace/use-marketplace";
import {
  ConnectorLogoView,
  MarketGroupView,
  MarketItemView,
  MarketStatusView,
  MarketView,
  OldCatalogView,
} from "../../screens/marketplace/index-view";
import { type ServerPage, ServerPageScreen } from "../../settings/server-page";
import { AvatarImage, BotAvatar } from "../../ui/avatar";
import { Chip } from "../../ui/controls";
import type { Tone } from "../../ui/feedback";
import { Icon } from "../../ui/icon";

type Item = {
  readonly id: string;
  readonly title: string;
  readonly detail: string;
  readonly media: ReactNode;
  readonly state: { readonly label: string; readonly tone: Tone } | null;
  readonly installed: boolean;
  readonly category: string | null;
  readonly found: boolean;
  readonly bundled?: boolean;
};

const added = { label: "Added", tone: "neutral" } as const;
const update = { label: "Update", tone: "warn" } as const;

function Market({ environment, snapshot, editable }: ServerPage) {
  const market = useMarketplace(environment);
  const [section, setSection] = useState<Section>("agents");
  const [only, setOnly] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [adding, setAdding] = useState(false);
  const { catalog, skills, plugins, servers, safeMode } = market;
  const allOff = safeMode !== null;

  if (!catalog)
    return <MarketStatusView error={market.error} onRetry={() => void market.refresh()} />;

  const search = query.trim();
  const found = (test: boolean) => search === "" || test;
  const icon = (name: "skill" | "artifact" | "tool") => <Icon icon={name} size={26} />;

  const items: Record<Section, () => ReadonlyArray<Item>> = {
    agents: () => {
      const known = new Set(
        catalog.installs.flatMap((install) => (install.kind === "agent" ? [install.botId] : [])),
      );

      return [
        ...catalog.agents.map((agent) => {
          const install = agentInstall(catalog, agent.slug);

          return {
            id: agent.slug,
            title: agent.name,
            detail: agent.summary,
            media: <AvatarImage avatar={agent.avatar} size={42} />,
            state: outdated(agent, install) ? update : install ? added : null,
            installed: install !== undefined,
            category: agent.category,
            found: found(agentMatches(search, agent)),
          };
        }),
        ...snapshot.bots
          .filter((bot) => bot.archivedAt === null && !known.has(bot.id))
          .map((bot) => ({
            id: `bot:${bot.id}`,
            title: bot.name,
            detail: bot.title,
            media: <BotAvatar bot={bot} size={42} />,
            state: { label: "Yours", tone: "neutral" as const },
            installed: true,
            category: null,
            found: found(matches(search, bot.name, bot.title)),
          })),
      ];
    },
    skills: () => [
      ...skillEntries(catalog).map((entry) => {
        const install = skillsInstall(catalog, entry.slug);

        return {
          id: entry.slug,
          title: entry.slug,
          detail:
            entry.kind === "pack"
              ? `${entry.skills.length} skills. ${entry.summary}`
              : entry.summary,
          media: icon(entry.kind === "pack" ? "artifact" : "skill"),
          state: outdated(entry, install) ? update : install ? added : null,
          installed: install !== undefined,
          category: entry.category,
          found: found(skillMatches(search, entry)),
        };
      }),
      ...(skills?.skills ?? [])
        .filter((skill) => skill.source.type !== "marketplace")
        .map((skill) => ({
          id: `own:${skill.directory}`,
          title: skill.name,
          detail: skill.description,
          media: icon("skill"),
          state: skill.enabled
            ? {
                label: {
                  chef: "Built-in",
                  local: "Yours",
                  "skills.sh": "skills.sh",
                  user: "Home folder",
                  project: "Project",
                  marketplace: "Added",
                }[skill.source.type],
                tone: "neutral" as const,
              }
            : { label: "Off", tone: "neutral" as const },
          installed: true,
          category: null,
          found: found(matches(search, skill.name, skill.description)),
        })),
    ],
    connectors: () => [
      ...catalog.connectors.map((connector) => {
        const server = connectorServer(connector, servers);

        return {
          id: connector.slug,
          title: connector.name,
          detail: connector.summary,
          media: connector.logo ? <ConnectorLogoView source={connector.logo} /> : icon("tool"),
          state: server?.connector?.update ? update : serverState(server),
          installed: server !== undefined,
          category: connector.category,
          found: found(connectorMatches(search, connector)),
        };
      }),
      ...servers
        .filter((server) => !serverConnector(server, { connectors: catalog.connectors }))
        .map((server) => ({
          id: `server:${server.name}`,
          title: server.name,
          detail: server.description || "Added by you",
          media: icon("tool"),
          state: serverState(server),
          installed: true,
          category: null,
          found: found(matches(search, server.name, server.description)),
        })),
    ],
    plugins: () => [
      ...catalog.plugins.map((plugin) => {
        const { installed, pkg } = pluginState(plugin, plugins);
        const own = pluginOf(plugins, pkg);

        return {
          id: plugin.slug,
          title: plugin.name ?? plugin.slug,
          detail: plugin.summary,
          media: icon("artifact"),
          state: installed
            ? pluginPill(own, { allOff, updateAvailable: pkg?.updateAvailable })
            : plugin.example
              ? examplePill
              : null,
          installed,
          category: null,
          found: found(pluginMatches(search, plugin)),
        };
      }),
      ...unlistedPlugins(plugins, catalog.plugins).map(({ id, plugin, pkg }) => {
        const title = plugin?.name ?? packageName(pkg?.source ?? "");
        const extensions =
          plugins?.extensions.filter((extension) => pkg && extension.source === pkg.source) ?? [];

        return {
          id,
          title,
          detail: plugin
            ? [...partsOf(plugin, extensions).map((part) => partNames[part]), plugin.version]
                .filter(Boolean)
                .join(" · ")
            : (pkg?.source ?? ""),
          media: icon("artifact"),
          state: pluginPill(plugin, { allOff, updateAvailable: pkg?.updateAvailable }),
          installed: true,
          category: null,
          found: found(matches(search, title, pkg?.source ?? "")),
          bundled: plugin?.bundled,
        };
      }),
    ],
  };

  const all = items[section]();
  const shown = all.filter(
    (item) =>
      item.found &&
      (only === null ||
        (only === "installed" ? item.installed : item.category === only.slice("in:".length))),
  );

  const categories = catalog.categories.filter((category) =>
    all.some((item) => item.category === category.slug),
  );

  const groups =
    section === "plugins"
      ? [
          { title: "", items: shown.filter((item) => !item.bundled) },
          { title: "Comes with Chef", items: shown.filter((item) => item.bundled) },
        ]
      : only === null
        ? [
            ...categories.map(({ slug, label }) => ({
              title: label,
              items: shown.filter((item) => item.category === slug),
            })),
            {
              title: "On this server",
              items: shown.filter(
                (item) => !categories.some((category) => category.slug === item.category),
              ),
            },
          ]
        : [{ title: "", items: shown }];

  return (
    <MarketView
      section={section}
      query={query}
      empty={shown.length === 0}
      onSection={(next) => {
        setSection(next);
        setOnly(null);
      }}
      onQuery={setQuery}
      onAdd={
        editable
          ? () =>
              section === "agents"
                ? router.push({
                    pathname: "/env/[environmentId]/agent/[botId]/edit",
                    params: {
                      environmentId: environment.environmentId ?? environment.key,
                      botId: "new",
                    },
                  })
                : setAdding(true)
          : undefined
      }
      filters={
        <>
          <Chip
            label="Installed"
            count={all.filter((item) => item.installed).length}
            active={only === "installed"}
            onPress={() => setOnly(only === "installed" ? null : "installed")}
          />
          {categories.map(({ slug, label }) => (
            <Chip
              key={slug}
              label={label}
              active={only === `in:${slug}`}
              onPress={() => setOnly(only === `in:${slug}` ? null : `in:${slug}`)}
            />
          ))}
        </>
      }
      notices={
        <>
          {catalog.hosted === "unavailable" ? (
            <OldCatalogView
              retrying={market.pending === "retry"}
              onRetry={() =>
                void market.run("retry", { type: "marketplace", retry: true }, "marketplace")
              }
            />
          ) : null}
          {section === "plugins" && safeMode ? (
            <SafeModeBanner
              market={market}
              safeMode={safeMode}
              server={environment.label}
              editable={editable}
            />
          ) : null}
        </>
      }
      sheet={
        !adding ? null : section === "skills" ? (
          <SkillSheet market={market} onClose={() => setAdding(false)} />
        ) : section === "connectors" ? (
          <ConnectorSheet market={market} onClose={() => setAdding(false)} />
        ) : (
          <PluginSheet market={market} onClose={() => setAdding(false)} />
        )
      }
    >
      {groups.map((group) =>
        group.items.length === 0 ? null : (
          <MarketGroupView key={group.title} title={group.title}>
            {group.items.map((item) => (
              <MarketItemView
                key={item.id}
                media={item.media}
                title={item.title}
                detail={item.detail}
                state={item.state?.label}
                tone={item.state?.tone}
                onOpen={() =>
                  item.id.startsWith("bot:")
                    ? router.push({
                        pathname: "/env/[environmentId]/agent/[botId]/profile",
                        params: {
                          environmentId: environment.environmentId ?? environment.key,
                          botId: item.id.slice("bot:".length),
                        },
                      })
                    : router.push({
                        pathname: "/marketplace/entry",
                        params: { section, id: item.id },
                      })
                }
              />
            ))}
          </MarketGroupView>
        ),
      )}
    </MarketView>
  );
}

export default function MarketplaceScreen() {
  return (
    <ServerPageScreen title="Marketplace">
      {(page) => <Market key={page.environment.key} {...page} />}
    </ServerPageScreen>
  );
}
