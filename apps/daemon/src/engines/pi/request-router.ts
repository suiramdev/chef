import {
  currentWindows,
  defaultModelFallbacks,
  limitStatus,
  type ModelFallbacks,
  pressingWindow,
  type ProviderUsageWindow,
} from "@chef/domain";
import type {
  Api,
  AssistantMessage,
  AssistantMessageEvent,
  AssistantMessageEventStream as EventStream,
  Model,
  SimpleStreamOptions,
} from "@earendil-works/pi-ai";
import { clampThinkingLevel } from "@earendil-works/pi-ai/models";
import { AssistantMessageEventStream } from "@earendil-works/pi-ai/utils/event-stream";
import type { ModelRuntime } from "@earendil-works/pi-coding-agent";
import { log } from "evlog";

import {
  type ProviderAccounts,
  type StoredProviderAccount,
  withProviderAccount,
} from "./provider-accounts";
import { accountFailure, type ProviderFailure, usageFromHeaders } from "./quota";

const longestWaitMs = 6 * 60 * 60_000;
const probeEveryMs = 10 * 60_000;

export interface RunHost {
  readonly notify: (text: string) => void;
  readonly ask: (
    question: string,
    options: ReadonlyArray<string>,
    signal: AbortSignal | undefined,
  ) => Promise<string | undefined>;
}

interface AttachedRun extends RunHost {
  route: string | undefined;
  maySpend: boolean;
}

interface Candidate {
  readonly key: string;
  readonly model: Model<Api>;
  readonly reasoning: SimpleStreamOptions["reasoning"];
  readonly account: StoredProviderAccount | null;
  readonly shared: boolean;
  readonly billed: boolean;
  readonly asks: boolean;
}

type Open = (model: Model<Api>, options: SimpleStreamOptions) => EventStream;

interface Request {
  readonly model: Model<Api>;
  readonly options: SimpleStreamOptions;
  readonly open: Open;
  readonly out: AssistantMessageEventStream;
}

interface Refusal {
  readonly target: Candidate;
  readonly failure: ProviderFailure;
  readonly events: ReadonlyArray<AssistantMessageEvent>;
}

export function resetTime(until: number, now = Date.now()): string {
  return new Intl.DateTimeFormat("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    ...(until - now > 20 * 60 * 60_000 ? { weekday: "long" as const } : undefined),
  }).format(until);
}

export function isBilled(
  runtime: ModelRuntime,
  providerId: string,
  type: StoredProviderAccount["type"] | null,
  models: ReadonlyArray<Model<Api>> = runtime.getModels(providerId),
): boolean {
  const subscription =
    type === "oauth" && runtime.getProvider(providerId)?.auth.oauth?.isSubscription === true;

  return !subscription && models.some(({ cost }) => cost.input > 0 || cost.output > 0);
}

function failed(model: Model<Api>, errorMessage: string, aborted: boolean): AssistantMessage {
  return {
    role: "assistant",
    content: [],
    api: model.api,
    provider: model.provider,
    model: model.id,
    usage: {
      input: 0,
      output: 0,
      cacheRead: 0,
      cacheWrite: 0,
      totalTokens: 0,
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
    },
    stopReason: aborted ? "aborted" : "error",
    errorMessage,
    timestamp: Date.now(),
  };
}

export class RequestRouter {
  private readonly runs = new Map<string, AttachedRun>();

  constructor(
    private readonly runtime: ModelRuntime,
    private readonly accounts: ProviderAccounts,
    private readonly readUsage: (account: StoredProviderAccount) => void,
  ) {}

  attach(sessionId: string, host: RunHost): () => void {
    const run: AttachedRun = { ...host, route: undefined, maySpend: false };

    this.runs.set(sessionId, run);

    return () => {
      if (this.runs.get(sessionId) === run) this.runs.delete(sessionId);
    };
  }

