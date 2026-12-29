import { cloneFolderName, remoteKey, type ForgeHost, type ForgeProvider } from "@chef/domain";
import type { ForgePage } from "@chef/protocol";
import { ToggleGroupItem } from "@chef/ui/components/toggle-group";
import { useEffect, useMemo, useRef, useState } from "react";

import { RepositoryIcon } from "../../../entities/repository";
import { desktop, useDesktopState, userMessage } from "../../../shared/api";
import { forgeProviders, useEnvironmentStore } from "../../../shared/model";
import type { RepositoryDraft } from "../model/draft";
import {
  ForgeNoticeView,
  ForgeRepositoriesView,
  HostErrorView,
  HostRepositoriesView,
  LoadingRepositoriesView,
  LocalRepositoryView,
  MissingCliView,
  RepositoryListView,
  RepositoryPickerView,
  RepositoryRowView,
  SignInCommandView,
  UrlRepositoryView,
} from "./RepositoryPickerView";

type Tab = ForgeProvider | "local" | "url";

type ForgeListing =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; page: ForgePage; loadingMore: boolean; moreError?: string };

const tabs: ReadonlyArray<{ id: Tab; label: string }> = [
  { id: "github", label: "GitHub" },
  { id: "gitlab", label: "GitLab" },
  { id: "gitea", label: "Gitea / Codeberg" },
  { id: "forgejo", label: "Forgejo" },
  { id: "local", label: "Local" },
  { id: "url", label: "URL" },
];

const forgeNames: Record<ForgeProvider, string> = {
  github: "GitHub",
  gitlab: "GitLab",
  gitea: "Gitea / Codeberg",
  forgejo: "Forgejo",
};

const forgeCli: Record<ForgeProvider, string> = {
  github: "gh",
  gitlab: "glab",
  gitea: "tea",
  forgejo: "fj",
};

const namesLocalPath = (source: string) => /^(?:[/\\~.]|file:|[a-z]:[/\\])/i.test(source);

const noDisabledHosts: ReadonlyArray<ForgeHost> = [];

