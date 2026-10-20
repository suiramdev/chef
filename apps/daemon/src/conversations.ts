import { randomBytes, randomUUID } from "node:crypto";
import { mkdir, readdir, readFile, realpath, rm, stat, writeFile } from "node:fs/promises";
import { basename, extname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

import {
  AttachmentUnavailableError,
  type ConversationEventInput,
  type Database,
} from "@chef/database";
import {
  type ApprovalQuestion,
  attachmentByteLimit,
  attachmentCountLimit,
  type ConversationEvent,
  type ConversationStatus,
  defaultThreadLayout,
  defaultThreadName,
  type EffortLevel,
  type MessageAttachment,
  type MessageContext,
  type MessageImage,
  mentionedRepositoryId,
  type Project,
  type Thread,
  type ThreadActivity,
  type ThreadWorkspace,
} from "@chef/domain";
import type { PromptContext, SendMessageCommand, StartConversationCommand } from "@chef/protocol";
import { Effect, Schema } from "effect";

import { AgentAccountManager, type ResolvedAgentAccount } from "./agent-accounts";
import {
  agentImageMediaTypes,
  runAgent,
  type AgentApprovalDecision,
  type AgentImage,
  type AgentRequest,
} from "./agents";
import {
  rememberableApproval,
  type ApprovalScope,
  type RememberableApproval,
} from "./approval-rules";
import { attempt, runPromise } from "./errors";
import { resolveSkill, type LocatedSkill } from "./prompt-context";
import { inspectThreadCheckout, projectBaseBranch, withWorktree } from "./threads";

export class ConversationError extends Error {
  constructor(
    message: string,
    readonly field?: "prompt" | "account" | "project" | "repository" | "context" | "attachment",
  ) {
    super(message);
  }
}

const Title = Schema.Struct({
  title: Schema.NonEmptyString.pipe(Schema.maxLength(100)),
  branch: Schema.String.pipe(Schema.maxLength(100)),
});

const titleSchema = {
  type: "object",
  additionalProperties: false,
  required: ["title", "branch"],
  properties: {
    title: { type: "string", minLength: 1, maxLength: 100 },
    branch: {
      type: "string",
      maxLength: 100,
      description: "Short kebab-case English slug naming the code change, distinct from the title.",
    },
  },
};

type EventBody<T = ConversationEventInput> = T extends unknown
  ? Omit<T, "threadId" | "runId">
  : never;

interface ChildLaunch {
  executable: string;
  environment: ResolvedAgentAccount["environment"];
  model: string | null;
  effort: EffortLevel | null;
  fastMode: boolean;
  launchArguments: readonly string[];
  autoCompactWindow: number | null;
  cwd: string;
  directories: string[];
  protectedDirectories: readonly string[];
  approvalScope: ApprovalScope;
  context: string;
}

// SAFETY: keep a Set; object lookup would treat inherited keys like `constructor` as granted tools.
const delegableTools: ReadonlySet<string> = new Set([
  "Read",
  "Grep",
  "Glob",
  "Bash",
  "Edit",
  "Write",
]);

const readOnlyTools = ["Read", "Grep", "Glob"] as const;

const maxActiveChildren = 2;

const delegationTaskLimit = 8000;
const delegationResultLimit = 8000;
const transcriptCharacterLimit = 200_000;

const unsentAttachmentRetention = 24 * 60 * 60 * 1000;
const messagesApiImageBase64Limit = 5_000_000;
const base64Pattern = /^[A-Za-z0-9+/]*={0,2}$/;
const mediaTypePattern = /^[a-z0-9][a-z0-9!#$&^_.+-]*\/[a-z0-9][a-z0-9!#$&^_.+-]*$/;
const isAttachmentId = Schema.is(Schema.UUID);
const isAgentImageMediaType = Schema.is(Schema.Literal(...agentImageMediaTypes));
const pngSignature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function sniffImage(bytes: Buffer): AgentImage["mediaType"] | null {
  const header = bytes.subarray(0, 12).toString("latin1");

  if (bytes.subarray(0, 8).equals(pngSignature)) return "image/png";
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (header.startsWith("GIF87a") || header.startsWith("GIF89a")) return "image/gif";
  if (header.startsWith("RIFF") && header.slice(8, 12) === "WEBP") return "image/webp";

  return null;
}

const markdownImagePattern = /!\[[^\]\n]*\]\(\s*(?:<([^>\n]+)>|([^)\s]+))(?:\s+"[^"\n]*")?\s*\)/g;

function localImagePaths(text: string): string[] {
  const prose = text.replace(/```[\s\S]*?(?:```|$)/g, "").replace(/`[^`\n]*`/g, "");
  const paths = new Set<string>();

  for (const [, bracketed, bare] of prose.matchAll(markdownImagePattern)) {
    const path = localImagePath(bracketed ?? bare ?? "");

    if (path) paths.add(path);
    if (paths.size >= attachmentCountLimit) break;
  }

  return [...paths];
}

function localImagePath(source: string): string | null {
  return Effect.try(() =>
    source.startsWith("file://") ? fileURLToPath(source) : decodeURI(source),
  ).pipe(
    Effect.map((path) => (isAbsolute(path) ? path : null)),
    Effect.orElseSucceed(() => null),
    Effect.runSync,
  );
}

function storedAttachmentName(name: string): string {
  const safe = name.replace(/[\p{Cc}/\\]/gu, "_");

  if (safe === "." || safe === "..") return "attachment";
  if (Buffer.byteLength(safe) <= 255) return safe;
  const extension = extname(safe);

  return `attachment${Buffer.byteLength(extension) <= 32 ? extension : ""}`;
}

interface PendingApproval {
  questions?: readonly ApprovalQuestion[];
  plan: boolean;
  remembered?: RememberableApproval;
  resolve(result: AgentApprovalDecision): void;
}

interface LiveRun {
  id: string;
  thread: Thread;
  controller: AbortController;
  approvals: Map<string, PendingApproval>;
  finished: Promise<void>;
  events: Promise<void>;
  parent?: LiveRun;
  children: Map<string, LiveRun>;
  ended: boolean;
  status: ConversationStatus;
}

interface ConversationCallbacks {
  publish(event: ConversationEvent): void;
  snapshotChanged(): Promise<void>;
  reportError(cause: unknown): void;
}

export class ConversationManager {
  private readonly runs = new Map<string, LiveRun>();
  private readonly reserving = new Set<string>();
  private closing = false;

  constructor(
    private readonly database: Database,
    private readonly dataDirectory: string,
    private readonly accounts: AgentAccountManager,
    private readonly callbacks: ConversationCallbacks,
  ) {}

  async start(command: StartConversationCommand): Promise<Thread> {
    const snapshot = await this.database.snapshot();
    const project = snapshot.projects.find((item) => item.id === command.projectId);

    if (!project) throw new ConversationError("This Project no longer exists.", "project");
    const agent = await this.accounts.resolve(command.agentAccountId);
    const createdAt = new Date().toISOString();
    const thread: Thread = {
      id: randomUUID(),
      projectId: project.id,
      name: defaultThreadName,
      mode: command.mode,
      harnessId: agent.account.harnessId,
      agentAccountId: agent.account.id,
      model: command.model,
      effort: command.effort,
      fastMode: command.fastMode,
      approvalMode: command.approvalMode,
      planMode: command.planMode ?? false,
      workspaces: [],
      layout: defaultThreadLayout,
      lastActivityAt: createdAt,
      lastReadAt: createdAt,
      archivedAt: null,
    };

    const baseBranches = new Map(
      (command.baseBranches ?? []).map((item) => [item.repositoryId, item.branch] as const),
    );

    if (
      baseBranches.size !== (command.baseBranches ?? []).length ||
      [...baseBranches.keys()].some(
        (repositoryId) => !project.repositories.some((item) => item.id === repositoryId),
      )
    )
      throw new ConversationError(
        "Choose one base branch per Repository of this Project.",
        "repository",
      );

    await this.reserve(thread, project, agent, command.prompt, command.context, true, baseBranches);

    return thread;
  }

  async send(command: SendMessageCommand): Promise<void> {
    if (this.reserving.has(command.threadId) || this.runs.has(command.threadId))
      throw new ConversationError(
        "This Thread already has an active run. Wait for it to finish or stop it first.",
      );

    this.reserving.add(command.threadId);

    return runPromise(
      attempt(async () => {
        const snapshot = await this.database.snapshot();
        const thread = snapshot.threads.find((item) => item.id === command.threadId);
        const project = snapshot.projects.find((item) => item.id === thread?.projectId);

        if (!thread || !project) throw new ConversationError("This Thread no longer exists.");
        if (!thread.harnessId)
          throw new ConversationError(
            "This historical Thread contains terminal Sessions, not an agent conversation. Start a new conversation in its Project.",
            "account",
          );

        if (!thread.agentAccountId)
          throw new ConversationError("This Thread's agent account is unavailable.", "account");

        const agent = await this.accounts.resolve(thread.agentAccountId);

        if (agent.account.harnessId !== thread.harnessId)
          throw new ConversationError(
            "This Thread's agent account association is invalid.",
            "account",
          );

        const next: Thread = {
          ...thread,
          model: command.model,
          effort: command.effort,
          fastMode: command.fastMode,
          approvalMode: command.approvalMode,
          planMode: command.planMode ?? false,
        };

        await this.reserve(next, project, agent, command.prompt, command.context, false, new Map());

        await this.callbacks.snapshotChanged();
      }).pipe(
        Effect.ensuring(
          Effect.sync(() => {
            this.reserving.delete(command.threadId);
          }),
        ),
      ),
    );
  }

  async replay(threadId: string, after = 0) {
    const thread = (await this.database.snapshot()).threads.find((item) => item.id === threadId);

    if (!thread) throw new ConversationError("This Thread no longer exists.");
    const replay = await this.database.conversationReplay(threadId, after);

    return { thread, ...replay };
  }

  activity(): ThreadActivity[] {
    return [...this.runs.values()].flatMap((run) => {
      const status = this.activityOf(run);

      return status ? [{ threadId: run.thread.id, status }] : [];
    });
  }

  async cancel(threadId: string): Promise<void> {
    const run = this.runs.get(threadId);

    if (!run) throw new ConversationError("This Thread has no active run to stop.");
    run.controller.abort(new ConversationError("Run stopped by you."));

    for (const approval of run.approvals.values())
      approval.resolve({ decision: "deny", message: "The run was stopped.", interrupt: true });

    await run.finished;
  }

  async respond(
    threadId: string,
    approvalId: string,
    decision: "allow" | "deny",
    answers?: Readonly<Record<string, string>>,
    scope: "once" | "always" = "once",
  ): Promise<void> {
    const root = this.runs.get(threadId);
    const run =
      root &&
      [root, ...root.children.values()].find((item) => approvalId.startsWith(`${item.id}:`));

    const approval = run?.approvals.get(approvalId);

    if (!run || run.ended || run.controller.signal.aborted || !approval)
      throw new ConversationError(
        "This approval belongs to a stopped or completed run and can no longer be answered.",
      );

    if (
      decision === "allow" &&
      approval.questions?.some((question) => !answers?.[question.question]?.trim())
    )
      throw new ConversationError("Answer each question before continuing.");

    if (scope === "always" && decision !== "allow")
      throw new ConversationError("Only an allowed request can be remembered.");

    const remembered = scope === "always" ? approval.remembered : undefined;

    if (scope === "always" && !remembered)
      throw new ConversationError("Chef can't remember this request. Allow it once instead.");

    run.approvals.delete(approvalId);

    await runPromise(
      attempt(async () => {
        if (remembered)
          await this.database.addApprovalRule(remembered.repositoryId, remembered.rule);

        if (approval.plan && decision === "allow" && root) {
          await this.database.setThreadPlanMode(threadId, false);
          root.thread = { ...root.thread, planMode: false };
          await this.callbacks.snapshotChanged();
        }

        await this.emit(run, [
          { type: "approval-resolved", approvalId, decision },
          {
            type: "run-status",
            status: run.approvals.size ? "awaiting-approval" : "running",
            message: null,
          },
        ]);

        approval.resolve(
          decision === "allow"
            ? { decision: "allow", answers }
            : {
                decision: "deny",
                message: approval.plan
                  ? "The user wants to keep planning. Stop and wait for their feedback before revising the plan."
                  : "The user denied this request.",
              },
        );
      }).pipe(
        Effect.tapError((cause) =>
          Effect.sync(() => {
            approval.resolve({
              decision: "deny",
              message: "Chef could not save this approval.",
              interrupt: true,
            });

            run.controller.abort(cause);
          }),
        ),
      ),
    );

    if (!remembered || !root) return;

    for (const item of [root, ...root.children.values()])
      for (const [id, pending] of item.approvals)
        if (
          !item.ended &&
          !item.controller.signal.aborted &&
          pending.remembered?.repositoryId === remembered.repositoryId &&
          pending.remembered.allowedBy(remembered.rule)
        )
          await this.respond(threadId, id, "allow");
  }

  async stageAttachment(input: {
    name: string;
    mediaType: string;
    data: string;
  }): Promise<MessageAttachment> {
    if (this.closing) throw new ConversationError("The local service is shutting down.");
    if (input.data.length % 4 !== 0 || !base64Pattern.test(input.data))
      throw new ConversationError(
        `${input.name} could not be read. Attach it again.`,
        "attachment",
      );

    const bytes = Buffer.from(input.data, "base64");

    if (bytes.length > attachmentByteLimit)
      throw new ConversationError(
        `${input.name} is larger than ${attachmentByteLimit / (1024 * 1024)} MiB.`,
        "attachment",
      );

    const declared = (input.mediaType.split(";", 1)[0] ?? "").trim().toLowerCase();
    const sniffed = sniffImage(bytes);

    if (!sniffed && isAgentImageMediaType(declared))
      throw new ConversationError(`${input.name} isn't a valid image.`, "attachment");

    const attachment: MessageAttachment = {
      id: randomUUID(),
      name: input.name,
      mediaType:
        sniffed ?? (mediaTypePattern.test(declared) ? declared : "application/octet-stream"),
      size: bytes.length,
    };

    return this.storeAttachment(attachment, bytes);
  }

  private storeAttachment(
    attachment: MessageAttachment,
    bytes: Buffer,
    threadId?: string,
  ): Promise<MessageAttachment> {
    const directory = join(this.dataDirectory, "attachments", attachment.id);

    return runPromise(
      attempt(async () => {
        await mkdir(directory, { recursive: true, mode: 0o700 });
        await writeFile(join(directory, storedAttachmentName(attachment.name)), bytes, {
          flag: "wx",
          mode: 0o600,
        });

        await this.database.stageAttachment(attachment, threadId);

        return attachment;
      }).pipe(
        Effect.tapError(() =>
          attempt(() => rm(directory, { recursive: true, force: true })).pipe(Effect.ignore),
        ),
      ),
    );
  }

  private async keepEmbeddedImages(threadId: string, text: string): Promise<MessageImage[]> {
    const kept = await Promise.all(
      localImagePaths(text).map((source) =>
        runPromise(
          attempt(async (): Promise<MessageImage | null> => {
            const file = await stat(source);

            if (!file.isFile() || file.size > attachmentByteLimit) return null;
            const bytes = await readFile(source);
            const mediaType = sniffImage(bytes);

            if (!mediaType) return null;

            const attachment = await this.storeAttachment(
              {
                id: randomUUID(),
                name: basename(source).slice(0, 255) || "image",
                mediaType,
                size: bytes.length,
              },
              bytes,
              threadId,
            );

            return { source, attachment };
          }).pipe(Effect.orElseSucceed(() => null)),
        ),
      ),
    );

    return kept.filter((image) => image !== null);
  }

  private async endResponse(run: LiveRun, messageId: string, text: string) {
    const images = await this.keepEmbeddedImages(run.thread.id, text);

    return images.length
      ? { type: "message-end" as const, messageId, images }
      : { type: "message-end" as const, messageId };
  }

  async attachmentContent(
    threadId: string,
    attachmentId: string,
  ): Promise<{ attachment: MessageAttachment; data: string }> {
    const attachment = await this.database.threadAttachment(threadId, attachmentId);

    if (!attachment)
      throw new ConversationError("This attachment doesn't belong to this Thread.", "attachment");

    const data = await readFile(
      join(this.dataDirectory, "attachments", attachment.id, storedAttachmentName(attachment.name)),
    );

    return { attachment, data: data.toString("base64") };
  }

  async stagedAttachments(
    attachmentIds: ReadonlyArray<string>,
  ): Promise<{ images: AgentImage[]; others: MessageAttachment[] }> {
    const images: AgentImage[] = [];
    const others: MessageAttachment[] = [];

    for (const attachmentId of attachmentIds) {
      const attachment = await this.database.stagedAttachment(attachmentId);

      if (!attachment)
        throw new ConversationError(
          "An attachment expired or was already sent. Attach the file again.",
          "attachment",
        );

      const mediaType = attachment.mediaType;

      if (
        isAgentImageMediaType(mediaType) &&
        Math.ceil(attachment.size / 3) * 4 <= messagesApiImageBase64Limit
      ) {
        const data = await readFile(
          join(
            this.dataDirectory,
            "attachments",
            attachment.id,
            storedAttachmentName(attachment.name),
          ),
        );

        images.push({ mediaType, base64: data.toString("base64") });
      } else others.push(attachment);
    }

    return { images, others };
  }

  async sweepAttachments(): Promise<void> {
    const directory = join(this.dataDirectory, "attachments");
    await mkdir(directory, { recursive: true, mode: 0o700 });
    const discarded = await this.database.discardUnsentAttachments(
      new Date(Date.now() - unsentAttachmentRetention),
      (await readdir(directory)).filter((entry) => isAttachmentId(entry)),
    );

    await Promise.all(
      discarded.map((id) => rm(join(directory, id), { recursive: true, force: true })),
    );
  }

  async close(): Promise<void> {
    this.closing = true;
    await Promise.allSettled(
      [...this.runs.values()].map(async (run) => {
        run.controller.abort(new ConversationError("The local service is shutting down."));

        for (const approval of run.approvals.values())
          approval.resolve({
            decision: "deny",
            message: "The local service is shutting down.",
            interrupt: true,
          });

        await run.finished;
      }),
    );
  }

  private async transcript(thread: Thread): Promise<string> {
    const children = new Set<string>();
    const messages = new Map<string, { role: string; text: string }>();
    let cursor = 0;

    for (;;) {
      const replay = await this.database.conversationReplay(thread.id, cursor);

      for (const event of replay.events) {
        if (event.type === "run-started") children.add(event.runId);
        if (children.has(event.runId)) continue;
        if (event.type === "message-start")
          messages.set(event.messageId, { role: event.role, text: "" });
        else if (event.type === "message-delta") {
          const message = messages.get(event.messageId);

          if (message) message.text += event.text;
        }
      }

      if (replay.cursor >= replay.watermark || replay.events.length === 0) break;
      cursor = replay.cursor;
    }

    const body = [...messages.values()]
      .filter((message) => message.text.trim())
      .map(
        (message) =>
          `## ${message.role === "user" ? "User" : "Assistant"}\n\n${message.text.trim()}`,
      )
      .join("\n\n");

    const kept =
      body.length > transcriptCharacterLimit
        ? `(Earlier messages omitted.)\n\n${body.slice(-transcriptCharacterLimit)}`
        : body;

    return `# Chef Thread ${JSON.stringify(thread.name)}\n\n${kept || "(No messages yet.)"}\n`;
  }

  private async attachedContext(
    thread: Thread,
    project: Project,
    prompt: string,
    request: MessageContext,
    skills: readonly LocatedSkill[],
  ): Promise<{ section: string; images: AgentImage[]; directories: string[] }> {
    const workspaceOf = (repositoryId: string) => {
      const repository = project.repositories.find((item) => item.id === repositoryId);
      const root = thread.workspaces.find(
        (workspace) => workspace.repositoryId === repositoryId,
      )?.workspacePath;

      if (!repository || !root)
        throw new ConversationError(
          "A mentioned Repository has no workspace in this Thread.",
          "context",
        );

      return { repository, root };
    };

    const meanings = new Map<string, string>();
    const skillBodies: string[] = [];
    const directories: string[] = [];
    const threads = request.mentions.some(({ target }) => target.type === "thread")
      ? (await this.database.snapshot()).threads
      : [];

    for (const mention of request.mentions) {
      const text = JSON.stringify(prompt.slice(mention.start, mention.end));
      const target = mention.target;
      const key = `${text}\0${JSON.stringify(target)}`;

      if (meanings.has(key)) continue;

      if (target.type === "repository") {
        const { repository, root } = workspaceOf(target.repositoryId);
        meanings.set(
          key,
          `- ${text} means the Repository ${repository.name}, whose workspace is ${root}`,
        );
      } else if (target.type === "file" || target.type === "folder") {
        const { repository, root } = workspaceOf(target.repositoryId);
        const path = resolve(root, target.path);
        const inside = relative(root, path);

        if (!inside || inside === ".." || inside.startsWith(`..${sep}`) || isAbsolute(inside))
          throw new ConversationError(
            `A mentioned ${target.type} is outside its Repository.`,
            "context",
          );

        meanings.set(
          key,
          `- ${text} means the ${target.type} ${path} (Repository ${repository.name})`,
        );
      } else if (target.type === "thread") {
        const mentioned = threads.find((item) => item.id === target.threadId);

        if (!mentioned)
          throw new ConversationError("A mentioned Thread no longer exists.", "context");

        const directory = join(this.dataDirectory, "thread-mentions", thread.id);
        const path = join(directory, `${mentioned.id}.md`);
        await mkdir(directory, { recursive: true, mode: 0o700 });
        await writeFile(path, await this.transcript(mentioned), { mode: 0o600 });

        if (!directories.includes(directory)) directories.push(directory);

        const workspaces = mentioned.workspaces.flatMap((workspace) => {
          const repository = project.repositories.find(
            (item) => item.id === workspace.repositoryId,
          );

          return repository
            ? [
                `${repository.name} at ${workspace.workspacePath}${workspace.branch ? ` on branch ${workspace.branch}` : ""}`,
              ]
            : [];
        });

        meanings.set(
          key,
          `- ${text} means the other Chef Thread ${JSON.stringify(mentioned.name)}; its conversation so far is in ${path}${workspaces.length ? `, and its workspaces are ${workspaces.join("; ")}` : ""}`,
        );
      } else {
        const skill = skills.find((item) => item.name === target.name);

        if (!skill)
          throw new ConversationError(
            `The skill "${target.name}" is no longer available.`,
            "context",
          );

        if (skill.scope === "user")
          meanings.set(
            key,
            `- ${text} means the skill "${skill.name}": before answering, invoke the Skill tool with the skill "${skill.name}" and follow it.`,
          );
        else {
          meanings.set(
            key,
            `- ${text} means the Repository skill "${skill.name}": before answering, follow it (included below); its files are in ${skill.directory}.`,
          );

          skillBodies.push(
            `<skill name="${skill.name}">`,
            await readFile(join(skill.directory, "SKILL.md"), "utf8"),
            "</skill>",
          );
        }
      }
    }

    const root = request.attachments.length
      ? await realpath(join(this.dataDirectory, "attachments"))
      : "";

    const images: Array<Promise<AgentImage>> = [];
    const imageNames: string[] = [];
    const attached: string[] = [];

    for (const attachment of request.attachments) {
      const directory = join(root, attachment.id);
      const path = join(directory, storedAttachmentName(attachment.name));
      const mediaType = attachment.mediaType;

      if (
        isAgentImageMediaType(mediaType) &&
        Math.ceil(attachment.size / 3) * 4 <= messagesApiImageBase64Limit
      ) {
        images.push(
          readFile(path).then((data) => ({ mediaType, base64: data.toString("base64") })),
        );

        imageNames.push(attachment.name);
      } else {
        attached.push(`- ${path} (${attachment.name}, ${mediaType}, ${attachment.size} bytes)`);
        directories.push(directory);
      }
    }

    const lines = [
      ...(meanings.size
        ? ["Mentions in the user prompt, by their exact text:", ...meanings.values()]
        : []),
      ...(attached.length ? ["Attached files:", ...attached] : []),
      ...(imageNames.length
        ? [`Attached images, included with this message: ${imageNames.join(", ")}`]
        : []),
      ...skillBodies,
    ];

    return {
      section: lines.length
        ? `\n\nContext the user attached to this message (read the files when relevant):\n${lines.join("\n")}`
        : "",
      images: await Promise.all(images),
      directories,
    };
  }

  private async reserve(
    thread: Thread,
    project: Project,
    agent: ResolvedAgentAccount,
    prompt: string,
    requested: PromptContext,
    create: boolean,
    baseBranches: ReadonlyMap<string, string>,
  ): Promise<void> {
    if (this.closing) throw new ConversationError("The local service is shutting down.");
    if (!prompt.trim())
      throw new ConversationError("Enter a prompt to start the conversation.", "prompt");

    const { mentions, attachmentIds } = requested;
    const projectRepositoryIds = new Set(project.repositories.map((repository) => repository.id));
    let previousEnd = 0;

    for (const { start, end, target } of mentions) {
      if (start < previousEnd || end <= start || end > prompt.length)
        throw new ConversationError(
          "Place each mention inside the prompt without overlapping another.",
          "context",
        );

      previousEnd = end;
      const repositoryId = mentionedRepositoryId(target);

      if (repositoryId !== null && !projectRepositoryIds.has(repositoryId))
        throw new ConversationError(
          "Mention Repositories, folders and files belonging to this Project.",
          "context",
        );

      if (
        (target.type === "file" || target.type === "folder") &&
        target.path
          .split("/")
          .some((segment) => ["", ".", ".."].includes(segment) || segment.includes("\0"))
      )
        throw new ConversationError(
          "Mention folders and files by their path inside a Repository.",
          "context",
        );
    }

    const threadIds = new Set(
      mentions.flatMap(({ target }) => (target.type === "thread" ? [target.threadId] : [])),
    );

    if (threadIds.size > 0) {
      const { threads } = await this.database.snapshot();

      for (const threadId of threadIds)
        if (
          threadId === thread.id ||
          !threads.some((item) => item.id === threadId && item.projectId === project.id)
        )
          throw new ConversationError(
            "Mention other Threads that still belong to this Project.",
            "context",
          );
    }

    if (new Set(attachmentIds).size !== attachmentIds.length)
      throw new ConversationError("Attach each file once.", "attachment");

    const skillNames = [
      ...new Set(mentions.flatMap(({ target }) => (target.type === "skill" ? [target.name] : []))),
    ];

    const skillSources = {
      configDirectory: agent.account.configDirectory,
      repositoryPaths: project.repositories.map(
        (repository) =>
          thread.workspaces.find((workspace) => workspace.repositoryId === repository.id)
            ?.workspacePath ?? repository.repositoryPath,
      ),
    };

    const located: LocatedSkill[] = [];

    for (const name of skillNames) {
      const skill = await resolveSkill(skillSources, name);

      if (!skill)
        throw new ConversationError(`The skill "${name}" is no longer available.`, "context");

      located.push(skill);
    }

    const reservation = Promise.withResolvers<void>();
    const run: LiveRun = {
      id: randomUUID(),
      thread,
      controller: new AbortController(),
      approvals: new Map(),
      finished: reservation.promise,
      events: Promise.resolve(),
      children: new Map(),
      ended: false,
      status: "preparing",
    };

    const events = await this.database
      .beginConversationRun(thread, run.id, prompt, create, requested)
      .catch((cause: unknown) => {
        throw cause instanceof AttachmentUnavailableError
          ? new ConversationError(cause.message, cause.field)
          : cause;
      });

    this.runs.set(thread.id, run);
    const start = events.find((event) => event.type === "message-start");
    const context: MessageContext = {
      mentions,
      attachments: (start?.type === "message-start" && start.context?.attachments) || [],
    };

    for (const event of events) this.callbacks.publish(event);
    void this.execute(run, project, agent, prompt, context, located, baseBranches)
      .then(reservation.resolve, reservation.reject)
      .finally(() =>
        this.track(run, () => {
          run.ended = true;

          if (this.runs.get(thread.id) === run) this.runs.delete(thread.id);
        }).catch((cause: unknown) => this.callbacks.reportError(cause)),
      );

    void run.finished.catch((cause: unknown) => this.callbacks.reportError(cause));
  }

  private activityOf(root: LiveRun): ThreadActivity["status"] | null {
    if (root.ended || this.runs.get(root.thread.id) !== root) return null;
    if (
      root.status !== "preparing" &&
      root.status !== "running" &&
      root.status !== "awaiting-approval"
    )
      return null;

    return [root, ...root.children.values()].some(
      (run) => !run.ended && run.status === "awaiting-approval",
    )
      ? "awaiting-approval"
      : root.status;
  }

  private async track(run: LiveRun, update: () => void): Promise<void> {
    const root = run.parent ?? run;
    const before = this.activityOf(root);
    update();

    if (this.activityOf(root) !== before) await this.callbacks.snapshotChanged();
  }

  private serialize<T>(run: LiveRun, work: () => Promise<T>): Promise<T> {
    const root = run.parent ?? run;
    const operation = root.events.then(work);
    root.events = operation.then(
      () => undefined,
      () => undefined,
    );

    return operation;
  }

  private emit(run: LiveRun, events: readonly EventBody[]): Promise<void> {
    return this.serialize(run, async () => {
      const committed: ConversationEvent[] = [];

      for (const event of events)
        committed.push(
          await this.database.appendConversationEvent({
            ...event,
            threadId: run.thread.id,
            runId: run.id,
          }),
        );

      for (const event of committed) this.callbacks.publish(event);

      const status = committed.findLast((event) => event.type === "run-status");

      if (status?.type === "run-status")
        await this.track(run, () => {
          run.status = status.status;
        });
    });
  }

  private permission(run: LiveRun, scope?: ApprovalScope): AgentRequest["onApproval"] {
    return async ({ toolName, input, signal, callId, questions, plan, action }) => {
      const remembered = scope && action ? await rememberableApproval(scope, action) : null;
      const allowed =
        remembered !== null &&
        (await this.database.approvalRules(remembered.repositoryId)).some(remembered.allowedBy);

      if (run.controller.signal.aborted || signal.aborted)
        return { decision: "deny", message: "This run has stopped.", interrupt: true };

      // SAFETY: auto mode approves actions, never the user's own decisions: questions and plans always ask.
      if (!questions && plan === undefined && (run.parent ?? run).thread.approvalMode === "auto")
        return { decision: "allow" };

      if (allowed) return { decision: "allow" };

      const approvalId = `${run.id}:${randomUUID()}`;
      const pending = Promise.withResolvers<AgentApprovalDecision>();

      const approval: PendingApproval = {
        questions,
        plan: plan !== undefined,
        remembered: remembered ?? undefined,
        resolve: pending.resolve,
      };

      run.approvals.set(approvalId, approval);
      const abort = () =>
        pending.resolve({
          decision: "deny",
          message: "This request was interrupted.",
          interrupt: true,
        });

      signal.addEventListener("abort", abort, { once: true });
      run.controller.signal.addEventListener("abort", abort, { once: true });

      return runPromise(
        attempt(async () => {
          await this.emit(run, [
            {
              type: "approval-requested",
              approvalId,
              toolName,
              callId: callId && callId.length <= 256 ? callId : undefined,
              input,
              questions,
              plan,
              alwaysAllow: remembered ? { label: remembered.label } : undefined,
            },
            {
              type: "run-status",
              status: "awaiting-approval",
              message:
                plan === undefined
                  ? "Claude Code needs your decision before continuing."
                  : "Claude Code finished planning. Review the plan before it continues.",
            },
          ]);

          return await pending.promise;
        }).pipe(
          Effect.ensuring(
            Effect.sync(() => {
              signal.removeEventListener("abort", abort);
              run.controller.signal.removeEventListener("abort", abort);
              run.approvals.delete(approvalId);
            }),
          ),
        ),
      );
    };
  }

  private titleAndBranch(
    run: LiveRun,
    agent: ResolvedAgentAccount,
    cwd: string,
    prompt: string,
    rename: boolean,
  ): Promise<string | null> {
    return runPromise(
      attempt(async () => {
        const result = await runAgent({
          harnessId: agent.account.harnessId,
          executable: agent.executable,
          environment: agent.environment,
          model: agent.titleModel ?? agent.defaultModel,
          effort: null,
          fastMode: false,
          launchArguments: agent.launchArguments,
          autoCompactWindow: agent.autoCompactWindow,
          cwd,
          directories: [],
          resume: null,
          signal: run.controller.signal,
          schema: titleSchema,
          systemPrompt:
            "You name software conversations. Reply with two independent names. title: a concise title of at most six words describing the user's request, in the user's language. branch: a short Git branch slug of two to four lowercase English words in kebab-case naming the code change itself, at most 30 characters, without prefix. The branch is not the title rewritten: pick the few words a developer would use for the change (for example, title \"Utiliser le modèle des titres pour les branches\" gives branch ai-branch-names).",
          onUsage: (report, sessionId) =>
            this.emit(run, [{ type: "run-usage", phase: "metadata", sessionId, report }]),
          onApproval: async () => ({
            decision: "deny",
            message: "Title generation cannot use tools.",
          }),
          prompt: `Name this conversation from the user's first message. Return only the structured result.\nCHEF_TITLE_REQUEST\n${JSON.stringify({ prompt: prompt.slice(0, 4000) })}`,
        });

        const { title, branch } = Schema.decodeUnknownSync(Title)(result.structuredOutput);
        const name = title.trim();

        if (rename && name && (await this.database.nameThread(run.thread.id, name))) {
          run.thread = { ...run.thread, name };
          await this.callbacks.snapshotChanged();
        }

        return branch;
      }).pipe(
        Effect.catchAll((cause) =>
          Effect.sync(() => {
            if (!run.controller.signal.aborted) this.callbacks.reportError(cause);

            return null;
          }),
        ),
      ),
    );
  }

  private async execute(
    run: LiveRun,
    project: Project,
    agent: ResolvedAgentAccount,
    prompt: string,
    request: MessageContext,
    skills: readonly LocatedSkill[],
    baseBranches: ReadonlyMap<string, string>,
  ): Promise<void> {
    const repositoryIds = [
      ...new Set(request.mentions.flatMap(({ target }) => mentionedRepositoryId(target) ?? [])),
    ];

    let assistantStarted = false;
    let response = "";
    const messageId = randomUUID();
    let titling: Promise<string | null> = Promise.resolve(null);

    return runPromise(
      attempt(async () => {
        const directory = join(this.dataDirectory, "conversations", run.thread.id);
        await mkdir(directory, { recursive: true, mode: 0o700 });
        const cwd = await realpath(directory);

        const session = await this.database.conversationSession(run.thread.id);

        const planned =
          repositoryIds.length > 0
            ? repositoryIds
            : run.thread.workspaces.length === 0 && !session
              ? project.repositories.map((repository) => repository.id)
              : [];

        const prepared: ThreadWorkspace[] = [...run.thread.workspaces];
        const newRepositories = planned.filter(
          (id) => !prepared.some((workspace) => workspace.repositoryId === id),
        );

        const needsBranch = run.thread.mode === "worktree" && newRepositories.length > 0;
        const rename = run.thread.name === defaultThreadName;

        if (rename || needsBranch) titling = this.titleAndBranch(run, agent, cwd, prompt, rename);

        const branch = needsBranch ? threadBranch((await titling) || prompt) : null;

        const acquire = async (index: number): Promise<void> => {
          run.controller.signal.throwIfAborted();
          const selected = newRepositories[index];

          if (!selected) {
            run.thread = { ...run.thread, workspaces: prepared };

            await this.database.updateThread(run.thread);

            return;
          }

          const repository = project.repositories.find((item) => item.id === selected)!;

          if (run.thread.mode === "checkout") {
            prepared.push({
              repositoryId: repository.id,
              ...(await inspectThreadCheckout(repository.repositoryPath, run.controller.signal)),
            });

            await acquire(index + 1);
          } else {
            await withWorktree(
              repository,
              branch!,
              baseBranches.get(repository.id) ??
                (await projectBaseBranch(repository, run.controller.signal)),
              join(this.dataDirectory, "worktrees", run.thread.id),
              async (workspace) => {
                prepared.push(workspace);
                await acquire(index + 1);
              },
              run.controller.signal,
            );
          }
        };

        await acquire(0);
        await this.callbacks.snapshotChanged();
        const paths: string[] = [];

        for (const workspace of run.thread.workspaces) {
          const inspected = await inspectThreadCheckout(
            workspace.workspacePath,
            run.controller.signal,
          );

          if (inspected.workspacePath !== workspace.workspacePath)
            throw new ConversationError(
              "A Thread workspace moved or was redirected. Restore its original path before continuing.",
            );

          paths.push(workspace.workspacePath);
        }

        const workingDirectory = session
          ? (session.cwd ?? cwd)
          : (run.thread.workspaces[0]?.workspacePath ?? cwd);

        if (workingDirectory !== cwd && !paths.includes(workingDirectory))
          throw new ConversationError(
            "This conversation's working directory is no longer one of its workspaces. Restore it before continuing.",
          );

        const current = run.thread.workspaces.find(
          (workspace) => workspace.workspacePath === workingDirectory,
        );

        const attached = await this.attachedContext(run.thread, project, prompt, request, skills);
        const directories = [
          ...paths.filter((path) => path !== workingDirectory),
          ...attached.directories,
        ];

        const protectedDirectories =
          run.thread.mode === "worktree"
            ? project.repositories.map((repository) => repository.repositoryPath)
            : [];

        const approvalScope: ApprovalScope = {
          cwd: workingDirectory,
          workspaces: run.thread.workspaces.flatMap((workspace) => {
            const repository = project.repositories.find(
              (item) => item.id === workspace.repositoryId,
            );

            return repository
              ? [
                  {
                    repositoryId: repository.id,
                    repositoryName: repository.name,
                    workspacePath: workspace.workspacePath,
                  },
                ]
              : [];
          }),
        };

        const context = `Project context supplied by Chef (authoritative registry; never invent repository paths):\n${JSON.stringify({ projectId: project.id, projectName: project.name, mode: run.thread.mode, workingDirectory: { path: workingDirectory, repositoryId: current?.repositoryId ?? null }, repositories: project.repositories.map((repository) => ({ id: repository.id, name: repository.name, checkoutPath: repository.repositoryPath, workspacePath: run.thread.workspaces.find((workspace) => workspace.repositoryId === repository.id)?.workspacePath ?? null })), activeRepositoryIds: repositoryIds.length > 0 ? repositoryIds : run.thread.workspaces.map((workspace) => workspace.repositoryId) })}\nYour current working directory is ${current ? "the workspace of the Repository with id workingDirectory.repositoryId" : "a Chef conversation directory, not a Repository"}; every other Repository is only at its listed workspacePath, so address it by that path. Only operate in the listed non-null workspace paths. In worktree mode never change a Repository's original checkout. Ask for normal tool approvals when required.`;

        const model = run.thread.model ?? agent.defaultModel;
        const effort =
          run.thread.effort ?? (run.thread.model === null ? agent.defaultEffort : null);

        await this.emit(run, [{ type: "run-status", status: "running", message: null }]);
        await runAgent({
          harnessId: agent.account.harnessId,
          executable: agent.executable,
          environment: agent.environment,
          model,
          effort,
          fastMode: run.thread.fastMode,
          planMode: run.thread.planMode,
          launchArguments: agent.launchArguments,
          autoCompactWindow: agent.autoCompactWindow,
          cwd: workingDirectory,
          directories,
          resume: session?.sessionId ?? null,
          signal: run.controller.signal,
          protectedDirectories,
          onUsage: (report, sessionId) =>
            this.emit(run, [{ type: "run-usage", phase: "response", sessionId, report }]),
          onToolActivity: (activity) => this.emit(run, [{ type: "tool-activity", ...activity }]),
          onApproval: this.permission(run, approvalScope),
          delegate: this.delegation(run, {
            executable: agent.executable,
            environment: agent.environment,
            model,
            effort,
            fastMode: run.thread.fastMode,
            launchArguments: agent.launchArguments,
            autoCompactWindow: agent.autoCompactWindow,
            cwd: workingDirectory,
            approvalScope,
            directories,
            protectedDirectories,
            context,
          }),
          onSession: (id) =>
            this.database.setConversationSession(run.thread.id, id, workingDirectory),
          prompt: `${context}\nTo hand a self-contained task to a supervised child run, use only Chef's delegate tool.\nTo show the user a local image, such as a screenshot you captured, embed it in your reply as Markdown with its absolute path, for example ![Settings page](/tmp/settings.png); Chef displays it inline.${attached.section}\n\nUser prompt:\n${prompt}`,
          images: attached.images,
          onText: async (text) => {
            if (!text) return;
            if (!assistantStarted) {
              await this.emit(run, [{ type: "message-start", messageId, role: "assistant" }]);
              assistantStarted = true;
            }

            response += text;

            for (let offset = 0; offset < text.length; offset += 16384)
              await this.emit(run, [
                { type: "message-delta", messageId, text: text.slice(offset, offset + 16384) },
              ]);
          },
          onThinking: async (text) => {
            for (let offset = 0; offset < text.length; offset += 16384)
              await this.emit(run, [
                { type: "thinking-delta", text: text.slice(offset, offset + 16384) },
              ]);
          },
        });

        await Promise.allSettled([...run.children.values()].map((child) => child.finished));

        if (assistantStarted)
          await this.emit(run, [await this.endResponse(run, messageId, response)]);

        await titling;
        await this.emit(run, [{ type: "run-status", status: "completed", message: null }]);
      }).pipe(
        Effect.catchAll((cause) =>
          attempt(async () => {
            await Promise.allSettled([...run.children.values()].map((child) => child.finished));
            await titling;

            await this.emit(run, [
              ...(assistantStarted ? [await this.endResponse(run, messageId, response)] : []),
              {
                type: "run-status",
                status: run.controller.signal.aborted
                  ? this.closing
                    ? "interrupted"
                    : "cancelled"
                  : "failed",
                message: (cause instanceof Error
                  ? cause.message
                  : "The harness stopped unexpectedly. Check authentication and try again."
                ).slice(0, 4096),
              },
            ]);
          }),
        ),
      ),
    );
  }

  private delegation(parent: LiveRun, launch: ChildLaunch): NonNullable<AgentRequest["delegate"]> {
    return {
      description: `Delegate a self-contained task to a child run that Chef supervises; the user approves each delegation. The child works in the same workspaces with the same approvals. tools defaults to read-only (${readOnlyTools.join(", ")}) and may only list ${[...delegableTools].join(", ")}. At most ${maxActiveChildren} children run at once, and children cannot delegate. Returns the child's final answer.`,
      run: (task, tools, signal) =>
        this.delegate(parent, launch, task, tools ?? readOnlyTools, signal),
    };
  }

  private async delegate(
    parent: LiveRun,
    launch: ChildLaunch,
    task: string,
    tools: readonly string[],
    signal: AbortSignal | undefined,
  ): Promise<{ text: string; isError: boolean }> {
    const refuse = (text: string) => ({ text, isError: true });

    if (parent.ended || parent.controller.signal.aborted)
      return refuse("The delegating run has stopped.");

    if (!task.trim() || task.length > delegationTaskLimit)
      return refuse(`Describe the delegated task in 1 to ${delegationTaskLimit} characters.`);

    const refusedTools = tools.filter((name) => !delegableTools.has(name));

    if (refusedTools.length || new Set(tools).size !== tools.length)
      return refuse(
        `Delegated runs may only use ${[...delegableTools].join(", ")}, each once. Refused: ${refusedTools.join(", ") || "duplicate tools"}.`,
      );

    if ([...parent.children.values()].filter((item) => !item.ended).length >= maxActiveChildren)
      return refuse(
        `At most ${maxActiveChildren} delegated runs can be active at once. Wait for one to finish, then delegate again.`,
      );

    const finished = Promise.withResolvers<void>();
    const child: LiveRun = {
      id: randomUUID(),
      thread: parent.thread,
      controller: new AbortController(),
      approvals: new Map(),
      finished: finished.promise,
      events: Promise.resolve(),
      parent,
      children: new Map(),
      ended: false,
      status: "running",
    };

    parent.children.set(child.id, child);
    const stop = () => child.controller.abort(new ConversationError("The delegating run stopped."));
    parent.controller.signal.addEventListener("abort", stop, { once: true });
    signal?.addEventListener("abort", stop, { once: true });
    const messageId = randomUUID();
    let recorded = false;
    let started = false;
    let reply = "";

    return runPromise(
      attempt(async () => {
        await this.serialize(child, async () => {
          const events = await this.database.beginChildRun(
            child.thread.id,
            parent.id,
            child.id,
            task,
            tools,
          );

          recorded = true;

          for (const event of events) this.callbacks.publish(event);
        });

        await runAgent({
          harnessId: parent.thread.harnessId!,
          executable: launch.executable,
          environment: launch.environment,
          model: launch.model,
          effort: launch.effort,
          fastMode: launch.fastMode,
          // SAFETY: a child delegated while its parent plans stays read-only, like its parent.
          planMode: parent.thread.planMode,
          launchArguments: launch.launchArguments,
          autoCompactWindow: launch.autoCompactWindow,
          cwd: launch.cwd,
          directories: launch.directories,
          protectedDirectories: launch.protectedDirectories,
          resume: null,
          signal: child.controller.signal,
          onUsage: (report, sessionId) =>
            this.emit(child, [{ type: "run-usage", phase: "delegation", sessionId, report }]),
          onToolActivity: (activity) => this.emit(child, [{ type: "tool-activity", ...activity }]),
          onApproval: this.permission(child, launch.approvalScope),
          tools,
          prompt: `${launch.context}\nYou are a child run delegated by Chef. Complete only this task and reply with your result.\n\nDelegated task:\n${task}`,
          onText: async (text) => {
            if (!text) return;
            if (!started) {
              await this.emit(child, [{ type: "message-start", messageId, role: "assistant" }]);
              started = true;
            }

            if (reply.length < delegationResultLimit)
              reply += text.slice(0, delegationResultLimit - reply.length);

            for (let offset = 0; offset < text.length; offset += 16384)
              await this.emit(child, [
                { type: "message-delta", messageId, text: text.slice(offset, offset + 16384) },
              ]);
          },
        });

        if (started) await this.emit(child, [{ type: "message-end", messageId }]);
        await this.emit(child, [{ type: "run-status", status: "completed", message: null }]);

        return {
          text:
            reply.slice(0, delegationResultLimit) || "The delegated run finished without a reply.",
          isError: false,
        };
      }).pipe(
        Effect.catchAll((cause) => {
          const message = (
            cause instanceof Error ? cause.message : "The delegated run stopped unexpectedly."
          ).slice(0, 4096);

          if (!recorded) return Effect.succeed(refuse(message));
          const status = child.controller.signal.aborted
            ? this.closing
              ? "interrupted"
              : "cancelled"
            : "failed";

          return attempt(() =>
            this.emit(child, [
              ...(started ? [{ type: "message-end" as const, messageId }] : []),
              { type: "run-status", status, message },
            ]),
          ).pipe(Effect.ignore, Effect.as(refuse(`The delegated run ${status}: ${message}`)));
        }),
        Effect.ensuring(
          Effect.sync(() => {
            void this.track(child, () => {
              child.ended = true;
              parent.controller.signal.removeEventListener("abort", stop);
              signal?.removeEventListener("abort", stop);
              parent.children.delete(child.id);
              finished.resolve();
            }).catch((cause: unknown) => this.callbacks.reportError(cause));
          }),
        ),
      ),
    );
  }
}

function threadBranch(summary: string): string {
  const words =
    summary
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .match(/[a-z0-9]+/g) ?? [];

  let slug = "";

  for (const word of words.slice(0, 6)) {
    const next = slug ? `${slug}-${word}` : word;

    if (next.length > 30) break;
    slug = next;
  }

  return `chef/${slug || "thread"}-${randomBytes(2).toString("hex")}`;
}
