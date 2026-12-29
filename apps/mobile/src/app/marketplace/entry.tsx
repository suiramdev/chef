import { address, connectorServer } from "@chef/client-runtime/marketplace-connectors";
import {
  agentInstall,
  editedText,
  listNames,
  outdated,
  pluginState,
  skillEntries,
  skillsInstall,
  skillUsers,
} from "@chef/client-runtime/marketplace-entries";
import { packageName } from "@chef/client-runtime/pi-package-name";
import { plural } from "@chef/client-runtime/plural";
import type {
  InstalledPlugin,
  InstalledSkill,
  MarketplaceKind,
  McpServer,
  PackagePart,
  PiPackage,
} from "@chef/domain";
import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { Linking } from "react-native";

import { SkillSheet, type SkillText } from "../../marketplace/add-sheet";
import {
  accessNote,
  newPartText,
  partNames,
  partRow,
  partsOf,
  pluginOf,
  pluginProblem,
  removalText,
  unlistedPlugins,
} from "../../marketplace/plugin-state";
import { SafeModeBanner } from "../../marketplace/safe-mode";
import {
  type Market,
  serverState,
  signInToConnector,
  useMarketplace,
} from "../../marketplace/use-marketplace";
import { messageOf, useRemote } from "../../model/remote";
import {
  AgentEntryView,
  ConnectorEntryView,
  ConnectorServerView,
  EntryHeadView,
  EntryIconView,
  EntryLogoView,
  EntryNoticeView,
  EntryStatusView,
  InstallAgentView,
  InstallPluginView,
  MissingEntryView,
  OwnSkillView,
  PluginEntryView,
  RemoveEntryView,
  SkillEntryView,
  SkillFileView,
  UpdateSheetView,
} from "../../screens/marketplace/entry-view";
import { SwitchRow } from "../../settings/parts";
import { type ServerPage, ServerPageScreen } from "../../settings/server-page";
import { AvatarImage } from "../../ui/avatar";
import { Button } from "../../ui/controls";
import { Row } from "../../ui/list";
import { goBack } from "../../ui/screen";
import { toastError } from "../../ui/toast";

type Page = ServerPage & { readonly market: Market };

function UpdateBanner({
  market,
  kind,
  slug,
  from,
  to,
  edited,
}: {
  readonly market: Market;
  readonly kind: MarketplaceKind;
  readonly slug: string;
  readonly from: string;
  readonly to: string;
  readonly edited: string;
}) {
  const [asking, setAsking] = useState(false);
  const update = (edits: "keep" | "replace") => {
    setAsking(false);
    void market.run(
      "update",
      { type: "update-marketplace-entry", kind, slug, edits },
      "marketplace",
      `Updated to ${to}`,
    );
  };

  return (
    <EntryNoticeView
      icon="upgrade"
      title={`${to} is available`}
      detail={`You have ${from}.`}
      action="Update"
      busy={market.pending === "update"}
      onAction={() => (edited ? setAsking(true) : update("replace"))}
    >
      <UpdateSheetView
        open={asking}
        version={to}
        edited={edited}
        agent={kind === "agent"}
        onKeep={() => update("keep")}
        onReplace={() => update("replace")}
        onClose={() => setAsking(false)}
      />
    </EntryNoticeView>
  );
}

