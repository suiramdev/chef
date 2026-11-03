import { mkdir, readdir, rename } from "node:fs/promises";
import { basename, dirname, join } from "node:path";

import { Effect, Option } from "effect";

import { attempt, noneOnErrorCode, runPromise } from "./errors";
import { discardTrashedFolder } from "./threads";

export interface TrashedEntry {
  readonly original: string;
  readonly trashed: string;
}

export class Trash {
  private readonly pending = new Set<string>();
  private emptying: Promise<void> | undefined;
  private again = false;

  constructor(
    private readonly folders: ReadonlyArray<string>,
    private readonly signal: AbortSignal,
    private readonly reportError: (cause: unknown) => void,
  ) {}

  // SAFETY: callers pass only entries Chef created inside its folders; renaming beside them never crosses file systems.
  async move(path: string): Promise<TrashedEntry | undefined> {
    const trash = join(dirname(path), ".trash");
    const trashed = join(trash, basename(path));
    this.pending.add(trashed);

    return runPromise(
      Effect.gen(function* () {
        yield* attempt(() => mkdir(trash, { recursive: true, mode: 0o700 }));
        const moved = yield* attempt(() => rename(path, trashed)).pipe(noneOnErrorCode("ENOENT"));

        return Option.isSome(moved) ? { original: path, trashed } : undefined;
      }).pipe(
        Effect.tap((entry) => Effect.sync(() => entry ?? this.pending.delete(trashed))),
        Effect.tapError(() => Effect.sync(() => this.pending.delete(trashed))),
      ),
    );
  }

  async restore(entry: TrashedEntry): Promise<void> {
    await rename(entry.trashed, entry.original);
    this.pending.delete(entry.trashed);
  }

  release(entries: ReadonlyArray<TrashedEntry>): void {
    for (const entry of entries) this.pending.delete(entry.trashed);
    this.empty();
  }

  // SAFETY: failed entries stay in the trash and are retried on the next call, including at startup.
  empty(): void {
    if (this.emptying) {
      this.again = true;

      return;
    }

    this.emptying = this.drain()
      .catch((cause: unknown) => this.reportError(cause))
      .finally(() => {
        this.emptying = undefined;

        if (!this.again) return;
        this.again = false;
        this.empty();
      });
  }

  private async drain(): Promise<void> {
    for (const folder of this.folders) {
      const trash = join(folder, ".trash");
      const entries = await runPromise(
        attempt(() => readdir(trash)).pipe(noneOnErrorCode("ENOENT")),
      );

      for (const entry of Option.getOrElse(entries, () => [])) {
        const trashed = join(trash, entry);

        if (this.signal.aborted) return;
        if (this.pending.has(trashed)) continue;
        await discardTrashedFolder(trashed, this.signal).catch((cause: unknown) =>
          this.reportError(cause),
        );
      }
    }
  }
}