export function RepositoryPicker({
  selected,
  attached,
  onToggle,
}: {
  selected: ReadonlySet<string>;
  attached: ReadonlySet<string>;
  onToggle(draft: RepositoryDraft): void;
}) {
  const [chosenTab, setTab] = useState<Tab>();
  const tools = useEnvironmentStore((state) => state.tools);
  const toolsError = useEnvironmentStore((state) => state.toolsError);
  const statuses = useEnvironmentStore((state) => state.forgeStatuses);
  const loadTools = useEnvironmentStore((state) => state.loadTools);
  const loadForges = useEnvironmentStore((state) => state.loadForges);
  const refreshForge = useEnvironmentStore((state) => state.refreshForge);
  const [listings, setListings] = useState<Record<string, ForgeListing>>({});
  const { view, server } = useDesktopState();
  const sources = server ? tabs.filter((item) => item.id !== "local") : tabs;
  const disabledHosts =
    view.status === "ready" ? view.snapshot.disabledForgeHosts : noDisabledHosts;

  const [hostScope, setHostScope] = useState<string>();
  const [filter, setFilter] = useState("");
  const [path, setPath] = useState("");
  const [url, setUrl] = useState("");
  const [inputError, setInputError] = useState<string>();
  const mounted = useRef(true);
  const inFlight = useRef(new Set<string>());

  useEffect(() => {
    mounted.current = true;
    loadTools();
    loadForges();

    return () => {
      mounted.current = false;
    };
  }, [loadTools, loadForges]);

  const installed = (forge: ForgeProvider) =>
    tools?.some((tool) => tool.id === forgeCli[forge] && tool.status === "installed") === true;

  const tab: Tab | undefined =
    chosenTab ??
    (tools !== undefined
      ? (forgeProviders.find(installed) ?? (server ? "url" : "local"))
      : toolsError !== undefined
        ? "github"
        : undefined);

  const provider = tab !== undefined && tab !== "local" && tab !== "url" ? tab : undefined;
  const status = provider ? statuses[provider] : undefined;
  const cliMissing = provider !== undefined && status?.cli === "missing";
  const cliLabel = provider ? forgeCli[provider] : "";
  const signIn = (
    <SignInCommandView>
      {provider === "gitea" ? "tea login add" : `${cliLabel} auth login`}
    </SignInCommandView>
  );

  const signIns = status?.cli === "installed" ? status.signIns : undefined;
  const hostnames = useMemo(
    () =>
      (signIns ?? [])
        .filter(
          ({ hostname }) =>
            !disabledHosts.some((host) => host.provider === provider && host.hostname === hostname),
        )
        .map(({ hostname }) => hostname),
    [provider, signIns, disabledHosts],
  );

  async function load(forge: ForgeProvider, hostname: string, page: number) {
    const key = `${forge}@${hostname}`;

    if (inFlight.current.has(key)) return;
    inFlight.current.add(key);
    setListings((current) => {
      const existing = current[key];

      return {
        ...current,
        [key]:
          page > 1 && existing?.status === "ready"
            ? { ...existing, loadingMore: true, moreError: undefined }
            : { status: "loading" },
      };
    });

    try {
      const result = await desktop.forgeRepositories(
        { provider: forge, hostname, page },
        server?.id,
      );

      if (!mounted.current) return;
      setListings((current) => {
        const existing = current[key];

        return {
          ...current,
          [key]: {
            status: "ready",
            loadingMore: false,
            page:
              page > 1 && existing?.status === "ready"
                ? {
                    ...result,
                    repositories: [...existing.page.repositories, ...result.repositories],
                  }
                : result,
          },
        };
      });
    } catch (failure) {
      if (!mounted.current) return;
      setListings((current) => {
        const existing = current[key];

        return {
          ...current,
          [key]:
            page > 1 && existing?.status === "ready"
              ? { ...existing, loadingMore: false, moreError: userMessage(failure) }
              : { status: "error", message: userMessage(failure) },
        };
      });
    } finally {
      inFlight.current.delete(key);
    }
  }

  useEffect(() => {
    if (!provider || cliMissing) return;

    for (const hostname of hostnames)
      if (listings[`${provider}@${hostname}`] === undefined) void load(provider, hostname, 1);
  }, [provider, cliMissing, listings, hostnames]);

  function addLocal(directory: string) {
    const trimmed = directory.trim();

    if (!trimmed) return;
    const key = `local:${trimmed}`;

    if (!selected.has(key))
      onToggle({
        key,
        label: trimmed.split(/[\\/]/).findLast(Boolean) ?? trimmed,
        source: { type: "local", path: trimmed },
        provider: null,
        avatarUrl: null,
      });

    setPath("");
  }

  function addUrl() {
    const trimmed = url.trim();

    if (!trimmed) return;

    if (server && namesLocalPath(trimmed)) {
      setInputError(`Enter an HTTPS or SSH URL that ${server.name} can clone, not a folder.`);

      return;
    }

    const key = remoteKey(trimmed);

    if (attached.has(key)) {
      setInputError("This repository is already in the project.");

      return;
    }

    if (!selected.has(key))
      onToggle({
        key,
        label: cloneFolderName(trimmed),
        source: { type: "clone", provider: "git", url: trimmed },
        provider: null,
        avatarUrl: null,
      });

    setUrl("");
  }

  async function browse() {
    try {
      const directory = await desktop.chooseDirectory();

      if (directory !== null && mounted.current) addLocal(directory);
    } catch (failure) {
      if (mounted.current) setInputError(userMessage(failure));
    }
  }

  const query = filter.trim().toLowerCase();

  const switchToUrl = () => setTab("url");
  const host = hostScope && hostnames.includes(hostScope) ? hostScope : undefined;

  return (
    <RepositoryPickerView
      source={tab}
      onSourceChange={(chosen) => {
        const next = sources.find((item) => item.id === chosen);

        if (!next) return;
        setTab(next.id);
        setInputError(undefined);
      }}
      sources={sources.map((item) => (
        <ToggleGroupItem key={item.id} value={item.id}>
          {item.label}
        </ToggleGroupItem>
      ))}
      error={inputError}
    >
      {provider && cliMissing && (
        <MissingCliView
          cli={cliLabel}
          serverName={server?.name}
          signIn={signIn}
          onUseUrl={switchToUrl}
        />
      )}

      {provider && !cliMissing && status && status.cli !== "installed" && (
        <ForgeNoticeView onRetry={() => refreshForge(provider)} onUseUrl={switchToUrl}>
          {status.cli === "failed"
            ? `Couldn’t check your ${cliLabel} sign-ins. ${status.message}`
            : `Chef couldn’t read your ${cliLabel} sign-ins. Check your CLI configuration or update ${cliLabel}, then try again.`}
        </ForgeNoticeView>
      )}

      {provider && !cliMissing && signIns?.length === 0 && (
        <ForgeNoticeView onRetry={() => refreshForge(provider)} onUseUrl={switchToUrl}>
          Sign in{server ? ` on ${server.name}` : ""} with {signIn} to browse your{" "}
          {forgeNames[provider]} repositories, then try again.
        </ForgeNoticeView>
      )}

      {provider &&
        !cliMissing &&
        signIns !== undefined &&
        signIns.length > 0 &&
        hostnames.length === 0 && (
          <ForgeNoticeView onUseUrl={switchToUrl}>
            Every {forgeNames[provider]} host is turned off in Settings › Source Control.
          </ForgeNoticeView>
        )}

      {provider && !cliMissing && (status === undefined || hostnames.length > 0) && (
        <ForgeRepositoriesView
          forge={forgeNames[provider]}
          filter={filter}
          onFilterChange={setFilter}
          hostnames={hostnames}
          host={host}
          onHostChange={setHostScope}
        >
          {status === undefined && (
            <LoadingRepositoriesView label={`Checking your ${cliLabel} sign-ins…`} />
          )}
          {(host ? [host] : hostnames).map((hostname) => (
            <HostRepositories
              key={hostname}
              provider={provider}
              hostname={hostname}
              grouped={hostnames.length > 1}
              listing={listings[`${provider}@${hostname}`]}
              query={query}
              selected={selected}
              attached={attached}
              onToggle={onToggle}
              onLoad={(page) => void load(provider, hostname, page)}
              onUseUrl={switchToUrl}
            />
          ))}
        </ForgeRepositoriesView>
      )}

      {tab === "local" && (
        <LocalRepositoryView
          path={path}
          onPathChange={setPath}
          onBrowse={() => void browse()}
          onAdd={() => addLocal(path)}
        />
      )}

      {tab === "url" && (
        <UrlRepositoryView
          url={url}
          invalid={Boolean(inputError)}
          serverName={server?.name}
          onUrlChange={(next) => {
            setUrl(next);
            setInputError(undefined);
          }}
          onAdd={addUrl}
        />
      )}
    </RepositoryPickerView>
  );
}

