import type { Stats } from "node:fs";
import { chmod, lstat, mkdir, open, readFile, realpath, rm, rmdir, unlink } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import { connect } from "node:net";
import { join, resolve, sep } from "node:path";

import { AgentAccountDisabledError, openDatabase } from "@chef/database";
import { projectFolderName, remoteKey, type ThreadWorkspace } from "@chef/domain";
import { decodeRequest, requestPayloadLimit, Response, type Snapshot } from "@chef/protocol";
import { Cause, Effect, Either, Exit, Match, Option, Schema, Scope } from "effect";
import { initLogger, log } from "evlog";
import { WebSocketServer, type RawData } from "ws";

import { activityDays, activitySince } from "./activity";
import { AgentAccountLogins } from "./agent-account-login";
import { AgentAccountError, AgentAccountManager } from "./agent-accounts";
import { readWorkspaceChanges, readWorkspaceFileDiff } from "./changes";
import { CommitMessageWriter } from "./commit-message";
import { ConversationError, ConversationManager } from "./conversations";
import { DraftAssistant } from "./draft-assistant";
import { attempt, hasErrorCode, isSystemError, noneOnErrorCode, runPromise } from "./errors";
import { forgeItems } from "./forge-items";
import { inspectRepository, RepositoryError, withRepositories } from "./projects";
import { listSkills, listWorkspaceFiles } from "./prompt-context";
import {
  createPullRequest,
  mergePullRequest,
  pullRequestBranches,
  threadPullRequests,
  updatePullRequest,
} from "./pull-requests";
import { PromptRephraser } from "./rephrase";
import {
  createSkill,
  deleteSkill,
  installSkills,
  readSkillDocument,
  removeSkill,
  repositorySkillLocation,
  SkillError,
  skillCatalog,
  updateSkill,
  updateSkills,
  userSkillLocation,
} from "./skills";
import { spending } from "./spending";
import { TerminalError, TerminalManager } from "./terminals";
import { inspectThreadCheckout, removeThreadWorktree, repositoryBranches } from "./threads";
import { forgeStatus, listForgeRepositories, listTools, ToolError, updateHarness } from "./tools";
import { runWorkspaceGit } from "./workspace-git";

initLogger({ env: { service: "chef-daemon" } });

const RequestId = Schema.Struct({ id: Schema.String });

function reportError(action: string, cause: unknown): void {
  const code = Match.value(cause).pipe(
    Match.when(isSystemError, (error) => String(error.code)),
    Match.when(Match.instanceOf(Error), (error) => error.name),
    Match.orElse(() => "unknown"),
  );

  log.error({ action, error: code });
}

const lstatIfPresent = (path: string) => attempt(() => lstat(path)).pipe(noneOnErrorCode("ENOENT"));

const unlinkIfUnchanged = (path: string, expected: Stats) =>
  Effect.gen(function* () {
    const current = yield* lstatIfPresent(path);

    if (Option.exists(current, (stat) => stat.dev === expected.dev && stat.ino === expected.ino))
      yield* attempt(() => unlink(path));
  });

const createLock = (path: string) =>
  Effect.acquireUseRelease(
    attempt(() => open(path, "wx", 0o600)),
    (handle) =>
      attempt(() => handle.writeFile(String(process.pid))).pipe(
        Effect.zipRight(attempt(() => handle.stat())),
        Effect.tapErrorCause(() => attempt(() => unlink(path))),
      ),
    (handle) => Effect.promise(() => handle.close()),
  );

const acquireLock = (path: string) =>
  Effect.gen(function* () {
    for (let round = 0; round < 20; round++) {
      const created = yield* createLock(path).pipe(noneOnErrorCode("EEXIST"));

      if (Option.isSome(created)) {
        return Option.some(
          unlinkIfUnchanged(path, created.value).pipe(noneOnErrorCode("ENOENT"), Effect.asVoid),
        );
      }

      const existing = yield* lstatIfPresent(path);

      if (Option.isNone(existing)) continue;
      const lock = existing.value;

      if (!lock.isFile() || lock.isSymbolicLink())
        return yield* Effect.fail(new Error("Unsafe daemon lock file"));

      const contents = Option.getOrElse(
        yield* attempt(() => readFile(path, "utf8")).pipe(noneOnErrorCode("ENOENT")),
        () => "",
      );

      const pid = Number(contents);

      if (!contents || !Number.isSafeInteger(pid) || pid <= 0) {
        if (Date.now() - lock.mtimeMs > 2000) {
          yield* unlinkIfUnchanged(path, lock);
        } else {
          yield* Effect.sleep("150 millis");
        }

        continue;
      }

      const signalled = yield* Effect.try({
        try: () => process.kill(pid, 0),
        catch: (cause) => cause,
      }).pipe(noneOnErrorCode("ESRCH"));

      if (Option.isSome(signalled)) return Option.none();

      yield* unlinkIfUnchanged(path, lock);
    }

    return yield* Effect.fail(new Error("Daemon lock was not released"));
  });

function socketIsLive(path: string): Promise<boolean> {
  const { promise, resolve, reject } = Promise.withResolvers<boolean>();
  const socket = connect(path);
  const finish = (error?: Error) => {
    socket.destroy();

    if (!error || hasErrorCode(error, "ECONNREFUSED") || hasErrorCode(error, "ENOENT")) {
      resolve(!error);
    } else {
      reject(error);
    }
  };

  socket.once("connect", () => finish());
  socket.once("error", finish);
  socket.setTimeout(1000, () => finish(new Error("Timed out probing daemon socket")));

  return promise;
}

