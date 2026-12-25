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
import type { InstalledSkill, MarketplaceKind, McpServer, PiPackage } from "@chef/domain";
import { Image } from "expo-image";
import { router, useLocalSearchParams } from "expo-router";
import { type ReactNode, useState } from "react";
import { Linking, StyleSheet, View } from "react-native";

import { SkillSheet, type SkillText } from "../../marketplace/add-sheet";
import {
  type Market,
  serverState,
  signInToConnector,
  useMarketplace,
} from "../../marketplace/use-marketplace";
import { messageOf, useRemote } from "../../model/remote";
import { SwitchRow } from "../../settings/parts";
import { type ServerPage, ServerPageScreen } from "../../settings/server-page";
import { AvatarImage } from "../../ui/avatar";
import { Button } from "../../ui/controls";
import { Banner, Empty, Loading, Problem } from "../../ui/feedback";
import { Field } from "../../ui/field";
import { Icon } from "../../ui/icon";
import { Group, Note, Row, SectionHeader } from "../../ui/list";
import { Markdown } from "../../ui/markdown";
import { goBack } from "../../ui/screen";
import { Sheet } from "../../ui/sheet";
import { Txt } from "../../ui/text";
import { toastError } from "../../ui/toast";

type Page = ServerPage & { readonly market: Market };

function Head({
  media,
  title,
  detail,
  children,
}: {
  readonly media: ReactNode;
  readonly title: string;
  readonly detail?: string;
  readonly children?: ReactNode;
}) {
  return (
    <View style={styles.head}>
      {media}
      <Txt variant="heading" style={styles.center}>
        {title}
      </Txt>
      {detail ? (
        <Txt variant="small" tone="mutedForeground" style={styles.center}>
          {detail}
        </Txt>
      ) : null}
      {children}
    </View>
  );
}

function RemoveSheet({
  title,
  detail,
  label = "Remove",
  open,
  busy,
  onClose,
  onRemove,
}: {
  readonly title: string;
  readonly detail: string;
  readonly label?: string;
  readonly open: boolean;
  readonly busy: boolean;
  readonly onClose: () => void;
  readonly onRemove: () => void;
}) {
  return (
    <Sheet
      open={open}
      title={title}
      onClose={onClose}
      footer={<Button label={label} tone="destructive" busy={busy} onPress={onRemove} />}
    >
      <Txt tone="mutedForeground" style={styles.words}>
        {detail}
      </Txt>
    </Sheet>
  );
}

function About({ text }: { readonly text: string }) {
  return text.trim() ? (
    <View style={styles.about}>
      <Markdown text={text} />
    </View>
  ) : null;
}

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
    <View style={styles.banner}>
      <Banner
        icon="upgrade"
        title={`${to} is available`}
        detail={`You have ${from}.`}
        action={
          <Button
            label="Update"
            size="sm"
            busy={market.pending === "update"}
            onPress={() => (edited ? setAsking(true) : update("replace"))}
          />
        }
      />
      <Sheet open={asking} title={`Update to ${to}?`} onClose={() => setAsking(false)}>
        <Txt tone="mutedForeground" style={styles.words}>
          {`You changed ${edited}.`}
        </Txt>
        <Group>
          <Row
            title={kind === "agent" ? "Keep my changes" : "Keep a copy of mine"}
            detail={
              kind === "agent"
                ? "Updates everything else."
                : "Saves your version as a skill ending in -edited."
            }
            onPress={() => update("keep")}
          />
          <Row
            title="Use the new version"
            detail="Your changes are lost."
            tone="destructive"
            onPress={() => update("replace")}
          />
        </Group>
      </Sheet>
    </View>
  );
}

