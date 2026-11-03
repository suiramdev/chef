import { RepositoryError } from "./projects";

// SAFETY: Project and Thread ids are UUIDs, so they share one key namespace without collisions.
export class DeletionGate {
  private readonly deleting = new Map<string, number>();
  private readonly launches = new Map<string, Set<Promise<unknown>>>();

  launch<T>(keys: ReadonlyArray<string>, refusal: string, work: () => Promise<T>): Promise<T> {
    if (keys.some((key) => this.deleting.has(key)))
      return Promise.reject(new RepositoryError(refusal));

    const operation = work();
    const settled = operation.then(
      () => undefined,
      () => undefined,
    );

    for (const key of keys) {
      const pending = this.launches.get(key) ?? new Set();
      pending.add(settled);
      this.launches.set(key, pending);
    }

    void settled.then(() => {
      for (const key of keys) {
        const pending = this.launches.get(key);
        pending?.delete(settled);

        if (pending?.size === 0) this.launches.delete(key);
      }
    });

    return operation;
  }

  // SAFETY: refuses new launches before waiting, so nothing can start between the wait and the deletion.
  async block(keys: ReadonlyArray<string>): Promise<() => void> {
    for (const key of keys) this.deleting.set(key, (this.deleting.get(key) ?? 0) + 1);
    let released = false;
    const release = () => {
      if (released) return;
      released = true;

      for (const key of keys) {
        const count = (this.deleting.get(key) ?? 1) - 1;

        if (count === 0) this.deleting.delete(key);
        else this.deleting.set(key, count);
      }
    };

    await Promise.all(keys.flatMap((key) => [...(this.launches.get(key) ?? [])]));

    return release;
  }
}
