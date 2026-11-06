import { spawn } from "node:child_process";
import { lstat, mkdir, realpath, rm, rmdir } from "node:fs/promises";
import { basename, isAbsolute, join } from "node:path";

import { cloneFolderName, type ForgeProvider, type RepositoryLocation } from "@chef/domain";
import type { RepositorySource, RequestField } from "@chef/protocol";
import { Result, Effect, Match, Option } from "effect";

import { attempt, isSystemError, noneOnErrorCode, runPromise } from "./errors";
import { forgeProviderForHost, parseForgeRemote, type GlabSubfolders } from "./forge-remote";
import { withoutGitEnvironment } from "./processes";
import {
  execute,
  giteaCloneCommand,
  glabSubfolders,
  readGlabHosts,
  repositoryFromForge,
} from "./tools";

export class RepositoryError extends Error {
  constructor(
    message: string,
    readonly field?: RequestField,
    readonly sourceIndex?: number,
  ) {
    super(message);
  }
}

function gitEnvironment(): NodeJS.ProcessEnv {
  return {
    ...withoutGitEnvironment(process.env),
    GIT_TERMINAL_PROMPT: "0",
    GH_PROMPT_DISABLED: "1",
    GCM_INTERACTIVE: "never",
  };
}

const parseUrl = Option.liftThrowable((input: string) => new URL(input));

function gitlabHostEnvironment(url: string): NodeJS.ProcessEnv {
  return parseUrl(url).pipe(
    Option.filter((parsed) => parsed.protocol === "https:" || parsed.protocol === "http:"),
    Option.match({
      onNone: (): NodeJS.ProcessEnv => ({}),
      onSome: (parsed): NodeJS.ProcessEnv => ({ GITLAB_HOST: parsed.host }),
    }),
  );
}

function remoteMetadata(
  remote: string | undefined,
  knownProvider?: ForgeProvider,
  glabHosts: ReadonlyArray<string> = [],
  subfolders: GlabSubfolders = new Map(),
): Pick<RepositoryLocation, "remoteUrl" | "provider" | "owner" | "avatarUrl"> {
  const none = { remoteUrl: null, provider: knownProvider ?? null, owner: null, avatarUrl: null };

  if (!remote) return none;
  const scp = /^(?:[^@/:]+@)?([^/:]+):(.+)$/.exec(remote);

  return parseUrl(scp && !remote.includes("://") ? `ssh://${scp[1]}/${scp[2]}` : remote).pipe(
    Option.filter((url) => ["https:", "http:", "ssh:", "git:"].includes(url.protocol)),
    Option.match({
      onNone: () => none,
      onSome: (url) => {
        url.username = "";
        url.password = "";
        url.search = "";
        url.hash = "";
        const provider = forgeProviderForHost(url.hostname, glabHosts);
        const parsed = parseForgeRemote(remote, subfolders);

        return {
          remoteUrl: url.href,
          provider: knownProvider ?? provider,
          owner: provider ? (Option.getOrNull(parsed)?.owner ?? null) : null,
          avatarUrl: null,
        };
      },
    }),
  );
}

