import { spawn } from "node:child_process";
import { lstat, mkdir, rm, rmdir } from "node:fs/promises";
import { isAbsolute, join } from "node:path";

import { cloneFolderName, type RepositoryLocation } from "@chef/domain";
import type { RepositorySource } from "@chef/protocol";
import { Result, Effect, Match, Option } from "effect";

import { giteaCloneCommand } from "../forge/gitea";
import { attempt, noneOnErrorCode, runPromise } from "../shared/errors";
import {
  gitlabHostEnvironment,
  gitEnvironment,
  RepositoryError,
  parseUrl,
  inspectRepository,
} from "./repositories";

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