  stream(model: Model<Api>, options: SimpleStreamOptions = {}, open: Open): EventStream {
    const out = new AssistantMessageEventStream();

    void this.route({ model, options, open, out }).catch((cause: unknown) =>
      this.fail(out, model, cause instanceof Error ? cause.message : String(cause), options.signal),
    );

    return out;
  }

  private async route(request: Request): Promise<void> {
    const { model, options, out } = request;
    const warming = options.maxTokens === 1;
    const run = options.sessionId && !warming ? this.runs.get(options.sessionId) : undefined;
    const refused = new Set<string>();
    let probe: string | undefined;
    let last: Refusal | undefined;
    let waiting = false;

    for (;;) {
      options.signal?.throwIfAborted();

      const settings = (await this.accounts.fallbacks()) ?? defaultModelFallbacks;
      const candidates = await this.candidates(model, options, settings);
      const left = candidates.filter(({ key }) => !refused.has(key));
      const next = left.find((item) => item.key === probe || !this.limited(item));

      probe = undefined;

      if (!next) {
        const earliest = left
          .flatMap((item) =>
            item.account?.limitedUntil && !(item.asks && !run)
              ? [{ item, until: item.account.limitedUntil }]
              : [],
          )
          .toSorted((a, b) => a.until - b.until)[0];

        if (!run || !earliest || earliest.until - Date.now() > longestWaitMs) {
          await this.refuse(request, run, candidates, earliest?.until, last);

          return;
        }

        if (!waiting)
          run.notify(
            `Everything is used up. Chef continues at ${resetTime(earliest.until)}, when ${this.name(earliest.item)} resets.`,
          );

        waiting = true;
        await this.pause(earliest.until, options.signal);
        probe = earliest.item.key;

        continue;
      }

      if (next.asks && !run?.maySpend) {
        const spend = `Continue with ${this.name(next)}`;
        const answer = await run?.ask(
          `Your plans are used up. ${this.name(next)} is billed per use. Do you want Chef to continue with it?`,
          [spend, "Don't spend"],
          options.signal,
        );

        options.signal?.throwIfAborted();

        if (run && answer === spend) run.maySpend = true;
        else for (const item of candidates) if (item.asks) refused.add(item.key);

        continue;
      }

      if (run) this.announce(run, candidates, next);

      const refusal = await this.attempt(request, next);

      if (!refusal) return;

      const failure = accountFailure(refusal.failure);

      last = refusal;

      if (failure?.kind === "limited" && next.account)
        await this.accounts.limit(next.account, failure.until);
      else refused.add(next.key);

      if (failure?.kind === "rejected" && refusal.failure.status === 401 && next.account)
        await this.accounts.signOut(next.account);

      if (warming) {
        for (const event of refusal.events) out.push(event);

        return;
      }
    }
  }

  private limited({ account }: Candidate): boolean {
    return account !== null && this.accounts.limited(account);
  }

  private name({ account, model }: Candidate): string {
    const provider = this.runtime.getProvider(model.provider)?.name ?? model.provider;

    return account ? `${account.name} (${provider})` : provider;
  }