export function inspectRepository(
  input: string,
  knownProvider?: ForgeProvider,
): Promise<RepositoryLocation> {
  const git = (directory: string, ...args: string[]) =>
    attempt(() =>
      execute("git", ["--no-optional-locks", "-C", directory, ...args], {
        env: gitEnvironment(),
        encoding: "utf8",
        timeout: 5000,
        maxBuffer: 1024 * 1024,
      }),
    ).pipe(Effect.map(({ stdout }) => stdout.replace(/\r?\n$/, "")));

  const inspection = Effect.gen(function* () {
    const directory = yield* attempt(() => realpath(input));

    if ((yield* git(directory, "rev-parse", "--is-inside-work-tree")) !== "true") {
      return yield* Effect.fail(
        new RepositoryError(
          "Choose a Git repository with a working tree, not its metadata or a bare repository.",
          "source",
        ),
      );
    }

    const topLevel = yield* git(directory, "rev-parse", "--show-toplevel");
    const repositoryPath = yield* attempt(() => realpath(topLevel));
    const commonDirectory = yield* git(
      directory,
      "rev-parse",
      "--path-format=absolute",
      "--git-common-dir",
    );

    const gitDirectory = yield* attempt(() => realpath(commonDirectory));
    const remote = yield* git(directory, "config", "--get", "remote.origin.url").pipe(
      Effect.option,
    );

    const glab = yield* attempt(() => readGlabHosts()).pipe(Effect.orElseSucceed(() => []));
    const hosts = glab.map((host) => host.hostname);
    const subfolders = glabSubfolders(glab);

    const repository: RepositoryLocation = {
      name: basename(repositoryPath),
      repositoryPath,
      gitDirectory,
      ...remoteMetadata(Option.getOrUndefined(remote), knownProvider, hosts, subfolders),
    };

    if (!knownProvider || !repository.remoteUrl) return repository;
    const remoteUrl = repository.remoteUrl;
    const forgeUrl = yield* Effect.try({ try: () => new URL(remoteUrl), catch: (cause) => cause });
    const metadata = Option.getOrUndefined(
      yield* attempt(() => repositoryFromForge(knownProvider, forgeUrl)).pipe(Effect.option),
    );

    const safeAvatarUrl = parseUrl(metadata?.avatarUrl ?? "").pipe(
      Option.filter(
        (avatar) => avatar.protocol === "https:" && !avatar.username && !avatar.password,
      ),
      Option.map((avatar) => {
        avatar.search = "";
        avatar.hash = "";

        return avatar.href;
      }),
      Option.getOrNull,
    );

    return {
      ...repository,
      provider: knownProvider,
      owner: metadata?.owner ?? repository.owner,
      avatarUrl: safeAvatarUrl,
    };
  });

  return runPromise(
    isAbsolute(input)
      ? inspection.pipe(
          Effect.mapError((failure) =>
            Match.value(failure).pipe(
              Match.when(Match.instanceOf(RepositoryError), (error) => error),
              Match.when(
                (cause: unknown) =>
                  isSystemError(cause) && cause.code === "ENOENT" && cause.syscall === "spawn git",
                () => new RepositoryError("Git not found. Install Git to import a project."),
              ),
              Match.orElse(
                () =>
                  new RepositoryError(
                    "This path isn't a usable Git repository. Check the folder and its access permissions.",
                    "source",
                  ),
              ),
            ),
          ),
        )
      : Effect.fail(
          new RepositoryError("Enter the absolute path to a local Git repository.", "source"),
        ),
  );
}

async function cloneRepository(
  source: Extract<RepositorySource, { type: "clone" }>,
  destination: string,
  signal: AbortSignal,
): Promise<void> {
  const command: { cli: string; args: ReadonlyArray<string>; env?: NodeJS.ProcessEnv } =
    source.provider === "gitea" || source.provider === "forgejo"
      ? await giteaCloneCommand(source.provider, new URL(source.url), destination)
      : Match.value(source.provider).pipe(
          Match.when("github", () => ({
            cli: "gh",
            args: ["repo", "clone", source.url, destination],
          })),
          Match.when("gitlab", () => ({
            cli: "glab",
            args: ["repo", "clone", source.url, destination],
            env: gitlabHostEnvironment(source.url),
          })),
          Match.when("git", () => ({ cli: "git", args: ["clone", "--", source.url, destination] })),
          Match.exhaustive,
        );

  const { cli, args } = command;

  signal.throwIfAborted();
  await new Promise<void>((resolve, reject) => {
    const child = spawn(cli, args, {
      env: { ...gitEnvironment(), ...command.env },
      stdio: "ignore",
      detached: process.platform !== "win32",
    });

    const stop = () => {
      if (child.pid === undefined) return;
      const pid = process.platform === "win32" ? child.pid : -child.pid;

      Effect.runSync(Effect.ignore(Effect.try(() => process.kill(pid, "SIGKILL"))));
    };

    const timer = setTimeout(stop, 120000);
    signal.addEventListener("abort", stop, { once: true });
    const clear = () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", stop);
    };

    child.once("error", () => {
      clear();
      reject(new RepositoryError(`${cli} is unavailable. Check Settings.`));
    });

    child.once("close", (code) => {
      clear();

      if (signal.aborted) reject(signal.reason);
      else if (code === 0) resolve();
      else
        reject(
          new RepositoryError(
            `Couldn't clone ${cloneFolderName(source.url)}. Check the URL, your CLI authentication, and your connection.`,
            "source",
          ),
        );
    });
  });
}

function validateCloneUrl(source: Extract<RepositorySource, { type: "clone" }>) {
  const remote = parseUrl(source.url).pipe(
    Option.filter(
      (url) =>
        ["https:", "http:", "ssh:", "git:", "file:"].includes(url.protocol) &&
        !url.password &&
        !url.search &&
        !url.hash &&
        !(["http:", "https:"].includes(url.protocol) && url.username),
    ),
  );

  if (Option.isNone(remote)) {
    const scp =
      !source.url.includes("://") &&
      /^(?:[a-zA-Z0-9._-]+@)?[a-zA-Z0-9.-]+:[^:\s][^\s]*$/.test(source.url);

    if (
      !(source.provider === "git" && (isAbsolute(source.url) || scp)) ||
      source.url.startsWith("-")
    ) {
      return Effect.fail(
        new RepositoryError(
          "Use a Git URL without a password or token; authentication stays with your CLI.",
          "source",
        ),
      );
    }
  }

  if (
    source.provider !== "git" &&
    !Option.exists(
      remote,
      (url) =>
        url.protocol === "https:" || (source.provider === "gitea" && url.protocol === "http:"),
    )
  ) {
    return Effect.fail(
      new RepositoryError("Select a repository from your account or add it by URL.", "source"),
    );
  }

  return Effect.void;
}

