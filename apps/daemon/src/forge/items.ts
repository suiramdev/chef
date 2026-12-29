import type { Database } from "@chef/database";
import {
  remoteKey,
  type ForgeComparison,
  type ForgeItemAction,
  type ForgeItemDetail,
  type ForgeItemFile,
  type ForgeItemMission,
  type ForgeItemKind,
  type ForgeItems,
  type ForgeItemScope,
  type ForgeItemTarget,
  type ForgeRepositoryChoices,
  type ForgeRepositoryTarget,
  type Mission,
  type Project,
} from "@chef/domain";
import type { OpenPullRequestCommand } from "@chef/protocol";
import { Effect, Match, Option } from "effect";

import { runOperation } from "../plugins/operations";
import { RepositoryError } from "../projects/repositories";
import { runPromise } from "../shared/errors";
import type { ForgeAdapter, ItemList } from "./adapter";
import { githubAdapter } from "./github/item";
import { glabSubfolders, readGlabHosts } from "./gitlab/hosts";
import { gitlabAdapter } from "./gitlab/item";
import { compareLocally, missionBranch, publishBranch, type LocalBranch } from "./local-branch";
import { parseForgeRemote, pullRequestForge, type PullRequestForge } from "./remote";

export type ForgeStore = Pick<Database, "forgeItemMissions"> & {
  snapshot(): Promise<{
    readonly projects: ReadonlyArray<Project>;
    readonly missions: ReadonlyArray<Mission>;
  }>;
};

type Links = Awaited<ReturnType<Database["forgeItemMissions"]>>;

type KnownRepository = {
  readonly projectId: string;
  readonly repositoryId: string;
};

type Host = { readonly forge: PullRequestForge; readonly projects: Map<string, string> };

const adapters: Record<PullRequestForge, ForgeAdapter> = {
  github: githubAdapter,
  gitlab: gitlabAdapter,
};

const repositoryKey = ({ hostname, repository }: ForgeRepositoryTarget) =>
  `${hostname}/${repository}`.toLowerCase();

const itemKey = (item: Pick<ForgeItemTarget, "hostname" | "repository" | "kind" | "number">) =>
  `${item.kind}:${item.hostname}/${item.repository}#${item.number}`.toLowerCase();

async function knownRepositories(projects: ReadonlyArray<Project>) {
  const hosts = new Map<string, Host>();
  const known = new Map<string, KnownRepository>();
  const glab = await readGlabHosts();
  const glabHosts = glab.map((host) => host.hostname);
  const subfolders = glabSubfolders(glab);

  for (const project of projects) {
    if (project.archivedAt !== null) continue;

    for (const repository of project.repositories) {
      const remote = Option.flatMap(Option.fromNullishOr(repository.remoteUrl), (url) =>
        parseForgeRemote(url, subfolders),
      );

      if (Option.isNone(remote)) continue;
      const { hostname, owner, name } = remote.value;
      const forge =
        hosts.get(hostname)?.forge ?? pullRequestForge(hostname, repository.provider, glabHosts);

      if (!forge) continue;
      const key = remoteKey(`${hostname}/${owner}/${name}`);
      const host = hosts.get(hostname) ?? { forge, projects: new Map<string, string>() };

      hosts.set(hostname, host);

      if (known.has(key)) continue;
      host.projects.set(key, project.id);
      known.set(key, { projectId: project.id, repositoryId: repository.id });
    }
  }

  return { hosts, known };
}

function adapterFor({ provider }: ForgeRepositoryTarget): ForgeAdapter {
  if (provider === "github" || provider === "gitlab") return adapters[provider];

  throw new RepositoryError("Chef can read and change GitHub and GitLab repositories for now.");
}

function workingMissions(
  item: Pick<ForgeItemTarget, "hostname" | "repository" | "kind" | "number">,
  branch: string | null,
  repositoryId: string | undefined,
  missions: ReadonlyArray<Mission>,
  links: Links,
): ReadonlyArray<ForgeItemMission> {
  const key = itemKey(item);
  const found = new Map(
    links.flatMap((link) =>
      itemKey(link) === key
        ? [[link.missionId, { missionId: link.missionId, startedAt: link.startedAt }] as const]
        : [],
    ),
  );

  if (branch !== null && repositoryId !== undefined)
    for (const mission of missions)
      if (
        !found.has(mission.id) &&
        mission.archivedAt === null &&
        mission.workspaces.some(
          (workspace) => workspace.repositoryId === repositoryId && workspace.branch === branch,
        )
      )
        found.set(mission.id, { missionId: mission.id, startedAt: mission.lastActivityAt });

  return [...found.values()];
}

