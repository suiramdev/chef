import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";

import type {
  AgentAccountLogin,
  AgentAccountProviderLogin,
  ModelProviderLoginMethod,
} from "@chef/domain";
import { log } from "evlog";

import { type CliAgent, cliAgent } from "../engines/adapter/agents";
import type { AccountRuntime } from "../engines/adapter/runtime";
import { runSignIn } from "../engines/adapter/sign-in";
import { AgentAccountError, type AgentAccountManager } from "./accounts";

const loginTimeout = 10 * 60 * 1000;
const timedOutMessage = "Sign-in timed out. Start it again when you're ready.";

export interface ProviderLoginRequest {
  readonly providerId: string;
  readonly method: ModelProviderLoginMethod;
  readonly account?:
    | { readonly type: "existing"; readonly id: string }
    | { readonly type: "new"; readonly name: string };
}

type SignInQuestion =
  | {
      readonly type: "text" | "secret";
      readonly message: string;
      readonly placeholder?: string;
      readonly signal?: AbortSignal;
    }
  | {
      readonly type: "select";
      readonly message: string;
      readonly options: ReadonlyArray<{
        readonly id: string;
        readonly label: string;
        readonly description?: string;
      }>;
      readonly signal?: AbortSignal;
    };

interface SignInTarget {
  readonly accountId: string;
  readonly name?: string;
}

interface PendingPrompt {
  readonly id: string;
  readonly secret: boolean;
  readonly answer: (value: string) => void;
}

interface ProviderFlow {
  readonly controller: AbortController;
  prompt: PendingPrompt | null;
  // SAFETY: answers to secret prompts stay in memory only for this sign-in, so a provider error that echoes one is never shown or published.
  readonly secrets: string[];
}

interface LoginSession {
  readonly request: ProviderLoginRequest;
  readonly flow: ProviderFlow;
  state: AgentAccountLogin;
  ending: "cancelled" | "timed-out" | null;
  settled: Promise<void>;
}

type ProviderOutcome = { readonly ok: true } | { readonly ok: false; readonly cause: unknown };

function providerFailure(cause: unknown, flow: ProviderFlow, providerName: string): string {
  if (cause instanceof AgentAccountError) return cause.message;

  const reported = cause instanceof Error ? cause.message.trim() : "";

  return reported &&
    reported.length <= 300 &&
    !flow.secrets.some((secret) => reported.includes(secret))
    ? `${providerName} sign-in failed: ${reported}`
    : `Sign-in to ${providerName} didn't complete. Try again.`;
}

export class AgentAccountLogins {
  private readonly sessions = new Map<string, LoginSession>();
  private readonly starting = new Map<string, Promise<AgentAccountLogin>>();

  constructor(
    private readonly accounts: AgentAccountManager,
    private readonly publish: (login: AgentAccountLogin) => void,
  ) {}

  start(id: string, provider: ProviderLoginRequest): Promise<AgentAccountLogin> {
    const session = this.sessions.get(id);

    if (
      session?.state.provider?.providerId === provider.providerId &&
      session.state.provider.method === provider.method &&
      isDeepStrictEqual(session.request.account, provider.account)
    )
      return Promise.resolve(session.state);

    const pending = this.starting.get(id);

    // SAFETY: one start per account at a time; a concurrent start waits for it, then re-enters, so it gets the first sign-in only when it asked for the same provider and method.
    if (pending)
      return pending.then(
        () => this.start(id, provider),
        () => this.start(id, provider),
      );

    const started = this.startProvider(id, provider).finally(() => this.starting.delete(id));

    this.starting.set(id, started);

    return started;
  }

  answer(id: string, promptId: string, value: string): AgentAccountLogin {
    const session = this.sessions.get(id);
    const flow = session?.flow;

    if (!session?.state.provider || !flow || flow.prompt?.id !== promptId)
      throw new AgentAccountError(
        "This sign-in step has already moved on. Check the current step and try again.",
      );

    const pending = flow.prompt;
    const answer = value.trim();

    flow.prompt = null;

    if (pending.secret && answer) flow.secrets.push(answer);
    session.state = {
      ...session.state,
      provider: { ...session.state.provider, prompt: null },
    };

    this.publish(session.state);
    pending.answer(answer);

    return session.state;
  }

  async cancel(id: string): Promise<AgentAccountLogin> {
    await this.starting.get(id)?.catch(() => undefined);
    const session = this.sessions.get(id);

    if (!session)
      return { agentAccountId: id, status: "cancelled", url: null, message: null, provider: null };

    session.ending ??= "cancelled";
    await this.stop(session);

    return session.state;
  }

  async close(): Promise<void> {
    await Promise.allSettled(this.starting.values());
    await Promise.all(
      [...this.sessions.values()].map((session) => {
        session.ending ??= "cancelled";

        return this.stop(session);
      }),
    );
  }