function AgentEntry({ environment, snapshot, editable, market, slug }: Page & { slug: string }) {
  const { catalog } = market;
  const agent = catalog?.agents.find((entry) => entry.slug === slug);
  const [installing, setInstalling] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [name, setName] = useState(agent?.name ?? "");

  if (!catalog || !agent) return <Empty icon="chef-hat" title="Agent not found" />;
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
    <>
      <Head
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
      </Head>
      {install && outdated(agent, install) && editable ? (
        <UpdateBanner
          market={market}
          kind="agent"
          slug={slug}
          from={install.version}
          to={agent.version}
          edited={install.edited.length > 0 ? `its ${editedText(install.edited)}` : ""}
        />
      ) : null}
      <About text={agent.description || agent.summary} />
      <Group>
        <Row title="Version" value={install?.version ?? agent.version} />
        <Row title="Made by" value={agent.author} />
        <Row
          title="Skills it needs"
          value={[...agent.requires, ...agent.builtinSkills].join(", ") || "None"}
        />
      </Group>
      <SectionHeader title="Instructions" />
      <About text={agent.instructions} />
      {bot && editable ? (
        <Group>
          <Row
            title="Edit"
            icon="edit"
            trail="forward"
            onPress={() =>
              router.push({
                pathname: "/env/[environmentId]/agent/[botId]/edit",
                params: { environmentId, botId: bot.id },
              })
            }
          />
          <Row title="Remove" icon="delete" tone="destructive" onPress={() => setRemoving(true)} />
        </Group>
      ) : null}
      <Sheet
        open={installing}
        title={`Install ${agent.name}`}
        onClose={() => setInstalling(false)}
        footer={
          <Button
            label="Install"
            busy={market.pending === "install"}
            disabled={!name.trim() || taken}
            onPress={() =>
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
        }
      >
        <View style={styles.form}>
          <Field
            label="Name"
            maxLength={64}
            value={name}
            onChangeText={setName}
            error={taken ? "You already have an agent with this name." : null}
            help={`Mention it as @${name.trim()}.`}
          />
          {missing.length > 0 ? (
            <Txt variant="small" tone="mutedForeground">
              {`Also adds ${listNames(missing)}, which it needs.`}
            </Txt>
          ) : null}
        </View>
      </Sheet>
      <RemoveSheet
        open={removing}
        title={`Remove ${bot?.name}?`}
        detail={`Its chat with you is deleted too. Its replies stay in your missions.${
          unused.length > 0 ? ` ${listNames(unused)} go away too, as no other agent uses them.` : ""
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
    <Sheet open title={path} onClose={onClose}>
      {file.error ? (
        <Problem message={file.error} onRetry={() => void file.refresh()} />
      ) : file.value ? (
        <About text={file.value.content} />
      ) : (
        <Loading label="Reading the file" />
      )}
    </Sheet>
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

  if (!catalog || !entry) return <Empty icon="skill" title="Skill not found" />;
  const install = skillsInstall(catalog, slug);
  const own = (skills?.skills ?? []).filter((skill) => install?.skills.includes(skill.name));
  const users = install ? skillUsers(snapshot.bots, install.skills) : [];

  return (
    <>
      <Head
        media={<Icon icon={entry.kind === "pack" ? "artifact" : "skill"} size={44} />}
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
      </Head>
      {install && outdated(entry, install) && editable ? (
        <UpdateBanner
          market={market}
          kind={entry.kind}
          slug={slug}
          from={install.version}
          to={entry.version}
          edited={listNames(install.edited)}
        />
      ) : null}
      <About text={entry.description} />
      <Group>
        <Row title="Version" value={install?.version ?? entry.version} />
        <Row title="Made by" value={entry.author} />
        <Row title="License" value={entry.license} />
        {users.length > 0 ? (
          <Row title="Used by" value={listNames(users.map((bot) => bot.name))} />
        ) : null}
        {entry.upstream ? (
          <Row
            title="Source"
            detail={entry.upstream.repository}
            trail="open"
            onPress={() => void Linking.openURL(entry.upstream?.repository ?? "")}
          />
        ) : null}
      </Group>
      {entry.kind === "pack" ? (
        <>
          <SectionHeader title="Skills" count={entry.skills.length} />
          <Group>
            {entry.skills.map((skill) => {
              const installed = own.find((item) => item.name === skill.name);

              return installed ? (
                <SkillSwitch
                  key={skill.name}
                  market={market}
                  skill={installed}
                  editable={editable}
                />
              ) : (
                <Row
                  key={skill.name}
                  title={skill.name}
                  detail={skill.description}
                  detailLines={2}
                />
              );
            })}
          </Group>
        </>
      ) : (
        <>
          <SectionHeader title="Files" count={entry.files.length} />
          <Group>
            {entry.files.map((path) => (
              <Row
                key={path}
                icon="file"
                title={path}
                trail="forward"
                onPress={() => setFile(path)}
              />
            ))}
          </Group>
        </>
      )}
      {install && editable ? (
        <>
          <View style={styles.gap} />
          <Group>
            {entry.kind === "skill" && own[0] ? (
              <SkillSwitch market={market} skill={own[0]} editable title="Use this skill" />
            ) : null}
            <Row
              title="Remove"
              icon="delete"
              tone="destructive"
              onPress={() => setRemoving(true)}
            />
          </Group>
        </>
      ) : null}
      {file ? (
        <SkillFile
          environmentKey={environment.key}
          slug={slug}
          path={file}
          onClose={() => setFile(null)}
        />
      ) : null}
      <RemoveSheet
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

  if (!skill) return <Empty icon="skill" title="Skill not found" />;

  return (
    <>
      <Head media={<Icon icon="skill" size={44} />} title={skill.name} detail={skill.description} />
      <Group>
        <SkillSwitch market={market} skill={skill} editable={editable} title="Use this skill" />
        <Row title="Folder" detail={skill.directory} />
        {skill.source.type === "project" ? (
          <Row title="Project" value={skill.source.projectName} />
        ) : null}
      </Group>
      {document.value ? (
        <>
          <SectionHeader title="Instructions" />
          <About text={document.value.document.content} />
        </>
      ) : null}
      {editable && (mine || shared) ? (
        <>
          <View style={styles.gap} />
          <Group>
            {mine ? (
              <Row
                title="Edit"
                icon="edit"
                trail="forward"
                tone={document.value ? "default" : "dim"}
                onPress={
                  document.value ? () => setEditing(document.value?.document ?? null) : undefined
                }
              />
            ) : (
              <Row
                title={market.pending === "update" ? "Updating…" : "Update from skills.sh"}
                icon="regenerate"
                onPress={() =>
                  void market.run(
                    "update",
                    { type: "update-skills", names: [skill.name] },
                    "skill-catalog",
                    `${skill.name} is up to date`,
                  )
                }
              />
            )}
            <Row
              title={shared ? "Remove" : "Delete"}
              icon="delete"
              tone="destructive"
              onPress={() => setRemoving(true)}
            />
          </Group>
        </>
      ) : null}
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
      <RemoveSheet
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
    <>
      {status.type === "failed" ? (
        <View style={styles.banner}>
          <Banner
            tone="bad"
            icon="warning"
            title="Couldn’t connect"
            detail={status.message}
            action={
              editable ? (
                <Button
                  label="Retry"
                  size="sm"
                  tone="secondary"
                  busy={market.pending === "check"}
                  onPress={() => mcp("check", "check-mcp-server")}
                />
              ) : undefined
            }
          />
        </View>
      ) : null}
      {editable && (status.type === "sign-in-required" || status.type === "signing-in") ? (
        <View style={styles.banner}>
          <Banner
            tone="warn"
            icon="lock"
            title={status.type === "signing-in" ? "Finish signing in" : "Sign in to use it"}
            detail={`If the last page doesn’t load on this phone, sign in from Chef on ${environment.label}.`}
            action={<Button label="Sign in" size="sm" onPress={signIn} />}
          />
        </View>
      ) : null}
      {server.connector?.update && editable ? (
        <View style={styles.banner}>
          <Banner
            icon="upgrade"
            title="Its address changed"
            detail={server.connector.update.url}
            action={
              <Button
                label="Accept"
                size="sm"
                busy={market.pending === "accept"}
                onPress={() =>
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
            }
          />
        </View>
      ) : null}
      <Group>
        <SwitchRow
          title="Use this connector"
          value={server.enabled}
          disabled={!editable}
          onChange={(enabled) =>
            market.run("toggle", { type: "set-mcp-server-enabled", name, enabled }, "mcp-servers")
          }
        />
        <Row title="Status" value={serverState(server)?.label} />
        <Row title="Address" detail={address(server)} />
        {server.signedIn && editable ? (
          <Row
            title="Sign out"
            icon="lock"
            onPress={() => mcp("sign-out", "sign-out-mcp-server")}
          />
        ) : null}
        {editable ? (
          <Row title="Remove" icon="delete" tone="destructive" onPress={() => setRemoving(true)} />
        ) : null}
      </Group>
      {status.type === "connected" && status.tools.length > 0 ? (
        <>
          <SectionHeader title="Tools" count={status.tools.length} />
          <Group>
            {status.tools.map((tool) => (
              <Row key={tool} title={tool} />
            ))}
          </Group>
        </>
      ) : null}
      <RemoveSheet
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
    </>
  );
}

function ConnectorPage(page: Page & { readonly slug: string }) {
  const { market, slug, editable, environment } = page;
  const connector = market.catalog?.connectors.find((entry) => entry.slug === slug);

  if (!connector) return <Empty icon="tool" title="Connector not found" />;
  const server = connectorServer(connector, market.servers);
  const connect = async () => {
    const done = await market.run("connect", { type: "connect-connector", slug }, "mcp-servers");

    if (done && connector.signIn)
      await signInToConnector(environment.key, slug).catch((cause: unknown) =>
        toastError(messageOf(cause)),
      );
  };

  return (
    <>
      <Head
        media={
          connector.logo ? (
            <Image source={connector.logo} style={styles.logo} contentFit="contain" />
          ) : (
            <Icon icon="tool" size={44} />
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
      </Head>
      {connector.setup ? <Note>{connector.setup}</Note> : null}
      <About text={connector.description} />
      {server ? <ServerRows {...page} server={server} /> : null}
      <View style={styles.gap} />
      <Group>
        <Row title="Made by" value={connector.author} />
        {server ? null : <Row title="Address" detail={connector.url} />}
      </Group>
    </>
  );
}

function PluginPage({
  editable,
  market,
  title,
  summary,
  about,
  source,
  pkg,
}: Page & {
  readonly title: string;
  readonly summary?: string;
  readonly about?: string;
  readonly source: string;
  readonly pkg: PiPackage | null;
}) {
  const [removing, setRemoving] = useState(false);
  const extensions =
    market.plugins?.extensions.filter((extension) => pkg && extension.source === pkg.source) ?? [];

  return (
    <>
      <Head media={<Icon icon="artifact" size={44} />} title={title} detail={summary}>
        {!pkg && editable ? (
          <Button
            label="Install"
            busy={market.pending === "install"}
            onPress={() =>
              void market.run(
                "install",
                { type: "install-pi-package", source },
                "pi-extension-catalog",
                `${title} is ready`,
              )
            }
          />
        ) : null}
      </Head>
      {pkg?.updateAvailable && editable ? (
        <View style={styles.banner}>
          <Banner
            icon="upgrade"
            title="An update is available"
            action={
              <Button
                label="Update"
                size="sm"
                busy={market.pending === "update"}
                onPress={() =>
                  void market.run(
                    "update",
                    { type: "update-pi-packages", sources: [pkg.source] },
                    "pi-extension-catalog",
                    "Updated",
                  )
                }
              />
            }
          />
        </View>
      ) : null}
      {about ? <About text={about} /> : null}
      <Group>
        {extensions.map((extension) => (
          <SwitchRow
            key={extension.path}
            title={extension.name}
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
        ))}
        <Row title="Package" detail={pkg?.source ?? source} />
        {pkg?.version ? <Row title="Version" value={pkg.version} /> : null}
        {pkg && editable ? (
          <Row title="Remove" icon="delete" tone="destructive" onPress={() => setRemoving(true)} />
        ) : null}
      </Group>
      <Note>Plug-ins run with full access on the server. New conversations load them.</Note>
      <RemoveSheet
        open={removing}
        title={`Remove ${title}?`}
        detail={
          market.plugins?.plugins?.some((item) => item.source === pkg?.source && item.hasData)
            ? "New conversations won’t load it. The server keeps the data it saved; to delete it too, remove it from the desktop app."
            : "New conversations won’t load it."
        }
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
  );
}

function Entry({ section, id, ...page }: ServerPage & { section: string; id: string }) {
  const market = useMarketplace(page.environment);
  const { catalog, plugins, servers } = market;
  const props = { ...page, market };

  if (!catalog)
    return market.error ? (
      <Problem message={market.error} onRetry={() => void market.refresh()} />
    ) : (
      <Loading label="Loading" />
    );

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
        <Head
          media={<Icon icon="tool" size={44} />}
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

  if (plugin)
    return (
      <PluginPage
        {...props}
        title={plugin.slug}
        summary={plugin.summary}
        about={plugin.description}
        source={plugin.source}
        pkg={pluginState(plugin, plugins).pkg}
      />
    );

  const pkg = plugins?.packages.find((entry) => `package:${entry.source}` === id);

  return pkg ? (
    <PluginPage {...props} title={packageName(pkg.source)} source={pkg.source} pkg={pkg} />
  ) : (
    <Empty icon="artifact" title="Plug-in not found" />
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

const styles = StyleSheet.create({
  head: { alignItems: "center", gap: 8, paddingHorizontal: 24, paddingBottom: 16 },
  center: { textAlign: "center" },
  about: { paddingHorizontal: 20, paddingBottom: 16 },
  banner: { paddingHorizontal: 16, paddingBottom: 12 },
  form: { paddingHorizontal: 16, gap: 12 },
  words: { paddingHorizontal: 20, paddingBottom: 12 },
  gap: { height: 14 },
  logo: { width: 56, height: 56 },
});