function mergeLists(
  lists: ReadonlyArray<ItemList & { readonly forge: PullRequestForge }>,
  known: ReadonlyMap<string, KnownRepository>,
  missions: ReadonlyArray<Mission>,
  links: Links,
): ForgeItems {
  const problems = (["github", "gitlab"] as const).flatMap((forge) => {
    const own = lists.flatMap((list) =>
      list.forge === forge && list.problem ? [list.problem] : [],
    );

    return own.some(({ reason }) => reason === "missing-cli")
      ? own.filter(({ reason }) => reason === "missing-cli").slice(0, 1)
      : own;
  });

  return {
    repositories: known.size,
    items: lists
      .flatMap(({ items }) => items)
      .map((item) => ({
        ...item,
        missionIds: workingMissions(
          item,
          item.branch,
          known.get(repositoryKey(item))?.repositoryId,
          missions,
          links,
        ).map(({ missionId }) => missionId),
      })),
    problems,
  };
}

async function eachHost(
  store: ForgeStore,
  projectId: string | null,
  read: (
    adapter: ForgeAdapter,
    hostname: string,
    projects: ReadonlyMap<string, string>,
  ) => Effect.Effect<ItemList>,
): Promise<ForgeItems> {
  const [snapshot, links] = await Promise.all([store.snapshot(), store.forgeItemMissions()]);
  const { hosts, known } = await knownRepositories(
    snapshot.projects.filter((project) => projectId === null || project.id === projectId),
  );

  const lists = await runPromise(
    Effect.forEach(
      [...hosts],
      ([hostname, { forge, projects }]) =>
        read(adapters[forge], hostname, projects).pipe(Effect.map((list) => ({ ...list, forge }))),
      { concurrency: "unbounded" },
    ),
  );

  return mergeLists(lists, known, snapshot.missions, links);
}

export async function forgeItems(
  store: ForgeStore,
  scope: ForgeItemScope = { involving: true, state: "open" },
): Promise<ForgeItems> {
  const found = await eachHost(store, null, (adapter, hostname, projects) =>
    adapter.list(hostname, projects, scope),
  );

  return {
    ...found,
    items: found.items.toSorted((left, right) => right.updatedAt.localeCompare(left.updatedAt)),
  };
}

export function searchForgeItems(
  store: ForgeStore,
  projectId: string | null,
  query: string,
  kind?: ForgeItemKind,
): Promise<ForgeItems> {
  return eachHost(store, projectId, (adapter, hostname, projects) =>
    adapter.search(hostname, projects, query.trim(), kind),
  );
}

const itemName = ({ kind, provider }: ForgeItemTarget) =>
  kind === "issue" ? "issue" : provider === "gitlab" ? "merge request" : "pull request";

function asked<A>(
  adapter: ForgeAdapter,
  hostname: string,
  doing: string,
  effect: Effect.Effect<A, unknown>,
): Promise<A> {
  return runPromise(
    effect.pipe(
      Effect.mapError((cause) =>
        cause instanceof RepositoryError
          ? cause
          : new RepositoryError(adapter.failure(cause, hostname, doing)),
      ),
    ),
  );
}

export async function forgeItem(
  store: ForgeStore,
  target: ForgeItemTarget,
): Promise<ForgeItemDetail> {
  const adapter = adapterFor(target);
  const content = await asked(
    adapter,
    target.hostname,
    `load this ${itemName(target)}`,
    adapter.item(target),
  );

  const [snapshot, links] = await Promise.all([store.snapshot(), store.forgeItemMissions()]);
  const { known } = await knownRepositories(snapshot.projects);
  const repository = known.get(repositoryKey(content));
  const pullRequest = content.pullRequest;
  const branch =
    pullRequest?.headRepository?.toLowerCase() === content.repository.toLowerCase()
      ? pullRequest.headBranch
      : null;

  return {
    ...content,
    projectId: repository?.projectId ?? null,
    repositoryId: repository?.repositoryId ?? null,
    missions: workingMissions(content, branch, repository?.repositoryId, snapshot.missions, links),
  };
}

