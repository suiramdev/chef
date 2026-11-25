import { mkdir, readFile, realpath, writeFile } from "node:fs/promises";
import { isAbsolute, join, relative, resolve, sep } from "node:path";

import type { Database } from "@chef/database";
import {
  addressedAgents,
  type Bot,
  defaultAgentName,
  type MessageAuthor,
  messageAuthor,
  type MessageContext,
  type Mission,
  type Project,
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

// SAFETY: what an agent reads of its chat each turn; a long chat keeps its latest messages.
const chatCharacterLimit = 40_000;

export interface PromptDatabase {
  threadReplay: Database["threadReplay"];
  missionThreads: Database["missionThreads"];
  snapshot(): Promise<{ missions: ReadonlyArray<Mission>; bots: ReadonlyArray<Bot> }>;
}

// SAFETY: Pi, or a bot by id.
export type ChatParticipant = { readonly type: "pi" } | { readonly type: "bot"; botId: string };

export interface ChatMessage {
  readonly runId: string;
  readonly author: MessageAuthor;
  readonly context: MessageContext | undefined;
  text: string;
}

function authorName(author: MessageAuthor): string {
  if (author.type === "person") return author.name ?? "User";

  return author.type === "pi" ? defaultAgentName : author.name;
}

// SAFETY: a person's message addressed to a participant was that participant's own prompt, so it is already in its session.
function addressedTo(message: ChatMessage, participant: ChatParticipant): boolean {
  const addressed = addressedAgents(message.context ?? { mentions: [] });

  return participant.type === "pi" ? addressed.pi : addressed.botIds.includes(participant.botId);
}

function speaks(author: MessageAuthor, participant: ChatParticipant): boolean {
  return participant.type === "pi"
    ? author.type === "pi"
    : author.type === "bot" && author.botId === participant.botId;
}

// SAFETY: the chat's public messages in order: people's, Pi's and the replies of mentioned agents. Delegated missions and agents consulting each other stay out; their results already reached whoever asked.
export function chatMessages(events: ReadonlyArray<ThreadEvent>): {
  messages: ChatMessage[];
  parents: ReadonlyMap<string, string>;
} {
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
            ? "User"
            : message.author.type === "pi"
              ? "Assistant"
              : message.author.name;

        return `## ${heading}\n\n${message.text.trim()}`;
      })
      .join("\n\n");

    return `# Chef Mission ${JSON.stringify(mission.name)}\n\n${kept(body, transcriptCharacterLimit) || "(No messages yet.)"}\n`;
  }

  // SAFETY: what a participant hasn't read yet: with a session of its own, the messages since it last spoke; without one, the whole chat. The current run's messages are left out: its prompt is the turn itself and the other agents answering it haven't finished.
  async chatContext(
    threadId: string,
    participant: ChatParticipant,
    currentRunId: string,
    fresh: boolean,
  ): Promise<string> {
    const { messages, parents } = chatMessages(await this.replay(threadId));
    const earlier = messages.filter(
      (message) => message.runId !== currentRunId && parents.get(message.runId) !== currentRunId,
    );

    const last = fresh
      ? -1
      : earlier.findLastIndex((message) => speaks(message.author, participant));

    // SAFETY: agents answering the same message reply side by side, so what the other agents said to that message is unread even when it started before this participant's own reply. A person's message addressed to this participant is already in its session, unless it has none.
    const rootOf = (message: ChatMessage) => parents.get(message.runId) ?? message.runId;
    const answered = last === -1 ? null : rootOf(earlier[last]!);
    const unread = earlier.filter((message, index) => {
      if (speaks(message.author, participant)) return false;
      if (message.author.type === "person")
        return index > last && (fresh || !addressedTo(message, participant));

      return index > last || (answered !== null && rootOf(message) === answered);
    });

    const body = unread
      .map((message) => `[${authorName(message.author)}]: ${message.text.trim()}`)
      .join("\n\n");

    return kept(body, chatCharacterLimit);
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
    const snapshot = request.mentions.some(
      ({ target }) => target.type === "mission" || target.type === "bot",
    )
      ? await this.database.snapshot()
      : { missions: [], bots: [] };

    const missions = snapshot.missions;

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
          `- ${text} means the other Chef Mission ${JSON.stringify(mentioned.name)}; its thread so far is in ${path}${workspaces.length ? `, and its workspaces are ${workspaces.join("; ")}` : ""}`,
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
        const bot = snapshot.bots.find((item) => item.id === target.botId);

        meanings.set(
          key,
          `- ${text} means the Chef agent ${bot ? `${bot.name} (${bot.title})` : "that was deleted"}; Chef routes this message to every agent it mentions, and each one answers in the chat`,
        );
      } else if (target.type === "pi") {
        meanings.set(
          key,
          `- ${text} means ${defaultAgentName}, the chat's default agent; Chef routes this message to it along with any other agent it mentions`,
        );
      } else if (target.type === "message") {
        const quoted = target.excerpt
          .split("\n")
          .map((line) => `  > ${line}`)
          .join("\n");

        meanings.set(
          key,
          `- ${text} means the user is replying to this excerpt of ${target.role === "user" ? "one of their earlier prompts" : "one of your earlier responses"} in this thread:\n${quoted}`,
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