// SAFETY: exclusive reservation; never clone into or remove an existing user directory.
const reserveCheckout = (projectDirectory: string, folder: string) =>
  Effect.gen(function* () {
    for (let suffix = 1; suffix <= 100; suffix++) {
      const destination = join(projectDirectory, suffix === 1 ? folder : `${folder}-${suffix}`);
      const created = yield* attempt(() => mkdir(destination)).pipe(noneOnErrorCode("EEXIST"));

      if (Option.isSome(created)) return destination;
    }

    return yield* Effect.fail(new Error("No free checkout folder"));
  }).pipe(
    Effect.mapError(
      () =>
        new RepositoryError(
          `Chef can't create a folder in ${projectDirectory}. Check its permissions.`,
          "source",
        ),
    ),
  );

interface PreparedRepository {
  repository: RepositoryLocation;
  release: Effect.Effect<void, unknown>;
}

export function withRepositories(
  sources: ReadonlyArray<RepositorySource>,
  projectDirectory: string,
  save: (repositories: ReadonlyArray<RepositoryLocation>) => Promise<void>,
  signal: AbortSignal,
): Promise<void> {
  const batch = new AbortController();
  const cancelled = new Error("Another repository failed");
  const active = AbortSignal.any([signal, batch.signal]);
  const ensureActive = Effect.try({ try: () => active.throwIfAborted(), catch: (cause) => cause });

  const prepare = (
    source: RepositorySource,
    index: number,
  ): Effect.Effect<PreparedRepository, unknown> =>
    Effect.gen(function* () {
      yield* ensureActive;

      if (source.type === "local") {
        const repository = yield* attempt(() => inspectRepository(source.path));

        return { repository, release: Effect.void };
      }

      yield* validateCloneUrl(source);
      const destination = yield* reserveCheckout(projectDirectory, cloneFolderName(source.url));
      const reserved = yield* attempt(() => lstat(destination));
      const release = Effect.gen(function* () {
        const current = yield* attempt(() => lstat(destination)).pipe(Effect.option);

        if (
          Option.exists(current, (stat) => stat.dev === reserved.dev && stat.ino === reserved.ino)
        )
          yield* attempt(() => rm(destination, { recursive: true }));
      });

      const repository = yield* Effect.gen(function* () {
        yield* attempt(() => cloneRepository(source, destination, active));

        return yield* attempt(() =>
          inspectRepository(destination, source.provider === "git" ? undefined : source.provider),
        );
      }).pipe(Effect.tapCause(() => release));

      return { repository, release };
    }).pipe(
      Effect.mapError((cause) =>
        cause instanceof RepositoryError && cause.field
          ? new RepositoryError(cause.message, "source", index)
          : cause,
      ),
      Effect.tapError(() => Effect.sync(() => batch.abort(cancelled))),
    );

  return runPromise(
    Effect.gen(function* () {
      yield* ensureActive;
      const createdDirectory = sources.some((source) => source.type === "clone")
        ? yield* attempt(() => mkdir(projectDirectory, { recursive: true })).pipe(
            Effect.mapError(
              () =>
                new RepositoryError(
                  `Chef can't create ${projectDirectory}. Check its permissions.`,
                ),
            ),
          )
        : undefined;

      const results = yield* Effect.all(sources.map(prepare), { concurrency: 3, mode: "result" });
      const prepared = results.flatMap((result) =>
        Result.isSuccess(result) ? [result.success] : [],
      );

      const releaseAll = Effect.forEach(prepared, (item) => item.release, { discard: true }).pipe(
        Effect.andThen(
          createdDirectory === undefined
            ? Effect.void
            : Effect.ignore(attempt(() => rmdir(projectDirectory))),
        ),
      );

      const failures = results.flatMap((result) =>
        Result.isFailure(result) ? [result.failure] : [],
      );

      if (failures.length > 0) {
        yield* releaseAll;

        return yield* Effect.fail(failures.find((failure) => failure !== cancelled) ?? failures[0]);
      }

      yield* Effect.gen(function* () {
        yield* ensureActive;
        yield* attempt(() => save(prepared.map((item) => item.repository)));
      }).pipe(Effect.tapCause(() => releaseAll));
    }),
  );
}
