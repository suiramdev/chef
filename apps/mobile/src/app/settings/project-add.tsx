import type { ForgeProvider } from "@chef/domain";
import type { ForgePage, RepositorySource } from "@chef/protocol";
import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";

import { environments, type EnvironmentView } from "../../model/environments";
import { messageOf, useRemote, useSend } from "../../model/remote";
import {
  AddProjectView,
  ForgeSignedOutView,
  ListedRepositoryView,
  PickedRepositoryView,
  RepositoryListView,
  type SourceTab,
} from "../../screens/settings/project-add-view";
import { ServerPageScreen } from "../../settings/server-page";
import { Button, Chip } from "../../ui/controls";
import { Loading, Problem } from "../../ui/feedback";
import { goBack } from "../../ui/screen";
import { toast } from "../../ui/toast";

type Picked = { readonly label: string; readonly source: RepositorySource };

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
      <ForgeSignedOutView
        installed={status.value.status.cli === "installed"}
        onSourceControl={() => router.push("/settings/source-control")}
      />
    );

  const next = pages.at(-1)?.nextPage ?? null;
  const shown = pages
    .flatMap((page) => page.repositories)
    .filter((repository) => repository.fullName.toLowerCase().includes(query.trim().toLowerCase()));

  return (
    <RepositoryListView
      hosts={
        hosts.length > 1
          ? hosts.map((host) => (
              <Chip
                key={host.hostname}
                label={host.hostname}
                active={host.hostname === hostname}
                onPress={() => setHost(host.hostname)}
              />
            ))
          : null
      }
      query={query}
      problem={error}
      loading={pages.length === 0}
      empty={shown.length === 0}
      loadingMore={loading}
      onQuery={setQuery}
      onRetry={() => void load(pages.length + 1)}
      onMore={next !== null && pages.length > 0 && !error ? () => void load(next) : undefined}
    >
      {shown.map((repository) => (
        <ListedRepositoryView
          key={repository.url}
          name={repository.name}
          owner={repository.owner}
          picked={picked.some(({ source }) => keyOf(source) === repository.url)}
          onPress={() =>
            onToggle({
              label: repository.name,
              source: { type: "clone", provider, url: repository.url },
            })
          }
        />
      ))}
    </RepositoryListView>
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
  const [tab, setTab] = useState<SourceTab>("github");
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
    <AddProjectView
      named={!projectId}
      name={name}
      suggestedName={picked[0]?.label}
      pickedCount={picked.length}
      picked={picked.map((entry) => (
        <PickedRepositoryView
          key={keyOf(entry.source)}
          name={entry.label}
          place={keyOf(entry.source)}
          onRemove={() => toggle(entry)}
        />
      ))}
      tab={tab}
      text={text}
      server={environment.label}
      folder={environment.snapshot?.projectsDirectory}
      onName={setName}
      onTab={(next) => {
        setTab(next);
        setText("");
      }}
      onText={setText}
      onAdd={add}
    >
      {tab === "url" || tab === "folder" ? null : (
        <Listing
          key={tab}
          environment={environment}
          provider={tab}
          picked={picked}
          onToggle={toggle}
        />
      )}
    </AddProjectView>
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
