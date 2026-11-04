import { randomUUID } from "node:crypto";

import type {
  AgentAccountLogin,
  AgentAccountProviderLogin,
  ModelProviderLoginMethod,
} from "@chef/domain";
import type { AuthEvent, AuthPrompt } from "@earendil-works/pi-ai";
import { log } from "evlog";

import { AgentAccountError, type AgentAccountManager } from "./agent-accounts";
import { assertProviderLoginAllowed, PiProviderPolicyError } from "./engines/pi/PiProviderPolicy";

const loginTimeout = 10 * 60 * 1000;
const timedOutMessage = "Sign-in timed out. Start it again when you're ready.";

export interface ProviderLoginRequest {
  readonly providerId: string;
  readonly method: ModelProviderLoginMethod;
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
  readonly flow: ProviderFlow;
  state: AgentAccountLogin;
  ending: "cancelled" | "timed-out" | null;
  settled: Promise<void>;
}

type ProviderOutcome = { readonly ok: true } | { readonly ok: false; readonly cause: unknown };

function providerFailure(cause: unknown, flow: ProviderFlow, providerName: string): string {
  if (cause instanceof AgentAccountError || cause instanceof PiProviderPolicyError)
    return cause.message;

  const reported = cause instanceof Error ? cause.message.trim() : "";

  return reported &&
    reported.length <= 300 &&
    !flow.secrets.some((secret) => reported.includes(secret))
    ? `${providerName} sign-in failed: ${reported}`
    : `Sign-in to ${providerName} didn't complete. Try again.`;
}

const linkable = (url: string): boolean =>
  URL.canParse(url) && ["https:", "http:"].includes(new URL(url).protocol);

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
      session.state.provider.method === provider.method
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
    assertProviderLoginAllowed(request.providerId, request.method);
    const runtime = await (await this.accounts.piAccount(id)).models();
    const provider = runtime.getProvider(request.providerId);

    if (!provider)
      throw new AgentAccountError(
        "Pi doesn't offer this model provider. Refresh providers and try again.",
      );

    if (!(request.method === "oauth" ? provider.auth.oauth : provider.auth.apiKey)?.login)
      throw new AgentAccountError(
        request.method === "oauth"
          ? `${provider.name} has no sign-in. Add an API key instead.`
          : `${provider.name} doesn't take an API key in Chef.`,
      );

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

    session.settled = runtime
      .login(provider.id, request.method, {
        signal: flow.controller.signal,
        prompt: (prompt) => this.ask(session, flow, prompt),
        notify: (event) => this.notice(session, event),
      })
      .then(
        (): ProviderOutcome => ({ ok: true }),
        (cause: unknown): ProviderOutcome => ({ ok: false, cause }),
      )
      .then((outcome) => this.finishProvider(session, flow, outcome))
      .finally(() => clearTimeout(timer));

    return session.state;
  }

  private ask(session: LoginSession, flow: ProviderFlow, prompt: AuthPrompt): Promise<string> {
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

  private notice(session: LoginSession, event: AuthEvent): void {
    switch (event.type) {
      case "auth_url":
        if (!linkable(event.url)) return;
        session.state = { ...session.state, url: event.url };
        this.revise(session, { instructions: event.instructions ?? null });

        return;
      case "device_code":
        if (!linkable(event.verificationUri)) return;
        this.revise(session, {
          deviceCode: { userCode: event.userCode, verificationUri: event.verificationUri },
        });

        return;
      case "info":
        this.revise(session, {
          progress: event.message,
          links: (event.links ?? []).flatMap((link) =>
            linkable(link.url) ? [{ url: link.url, label: link.label ?? null }] : [],
          ),
        });

        return;
      case "progress":
        this.revise(session, { progress: event.message });
    }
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
      action: "pi_provider_login",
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
