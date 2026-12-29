type Seen = "plugins" | "packages";

export class PluginChanges {
  private readonly seen = new Map<Seen, string>();
  private pending = false;

  constructor(private readonly announce: () => void) {}

  record(what: Seen, state: unknown, { first }: { readonly first: "known" | "changed" }): void {
    const next = JSON.stringify(state);
    const previous = this.seen.get(what);

    if (previous === undefined ? first === "changed" : previous !== next) this.pending = true;
    this.seen.set(what, next);
  }

  publish(): void {
    if (!this.pending) return;
    this.pending = false;
    this.announce();
  }
}