  private async startProvider(
    id: string,
    request: ProviderLoginRequest,
  ): Promise<AgentAccountLogin> {
    const runtime = await this.accounts.accountRuntime(id);
    const provider = cliAgent(request.providerId);

    if (!provider)
      throw new AgentAccountError(
        "Chef doesn't support this agent. Refresh the list and try again.",
      );

    if (request.method === "oauth" ? provider.login === null : provider.keys.length === 0)
      throw new AgentAccountError(
        request.method === "oauth"
          ? `Chef can't sign in to ${provider.name}. Sign in from ${provider.name} itself.`
          : `${provider.name} doesn't take an API key in Chef.`,
      );

    if (!(await runtime.runtime.binary(provider)))
      throw new AgentAccountError(
        `${provider.name} isn't installed on this computer. Install it from ${provider.installUrl}, then try again.`,
      );

    const target = await this.target(id, request);
    const previous = this.sessions.get(id);

    if (previous) {
      previous.ending ??= "cancelled";
      await this.stop(previous);
    }

    const flow: ProviderFlow = {
      controller: new AbortController(),
      prompt: null,
      secrets: [],
    };

    const session: LoginSession = {
      request,
      flow,
      state: {
        agentAccountId: id,
        status: "waiting",
        url: null,
        message: null,
        provider: {
          providerId: provider.id,
          providerName: provider.name,
          method: request.method,
          accountId: target.accountId,
          prompt: null,
          instructions: null,
          deviceCode: null,
          progress: null,
          links: [],
        },
      },
      ending: null,
      settled: Promise.resolve(),
    };

    this.sessions.set(id, session);
    const timer = setTimeout(() => {
      session.ending ??= "timed-out";
      void this.stop(session);
    }, loginTimeout);

    session.settled = this.signIn(session, runtime, provider, target)
      .then(() => {
        runtime.providerAccounts.touch();
        void runtime
          .discoverModels(AbortSignal.timeout(loginTimeout))
          .then(() => runtime.refreshUsage())
          .catch((cause: unknown) =>
            log.warn({ action: "agent_models_failed", error: String(cause) }),
          );
      })
      .then(
        (): ProviderOutcome => ({ ok: true }),
        (cause: unknown): ProviderOutcome => ({ ok: false, cause }),
      )
      .then((outcome) => this.finishProvider(session, flow, outcome))
      .finally(() => clearTimeout(timer));

    return session.state;
  }

  private async signIn(
    session: LoginSession,
    runtime: AccountRuntime,
    agent: CliAgent,
    target: SignInTarget,
  ): Promise<void> {
    const { flow, request } = session;
    const { profiles, providerAccounts } = runtime;
    const stored = await providerAccounts.of(agent.id);
    const known = stored.find(({ id }) => id === target.accountId);
    const name = target.name ?? known?.name ?? `Account ${stored.length + 1}`;
    const ready = { signedOut: false, limited: false, limitedUntil: null };

    if (request.method === "api_key") {
      const chosen =
        agent.keys.length === 1
          ? agent.keys[0]?.variable
          : await this.ask(session, flow, {
              type: "select",
              message: "Which provider is the key for?",
              options: agent.keys.map(({ variable, label }) => ({ id: variable, label })),
            });

      const key = agent.keys.find(({ variable }) => variable === chosen);

      if (!key) throw new AgentAccountError("Choose a provider from the list.");

      const value = await this.ask(session, flow, {
        type: "secret",
        message: `Paste your ${key.label} API key`,
      });

      if (!value) throw new AgentAccountError("Enter an API key.");

      flow.controller.signal.throwIfAborted();

      const id = await profiles.save(
        agent,
        { id: target.accountId, name: target.name ?? known?.name ?? key.label },
        { type: "api_key", key: value, variable: key.variable },
      );

      await providerAccounts.save({ id }, ready);

      return;
    }

    const args = [...(agent.login ?? [])];

    if (agent.id === "codex") {
      const way = await this.ask(session, flow, {
        type: "select",
        message: "How do you want to sign in?",
        options: [
          { id: "browser", label: "In the browser", description: "On the computer running Chef" },
          { id: "device", label: "With a code", description: "From any device" },
        ],
      });

      if (way === "device") args.push("--device-auth");
    }

    const existing = known ? await profiles.read(known) : undefined;
    const kept = existing?.type === "oauth" ? existing : undefined;
    const profile = kept
      ? { directory: kept.directory, variables: {} }
      : await profiles.prepare(agent, target.accountId);

    this.revise(session, { progress: `Starting ${agent.name}'s sign-in…` });

    try {
      await runSignIn(
        agent,
        {
          binary: await runtime.runtime.requireBinary(agent),
          args,
          profile,
          environment: runtime.runtime.environment(),
        },
        {
          signal: flow.controller.signal,
          link: (url) => {
            session.state = { ...session.state, url };
            this.revise(session, {
              progress: null,
              instructions: "Finish signing in on the page that opens.",
            });
          },
          deviceCode: (userCode, verificationUri) =>
            this.revise(session, { progress: null, deviceCode: { userCode, verificationUri } }),
          code: (signal) =>
            this.ask(session, flow, {
              type: "text",
              message: "If the page shows a code, paste it here",
              signal,
            }),
        },
      );

      const status = await runtime.signInStatus(agent, profile);

      if (!status.signedIn)
        throw new AgentAccountError(`${agent.name} didn't keep the sign-in. Try again.`);

      const id = await profiles.save(
        agent,
        { id: target.accountId, name: target.name ?? known?.name ?? status.email ?? name },
        { type: "oauth", directory: profile.directory },
      );

      await providerAccounts.save({ id }, { ...ready, plan: status.plan });
    } catch (cause) {
      if (!known) await profiles.discard(agent, target.accountId);

      throw cause;
    }
  }

