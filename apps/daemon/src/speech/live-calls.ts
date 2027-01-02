import { Schema } from "effect";
import { log } from "evlog";

import { codexProblem, CodexServer } from "./codex-server";
import { SpeechError } from "./errors";

const connectMs = 30_000;

const Account = Schema.Struct({
  account: Schema.NullOr(Schema.Unknown),
  requiresOpenaiAuth: Schema.Boolean,
});

const Configuration = Schema.Struct({
  config: Schema.Struct({
    mcp_servers: Schema.optional(Schema.NullOr(Schema.Record(Schema.String, Schema.Unknown))),
  }),
});

const Started = Schema.Struct({ thread: Schema.Struct({ id: Schema.String }) });
const Acknowledged = Schema.Unknown;

type Call = {
  readonly server: CodexServer;
  readonly startedAt: number;
  threadId: string | null;
};

const voiceInstructions = (
  name: string,
) => `You are the voice of ${name}, an agent in the Chef app. The user talks to ${name} through you.
- ${name} does the work in the background. It has the tools, the files and everything said before this call. You have none of them.
- Hand ${name} every request about work, code, files or the project, every answer to a question ${name} asked, and every question you can't answer from this call. Pass on exactly what the user wants, with nothing added.
- Answer greetings and small talk yourself.
- Text added to this call comes from ${name} or from Chef. Tell it to the user in a few natural sentences, and keep names and numbers exact.
- Never say that work is done, or what it found, before ${name} says so.
- You can't approve anything. When ${name} needs an approval, the user gives it on the screen.`;

const relayInstructions = "You only carry a call. Never answer and never use a tool.";

export class LiveCalls {
  private readonly calls = new Map<string, Call>();

  constructor(
    private readonly directory: string,
    private readonly command = process.env.CHEF_CODEX_PATH || "codex",
  ) {}

  async start(callId: string, offer: string, name: string): Promise<string> {
    this.end(callId);

    const answered = Promise.withResolvers<string>();

    answered.promise.catch(() => undefined);

    const server = new CodexServer(
      this.command,
      this.directory,
      (notification) => {
        if (notification.method === "turn/started")
          this.stopCodexAgent(call, notification.params.turn.id);
        else if (notification.method === "thread/realtime/sdp")
          answered.resolve(notification.params.sdp);
        else if (notification.method === "thread/realtime/error")
          answered.reject(codexProblem(notification.params.message));
        else server.close();
      },
      () => {
        answered.reject(new SpeechError("The call ended before it connected."));
        this.forget(callId, call);
      },
    );

    const call: Call = { server, startedAt: Date.now(), threadId: null };

    const timer = setTimeout(
      () => answered.reject(new SpeechError("GPT Live didn't connect. Try again.")),
      connectMs,
    );

    this.calls.set(callId, call);

    return this.connect(call, offer, name)
      .then(() => answered.promise)
      .catch((cause: unknown) => {
        server.close();

        throw cause;
      })
      .finally(() => clearTimeout(timer));
  }

  async say(callId: string, text: string): Promise<void> {
    const call = this.calls.get(callId);

    if (!call?.threadId) throw new SpeechError("The call ended.");

    await call.server.request(
      "thread/realtime/appendSpeech",
      { threadId: call.threadId, text },
      Acknowledged,
    );
  }

  end(callId: string): void {
    this.calls.get(callId)?.server.close();
  }

  close(): void {
    for (const { server } of this.calls.values()) server.close();
  }

  private async connect(call: Call, offer: string, name: string): Promise<void> {
    const { server } = call;

    await server.request(
      "initialize",
      {
        clientInfo: { name: "chef", title: "Chef", version: "1" },
        capabilities: { experimentalApi: true },
      },
      Acknowledged,
    );

    server.notify("initialized");

    const { account, requiresOpenaiAuth } = await server.request("account/read", {}, Account);

    if (account === null && requiresOpenaiAuth)
      throw new SpeechError(
        "GPT Live needs your ChatGPT account. Run codex login in a terminal, then try again.",
      );

    const { config } = await server.request("config/read", { excludeOrigins: true }, Configuration);

    const { thread } = await server.request(
      "thread/start",
      {
        ephemeral: true,
        environments: [],
        sandbox: "read-only",
        approvalPolicy: "never",
        baseInstructions: relayInstructions,
        developerInstructions: relayInstructions,
        config: {
          web_search: "disabled",
          features: { apps: false, plugins: false, memories: false, hooks: false },
          mcp_servers: Object.fromEntries(
            Object.keys(config.mcp_servers ?? {}).map((server) => [server, { enabled: false }]),
          ),
        },
      },
      Started,
    );

    call.threadId = thread.id;

    await server.request(
      "thread/realtime/start",
      {
        threadId: thread.id,
        version: "v3",
        outputModality: "audio",
        transport: { type: "webrtc", sdp: offer },
        includeStartupContext: false,
        clientManagedHandoffs: true,
        initialItems: [{ role: "developer", text: voiceInstructions(name) }],
      },
      Acknowledged,
    );
  }

  private stopCodexAgent({ server, threadId }: Call, turnId: string): void {
    if (!threadId) return;

    server.request("turn/interrupt", { threadId, turnId }, Acknowledged).catch(() => undefined);
  }

  private forget(callId: string, call: Call): void {
    if (this.calls.get(callId) !== call) return;
    this.calls.delete(callId);

    log.info({
      action: "live_call_ended",
      connected: call.threadId !== null,
      durationMs: Date.now() - call.startedAt,
    });
  }
}
