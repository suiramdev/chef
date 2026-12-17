import { mkdir, readFile, realpath, writeFile } from "node:fs/promises";
import { isAbsolute, join, relative, resolve, sep } from "node:path";

import type { Database } from "@chef/database";
import {
  addressedAgents,
  type Bot,
  defaultAgentName,
  type Author,
  messageAuthor,
  type MessageContext,
  type Mission,
  type Project,
  type Recipient,
  type ThreadEvent,
  withoutRewoundRuns,
} from "@chef/domain";

import type { AgentImage } from "../agents/request";
import type { LocatedSkill } from "../skills/locate";
import {
  isAgentImageMediaType,
  messagesApiImageBase64Limit,
  storedAttachmentName,
} from "./attachment-service";
import { ThreadError } from "./errors";

const transcriptCharacterLimit = 200_000;

const chatCharacterLimit = 40_000;

export interface PromptDatabase {
  threadReplay: Database["threadReplay"];
  missionThreads: Database["missionThreads"];
  snapshot(): Promise<{ missions: ReadonlyArray<Mission> }>;
  bots(): Promise<ReadonlyArray<Bot>>;
}

export interface ChatMessage {
  readonly runId: string;
  // SAFETY: a prompt (role user) may be written by an agent, such as a task's brief; the role tells it from a reply.
  readonly role: "user" | "assistant";
  readonly author: Author;
  readonly context: MessageContext | undefined;
  text: string;
}

function authorName(author: Author): string {
  if (author.type === "person") return author.name ?? "User";

  return author.type === "pi" ? defaultAgentName : author.name;
}

function wasPromptOf(message: ChatMessage, participant: Recipient, root: boolean): boolean {
  if (!message.context?.recipients?.length) return root;
  const addressed = addressedAgents(message.context);

  return participant.type === "pi" ? addressed.pi : addressed.botIds.includes(participant.botId);
}

function speaks(author: Author, participant: Recipient): boolean {
  return participant.type === "pi"
    ? author.type === "pi"
    : author.type === "bot" && author.botId === participant.botId;
}

export interface ChatLog {
  readonly messages: ChatMessage[];
  readonly parents: ReadonlyMap<string, string>;
}

export function chatMessages(events: ReadonlyArray<ThreadEvent>): ChatLog {
  const hidden = new Set<string>();
  const parents = new Map<string, string>();
  const messages = new Map<string, ChatMessage>();

  for (const event of withoutRewoundRuns(events)) {
    if (event.type === "run-started") {
      parents.set(event.runId, event.parentRunId);

      if (event.kind !== "reply") hidden.add(event.runId);
    }

    if (hidden.has(event.runId)) continue;

    if (event.type === "message-start")
      messages.set(event.messageId, {
        runId: event.runId,
        role: event.role,
        author: messageAuthor(event),
        context: event.context,
        text: "",
      });
    else if (event.type === "message-delta") {
      const message = messages.get(event.messageId);

      if (message) message.text += event.text;
    }
  }

  return {
    messages: [...messages.values()].filter((message) => message.text.trim()),
    parents,
  };
}

function kept(body: string, limit: number): string {
  return body.length > limit ? `(Earlier messages omitted.)\n\n${body.slice(-limit)}` : body;
}

export function chatContext(
  { messages, parents }: ChatLog,
  participant: Recipient,
  currentRunId: string,
  fresh: boolean,
  root = participant.type === "pi",
): string {
  const earlier = messages.filter(
    (message) => message.runId !== currentRunId && parents.get(message.runId) !== currentRunId,
  );

  const last = fresh ? -1 : earlier.findLastIndex((message) => speaks(message.author, participant));
  const rootOf = (message: ChatMessage) => parents.get(message.runId) ?? message.runId;
  const answered = last === -1 ? null : rootOf(earlier[last]!);
  const sinceLastSpoke = (index: number) => index > last;
  const answersSameMessage = (message: ChatMessage) =>
    answered !== null && rootOf(message) === answered;

  const unread = earlier.filter((message, index) => {
    if (speaks(message.author, participant)) return false;
    if (message.author.type === "person")
      return sinceLastSpoke(index) && (fresh || !wasPromptOf(message, participant, root));

    return sinceLastSpoke(index) || answersSameMessage(message);
  });

  const body = unread
    .map((message) => `[${authorName(message.author)}]: ${message.text.trim()}`)
    .join("\n\n");

  return kept(body, chatCharacterLimit);
}

export class PromptAssembler {
  constructor(
    private readonly database: PromptDatabase,
    private readonly dataDirectory: string,
  ) {}

  private async replay(threadId: string): Promise<ThreadEvent[]> {
    const events: ThreadEvent[] = [];

    for (let cursor = 0; ;) {
      const replay = await this.database.threadReplay(threadId, cursor);

      events.push(...replay.events);

      if (replay.cursor >= replay.watermark || replay.events.length === 0) break;
      cursor = replay.cursor;
    }

    return events;
  }