function AgentEntry({ environment, snapshot, editable, market, slug }: Page & { slug: string }) {
  const { catalog } = market;
  const agent = catalog?.agents.find((entry) => entry.slug === slug);
  const [installing, setInstalling] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [name, setName] = useState(agent?.name ?? "");

  if (!catalog || !agent) return <MissingEntryView kind="agent" />;
  const install = agentInstall(catalog, slug);
  const bot = snapshot.bots.find((entry) => entry.id === install?.botId);
  const taken = snapshot.bots.some(
    (entry) => entry.archivedAt === null && entry.name.toLowerCase() === name.trim().toLowerCase(),
  );

  const missing = agent.requires.filter((required) => !skillsInstall(catalog, required));
  const others = snapshot.bots.filter((entry) => entry.id !== bot?.id);
  const unused = agent.requires.filter((required) => {
    const used = skillsInstall(catalog, required);

    return used && skillUsers(others, used.skills).length === 0;
  });

  const environmentId = environment.environmentId ?? environment.key;

  return (
    <AgentEntryView
      head={
        <EntryHeadView
          media={<AvatarImage avatar={agent.avatar} size={92} />}
          title={bot?.name ?? agent.name}
          detail={agent.title}
        >
          {bot ? (
            <Button
              label="Open chat"
              onPress={() =>
                router.push({
                  pathname: "/env/[environmentId]/agent/[botId]",
                  params: { environmentId, botId: bot.id },
                })
              }
            />
          ) : editable ? (
            <Button label="Install" onPress={() => setInstalling(true)} />
          ) : null}
        </EntryHeadView>
      }
      notice={
        install && outdated(agent, install) && editable ? (
          <UpdateBanner
            market={market}
            kind="agent"
            slug={slug}
            from={install.version}
            to={agent.version}
            edited={install.edited.length > 0 ? `its ${editedText(install.edited)}` : ""}
          />
        ) : null
      }
      about={agent.description || agent.summary}
      version={install?.version ?? agent.version}
      author={agent.author}
      skills={[...agent.requires, ...agent.builtinSkills].join(", ")}
      instructions={agent.instructions}
      onEdit={
        bot && editable
          ? () =>
              router.push({
                pathname: "/env/[environmentId]/agent/[botId]/edit",
                params: { environmentId, botId: bot.id },
              })
          : undefined
      }
      onRemove={bot && editable ? () => setRemoving(true) : undefined}
      sheets={
        <>
          <InstallAgentView
            open={installing}
            agent={agent.name}
            name={name}
            taken={taken}
            alsoAdds={missing.length > 0 ? listNames(missing) : undefined}
            busy={market.pending === "install"}
            onName={setName}
            onClose={() => setInstalling(false)}
            onInstall={() =>
              void market
                .run(
                  "install",
                  { type: "install-marketplace-entry", kind: "agent", slug, name: name.trim() },
                  "marketplace",
                  `${name.trim()} is ready`,
                )
                .then((done) => done && setInstalling(false))
            }
          />
          <RemoveEntryView
            open={removing}
            title={`Remove ${bot?.name}?`}
            detail={`Its chat with you is deleted too. Its replies stay in your missions.${
              unused.length > 0
                ? ` ${listNames(unused)} go away too, as no other agent uses them.`
                : ""
            }`}
            busy={market.pending === "remove"}
            onClose={() => setRemoving(false)}
            onRemove={() =>
              void market
                .run(
                  "remove",
                  { type: "remove-marketplace-entry", kind: "agent", slug, alsoRemove: unused },
                  "marketplace",
                  "Agent removed",
                )
                .then((done) => done && goBack("/marketplace"))
            }
          />
        </>
      }
    />
  );
}

function SkillFile({
  environmentKey,
  slug,
  path,
  onClose,
}: {
  readonly environmentKey: string;
  readonly slug: string;
  readonly path: string;
  readonly onClose: () => void;
}) {
  const file = useRemote(
    environmentKey,
    { type: "read-marketplace-file", slug, path },
    "marketplace-file",
  );

  return (
    <SkillFileView
      path={path}
      text={file.value?.content}
      error={file.error}
      onRetry={() => void file.refresh()}
      onClose={onClose}
    />
  );
}