export function forgeItemFiles(
  target: ForgeItemTarget,
): Promise<{ files: ReadonlyArray<ForgeItemFile>; truncated: boolean }> {
  const adapter = adapterFor(target);

  return asked(adapter, target.hostname, "load the changed files", adapter.files(target));
}

export function forgeCheckLog(target: ForgeItemTarget, url: string): Promise<string | null> {
  const adapter = adapterFor(target);

  return asked(adapter, target.hostname, "load this log", adapter.checkLog(target, url));
}

const doing = (target: ForgeItemTarget, action: ForgeItemAction): string =>
  Match.value(action).pipe(
    Match.when({ type: "comment" }, () => "post this comment"),
    Match.when({ type: "reply" }, () => "post this reply"),
    Match.when({ type: "resolve-thread" }, ({ resolved }) =>
      resolved ? "resolve this thread" : "reopen this thread",
    ),
    Match.when(
      { type: "set-open" },
      ({ open }) => `${open ? "reopen" : "close"} this ${itemName(target)}`,
    ),
    Match.when({ type: "mark-ready" }, () => `mark this ${itemName(target)} ready for review`),
    Match.when({ type: "review" }, () => "send this review"),
    Match.when({ type: "merge" }, () => `merge this ${itemName(target)}`),
    Match.when({ type: "retry-checks" }, () => "run the failed jobs again"),
    Match.orElse(() => `save this ${itemName(target)}`),
  );

export function actOnForgeItem(target: ForgeItemTarget, action: ForgeItemAction): Promise<void> {
  const adapter = adapterFor(target);

  return asked(adapter, target.hostname, doing(target, action), adapter.act(target, action));
}

export function forgeRepositoryChoices(
  repository: ForgeRepositoryTarget,
): Promise<ForgeRepositoryChoices> {
  const adapter = adapterFor(repository);

  return asked(
    adapter,
    repository.hostname,
    `load ${repository.repository}`,
    adapter.choices(repository),
  );
}

export async function repositoryBranch(
  store: ForgeStore,
  repository: ForgeRepositoryTarget,
  branch: string,
): Promise<{ readonly mission: LocalBranch | null; readonly repositoryPath: string | null }> {
  const snapshot = await store.snapshot();
  const { known } = await knownRepositories(snapshot.projects);
  const repositoryId = known.get(repositoryKey(repository))?.repositoryId;
  const registered = snapshot.projects
    .flatMap((project) => project.repositories)
    .find((item) => item.id === repositoryId);

  return {
    mission: repositoryId ? missionBranch(snapshot.missions, repositoryId, branch) : null,
    repositoryPath: registered?.repositoryPath ?? null,
  };
}

export async function compareForgeBranches(
  store: ForgeStore,
  repository: ForgeRepositoryTarget,
  base: string,
  head: string,
  signal: AbortSignal,
): Promise<ForgeComparison> {
  const { mission } = await repositoryBranch(store, repository, head);

  if (mission) return compareLocally(mission, base, signal);

  const adapter = adapterFor(repository);
  const comparison = await asked(
    adapter,
    repository.hostname,
    "compare these branches",
    adapter.compare(repository, base, head),
  );

  return { ...comparison, missionId: null, unpublished: false };
}

type Opened = {
  readonly item: ForgeItemTarget;
  readonly url: string | null;
  readonly problems: ReadonlyArray<string>;
};

export async function openPullRequest(
  store: ForgeStore,
  command: OpenPullRequestCommand,
  signal: AbortSignal,
): Promise<Omit<Opened, "url">> {
  const { type: _type, ...asked } = command;

  const { item, problems } = await runOperation(
    "pull-request.open",
    { from: "branch", ...asked },
    (input) => openNow(store, { ...command, ...input }, signal),
    (opened) => ({ number: opened.item.number, url: opened.url }),
  );

  return { item, problems };
}

async function openNow(
  store: ForgeStore,
  command: OpenPullRequestCommand,
  signal: AbortSignal,
): Promise<Opened> {
  const { repository, base, head } = command;
  const adapter = adapterFor(repository);

  if (!command.title.trim()) throw new RepositoryError("Enter a title.", "title");
  if (base === head)
    throw new RepositoryError("Choose two different branches to compare.", "repository");

  const { mission } = await repositoryBranch(store, repository, head);

  if (mission) await publishBranch(mission, repository, signal);

  const target = { ...repository, kind: "pull-request" as const };
  const opened = await asked(
    adapter,
    repository.hostname,
    `create this ${itemName({ ...target, number: 1 })}`,
    adapter.open(command),
  );

  return {
    item: { ...target, number: opened.number },
    url: opened.url,
    problems: opened.problems,
  };
}