  private async candidates(
    model: Model<Api>,
    options: SimpleStreamOptions,
    settings: ModelFallbacks,
  ): Promise<ReadonlyArray<Candidate>> {
    const stored = await this.accounts.all();

    const offers = (
      target: Model<Api>,
      reasoning: SimpleStreamOptions["reasoning"],
      primary: boolean,
    ): Candidate[] => {
      const own = stored.filter(({ providerId }) => providerId === target.provider);
      const active = own.filter(({ paused }) => !paused);
      const signedIn = active.filter(({ signedOut }) => !signedOut);
      const usable: ReadonlyArray<StoredProviderAccount | null> =
        signedIn.length > 0
          ? signedIn
          : primary && active.length > 0
            ? active
            : own.length === 0 && (primary || this.runtime.hasConfiguredAuth(target.provider))
              ? [null]
              : [];

      return usable.slice(0, settings.switchAccounts ? undefined : 1).map((account) => ({
        key: `${target.provider}/${target.id}:${account?.id ?? ""}`,
        model: target,
        reasoning,
        account,
        shared: own.length > 1,
        billed: isBilled(this.runtime, target.provider, account?.type ?? null, [target]),
        asks: false,
      }));
    };

    const first = offers(model, options.reasoning, true);

    const rest = settings.switchModels
      ? settings.models.flatMap(({ model: id, effort }) => {
          const slash = id.indexOf("/");
          const target = this.runtime.getModel(id.slice(0, slash), id.slice(slash + 1));

          if (!target || (target.provider === model.provider && target.id === model.id)) return [];

          const level = clampThinkingLevel(target, effort ?? options.reasoning ?? "off");

          return offers(target, level === "off" ? undefined : level, false);
        })
      : [];

    if (!settings.billedLast) return [...first, ...rest];

    const plansFirst = (items: ReadonlyArray<Candidate>) =>
      items.toSorted((a, b) => Number(a.billed) - Number(b.billed));

    return first.some(({ billed }) => !billed)
      ? plansFirst([...first, ...rest]).map((item) => ({ ...item, asks: item.billed }))
      : [...first, ...plansFirst(rest)];
  }

  private announce(run: AttachedRun, candidates: ReadonlyArray<Candidate>, next: Candidate): void {
    const previous = run.route;
    const first = candidates[0];

    run.route = next.key;

    if (!first || previous === next.key || (previous === undefined && first.key === next.key))
      return;

    const sameModel =
      first.model.id === next.model.id && first.model.provider === next.model.provider;

    const target = sameModel ? this.name(next) : `${next.model.name} on ${this.name(next)}`;

    if (first.key === next.key) {
      run.notify(`Chef is back on ${next.model.name} with ${this.name(next)}.`);

      return;
    }

    const until = first.account?.limitedUntil;

    run.notify(
      this.limited(first)
        ? `${this.name(first)} is used up${until ? ` until ${resetTime(until)}` : ""}. Chef continues with ${target}.`
        : `${this.name(first)} can't be used right now. Chef continues with ${target}.`,
    );

    log.info({
      action: "model_request_rerouted",
      from: first.key,
      to: next.key,
    });
  }

  private async attempt(request: Request, target: Candidate): Promise<Refusal | null> {
    const { model, options, open, out } = request;
    const { account } = target;
    const { apiKey, headers, env, ...rest } = options;
    const own = target.model.provider === model.provider ? { apiKey, headers, env } : {};
    const limit = target.model.maxTokens;
    let status: number | undefined;
    let received: Readonly<Record<string, string>> = {};
    let reported = false;

    const send = () =>
      open(target.model, {
        ...rest,
        ...own,
        reasoning: target.reasoning,
        maxTokens:
          target.model !== model && options.maxTokens && limit > 0
            ? Math.min(options.maxTokens, limit)
            : options.maxTokens,
        sessionId:
          options.sessionId && account && target.shared
            ? `${options.sessionId}-${account.id.slice(0, 8)}`
            : options.sessionId,
        onResponse: async (response, responseModel) => {
          status = response.status;
          received = response.headers;

          const windows = usageFromHeaders(received);

          reported ||= windows.length > 0;

          if (account) await this.accounts.measured(account, windows);
          else await this.accounts.measuredWithoutAccount(target.model.provider, windows);

          await options.onResponse?.(response, responseModel);
        },
      });

    const stream = account
      ? withProviderAccount({ providerId: account.providerId, accountId: account.id }, send)
      : send();

    const held: AssistantMessageEvent[] = [];
    let answering = false;

    for await (const event of stream) {
      if (!answering) {
        held.push(event);

        if (event.type === "start") continue;

        if (event.type === "error" && event.reason === "error") {
          const failure = { status, headers: received, message: event.error.errorMessage ?? "" };

          if (accountFailure(failure)) return { target, failure, events: held };
        } else if (account && event.type !== "error") await this.accounts.working(account);

        answering = true;

        for (const waiting of held) out.push(waiting);

        continue;
      }

      out.push(event);
    }

    if (!answering) for (const waiting of held) out.push(waiting);
    out.end();

    if (account && !reported) this.readUsage(account);

    return null;
  }

