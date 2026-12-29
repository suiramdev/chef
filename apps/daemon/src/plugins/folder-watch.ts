import { type StatsListener, unwatchFile, watchFile } from "node:fs";

const checkIntervalMs = 500;
const settleMs = 150;

export class FolderWatch {
  private files: ReadonlySet<string> = new Set();
  private settling: NodeJS.Timeout | undefined;

  constructor(private readonly changed: () => void) {}

  watch(next: ReadonlySet<string>): void {
    for (const file of this.files) if (!next.has(file)) unwatchFile(file, this.listener);

    for (const file of next)
      if (!this.files.has(file))
        watchFile(file, { interval: checkIntervalMs, persistent: false }, this.listener);

    this.files = next;
  }

  close(): void {
    this.watch(new Set());
    clearTimeout(this.settling);
  }

  private readonly listener: StatsListener = (current, previous) => {
    if (
      current.mtimeMs === previous.mtimeMs &&
      current.size === previous.size &&
      current.ino === previous.ino
    )
      return;

    clearTimeout(this.settling);
    this.settling = setTimeout(this.changed, settleMs);
  };
}