function HostRepositories({
  provider,
  hostname,
  grouped,
  listing,
  query,
  selected,
  attached,
  onToggle,
  onLoad,
  onUseUrl,
}: {
  provider: ForgeProvider;
  hostname: string;
  grouped: boolean;
  listing: ForgeListing | undefined;
  query: string;
  selected: ReadonlySet<string>;
  attached: ReadonlySet<string>;
  onToggle(draft: RepositoryDraft): void;
  onLoad(page: number): void;
  onUseUrl(): void;
}) {
  const label = `${forgeNames[provider]} repositories on ${hostname}`;
  const repositories =
    listing?.status === "ready"
      ? listing.page.repositories.filter((repository) =>
          repository.fullName.toLowerCase().includes(query),
        )
      : [];

  return (
    <HostRepositoriesView
      hostname={hostname}
      grouped={grouped}
      account={listing?.status === "ready" ? listing.page.account : undefined}
    >
      {(listing === undefined || listing.status === "loading") && (
        <LoadingRepositoriesView
          label={`Loading repositories from ${hostname}…`}
          rows={grouped ? 3 : 6}
        />
      )}

      {listing?.status === "error" && (
        <HostErrorView message={listing.message} onRetry={() => onLoad(1)} onUseUrl={onUseUrl} />
      )}

      {listing?.status === "ready" && (
        <RepositoryListView
          label={label}
          empty={
            repositories.length > 0
              ? undefined
              : query
                ? `No loaded repository matches “${query}”.`
                : `No repositories on ${hostname} for this account.`
          }
          hasMore={listing.page.nextPage !== null}
          loadingMore={listing.loadingMore}
          moreError={listing.moreError}
          onLoadMore={() => onLoad(listing.page.nextPage ?? 1)}
        >
          {repositories.map((repository) => {
            const key = remoteKey(repository.url);

            return (
              <RepositoryRowView
                key={repository.url}
                icon={<RepositoryIcon repository={{ provider, avatarUrl: repository.avatarUrl }} />}
                owner={repository.owner}
                name={repository.name}
                state={
                  attached.has(key) ? "in-project" : selected.has(key) ? "picked" : "available"
                }
                onToggle={() =>
                  onToggle({
                    key,
                    label: repository.fullName,
                    source: { type: "clone", provider, url: repository.url },
                    provider,
                    avatarUrl: repository.avatarUrl,
                  })
                }
              />
            );
          })}
        </RepositoryListView>
      )}
    </HostRepositoriesView>
  );
}