  async transcript(mission: Mission): Promise<string> {
    const messages: ChatMessage[] = [];

    for (const threadId of await this.database.missionThreads(mission.id))
      messages.push(...chatMessages(await this.replay(threadId)).messages);

    const body = messages
      .map((message) => {
        const heading =
          message.author.type === "person"
            ? (message.author.name ?? "User")
            : message.author.type === "pi"
              ? "Assistant"
              : message.author.name;

        return `## ${heading}\n\n${message.text.trim()}`;
      })
      .join("\n\n");

    return `# Chef Mission ${JSON.stringify(mission.name)}\n\n${kept(body, transcriptCharacterLimit) || "(No messages yet.)"}\n`;
  }

  async chatLog(threadId: string): Promise<ChatLog> {
    return chatMessages(await this.replay(threadId));
  }

  async attachedContext(
    mission: Mission,
    project: Project | null,
    prompt: string,
    request: MessageContext,
    skills: readonly LocatedSkill[],
  ): Promise<{ section: string; images: AgentImage[] }> {
    const workspaceOf = (repositoryId: string) => {
      const repository = project?.repositories.find((item) => item.id === repositoryId);
      const root = mission.workspaces.find(
        (workspace) => workspace.repositoryId === repositoryId,
      )?.workspacePath;

      if (!repository || !root)
        throw new ThreadError(
          "A mentioned Repository has no workspace in this Mission.",
          "context",
        );

      return { repository, root };
    };

    const meanings = new Map<string, string>();
    const missions = request.mentions.some(({ target }) => target.type === "mission")
      ? (await this.database.snapshot()).missions
      : [];

    const bots = request.mentions.some(({ target }) => target.type === "bot")
      ? await this.database.bots()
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
          throw new ThreadError(`A mentioned ${target.type} is outside its Repository.`, "context");

        meanings.set(
          key,
          `- ${text} means the ${target.type} ${path} (Repository ${repository.name})`,
        );
      } else if (target.type === "mission") {
        const mentioned = missions.find((item) => item.id === target.missionId);

        if (!mentioned) throw new ThreadError("A mentioned Mission no longer exists.", "context");

        const directory = join(this.dataDirectory, "mission-mentions", mission.id);
        const path = join(directory, `${mentioned.id}.md`);
        await mkdir(directory, { recursive: true, mode: 0o700 });
        await writeFile(path, await this.transcript(mentioned), { mode: 0o600 });

        const workspaces = mentioned.workspaces.flatMap((workspace) => {
          const repository = project?.repositories.find(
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
          `- ${text} means the other Chef Mission ${JSON.stringify(mentioned.name)}; its conversation so far is in ${path}${workspaces.length ? `, and its workspaces are ${workspaces.join("; ")}` : ""}`,
        );
      } else if (target.type === "attachment") {
        const attachment = request.attachments.find((item) => item.id === target.attachmentId);

        if (!attachment)
          throw new ThreadError(
            "A mentioned attachment isn't attached to this message.",
            "context",
          );

        meanings.set(
          key,
          `- ${text} means the attached ${attachment.mediaType.startsWith("image/") ? "image" : "file"} ${JSON.stringify(attachment.name)}, listed below`,
        );
      } else if (target.type === "bot") {
        const bot = bots.find((item) => item.id === target.botId);

        meanings.set(
          key,
          `- ${text} means the Chef agent ${bot ? `${bot.name} (${bot.title})` : "that was deleted"}; mentioning it doesn't send it this message`,
        );
      } else if (target.type === "pi") {
        meanings.set(
          key,
          `- ${text} means ${defaultAgentName}, the agent that answers missions with no owner agent`,
        );
      } else if (target.type === "message") {
        const quoted = target.excerpt
          .split("\n")
          .map((line) => `  > ${line}`)
          .join("\n");

        meanings.set(
          key,
          `- ${text} means the user is replying to this excerpt of ${target.role === "user" ? "one of their earlier prompts" : "one of your earlier responses"} in this conversation:\n${quoted}`,
        );
      } else {
        const skill = skills.find((item) => item.name === target.name);

        if (!skill)
          throw new ThreadError(`The skill "${target.name}" is no longer available.`, "context");

        meanings.set(
          key,
          `- ${text} means the skill "${skill.name}": before answering, read its file ${join(skill.directory, "SKILL.md")} and follow it, resolving relative paths against ${skill.directory}.`,
        );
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
    ];

    return {
      section: lines.length
        ? `\n\nContext the user attached to this message (read the files when relevant):\n${lines.join("\n")}`
        : "",
      images: await Promise.all(images),
    };
  }
}