function SkillEntryPage({
  environment,
  snapshot,
  editable,
  market,
  slug,
}: Page & { slug: string }) {
  const { catalog, skills } = market;
  const [removing, setRemoving] = useState(false);
  const [file, setFile] = useState<string | null>(null);
  const entry = catalog && skillEntries(catalog).find((item) => item.slug === slug);

  if (!catalog || !entry) return <MissingEntryView kind="skill" />;
  const install = skillsInstall(catalog, slug);
  const own = (skills?.skills ?? []).filter((skill) => install?.skills.includes(skill.name));
  const users = install ? skillUsers(snapshot.bots, install.skills) : [];

  return (
    <SkillEntryView
      head={
        <EntryHeadView
          media={<EntryIconView icon={entry.kind === "pack" ? "artifact" : "skill"} />}
          title={slug}
          detail={entry.summary}
        >
          {!install && editable ? (
            <Button
              label="Install"
              busy={market.pending === "install"}
              onPress={() =>
                void market.run(
                  "install",
                  { type: "install-marketplace-entry", kind: entry.kind, slug },
                  "marketplace",
                  `${slug} is ready`,
                )
              }
            />
          ) : null}
        </EntryHeadView>
      }
      notice={
        install && outdated(entry, install) && editable ? (
          <UpdateBanner
            market={market}
            kind={entry.kind}
            slug={slug}
            from={install.version}
            to={entry.version}
            edited={listNames(install.edited)}
          />
        ) : null
      }
      about={entry.description}
      version={install?.version ?? entry.version}
      author={entry.author}
      license={entry.license}
      usedBy={users.length > 0 ? listNames(users.map((bot) => bot.name)) : undefined}
      source={entry.upstream?.repository}
      onSource={() => void Linking.openURL(entry.upstream?.repository ?? "")}
      contents={entry.kind === "pack" ? "Skills" : "Files"}
      count={entry.kind === "pack" ? entry.skills.length : entry.files.length}
      toggle={
        entry.kind === "skill" && own[0] ? (
          <SkillSwitch market={market} skill={own[0]} editable title="Use this skill" />
        ) : null
      }
      onRemove={install && editable ? () => setRemoving(true) : undefined}
      sheets={
        <>
          {file ? (
            <SkillFile
              environmentKey={environment.key}
              slug={slug}
              path={file}
              onClose={() => setFile(null)}
            />
          ) : null}
          <RemoveEntryView
            open={removing}
            title={`Remove ${slug}?`}
            detail={[
              entry.kind === "pack"
                ? `Removes all ${plural(install?.skills.length ?? 0, "skill")}.`
                : "You can install it again from the Marketplace.",
              users.length > 0
                ? `${listNames(users.map((bot) => bot.name))} will work without it.`
                : null,
            ]
              .filter(Boolean)
              .join(" ")}
            busy={market.pending === "remove"}
            onClose={() => setRemoving(false)}
            onRemove={() =>
              void market
                .run(
                  "remove",
                  { type: "remove-marketplace-entry", kind: entry.kind, slug, alsoRemove: [] },
                  "marketplace",
                  `${slug} removed`,
                )
                .then((done) => done && setRemoving(false))
            }
          />
        </>
      }
    >
      {entry.kind === "pack"
        ? entry.skills.map((skill) => {
            const installed = own.find((item) => item.name === skill.name);

            return installed ? (
              <SkillSwitch key={skill.name} market={market} skill={installed} editable={editable} />
            ) : (
              <Row key={skill.name} title={skill.name} detail={skill.description} detailLines={2} />
            );
          })
        : entry.files.map((path) => (
            <Row
              key={path}
              icon="file"
              title={path}
              trail="forward"
              onPress={() => setFile(path)}
            />
          ))}
    </SkillEntryView>
  );
}

function SkillSwitch({
  market,
  skill,
  editable,
  title,
}: {
  readonly market: Market;
  readonly skill: InstalledSkill;
  readonly editable: boolean;
  readonly title?: string;
}) {
  return (
    <SwitchRow
      title={title ?? skill.name}
      detail={title ? "Off hides it from every agent" : skill.description}
      value={skill.enabled}
      disabled={!editable}
      onChange={(enabled) =>
        market.run(
          "toggle",
          { type: "set-skill-enabled", directory: skill.directory, enabled },
          "skill-catalog",
        )
      }
    />
  );
}

function OwnSkill({
  environment,
  editable,
  market,
  directory,
}: Page & { readonly directory: string }) {
  const skill = market.skills?.skills.find((entry) => entry.directory === directory);
  const [editing, setEditing] = useState<SkillText | null>(null);
  const [removing, setRemoving] = useState(false);
  const mine = skill?.source.type === "local";
  const shared = skill?.source.type === "skills.sh";
  const document = useRemote(
    environment.key,
    skill && mine ? { type: "read-skill", name: skill.name } : null,
    "skill-document",
  );

  if (!skill) return <MissingEntryView kind="skill" />;

  return (
    <OwnSkillView
      head={
        <EntryHeadView
          media={<EntryIconView icon="skill" />}
          title={skill.name}
          detail={skill.description}
        />
      }
      toggle={
        <SkillSwitch market={market} skill={skill} editable={editable} title="Use this skill" />
      }
      folder={skill.directory}
      project={skill.source.type === "project" ? skill.source.projectName : undefined}
      instructions={document.value?.document.content}
      origin={editable ? (mine ? "mine" : shared ? "shared" : undefined) : undefined}
      updating={market.pending === "update"}
      onEdit={document.value ? () => setEditing(document.value?.document ?? null) : undefined}
      onUpdate={() =>
        void market.run(
          "update",
          { type: "update-skills", names: [skill.name] },
          "skill-catalog",
          `${skill.name} is up to date`,
        )
      }
      onRemove={() => setRemoving(true)}
      sheets={
        <>
          {editing ? (
            <SkillSheet
              market={market}
              editing={editing}
              onClose={() => {
                setEditing(null);
                void document.refresh();
              }}
            />
          ) : null}
          <RemoveEntryView
            open={removing}
            title={`${shared ? "Remove" : "Delete"} ${skill.name}?`}
            label={shared ? "Remove" : "Delete"}
            detail={
              shared
                ? "You can add it again from skills.sh."
                : `This deletes ${skill.directory} and every file in it.`
            }
            busy={market.pending === "remove"}
            onClose={() => setRemoving(false)}
            onRemove={() =>
              void market
                .run(
                  "remove",
                  { type: shared ? "remove-skill" : "delete-skill", name: skill.name },
                  "skill-catalog",
                  `${skill.name} ${shared ? "removed" : "deleted"}`,
                )
                .then((done) => done && goBack("/marketplace"))
            }
          />
        </>
      }
    />
  );
}