const itemFileLimit = 120_000;
const readTimeout = "45 seconds";

function clip(text: string, limit: number): string {
  return text.length <= limit ? text : `${text.slice(0, limit)}\n[… truncated]`;
}

const quoted = (author: string | null, at: string, body: string) =>
  `### ${author ?? "Someone"}, ${at}\n\n${body.trim() || "(No text.)"}`;

export function forgeItemDocument(
  detail: ItemDocumentSource,
  files: ReadonlyArray<ForgeItemFile>,
): string {
  const pullRequest = detail.pullRequest;
  const conversation = detail.timeline.flatMap((entry) =>
    Match.value(entry).pipe(
      Match.withReturnType<ReadonlyArray<string>>(),
      Match.when({ type: "event" }, () => []),
      Match.when({ type: "thread" }, (thread) => [
        `## Review thread on ${thread.path ?? "the change"}${thread.line === null ? "" : `, line ${thread.line}`}${thread.resolved ? " (resolved)" : ""}`,
        ...(thread.diff ? [`\`\`\`diff\n${thread.diff}\n\`\`\``] : []),
        ...thread.comments.map((note) => quoted(note.author, note.createdAt, note.body)),
      ]),
      Match.when({ type: "review" }, (review) => [
        `## Review by ${review.author ?? "someone"}: ${review.verdict}\n\n${review.body.trim()}`,
      ]),
      Match.when({ type: "comment" }, (comment) => [
        quoted(comment.author, comment.createdAt, comment.body),
      ]),
      Match.exhaustive,
    ),
  );

  const sections = [
    `# ${detail.title}`,
    [
      `- Link: ${detail.url}`,
      `- State: ${pullRequest?.state ?? detail.state}`,
      `- Author: ${detail.author ?? "unknown"}`,
      ...(detail.labels.length
        ? [`- Labels: ${detail.labels.map((label) => label.name).join(", ")}`]
        : []),
      ...(pullRequest
        ? [
            `- Branches: ${pullRequest.headRepository ?? "deleted repository"}:${pullRequest.headBranch} into ${pullRequest.baseBranch}`,
            `- Head commit: ${pullRequest.headCommit}`,
          ]
        : []),
      ...detail.linked.map((item) => `- Linked: ${item.title} (${item.url})`),
    ].join("\n"),
    `## Description\n\n${detail.body.trim() || "(No description.)"}`,
    ...(pullRequest?.checks.length
      ? [
          `## Checks\n\n${pullRequest.checks.map((check) => `- ${check.name}: ${check.state}${check.url ? ` (${check.url})` : ""}`).join("\n")}`,
        ]
      : []),
    ...(detail.timelineTruncated ? ["(Earlier activity omitted.)"] : []),
    ...conversation,
    ...files.map(
      (file) =>
        `## Change: ${file.originalPath && file.originalPath !== file.path ? `${file.originalPath} → ` : ""}${file.path} (${file.status}, +${file.additions} −${file.deletions})${file.patch ? `\n\n\`\`\`diff\n${file.patch}\n\`\`\`` : ""}`,
    ),
  ];

  return `${clip(sections.join("\n\n"), itemFileLimit)}\n`;
}

type ItemDocumentSource = Pick<
  ForgeItemDetail,
  | "title"
  | "url"
  | "state"
  | "author"
  | "labels"
  | "pullRequest"
  | "linked"
  | "body"
  | "timeline"
  | "timelineTruncated"
>;

export async function readForgeItem(target: ForgeItemTarget): Promise<string> {
  const adapter = adapterFor(target);

  return asked(
    adapter,
    target.hostname,
    `read this ${itemName(target)}`,
    Effect.gen(function* () {
      const detail = yield* adapter.item(target);
      const { files } =
        target.kind === "pull-request"
          ? yield* adapter.files(target).pipe(Effect.orElseSucceed(() => ({ files: [] })))
          : { files: [] };

      return forgeItemDocument(detail, files);
    }).pipe(
      Effect.timeoutOrElse({
        duration: readTimeout,
        orElse: () =>
          Effect.fail(new RepositoryError(`${target.hostname} took too long to answer.`)),
      }),
    ),
  );
}