  private async target(
    id: string,
    { providerId, account }: ProviderLoginRequest,
  ): Promise<SignInTarget> {
    if (account?.type === "new") return { accountId: randomUUID(), name: account.name.trim() };

    if (account) {
      const existing = await this.accounts.providerAccount(id, account.id);

      if (existing.account.providerId !== providerId)
        throw new AgentAccountError("This account belongs to another provider.");

      return { accountId: account.id };
    }

    const { providerAccounts } = await this.accounts.accountRuntime(id);
    const current = providerAccounts.preferred(await providerAccounts.of(providerId));

    return { accountId: current?.id ?? randomUUID() };
  }

  private ask(session: LoginSession, flow: ProviderFlow, prompt: SignInQuestion): Promise<string> {
    const signal = prompt.signal
      ? AbortSignal.any([flow.controller.signal, prompt.signal])
      : flow.controller.signal;

    if (signal.aborted) return Promise.reject(signal.reason);
    const { promise, resolve, reject } = Promise.withResolvers<string>();
    const id = randomUUID();

    const withdraw = () => {
      if (flow.prompt?.id !== id) return;
      flow.prompt = null;
      reject(signal.reason);

      if (!flow.controller.signal.aborted) this.revise(session, { prompt: null });
    };

    signal.addEventListener("abort", withdraw, { once: true });
    flow.prompt = {
      id,
      secret: prompt.type === "secret",
      answer: (value) => {
        signal.removeEventListener("abort", withdraw);
        resolve(value);
      },
    };

    this.revise(session, {
      prompt: {
        id,
        kind: prompt.type,
        message: prompt.message,
        placeholder: prompt.type === "select" ? null : (prompt.placeholder ?? null),
        options:
          prompt.type === "select"
            ? prompt.options.map((option) => ({
                id: option.id,
                label: option.label,
                description: option.description ?? null,
              }))
            : [],
      },
    });

    return promise;
  }

  private revise(session: LoginSession, change: Partial<AgentAccountProviderLogin>): void {
    const provider = session.state.provider;

    if (
      session.state.status !== "waiting" ||
      !provider ||
      this.sessions.get(session.state.agentAccountId) !== session
    )
      return;

    session.state = { ...session.state, provider: { ...provider, ...change } };
    this.publish(session.state);
  }

  private finishProvider(
    session: LoginSession,
    flow: ProviderFlow,
    outcome: ProviderOutcome,
  ): void {
    const id = session.state.agentAccountId;
    const provider = session.state.provider;

    if (!provider) return;
    const status: AgentAccountLogin["status"] = outcome.ok
      ? "completed"
      : session.ending === "cancelled"
        ? "cancelled"
        : "failed";

    session.state = {
      agentAccountId: id,
      status,
      url: null,
      message: outcome.ok
        ? null
        : status === "cancelled"
          ? null
          : session.ending === "timed-out"
            ? timedOutMessage
            : providerFailure(outcome.cause, flow, provider.providerName),
      provider: {
        ...provider,
        prompt: null,
        instructions: null,
        deviceCode: null,
        progress: null,
        links: [],
      },
    };

    flow.prompt = null;
    flow.secrets.length = 0;

    if (this.sessions.get(id) === session) this.sessions.delete(id);
    log.info({
      action: "agent_sign_in",
      agentAccountId: id,
      providerId: provider.providerId,
      method: provider.method,
      status,
    });

    this.publish(session.state);
  }

  private async stop(session: LoginSession): Promise<void> {
    session.flow.controller.abort(new Error("Sign-in was cancelled."));
    await session.settled;
  }
}