function ServerRows({
  environment,
  editable,
  market,
  server,
}: Page & { readonly server: McpServer }) {
  const [removing, setRemoving] = useState(false);
  const { status, name } = server;
  const mcp = (tag: string, type: "check-mcp-server" | "sign-out-mcp-server") =>
    void market.run(tag, { type, name }, "mcp-servers");

  const signIn = () =>
    void (
      status.type === "signing-in" && status.url
        ? Linking.openURL(status.url)
        : signInToConnector(environment.key, name)
    ).catch((cause: unknown) => toastError(messageOf(cause)));

  return (
    <ConnectorServerView
      notices={
        <>
          {status.type === "failed" ? (
            <EntryNoticeView
              tone="bad"
              icon="warning"
              title="Couldn’t connect"
              detail={status.message}
              action="Retry"
              secondary
              busy={market.pending === "check"}
              onAction={editable ? () => mcp("check", "check-mcp-server") : undefined}
            />
          ) : null}
          {editable && (status.type === "sign-in-required" || status.type === "signing-in") ? (
            <EntryNoticeView
              tone="warn"
              icon="lock"
              title={status.type === "signing-in" ? "Finish signing in" : "Sign in to use it"}
              detail={`If the last page doesn’t load on this phone, sign in from Chef on ${environment.label}.`}
              action="Sign in"
              onAction={signIn}
            />
          ) : null}
          {server.connector?.update && editable ? (
            <EntryNoticeView
              icon="upgrade"
              title="Its address changed"
              detail={server.connector.update.url}
              action="Accept"
              busy={market.pending === "accept"}
              onAction={() =>
                server.connector?.update &&
                void market.run(
                  "accept",
                  {
                    type: "accept-connector-update",
                    name,
                    update: server.connector.update,
                  },
                  "mcp-servers",
                  "Updated",
                )
              }
            />
          ) : null}
        </>
      }
      toggle={
        <SwitchRow
          title="Use this connector"
          value={server.enabled}
          disabled={!editable}
          onChange={(enabled) =>
            market.run("toggle", { type: "set-mcp-server-enabled", name, enabled }, "mcp-servers")
          }
        />
      }
      status={serverState(server)?.label}
      address={address(server)}
      onSignOut={
        server.signedIn && editable ? () => mcp("sign-out", "sign-out-mcp-server") : undefined
      }
      onRemove={editable ? () => setRemoving(true) : undefined}
      toolCount={status.type === "connected" ? status.tools.length : undefined}
      tools={
        status.type === "connected" && status.tools.length > 0
          ? status.tools.map((tool) => <Row key={tool} title={tool} />)
          : null
      }
      sheet={
        <RemoveEntryView
          open={removing}
          title={`Remove ${name}?`}
          detail="Agents lose its tools, and Chef forgets its sign-in and secrets."
          busy={market.pending === "remove"}
          onClose={() => setRemoving(false)}
          onRemove={() =>
            void market
              .run("remove", { type: "remove-mcp-server", name }, "mcp-servers", `${name} removed`)
              .then((done) => done && goBack("/marketplace"))
          }
        />
      }
    />
  );
}