  private async limitReached(
    item: Candidate,
    last: Refusal | undefined,
    now = Date.now(),
  ): Promise<string | null> {
    const refusal = last?.target.key === item.key ? last.failure : undefined;
    const failure = refusal && accountFailure(refusal, now);

    if (refusal ? failure?.kind !== "limited" : !this.limited(item)) return null;

    const { provider, id } = item.model;
    const stored = item.account
      ? (await this.accounts.of(provider)).find((account) => account.id === item.account?.id)?.usage
      : (await this.accounts.usageWithoutAccount()).get(provider);

    const reached = (windows: ReadonlyArray<ProviderUsageWindow>) => {
      const window = pressingWindow(currentWindows(windows, now), id);

      return window && limitStatus(window) === "reached" ? window : undefined;
    };

    const window =
      reached(refusal ? usageFromHeaders(refusal.headers) : []) ?? reached(stored?.windows ?? []);

    const until =
      (failure?.kind === "limited" ? failure.until : item.account?.limitedUntil) ??
      window?.resetsAt;

    if (!window && !until) return null;

    const limit = window ? `its ${window.label.toLowerCase()} limit` : "its plan's limit";
    const reset = until ? ` Resets ${resetTime(until, now)}.` : "";

    return `${this.name(item)} reached ${limit}.${reset} Choose another model to continue now.`;
  }

  private async refuse(
    { model, options, out }: Request,
    run: AttachedRun | undefined,
    candidates: ReadonlyArray<Candidate>,
    until: number | undefined,
    last: Refusal | undefined,
  ): Promise<void> {
    const [first] = candidates
      .filter((item) => candidates.length === 1 || this.limited(item))
      .toSorted(
        (a, b) => (a.account?.limitedUntil ?? Infinity) - (b.account?.limitedUntil ?? Infinity),
      );

    const limit = first && (await this.limitReached(first, last));

    if (limit) {
      const text =
        candidates.length === 1
          ? limit
          : `Every account and model Chef can use is used up. ${limit}`;

      run?.notify(text);
      this.fail(out, model, text, options.signal);

      return;
    }

    if (last && candidates.length === 1) {
      for (const event of last.events) out.push(event);
      out.end();

      return;
    }

    if (candidates.length === 0) {
      const provider = this.runtime.getProvider(model.provider)?.name ?? model.provider;

      this.fail(
        out,
        model,
        `Every ${provider} account is paused. Resume one in Settings › Models.`,
        options.signal,
      );

      return;
    }

    const back = until ? ` The first one is back at ${resetTime(until)}.` : "";

    this.fail(
      out,
      model,
      candidates.some((item) => this.limited(item))
        ? `Every account and model Chef can use is used up.${back}`
        : (last?.failure.message ?? "No account could answer this request."),
      options.signal,
    );
  }

  private async pause(until: number, signal: AbortSignal | undefined): Promise<void> {
    const woken = Promise.withResolvers<void>();
    const wake = () => woken.resolve();
    const timer = setTimeout(wake, Math.max(0, Math.min(until - Date.now(), probeEveryMs)));

    signal?.addEventListener("abort", wake, { once: true });
    await Promise.race([woken.promise, this.accounts.nextChange()]);
    clearTimeout(timer);
    signal?.removeEventListener("abort", wake);
  }

  private fail(
    out: AssistantMessageEventStream,
    model: Model<Api>,
    message: string,
    signal: AbortSignal | undefined,
  ): void {
    const aborted = signal?.aborted === true;
    const error = failed(model, message, aborted);

    out.push({ type: "error", reason: aborted ? "aborted" : "error", error });
    out.end(error);
  }
}
