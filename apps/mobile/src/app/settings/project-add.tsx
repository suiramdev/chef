import type { ForgeProvider } from "@chef/domain";
import type { ForgePage, RepositorySource } from "@chef/protocol";
import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";

import { environments, type EnvironmentView } from "../../model/environments";
import { messageOf, useRemote, useSend } from "../../model/remote";
import { ServerPageScreen } from "../../settings/server-page";
import { Button, Chip, ChipStrip, IconButton } from "../../ui/controls";
import { Empty, Loading, Problem } from "../../ui/feedback";
import { Field, SearchField } from "../../ui/field";
import { Group, Note, PlainRows, Row, SectionHeader } from "../../ui/list";
import { goBack } from "../../ui/screen";
import { toast } from "../../ui/toast";

type Picked = { readonly label: string; readonly source: RepositorySource };

type Tab = ForgeProvider | "url" | "folder";

const tabs: ReadonlyArray<{ readonly id: Tab; readonly label: string }> = [
  { id: "github", label: "GitHub" },
  { id: "gitlab", label: "GitLab" },
  { id: "gitea", label: "Gitea / Codeberg" },
  { id: "forgejo", label: "Forgejo" },
  { id: "url", label: "Git URL" },
  { id: "folder", label: "Folder" },
];

const keyOf = (source: RepositorySource) => (source.type === "local" ? source.path : source.url);

const lastPart = (text: string) =>
  text
    .replace(/\.git$/, "")
    .split(/[\\/:]/)
    .findLast(Boolean) ?? text;