function ConnectorPage(page: Page & { readonly slug: string }) {
  const { market, slug, editable, environment } = page;
  const connector = market.catalog?.connectors.find((entry) => entry.slug === slug);

  if (!connector) return <MissingEntryView kind="connector" />;
  const server = connectorServer(connector, market.servers);
  const connect = async () => {
    const done = await market.run("connect", { type: "connect-connector", slug }, "mcp-servers");

    if (done && connector.signIn)
      await signInToConnector(environment.key, slug).catch((cause: unknown) =>
        toastError(messageOf(cause)),
      );
  };

  return (
    <ConnectorEntryView
      head={
        <EntryHeadView
          media={
            connector.logo ? (
              <EntryLogoView source={connector.logo} />
            ) : (
              <EntryIconView icon="tool" />
            )
          }
          title={connector.name}
          detail={connector.summary}
        >
          {!server && editable ? (
            <Button
              label="Connect"
              busy={market.pending === "connect"}
              onPress={() => void connect()}
            />
          ) : null}
        </EntryHeadView>
      }
      setup={connector.setup}
      about={connector.description}
      author={connector.author}
      address={server ? undefined : connector.url}
    >
      {server ? <ServerRows {...page} server={server} /> : null}
    </ConnectorEntryView>
  );
}

function PluginPage({
  environment,
  editable,
  market,
  title,
  summary,
  about,
  source,
  pkg,
  plugin,
  listed,
}: Page & {
  readonly title: string;
  readonly summary?: string;
  readonly about?: string;
  readonly source: string;
  readonly pkg: PiPackage | null;
  readonly plugin: InstalledPlugin | null;
  readonly listed?: ReadonlyArray<PackagePart>;
}) {
  const [installing, setInstalling] = useState(false);
  const [removing, setRemoving] = useState(false);
  const extensions =
    market.plugins?.extensions.filter((extension) => pkg && extension.source === pkg.source) ?? [];

  const { chefPlugins, safeMode } = market;
  const server = environment.label;
  const allOff = safeMode !== null;
  const parts = pkg || plugin ? partsOf(plugin, extensions, listed) : (listed ?? []);
  const problem = plugin && pluginProblem(plugin, allOff);
  const install = () =>
    market.run(
      "install",
      { type: "install-pi-package", source },
      "pi-extension-catalog",
      chefPlugins ? `${title} is installed` : `${title} is ready`,
    );

  const setEnabled = (id: string, enabled: boolean, tag = "toggle") =>
    market.run(tag, { type: "set-plugin-enabled", id, enabled }, "plugins");

  return (
    <PluginEntryView
      head={
        <EntryHeadView media={<EntryIconView icon="artifact" />} title={title} detail={summary}>
          {!pkg && !plugin && editable ? (
            <Button
              label="Install"
              busy={market.pending === "install"}
              onPress={() => (chefPlugins ? setInstalling(true) : void install())}
            />
          ) : null}
        </EntryHeadView>
      }
      notices={
        <>
          {safeMode && plugin?.daemon ? (
            <SafeModeBanner
              market={market}
              safeMode={safeMode}
              server={server}
              editable={editable}
            />
          ) : null}
          {problem ? (
            <EntryNoticeView
              tone="bad"
              icon="warning"
              title={
                plugin?.daemon?.running
                  ? "Part of it isn’t working"
                  : `It doesn’t work on ${server}`
              }
              detail={problem}
            />
          ) : null}
          {plugin?.newParts?.length ? (
            <EntryNoticeView
              icon="upgrade"
              title="An update added a part"
              detail={newPartText(plugin)}
              action="Turn on"
              busy={market.pending === "new-part"}
              onAction={editable ? () => void setEnabled(plugin.id, true, "new-part") : undefined}
            />
          ) : null}
          {pkg?.updateAvailable && editable ? (
            <EntryNoticeView
              icon="upgrade"
              title="An update is available"
              action="Update"
              busy={market.pending === "update"}
              onAction={() =>
                void market.run(
                  "update",
                  { type: "update-pi-packages", sources: [pkg.source] },
                  "pi-extension-catalog",
                  "Updated",
                )
              }
            />
          ) : null}
        </>
      }
      about={about}
      toggles={[
        plugin ? (
          <SwitchRow
            key="plugin"
            title="Use this plug-in"
            detail={
              plugin.daemon
                ? `Applies to ${server} at once`
                : parts.includes("app")
                  ? "Applies to the desktop app at once"
                  : undefined
            }
            value={plugin.enabled}
            disabled={!editable}
            onChange={(enabled) => setEnabled(plugin.id, enabled)}
          />
        ) : null,
        ...extensions.map((extension) => (
          <SwitchRow
            key={extension.path}
            title={extension.name}
            detail={chefPlugins ? "Pi extension. New conversations follow this switch" : undefined}
            value={extension.enabled}
            disabled={!editable}
            onChange={(enabled) =>
              market.run(
                "toggle",
                { type: "set-pi-extension-enabled", path: extension.path, enabled },
                "pi-extension-catalog",
              )
            }
          />
        )),
      ]}
      source={plugin?.bundled ? undefined : (pkg?.source ?? source)}
      version={pkg?.version ?? plugin?.version}
      onRemove={pkg && editable ? () => setRemoving(true) : undefined}
      parts={
        chefPlugins && parts.length > 0
          ? parts.map((part) => {
              const { value, detail } = partRow(part, { plugin, extensions, allOff, server });

              return <Row key={part} title={partNames[part]} value={value} detail={detail} />;
            })
          : null
      }
      access={
        chefPlugins
          ? accessNote(parts)
          : "Plug-ins run with full access on the server. New conversations load them."
      }
      sheets={
        <>
          <InstallPluginView
            open={installing}
            title={title}
            detail={`Installing it turns it on at once. ${accessNote(listed ?? [])}${
              listed?.includes("app") ? " Its interface shows only in the desktop app." : ""
            } Install only plug-ins you trust.`}
            busy={market.pending === "install"}
            onInstall={() => void install().then((done) => done && setInstalling(false))}
            onClose={() => setInstalling(false)}
          />
          <RemoveEntryView
            open={removing}
            title={`Remove ${title}?`}
            detail={removalText(plugin, extensions)}
            busy={market.pending === "remove"}
            onClose={() => setRemoving(false)}
            onRemove={() =>
              pkg &&
              void market
                .run(
                  "remove",
                  { type: "remove-pi-package", source: pkg.source },
                  "pi-extension-catalog",
                  `${title} removed`,
                )
                .then((done) => done && goBack("/marketplace"))
            }
          />
        </>
      }
    />
  );
}

