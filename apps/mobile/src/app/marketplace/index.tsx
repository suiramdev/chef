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
import { Image } from "expo-image";
import { router } from "expo-router";
import { type ReactNode, useState } from "react";
import { StyleSheet, View } from "react-native";

import { ConnectorSheet, PluginSheet, SkillSheet } from "../../marketplace/add-sheet";
import { type Section, serverState, useMarketplace } from "../../marketplace/use-marketplace";
import { type ServerPage, ServerPageScreen } from "../../settings/server-page";
import { AvatarImage, BotAvatar } from "../../ui/avatar";
import { Button, Chip, ChipStrip, TabStrip } from "../../ui/controls";
import { Banner, Empty, Loading, Pill, Problem, type Tone } from "../../ui/feedback";
import { SearchField } from "../../ui/field";
import { Icon } from "../../ui/icon";
import { PlainRows, Row, SectionHeader } from "../../ui/list";

type Item = {
  readonly id: string;
  readonly title: string;
  readonly detail: string;
  readonly media: ReactNode;
  readonly state: { readonly label: string; readonly tone: Tone } | null;
  readonly installed: boolean;
  readonly category: string | null;
  readonly found: boolean;
};

const nouns: Record<Section, string> = {
  agents: "agents",
  skills: "skills",
  connectors: "connectors",
  plugins: "plug-ins",
};

const added = { label: "Added", tone: "neutral" } as const;
const update = { label: "Update", tone: "warn" } as const;

function Market({ environment, snapshot, editable }: ServerPage) {
  const market = useMarketplace(environment);
  const [section, setSection] = useState<Section>("agents");
  const [only, setOnly] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [adding, setAdding] = useState(false);
  const { catalog, skills, plugins, servers } = market;

  if (!catalog)
    return market.error ? (
      <Problem message={market.error} onRetry={() => void market.refresh()} />
    ) : (
      <Loading label="Loading the Marketplace" />
    );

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
          media: connector.logo ? (
            <Image source={connector.logo} style={styles.logo} contentFit="contain" />
          ) : (
            icon("tool")
          ),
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

        return {
          id: plugin.slug,
          title: plugin.slug,
          detail: plugin.summary,
          media: icon("artifact"),
          state: pkg?.updateAvailable ? update : installed ? added : null,
          installed,
          category: null,
          found: found(pluginMatches(search, plugin)),
        };
      }),
      ...(plugins?.packages ?? [])
        .filter(
          (pkg) =>
            !catalog.plugins.some(
              (plugin) => packageName(plugin.source) === packageName(pkg.source),
            ),
        )
        .map((pkg) => ({
          id: `package:${pkg.source}`,
          title: packageName(pkg.source),
          detail: pkg.source,
          media: icon("artifact"),
          state: pkg.updateAvailable ? update : added,
          installed: true,
          category: null,
          found: found(matches(search, pkg.source)),
        })),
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
    only === null && section !== "plugins"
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
    <>
      <TabStrip<Section>
        active={section}
        onChange={(next) => {
          setSection(next);
          setOnly(null);
        }}
        tabs={[
          { id: "agents", label: "Agents" },
          { id: "skills", label: "Skills" },
          { id: "connectors", label: "Connectors" },
          { id: "plugins", label: "Plug-ins" },
        ]}
      />
      <SearchField value={query} onChangeText={setQuery} placeholder={`Search ${nouns[section]}`} />
      <ChipStrip>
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
      </ChipStrip>
      {catalog.hosted === "unavailable" ? (
        <View style={styles.banner}>
          <Banner
            icon="wifi-off"
            title="Showing what came with Chef"
            detail="The server couldn’t load the latest catalog."
            action={
              <Button
                label="Retry"
                size="sm"
                tone="secondary"
                busy={market.pending === "retry"}
                onPress={() =>
                  void market.run("retry", { type: "marketplace", retry: true }, "marketplace")
                }
              />
            }
          />
        </View>
      ) : null}
      {shown.length === 0 ? (
        <Empty icon="store" title={`No ${nouns[section]} match`} />
      ) : (
        groups.map((group) =>
          group.items.length === 0 ? null : (
            <View key={group.title}>
              {group.title ? <SectionHeader title={group.title} /> : null}
              <PlainRows>
                {group.items.map((item) => (
                  <Row
                    key={item.id}
                    media={<View style={styles.media}>{item.media}</View>}
                    title={item.title}
                    detail={item.detail}
                    detailLines={2}
                    control={
                      item.state ? (
                        <Pill label={item.state.label} tone={item.state.tone} />
                      ) : undefined
                    }
                    onPress={() =>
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
              </PlainRows>
            </View>
          ),
        )
      )}
      {editable ? (
        <View style={styles.add}>
          <Button
            label={
              {
                agents: "Create an agent",
                skills: "Add your own skill",
                connectors: "Add your own connector",
                plugins: "Add your own plug-in",
              }[section]
            }
            icon="add"
            tone="secondary"
            onPress={() =>
              section === "agents"
                ? router.push({
                    pathname: "/env/[environmentId]/agent/[botId]/edit",
                    params: {
                      environmentId: environment.environmentId ?? environment.key,
                      botId: "new",
                    },
                  })
                : setAdding(true)
            }
          />
        </View>
      ) : null}
      {!adding ? null : section === "skills" ? (
        <SkillSheet market={market} onClose={() => setAdding(false)} />
      ) : section === "connectors" ? (
        <ConnectorSheet market={market} onClose={() => setAdding(false)} />
      ) : (
        <PluginSheet market={market} onClose={() => setAdding(false)} />
      )}
    </>
  );
}

export default function MarketplaceScreen() {
  return (
    <ServerPageScreen title="Marketplace">
      {(page) => <Market key={page.environment.key} {...page} />}
    </ServerPageScreen>
  );
}

const styles = StyleSheet.create({
  banner: { paddingHorizontal: 16, paddingBottom: 6 },
  media: { width: 42, height: 42, alignItems: "center", justifyContent: "center" },
  logo: { width: 30, height: 30 },
  add: { padding: 16 },
});
