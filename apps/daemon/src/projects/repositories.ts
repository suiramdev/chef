import { realpath } from "node:fs/promises";
import { basename, isAbsolute } from "node:path";

import type { ForgeProvider, RepositoryLocation } from "@chef/domain";
import type { RequestField } from "@chef/protocol";
import { Effect, Match, Option } from "effect";

import { execute } from "../forge/cli-tools";
import { glabSubfolders, readGlabHosts } from "../forge/gitlab/hosts";
import { forgeProviderForHost, parseForgeRemote, type GlabSubfolders } from "../forge/remote";
import { repositoryFromForge } from "../forge/repositories";
import { attempt, isSystemError, runPromise } from "../shared/errors";
import { withoutGitEnvironment } from "../shared/processes";

export class RepositoryError extends Error {
  constructor(
    message: string,
    readonly field?: RequestField,
    readonly sourceIndex?: number,
  ) {
    super(message);
  }
}

export function gitEnvironment(): NodeJS.ProcessEnv {
  return {
    ...withoutGitEnvironment(process.env),
    GIT_TERMINAL_PROMPT: "0",
    GH_PROMPT_DISABLED: "1",
    GCM_INTERACTIVE: "never",
  };
}

export const parseUrl = Option.liftThrowable((input: string) => new URL(input));

export function gitlabHostEnvironment(url: string): NodeJS.ProcessEnv {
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

function safeAvatarUrl(url: string | null): string | null {
  return parseUrl(url ?? "").pipe(
    Option.filter((avatar) => avatar.protocol === "https:" && !avatar.username && !avatar.password),
    Option.map((avatar) => {
      avatar.search = "";
      avatar.hash = "";

      return avatar.href;
    }),
    Option.getOrNull,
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

    return {
      ...repository,
      provider: knownProvider,
      owner: metadata?.owner ?? repository.owner,
      avatarUrl: safeAvatarUrl(metadata?.avatarUrl ?? null),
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

export function followRename(
  repository: RepositoryLocation,
): Effect.Effect<RepositoryLocation, unknown> {
  return Effect.gen(function* () {
    const { provider, remoteUrl } = repository;

    if (!provider || !remoteUrl) return repository;
    const url = new URL(remoteUrl);
    const found = yield* attempt(() => repositoryFromForge(provider, url));
    const subfolders = glabSubfolders(yield* attempt(() => readGlabHosts()));
    const origin = Option.getOrUndefined(parseForgeRemote(remoteUrl, subfolders));
    const renamed =
      origin && `${origin.owner}/${origin.name}`.toLowerCase() !== found.fullName.toLowerCase();

    return {
      ...repository,
      remoteUrl: renamed ? `${found.url}.git` : remoteUrl,
      owner: found.owner,
      avatarUrl: safeAvatarUrl(found.avatarUrl),
    };
  });
}