function Entry({ section, id, ...page }: ServerPage & { section: string; id: string }) {
  const market = useMarketplace(page.environment);
  const { catalog, plugins, servers } = market;
  const props = { ...page, market };

  if (!catalog)
    return <EntryStatusView error={market.error} onRetry={() => void market.refresh()} />;

  if (section === "agents") return <AgentEntry {...props} slug={id} />;

  if (section === "skills")
    return id.startsWith("own:") ? (
      <OwnSkill {...props} directory={id.slice("own:".length)} />
    ) : (
      <SkillEntryPage {...props} slug={id} />
    );

  if (section === "connectors") {
    const server = servers.find((entry) => `server:${entry.name}` === id);

    return server ? (
      <>
        <EntryHeadView
          media={<EntryIconView icon="tool" />}
          title={server.name}
          detail={server.description}
        />
        <ServerRows {...props} server={server} />
      </>
    ) : (
      <ConnectorPage {...props} slug={id} />
    );
  }

  const plugin = catalog.plugins.find((entry) => entry.slug === id);

  if (plugin) {
    const { pkg } = pluginState(plugin, plugins);

    return (
      <PluginPage
        {...props}
        title={plugin.name ?? plugin.slug}
        summary={plugin.summary}
        about={plugin.description}
        source={plugin.source}
        pkg={pkg}
        plugin={pluginOf(plugins, pkg)}
        listed={plugin.parts}
      />
    );
  }

  const row = unlistedPlugins(plugins, catalog.plugins).find((entry) => entry.id === id);
  const source = row?.pkg?.source ?? row?.plugin?.source;

  return row && source ? (
    <PluginPage
      {...props}
      title={row.plugin?.name ?? packageName(source)}
      source={source}
      pkg={row.pkg}
      plugin={row.plugin}
    />
  ) : (
    <MissingEntryView kind="plugin" />
  );
}

export default function MarketplaceEntryScreen() {
  const { section, id } = useLocalSearchParams<{ section: string; id: string }>();

  return (
    <ServerPageScreen title="Marketplace">
      {(page) => <Entry key={page.environment.key} {...page} section={section} id={id} />}
    </ServerPageScreen>
  );
}