function Listing({
  environment,
  provider,
  picked,
  onToggle,
}: {
  readonly environment: EnvironmentView;
  readonly provider: ForgeProvider;
  readonly picked: ReadonlyArray<Picked>;
  readonly onToggle: (picked: Picked) => void;
}) {
  const { key, snapshot } = environment;
  const status = useRemote(key, { type: "forge-status", provider }, "forge-status", {
    timeoutMs: 30_000,
  });

  const [chosenHost, setHost] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [pages, setPages] = useState<ReadonlyArray<ForgePage>>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const hosts = (status.value?.status.signIns ?? []).filter(
    ({ hostname }) =>
      !snapshot?.disabledForgeHosts.some(
        (host) => host.provider === provider && host.hostname === hostname,
      ),
  );

  const hostname = chosenHost ?? hosts[0]?.hostname ?? null;

  const load = async (page: number) => {
    if (!hostname) return;
    setLoading(true);
    setError(null);

    try {
      const reply = await environments.call(
        key,
        { type: "forge-repositories", query: { provider, hostname, page } },
        "forge-repositories",
        45_000,
      );

      setPages((current) => (page === 1 ? [reply.page] : [...current, reply.page]));
    } catch (cause) {
      setError(messageOf(cause));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setPages([]);
    void load(1);
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [hostname]);

  if (status.error) return <Problem message={status.error} onRetry={() => void status.refresh()} />;
  if (!status.value) return <Loading label="Checking your accounts" />;

  if (!hostname)
    return (
      <Empty
        icon="lock"
        title={
          status.value.status.cli === "installed"
            ? "Not signed in on this server"
            : "Its command-line tool isn’t installed"
        }
        detail="Use a Git URL, or set it up under Source control."
        action={
          <Button
            label="Source control"
            size="sm"
            tone="secondary"
            onPress={() => router.push("/settings/source-control")}
          />
        }
      />
    );

  const next = pages.at(-1)?.nextPage ?? null;
  const shown = pages
    .flatMap((page) => page.repositories)
    .filter((repository) => repository.fullName.toLowerCase().includes(query.trim().toLowerCase()));

  return (
    <>
      {hosts.length > 1 ? (
        <ChipStrip>
          {hosts.map((host) => (
            <Chip
              key={host.hostname}
              label={host.hostname}
              active={host.hostname === hostname}
              onPress={() => setHost(host.hostname)}
            />
          ))}
        </ChipStrip>
      ) : null}
      <SearchField value={query} onChangeText={setQuery} placeholder="Search repositories" />
      {error ? (
        <Problem message={error} onRetry={() => void load(pages.length + 1)} />
      ) : pages.length === 0 ? (
        <Loading label="Loading repositories" />
      ) : shown.length === 0 ? (
        <Empty icon="git-branch" title="No repositories match" />
      ) : (
        <PlainRows>
          {shown.map((repository) => (
            <Row
              key={repository.url}
              icon="git-branch"
              title={repository.name}
              detail={repository.owner}
              trail={
                picked.some(({ source }) => keyOf(source) === repository.url) ? "check" : undefined
              }
              onPress={() =>
                onToggle({
                  label: repository.name,
                  source: { type: "clone", provider, url: repository.url },
                })
              }
            />
          ))}
        </PlainRows>
      )}
      {next !== null && pages.length > 0 && !error ? (
        <View style={styles.search}>
          <Button
            label="Load more"
            tone="secondary"
            busy={loading}
            onPress={() => void load(next)}
          />
        </View>
      ) : null}
    </>
  );
}

function AddProject({
  environment,
  projectId,
  picked,
  setPicked,
  name,
  setName,
}: {
  readonly environment: EnvironmentView;
  readonly projectId: string | undefined;
  readonly picked: ReadonlyArray<Picked>;
  readonly setPicked: (picked: ReadonlyArray<Picked>) => void;
  readonly name: string;
  readonly setName: (name: string) => void;
}) {
  const [tab, setTab] = useState<Tab>("github");
  const [text, setText] = useState("");

  const toggle = (entry: Picked) => {
    const without = picked.filter(({ source }) => keyOf(source) !== keyOf(entry.source));
    setPicked(without.length < picked.length ? without : [...picked, entry]);
  };

  const add = () => {
    const value = text.trim();

    if (!value) return;
    toggle({
      label: lastPart(value),
      source:
        tab === "folder"
          ? { type: "local", path: value }
          : { type: "clone", provider: "git", url: value },
    });

    setText("");
  };

  return (
    <>
      {projectId ? null : (
        <View style={styles.form}>
          <Field
            label="Name"
            value={name}
            onChangeText={setName}
            placeholder={picked[0]?.label ?? "My product"}
          />
        </View>
      )}
      {picked.length > 0 ? (
        <>
          <SectionHeader title="Adding" count={picked.length} />
          <Group>
            {picked.map((entry) => (
              <Row
                key={keyOf(entry.source)}
                icon="git-branch"
                title={entry.label}
                detail={keyOf(entry.source)}
                detailLines={1}
                control={
                  <IconButton
                    icon="close"
                    label={`Remove ${entry.label}`}
                    onPress={() => toggle(entry)}
                  />
                }
              />
            ))}
          </Group>
        </>
      ) : null}
      <SectionHeader title="Repositories" />
      <ChipStrip>
        {tabs.map(({ id, label }) => (
          <Chip
            key={id}
            label={label}
            active={tab === id}
            onPress={() => {
              setTab(id);
              setText("");
            }}
          />
        ))}
      </ChipStrip>
      {tab === "url" || tab === "folder" ? (
        <View style={styles.form}>
          <Field
            label={tab === "url" ? "Git URL" : `Folder on ${environment.label}`}
            mono
            value={text}
            onChangeText={setText}
            autoCapitalize="none"
            autoCorrect={false}
            placeholder={tab === "url" ? "https://github.com/you/repo.git" : "~/code/my-repo"}
            onSubmitEditing={add}
          />
          <Button label="Add" tone="secondary" disabled={!text.trim()} onPress={add} />
        </View>
      ) : (
        <Listing
          key={tab}
          environment={environment}
          provider={tab}
          picked={picked}
          onToggle={toggle}
        />
      )}
      <Note>
        {tab === "folder"
          ? "A checkout that’s already on that computer."
          : `Cloned into ${environment.snapshot?.projectsDirectory ?? "the projects folder"} on ${environment.label}.`}
      </Note>
    </>
  );
}

export default function AddProjectScreen() {
  const { projectId } = useLocalSearchParams<{ projectId?: string }>();
  const [picked, setPicked] = useState<ReadonlyArray<Picked>>([]);
  const [name, setName] = useState("");

  return (
    <ServerPageScreen
      title={projectId ? "Add repository" : "New project"}
      actions={(page) =>
        page.editable ? (
          <SaveButton
            environment={page.environment}
            projectId={projectId}
            picked={picked}
            name={name.trim() || (picked[0]?.label ?? "")}
          />
        ) : null
      }
    >
      {({ environment, editable }) =>
        editable ? (
          <AddProject
            key={environment.key}
            environment={environment}
            projectId={projectId}
            picked={picked}
            setPicked={setPicked}
            name={name}
            setName={setName}
          />
        ) : null
      }
    </ServerPageScreen>
  );
}

function SaveButton({
  environment,
  projectId,
  picked,
  name,
}: {
  readonly environment: EnvironmentView;
  readonly projectId: string | undefined;
  readonly picked: ReadonlyArray<Picked>;
  readonly name: string;
}) {
  const { busy, send } = useSend(environment.key);
  const sources = picked.map(({ source }) => source);
  const save = async () => {
    const done = projectId
      ? await send({ type: "attach-repositories", projectId, sources }, "snapshot", {
          timeoutMs: 600_000,
        })
      : await send({ type: "create-project", name, sources }, "project-created", {
          timeoutMs: 600_000,
        });

    if (!done) return;
    toast(projectId ? "Repositories added" : `${name} is ready`);
    goBack("/settings/projects");
  };

  return (
    <Button
      label={projectId ? "Add" : "Create"}
      size="sm"
      busy={busy}
      disabled={projectId ? picked.length === 0 : !name}
      onPress={() => void save()}
    />
  );
}

const styles = StyleSheet.create({
  form: { paddingHorizontal: 16, paddingVertical: 8, gap: 10 },
  search: { paddingHorizontal: 16, paddingVertical: 6 },
});