const recoverSocket = (path: string) =>
  Effect.gen(function* () {
    const existing = yield* lstatIfPresent(path);

    if (Option.isNone(existing)) return;
    const stat = existing.value;

    if (!stat.isSocket())
      return yield* Effect.fail(new Error("Daemon socket path is not a socket"));

    if (yield* attempt(() => socketIsLive(path)))
      return yield* Effect.fail(new Error("Daemon socket is already in use"));

    const current = yield* attempt(() => lstat(path));

    if (current.dev !== stat.dev || current.ino !== stat.ino)
      return yield* Effect.fail(new Error("Daemon socket changed during startup"));

    yield* attempt(() => unlink(path));
  });

function listen(server: Server, path: string): Promise<void> {
  const { promise, resolve, reject } = Promise.withResolvers<void>();
  server.once("error", reject);
  server.listen(path, () => {
    server.off("error", reject);
    resolve();
  });

  return promise;
}

function closeServer(server: Server): Promise<void> {
  const { promise, resolve, reject } = Promise.withResolvers<void>();
  server.close((error) => (error ? reject(error) : resolve()));

  return promise;
}

const serve = (
  scope: Scope.CloseableScope,
  dataDir: string,
  socketPath: string,
  projectsDir: string,
) =>
  Effect.gen(function* () {
    yield* recoverSocket(socketPath);
    const database = yield* attempt(() => openDatabase(join(dataDir, "chef.sqlite")));
    yield* Scope.addFinalizer(
      scope,
      Effect.promise(() => database.close()),
    );

    yield* attempt(() => chmod(join(dataDir, "chef.sqlite"), 0o600));
    yield* attempt(() => database.interruptTerminalSessions());
    yield* attempt(() => database.interruptConversationRuns());
    const server = createServer();
    const sockets = new WebSocketServer({ server, maxPayload: requestPayloadLimit });
    const shutdownController = new AbortController();
    const requests = new Set<Promise<void>>();
    const threadRefreshes = new Map<string, { semaphore: Effect.Semaphore; pending: number }>();
    const closeConnections = Effect.gen(function* () {
      for (const client of sockets.clients) client.terminate();
      if (server.listening) yield* Effect.promise(() => closeServer(server));
    });

    const store = database;
    const home = process.env.HOME;
    const projectsDirectory =
      home && (projectsDir === home || projectsDir.startsWith(home + sep))
        ? `~${projectsDir.slice(home.length)}`
        : projectsDir;

    const broadcast = (response: Response) => {
      const message = JSON.stringify(Schema.encodeSync(Response)(response));

      for (const client of sockets.clients) {
        if (client.readyState !== client.OPEN) continue;
        if (client.bufferedAmount > 8 * 1024 * 1024) client.terminate();
        else client.send(message);
      }
    };

    const terminals = new TerminalManager(store, {
      publish: (event) => broadcast({ type: "terminal-event", event }),
      snapshotChanged: async () => {
        broadcast({ type: "snapshot-changed", snapshot: await readSnapshot() });
      },
      reportError: (cause) => reportError("terminal_failed", cause),
    });

    const accounts = new AgentAccountManager(store, dataDir);
    const logins = new AgentAccountLogins(
      accounts,
      (login) => broadcast({ type: "agent-account-login-changed", login }),
      async () => broadcast({ type: "snapshot-changed", snapshot: await readSnapshot() }),
    );

    const conversations = new ConversationManager(store, dataDir, accounts, {
      publish: (event) => broadcast({ type: "conversation-event", event }),
      snapshotChanged: async () =>
        broadcast({ type: "snapshot-changed", snapshot: await readSnapshot() }),
      reportError: (cause) => reportError("conversation_failed", cause),
    });

    yield* attempt(() => conversations.sweepAttachments());
    const rephraser = new PromptRephraser(store, dataDir, accounts, conversations);
    const draftAssistant = new DraftAssistant(store, dataDir, accounts);
    const commitMessages = new CommitMessageWriter(store, dataDir, accounts);

    async function readSnapshot(): Promise<Snapshot> {
      const snapshot = await store.snapshot();

      return {
        ...snapshot,
        sessions: snapshot.sessions.map((session) =>
          session.kind === "terminal" ? terminals.projectSession(session) : session,
        ),
        activity: conversations.activity(),
        projectsDirectory,
      };
    }

    const busyThreadIds = (snapshot: Snapshot) =>
      new Set([
        ...snapshot.activity.map((entry) => entry.threadId),
        ...snapshot.sessions.flatMap((session) =>
          session.kind === "terminal" && session.status === "running" ? [session.threadId] : [],
        ),
      ]);

    const removeThreadWorktrees = (threads: ReadonlyArray<Snapshot["threads"][number]>) =>
      Effect.gen(function* () {
        const worktreesRoot = yield* attempt(() => realpath(join(dataDir, "worktrees"))).pipe(
          noneOnErrorCode("ENOENT"),
        );

        if (Option.isSome(worktreesRoot))
          for (const thread of threads)
            for (const workspace of thread.mode === "worktree" ? thread.workspaces : [])
              if (workspace.workspacePath.startsWith(worktreesRoot.value + sep))
                yield* attempt(() =>
                  removeThreadWorktree(workspace.workspacePath, shutdownController.signal),
                );
      });

    const removeThreadData = (deleted: {
      threadIds: ReadonlyArray<string>;
      attachmentIds: ReadonlyArray<string>;
    }) =>
      Effect.gen(function* () {
        yield* Effect.forEach(
          [
            ...deleted.attachmentIds.map((attachmentId) =>
              join(dataDir, "attachments", attachmentId),
            ),
            ...deleted.threadIds.map((threadId) => join(dataDir, "conversations", threadId)),
          ],
          (directory) =>
            Effect.ignore(attempt(() => rm(directory, { recursive: true, force: true }))),
          { discard: true },
        );

        yield* Effect.forEach(
          deleted.threadIds,
          (threadId) => Effect.ignore(attempt(() => rmdir(join(dataDir, "worktrees", threadId)))),
          { discard: true },
        );
      });

    yield* Scope.addFinalizer(
      scope,
      Effect.promise(() => terminals.close()),
    );

    yield* Scope.addFinalizer(
      scope,
      Effect.promise(() => conversations.close()),
    );

    yield* Scope.addFinalizer(
      scope,
      Effect.sync(() => rephraser.close()),
    );

    yield* Scope.addFinalizer(
      scope,
      Effect.sync(() => draftAssistant.close()),
    );

    yield* Scope.addFinalizer(
      scope,
      Effect.sync(() => commitMessages.close()),
    );

    yield* Scope.addFinalizer(
      scope,
      Effect.promise(() => logins.close()),
    );

    yield* Scope.addFinalizer(
      scope,
      Effect.sync(() =>
        shutdownController.abort(new RepositoryError("The local service is shutting down.")),
      ).pipe(
        Effect.zipRight(
          closeConnections.pipe(
            Effect.ensuring(Effect.promise(() => Promise.allSettled(requests))),
          ),
        ),
      ),
    );

    sockets.on("connection", (socket) => {
      const send = (response: Response) => {
        if (socket.readyState === socket.OPEN)
          socket.send(JSON.stringify(Schema.encodeSync(Response)(response)));
      };

      const handleRequest = (data: RawData, binary: boolean): Promise<void> => {
        const payload: Either.Either<unknown, unknown> = binary
          ? Either.left(new Error("Binary messages are not supported"))
          : Either.try(() => JSON.parse(data.toString()));

        const id = Either.getRight(payload).pipe(
          Option.flatMap(Schema.decodeUnknownOption(RequestId)),
          Option.match({ onNone: () => "", onSome: (request) => request.id }),
        );

        const reply = Effect.gen(function* () {
          const request = decodeRequest(yield* payload);
          const command = request.command;

          if (
            command.type === "tools" ||
            command.type === "update-harness" ||
            command.type === "agent-account-models" ||
            command.type === "forge-repositories" ||
            command.type === "forge-status"
          ) {
            const response: Response = yield* Match.value(command).pipe(
              Match.withReturnType<Effect.Effect<Response, unknown>>(),
              Match.when({ type: "tools" }, () =>
                attempt(() => listTools()).pipe(
                  Effect.map((tools) => ({ id, type: "tools", tools })),
                ),
              ),
              Match.when({ type: "update-harness" }, ({ harness }) =>
                attempt(() => updateHarness(harness)).pipe(
                  Effect.map((tools) => ({ id, type: "tools", tools })),
                ),
              ),
              Match.when({ type: "agent-account-models" }, ({ agentAccountId }) =>
                attempt(() => accounts.models(agentAccountId, shutdownController.signal)).pipe(
                  Effect.map((models) => ({ id, type: "agent-account-models", models })),
                ),
              ),
              Match.when({ type: "forge-status" }, ({ provider }) =>
                attempt(() => forgeStatus(provider)).pipe(
                  Effect.map((status) => ({ id, type: "forge-status", status })),
                ),
              ),
              Match.when({ type: "forge-repositories" }, ({ query }) =>
                attempt(() => listForgeRepositories(query)).pipe(
                  Effect.map((page) => ({ id, type: "forge-repositories", page })),
                ),
              ),
              Match.exhaustive,
            );

            send(response);

            return;
          }

          if (
            command.type === "thread-pull-requests" ||
            command.type === "create-pull-request" ||
            command.type === "update-pull-request" ||
            command.type === "merge-pull-request" ||
            command.type === "pull-request-branches"
          ) {
            const snapshot = yield* attempt(() => store.snapshot());
            const thread = snapshot.threads.find((item) => item.id === command.threadId);

            if (!thread)
              return yield* Effect.fail(new RepositoryError("This Thread no longer exists."));

            const repositories =
              snapshot.projects.find((item) => item.id === thread.projectId)?.repositories ?? [];

            if (command.type === "create-pull-request") {
              const pullRequest = yield* attempt(() =>
                createPullRequest(thread, repositories, command, shutdownController.signal),
              );

              send({
                id,
                type: "pull-request-created",
                repositoryId: command.repositoryId,
                pullRequest,
              });

              return;
            }

            if (command.type === "update-pull-request" || command.type === "merge-pull-request") {
              const pullRequest = yield* attempt(() =>
                command.type === "update-pull-request"
                  ? updatePullRequest(thread, repositories, command, shutdownController.signal)
                  : mergePullRequest(thread, repositories, command, shutdownController.signal),
              );

              send({
                id,
                type: "pull-request-updated",
                repositoryId: command.repositoryId,
                pullRequest,
              });

              return;
            }

            if (command.type === "pull-request-branches") {
              const branches = yield* attempt(() =>
                pullRequestBranches(thread, repositories, command, shutdownController.signal),
              );

              send({ id, type: "pull-request-branches", branches });

              return;
            }

            const pullRequests = yield* attempt(() =>
              threadPullRequests(thread, repositories, shutdownController.signal),
            );

            send({ id, type: "thread-pull-requests", threadId: thread.id, pullRequests });

            return;
          }

          if (command.type === "activity") {
            const since = activitySince();
            const events = yield* attempt(() => store.activityEvents(command.projectId, since));

            send({ id, type: "activity", days: activityDays(events, since) });

            return;
          }

          if (command.type === "spending") {
            const usage = yield* attempt(() => store.generationUsage());
            const { threads } = yield* attempt(() => store.snapshot());
            const names = new Map(threads.map((thread) => [thread.id, thread.name]));

            send({ id, type: "spending", spending: spending(usage, names) });

            return;
          }

          if (command.type === "forge-items") {
            const { projects, disabledForgeHosts } = yield* attempt(() => store.snapshot());
            const items = yield* attempt(() => forgeItems(projects, disabledForgeHosts));

            send({ id, type: "forge-items", forgeItems: items });

            return;
          }

          if (command.type === "repository-branches") {
            const repository = (yield* attempt(() => store.snapshot())).projects
              .find((item) => item.id === command.projectId)
              ?.repositories.find((item) => item.id === command.repositoryId);

            if (!repository)
              return yield* Effect.fail(
                new RepositoryError("This Repository no longer belongs to the Project."),
              );

            const listed = yield* attempt(() =>
              repositoryBranches(repository.repositoryPath, shutdownController.signal),
            );

            send({ id, type: "repository-branches", repositoryId: repository.id, ...listed });

            return;
          }

          if (
            command.type === "workspace-changes" ||
            command.type === "workspace-file-diff" ||
            command.type === "workspace-git"
          ) {
            const thread = (yield* attempt(() => store.snapshot())).threads.find(
              (item) => item.id === command.threadId,
            );

            const workspace = thread?.workspaces.find(
              (item) => item.repositoryId === command.repositoryId,
            );

            if (!workspace)
              return yield* Effect.fail(
                new RepositoryError("This Thread has no such Repository workspace."),
              );

            if (command.type === "workspace-changes" || command.type === "workspace-git") {
              const changes = yield* attempt(() =>
                command.type === "workspace-git"
                  ? runWorkspaceGit(workspace, command.action, shutdownController.signal)
                  : readWorkspaceChanges(workspace, shutdownController.signal),
              );

              send({ id, type: "workspace-changes", changes });
            } else {
              const diff = yield* attempt(() =>
                readWorkspaceFileDiff(
                  workspace,
                  command.path,
                  command.staged,
                  shutdownController.signal,
                ),
              );

              send({ id, type: "workspace-file-diff", diff });
            }

            return;
          }

          if (
            command.type === "skill-catalog" ||
            command.type === "read-skill" ||
            command.type === "create-skill" ||
            command.type === "update-skill" ||
            command.type === "delete-skill" ||
            command.type === "install-skill" ||
            command.type === "update-skills" ||
            command.type === "remove-skill"
          ) {
            const snapshot = yield* attempt(() => store.snapshot());
            const account = yield* attempt(() => accounts.account(command.agentAccountId));
            const signal = shutdownController.signal;

            if (command.type !== "skill-catalog") {
              const { target } = command;
              const repository =
                target.type === "repository"
                  ? snapshot.projects
                      .find((item) => item.id === target.projectId)
                      ?.repositories.find((item) => item.id === target.repositoryId)
                  : undefined;

              if (target.type === "repository" && !repository)
                return yield* Effect.fail(
                  new RepositoryError("This Repository no longer belongs to the Project."),
                );

              const location = repository
                ? repositorySkillLocation(repository.repositoryPath, account.configDirectory)
                : userSkillLocation(account.configDirectory);

              if (command.type === "read-skill") {
                const document = yield* attempt(() => readSkillDocument(location, command.name));
                send({ id, type: "skill-document", document });

                return;
              }

              yield* attempt(() =>
                Match.value(command).pipe(
                  Match.when({ type: "create-skill" }, (input) => createSkill(location, input)),
                  Match.when({ type: "update-skill" }, (input) => updateSkill(location, input)),
                  Match.when({ type: "delete-skill" }, ({ name }) => deleteSkill(location, name)),
                  Match.when({ type: "install-skill" }, ({ source }) =>
                    installSkills(location, source, signal),
                  ),
                  Match.when({ type: "update-skills" }, ({ names }) =>
                    updateSkills(location, names, signal),
                  ),
                  Match.when({ type: "remove-skill" }, ({ name }) =>
                    removeSkill(location, name, signal),
                  ),
                  Match.exhaustive,
                ),
              );
            }

            const catalog = yield* attempt(() =>
              skillCatalog({
                configDirectory: account.configDirectory,
                repositories: snapshot.projects
                  .filter((project) => project.archivedAt === null)
                  .flatMap((project) =>
                    project.repositories.map((repository) => ({
                      projectId: project.id,
                      repositoryId: repository.id,
                      path: repository.repositoryPath,
                    })),
                  ),
              }),
            );

            send({ id, type: "skill-catalog", catalog });

            return;
          }

          if (command.type === "search-files" || command.type === "list-skills") {
            const snapshot = yield* attempt(() => store.snapshot());
            const project = snapshot.projects.find((item) => item.id === command.projectId);

            if (!project)
              return yield* Effect.fail(new RepositoryError("This project no longer exists."));

            const thread =
              command.threadId === null
                ? null
                : snapshot.threads.find(
                    (item) => item.id === command.threadId && item.projectId === project.id,
                  );

            if (thread === undefined)
              return yield* Effect.fail(new RepositoryError("This Thread no longer exists."));

            const roots = project.repositories.map((repository) => ({
              repositoryId: repository.id,
              path:
                thread?.workspaces.find((workspace) => workspace.repositoryId === repository.id)
                  ?.workspacePath ?? repository.repositoryPath,
            }));

            if (command.type === "search-files") {
              const files = yield* attempt(() => listWorkspaceFiles(roots, command.query));
              send({ id, type: "files", files });

              return;
            }

            const account = yield* attempt(() => accounts.account(command.agentAccountId));
            const skills = yield* attempt(() =>
              listSkills({
                configDirectory: account.configDirectory,
                repositoryPaths: roots.map((root) => root.path),
              }),
            );

            send({ id, type: "skills", skills });

            return;
          }

          if (command.type === "agent-account-status") {
            const status = yield* attempt(() => accounts.status(command.agentAccountId));
            send({ id, type: "agent-account-status", status });

            return;
          }

          if (command.type === "agent-account-usage") {
            const usage = yield* attempt(() =>
              accounts.usage(command.agentAccountId, shutdownController.signal),
            );

            send({ id, type: "agent-account-usage", usage });

            return;
          }

          if (
            command.type === "start-agent-account-login" ||
            command.type === "start-new-agent-account-login" ||
            command.type === "submit-agent-account-login-code" ||
            command.type === "cancel-agent-account-login"
          ) {
            const login = yield* Match.value(command).pipe(
              Match.when({ type: "start-agent-account-login" }, ({ agentAccountId }) =>
                attempt(() => logins.start(agentAccountId)),
              ),
              Match.when({ type: "start-new-agent-account-login" }, ({ harnessId, name }) =>
                attempt(() => logins.startNew(harnessId, name)),
              ),
              Match.when({ type: "submit-agent-account-login-code" }, ({ agentAccountId, code }) =>
                attempt(async () => logins.submitCode(agentAccountId, code)),
              ),
              Match.when({ type: "cancel-agent-account-login" }, ({ agentAccountId }) =>
                attempt(() => logins.cancel(agentAccountId)),
              ),
              Match.exhaustive,
            );

            send({ id, type: "agent-account-login", login });

            return;
          }

          if (command.type === "rephrase-prompt") {
            const rephrased = yield* attempt(() => rephraser.rephrase(command));
            send({ id, type: "prompt-rephrased", ...rephrased });

            return;
          }

          if (command.type === "improve-draft") {
            const markdown = yield* attempt(() => draftAssistant.improve(command));
            send({ id, type: "draft-improved", markdown });

            return;
          }

          if (command.type === "cancel-draft-improvement") {
            draftAssistant.cancel(command.requestId);
            send({ id, type: "draft-improvement-cancelled" });

            return;
          }

          if (command.type === "generate-commit-message") {
            const message = yield* attempt(() => commitMessages.write(command));
            send({ id, type: "commit-message-generated", message });

            return;
          }

          if (command.type === "cancel-commit-message") {
            commitMessages.cancel(command.requestId);
            send({ id, type: "commit-message-cancelled" });

            return;
          }

          if (command.type === "cancel-rephrase") {
            rephraser.cancel(command.rephraseId);
            send({ id, type: "rephrase-cancelled" });

            return;
          }

          if (command.type === "stage-attachment") {
            const attachment = yield* attempt(() => conversations.stageAttachment(command));
            send({ id, type: "attachment-staged", attachment });

            return;
          }

          if (command.type === "attachment-content") {
            const content = yield* attempt(() =>
              conversations.attachmentContent(command.threadId, command.attachmentId),
            );

            send({ id, type: "attachment-content", ...content });

            return;
          }

          if (command.type === "conversation") {
            const state = yield* attempt(() =>
              conversations.replay(command.threadId, command.after),
            );

            send({ id, type: "conversation-state", ...state });

            return;
          }

          if (command.type === "start-conversation") {
            const thread = yield* attempt(() => conversations.start(command));

            const { draftId } = command;

            if (draftId)
              yield* attempt(() => store.markDraftLaunched(draftId, thread.id)).pipe(Effect.ignore);

            const snapshot = yield* attempt(() => readSnapshot());
            send({ id, type: "conversation-started", threadId: thread.id, snapshot });
            broadcast({ type: "snapshot-changed", snapshot });

            return;
          }

          if (
            command.type === "send-message" ||
            command.type === "cancel-run" ||
            command.type === "respond-approval"
          ) {
            yield* Match.value(command).pipe(
              Match.when({ type: "send-message" }, (message) =>
                attempt(() => conversations.send(message)),
              ),
              Match.when({ type: "cancel-run" }, (run) =>
                attempt(() => conversations.cancel(run.threadId)),
              ),
              Match.when({ type: "respond-approval" }, (approval) =>
                attempt(() =>
                  conversations.respond(
                    approval.threadId,
                    approval.approvalId,
                    approval.decision,
                    approval.answers,
                    approval.scope,
                  ),
                ),
              ),
              Match.exhaustive,
            );

            send({ id, type: "conversation-ack" });

            return;
          }

          if (command.type === "open-terminal") {
            const session = yield* attempt(() =>
              terminals.open(command.threadId, command.cols, command.rows, command.repositoryId),
            );

            send({ id, type: "terminal-opened", session });

            return;
          }

          if (command.type === "attach-terminal") {
            const replay = yield* attempt(() =>
              terminals.attach(command.sessionId, command.after, command.through),
            );

            send({ id, type: "terminal-replay", replay });

            return;
          }

          if (
            command.type === "terminal-input" ||
            command.type === "terminal-resize" ||
            command.type === "terminate-terminal"
          ) {
            yield* attempt(async () => {
              if (command.type === "terminal-input")
                terminals.input(command.sessionId, command.data);
              else if (command.type === "terminal-resize")
                terminals.resize(command.sessionId, command.cols, command.rows);
              else await terminals.terminate(command.sessionId);
            });

            send({ id, type: "terminal-ack" });

            return;
          }

          let createdProjectId: string | undefined;
          let createdAgentAccountId: string | undefined;
          let createdDraftId: string | undefined;

          if (command.type === "create-agent-account") {
            createdAgentAccountId = yield* attempt(() =>
              accounts.create(command.harnessId, command.name),
            );
          } else if (command.type === "rename-agent-account") {
            yield* attempt(() => accounts.rename(command.agentAccountId, command.name));
          } else if (command.type === "set-agent-account-enabled") {
            yield* attempt(() => accounts.setEnabled(command.agentAccountId, command.enabled));
          } else if (command.type === "remove-agent-account") {
            yield* attempt(() => accounts.remove(command.agentAccountId));
            yield* attempt(() => logins.cancel(command.agentAccountId));
          } else if (command.type === "create-project") {
            const name = command.name;

            if (command.sources.length > 0)
              yield* attempt(() =>
                withRepositories(
                  command.sources,
                  join(projectsDir, projectFolderName(name)),
                  async (repositories) => {
                    createdProjectId = await store.createProject(name, repositories);
                  },
                  shutdownController.signal,
                ),
              );
            else createdProjectId = yield* attempt(() => store.createProject(name, []));
          } else if (command.type === "refresh-thread") {
            const thread = (yield* attempt(() => store.snapshot())).threads.find(
              (item) => item.id === command.threadId,
            );

            if (!thread)
              return yield* Effect.fail(new RepositoryError("This Thread no longer exists."));

            let refresh = threadRefreshes.get(thread.id);

            if (!refresh) {
              refresh = { semaphore: Effect.unsafeMakeSemaphore(1), pending: 0 };
              threadRefreshes.set(thread.id, refresh);
            }

            refresh.pending += 1;
            const operation = refresh;
            yield* operation.semaphore
              .withPermits(1)(
                Effect.gen(function* () {
                  const latest = (yield* attempt(() => store.snapshot())).threads.find(
                    (item) => item.id === thread.id,
                  );

                  if (!latest)
                    return yield* Effect.fail(new RepositoryError("This Thread no longer exists."));

                  const workspaces: ThreadWorkspace[] = [];

                  for (const workspace of latest.workspaces) {
                    const checkout = yield* attempt(() =>
                      inspectThreadCheckout(workspace.workspacePath, shutdownController.signal),
                    );

                    if (checkout.workspacePath !== workspace.workspacePath)
                      return yield* Effect.fail(
                        new RepositoryError(
                          "This Thread checkout has moved. Restore its original path, then refresh.",
                        ),
                      );

                    workspaces.push({ repositoryId: workspace.repositoryId, ...checkout });
                  }

                  yield* attempt(() => store.updateThread({ ...latest, workspaces }));
                }),
              )
              .pipe(
                Effect.ensuring(
                  Effect.sync(() => {
                    operation.pending -= 1;

                    if (operation.pending === 0 && threadRefreshes.get(thread.id) === operation)
                      threadRefreshes.delete(thread.id);
                  }),
                ),
              );
          } else if (command.type === "rename-project") {
            yield* attempt(() => store.renameProject(command.projectId, command.name));
          } else if (command.type === "attach-repositories") {
            const project = (yield* attempt(() => store.snapshot())).projects.find(
              (item) => item.id === command.projectId,
            );

            if (!project)
              return yield* Effect.fail(new RepositoryError("This project no longer exists."));

            yield* attempt(() =>
              withRepositories(
                command.sources,
                join(projectsDir, projectFolderName(project.name)),
                (repositories) => store.attachRepositories(command.projectId, repositories),
                shutdownController.signal,
              ),
            );
          } else if (command.type === "relocate-repository") {
            const current = (yield* attempt(() => store.snapshot())).projects
              .find((item) => item.id === command.projectId)
              ?.repositories.find((item) => item.id === command.repositoryId);

            if (!current)
              return yield* Effect.fail(
                new RepositoryError("This repository is no longer in the project."),
              );

            const inspected = yield* attempt(() => inspectRepository(command.path));
            const sameRemote =
              current.remoteUrl !== null &&
              inspected.remoteUrl !== null &&
              remoteKey(current.remoteUrl) === remoteKey(inspected.remoteUrl);

            if (current.remoteUrl && inspected.remoteUrl && !sameRemote)
              return yield* Effect.fail(
                new RepositoryError(
                  `This checkout's origin is ${inspected.remoteUrl}, not ${current.remoteUrl}. Add it as a new repository instead.`,
                  "source",
                ),
              );

            const relocated = yield* attempt(() =>
              store.relocateRepository(
                command.projectId,
                current.id,
                sameRemote
                  ? {
                      ...inspected,
                      name: current.name,
                      provider: current.provider ?? inspected.provider,
                      owner: current.owner ?? inspected.owner,
                      avatarUrl: current.avatarUrl,
                    }
                  : inspected,
              ),
            );

            if (relocated === "missing")
              return yield* Effect.fail(
                new RepositoryError("This repository is no longer in the project."),
              );

            if (relocated === "duplicate")
              return yield* Effect.fail(
                new RepositoryError(
                  "This checkout is already in the project as another repository.",
                  "source",
                ),
              );
          } else if (command.type === "set-repository-base-branch") {
            if (
              !(yield* attempt(() =>
                store.setRepositoryBaseBranch(
                  command.projectId,
                  command.repositoryId,
                  command.branch,
                ),
              ))
            )
              return yield* Effect.fail(
                new RepositoryError("This repository is no longer in the project."),
              );
          } else if (command.type === "set-project-image") {
            if (!(yield* attempt(() => store.setProjectImage(command.projectId, command.image))))
              return yield* Effect.fail(new RepositoryError("This project no longer exists."));
          } else if (command.type === "set-project-archived") {
            if (
              !(yield* attempt(() => store.setProjectArchived(command.projectId, command.archived)))
            )
              return yield* Effect.fail(new RepositoryError("This project no longer exists."));
          } else if (command.type === "delete-project") {
            const snapshot = yield* attempt(readSnapshot);
            const project = snapshot.projects.find((item) => item.id === command.projectId);

            if (!project)
              return yield* Effect.fail(new RepositoryError("This project no longer exists."));

            const threads = snapshot.threads.filter((thread) => thread.projectId === project.id);
            const busyThreads = busyThreadIds(snapshot);
            const busy = new RepositoryError(
              "An agent or terminal is still running in this project. Stop it, then delete the project.",
            );

            if (threads.some((thread) => busyThreads.has(thread.id)))
              return yield* Effect.fail(busy);

            yield* removeThreadWorktrees(threads);
            const deleted = yield* attempt(() => store.deleteProject(project.id));

            if (deleted.status !== "deleted")
              return yield* Effect.fail(
                deleted.status === "busy"
                  ? busy
                  : new RepositoryError("This project no longer exists."),
              );

            yield* removeThreadData(deleted);
          } else if (command.type === "prune-archived-threads") {
            const snapshot = yield* attempt(readSnapshot);
            const cutoff = new Date(
              Date.now() - command.olderThanHours * 60 * 60_000,
            ).toISOString();

            const busyThreads = busyThreadIds(snapshot);
            const threads = snapshot.threads.filter(
              (thread) =>
                thread.archivedAt !== null &&
                thread.archivedAt <= cutoff &&
                !busyThreads.has(thread.id),
            );

            yield* removeThreadWorktrees(threads);
            yield* removeThreadData(
              yield* attempt(() => store.deleteArchivedThreads(threads.map((thread) => thread.id))),
            );
          } else if (command.type === "select-project") {
            yield* attempt(() => store.selectProject(command.projectId));
          } else if (command.type === "select-thread") {
            yield* attempt(() => store.selectThread(command.threadId));
          } else if (
            command.type === "rename-thread" ||
            command.type === "set-thread-archived" ||
            command.type === "set-thread-read"
          ) {
            const updated = yield* Match.value(command).pipe(
              Match.when({ type: "rename-thread" }, ({ threadId, name }) =>
                attempt(() => store.renameThread(threadId, name)),
              ),
              Match.when({ type: "set-thread-archived" }, ({ threadId, archived }) =>
                attempt(() => store.setThreadArchived(threadId, archived)),
              ),
              Match.when({ type: "set-thread-read" }, ({ threadId, read }) =>
                attempt(() => store.setThreadRead(threadId, read)),
              ),
              Match.exhaustive,
            );

            if (!updated)
              return yield* Effect.fail(new RepositoryError("This Thread no longer exists."));
          } else if (command.type === "create-draft") {
            const { type: _, projectId, ...draft } = command;
            const created = yield* attempt(() => store.createDraft({ ...draft, projectId }));

            if (!created)
              return yield* Effect.fail(
                new RepositoryError("This project no longer exists or is archived.", "project"),
              );

            createdDraftId = created;
          } else if (command.type === "update-draft" || command.type === "delete-draft") {
            const updated = yield* attempt(() =>
              command.type === "update-draft"
                ? store.updateDraft(command.draftId, command)
                : store.deleteDraft(command.draftId),
            );

            if (!updated)
              return yield* Effect.fail(new RepositoryError("This draft no longer exists."));
          } else if (command.type === "set-thread-layout") {
            yield* attempt(() => store.setThreadLayout(command.threadId, command.layout));
          } else if (command.type === "open-diff") {
            yield* attempt(() => store.openDiffSession(command.threadId, command.repositoryId));
          } else if (command.type === "select-diff-file") {
            yield* attempt(() => store.selectDiffFile(command.sessionId, command.file));
          } else if (command.type === "set-forge-host-enabled") {
            yield* attempt(() => store.setForgeHostEnabled(command.host, command.enabled));
          } else if (command.type === "set-agent-account-runtime") {
            yield* attempt(() =>
              accounts.setRuntime({
                agentAccountId: command.agentAccountId,
                binaryPath: command.binaryPath?.trim() || null,
                launchArguments: command.launchArguments,
                autoCompactWindow: command.autoCompactWindow,
              }),
            );
          } else if (command.type === "set-agent-account-models") {
            yield* attempt(() => accounts.setModels(command.agentAccountId, command.models));
          } else if (command.type === "set-rephrase-settings") {
            yield* attempt(() => store.setRephraseSettings(command.settings));
          } else if (command.type === "set-agent-account-default") {
            yield* attempt(() =>
              accounts.setDefault(command.agentAccountId, command.model, command.effort),
            );
          } else if (command.type === "set-agent-account-title-model") {
            yield* attempt(() => accounts.setTitleModel(command.agentAccountId, command.model));
          }

          const snapshot = yield* attempt(readSnapshot);
          const response: Response = createdAgentAccountId
            ? {
                id,
                type: "agent-account-created",
                agentAccountId: createdAgentAccountId,
                snapshot,
              }
            : createdProjectId
              ? { id, type: "project-created", snapshot, projectId: createdProjectId }
              : createdDraftId
                ? { id, type: "draft-created", snapshot, draftId: createdDraftId }
                : { id, type: "snapshot", snapshot };

          send(response);

          if (command.type !== "snapshot") broadcast({ type: "snapshot-changed", snapshot });
        });

        return runPromise(
          reply.pipe(
            Effect.catchAllCause((failure) =>
              Effect.sync(() => {
                const cause = Cause.squash(failure);

                if (
                  !(
                    cause instanceof RepositoryError ||
                    cause instanceof ToolError ||
                    cause instanceof SkillError ||
                    cause instanceof TerminalError ||
                    cause instanceof ConversationError ||
                    cause instanceof AgentAccountError ||
                    cause instanceof AgentAccountDisabledError
                  )
                )
                  reportError("request_failed", cause);

                send({
                  id,
                  type: "error",
                  message:
                    cause instanceof RepositoryError ||
                    cause instanceof ToolError ||
                    cause instanceof SkillError ||
                    cause instanceof TerminalError ||
                    cause instanceof ConversationError ||
                    cause instanceof AgentAccountError ||
                    cause instanceof AgentAccountDisabledError
                      ? cause.message
                      : "Couldn't process the request. Check the fields and try again.",
                  field:
                    cause instanceof RepositoryError ||
                    cause instanceof SkillError ||
                    cause instanceof ConversationError ||
                    cause instanceof AgentAccountError ||
                    cause instanceof AgentAccountDisabledError
                      ? cause.field
                      : undefined,
                  sourceIndex: cause instanceof RepositoryError ? cause.sourceIndex : undefined,
                });
              }),
            ),
          ),
        );
      };

      socket.on("message", (data, binary) => {
        if (shutdownController.signal.aborted) return;
        const operation = handleRequest(data, binary);
        requests.add(operation);
        void operation.then(
          () => requests.delete(operation),
          (cause: unknown) => {
            requests.delete(operation);
            reportError("request_failed", cause);
          },
        );
      });
    });

    yield* attempt(() => listen(server, socketPath));
    yield* attempt(() => chmod(socketPath, 0o600));
    log.info({ action: "Chef daemon ready" });

    let stopping: Promise<void> | undefined;
    const shutdown = () => (stopping ??= Effect.runPromise(Scope.close(scope, Exit.void)));

    for (const signal of ["SIGINT", "SIGTERM"] as const) {
      process.once(signal, () => {
        void shutdown().catch((cause: unknown) => {
          reportError("daemon_shutdown_failed", cause);
          process.exitCode = 1;
        });
      });
    }

    server.on("error", (error) => {
      reportError("daemon_socket_failed", error);
      process.exitCode = 1;
      void shutdown().catch((cause: unknown) => reportError("daemon_shutdown_failed", cause));
    });
  });

const start = Effect.gen(function* () {
  process.umask(0o077);
  const home = process.env.HOME ?? process.cwd();
  const dataDir = resolve(process.env.CHEF_DATA_DIR ?? join(home, ".chef"));
  const projectsDir = resolve(process.env.CHEF_PROJECTS_DIR ?? join(home, ".chef", "projects"));

  yield* attempt(() => mkdir(dataDir, { recursive: true, mode: 0o700 }));
  yield* attempt(() => chmod(dataDir, 0o700));
  const socketPath = join(dataDir, "daemon.sock");
  const releaseLock = yield* acquireLock(join(dataDir, "daemon.lock"));

  if (Option.isNone(releaseLock)) return;

  const scope = yield* Scope.make();
  yield* Scope.addFinalizer(scope, Effect.orDie(releaseLock.value));
  yield* serve(scope, dataDir, socketPath, projectsDir).pipe(
    Effect.onError((cause) => Scope.close(scope, Exit.failCause(cause))),
  );
});

runPromise(start).catch((cause: unknown) => {
  reportError("daemon_startup_failed", cause);
  process.exitCode = 1;
});
