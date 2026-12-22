import { TeamError } from "./errors";

const windowMs = 60_000;
const attemptsPerWindow = 20;

export class AttemptLimiter {
  private readonly attempts = new Map<string, { count: number; since: number }>();

  async guard<A>(keys: ReadonlyArray<string>, attempt: () => Promise<A>): Promise<A> {
    const now = Date.now();

    for (const [key, entry] of this.attempts)
      if (now - entry.since > windowMs) this.attempts.delete(key);

    if (keys.some((key) => (this.attempts.get(key)?.count ?? 0) >= attemptsPerWindow))
      throw new TeamError("rate-limited");

    const counted = keys.map((key) => {
      const entry = this.attempts.get(key) ?? { count: 0, since: now };

      entry.count += 1;
      this.attempts.set(key, entry);

      return entry;
    });

    const result = await attempt();

    for (const entry of counted) entry.count -= 1;

    return result;
  }
}
