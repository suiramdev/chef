import { mkdir, readFile, realpath, writeFile } from "node:fs/promises";
import { isAbsolute, join, relative, resolve, sep } from "node:path";

import type { Database } from "@chef/database";
import {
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

export interface PromptDatabase {
  threadReplay: Database["threadReplay"];
  missionThreads: Database["missionThreads"];
  snapshot(): Promise<{ missions: ReadonlyArray<Mission> }>;
}

export class PromptAssembler {
  constructor(
    private readonly database: PromptDatabase,
    private readonly dataDirectory: string,
  ) {}

  async transcript(mission: Mission): Promise<string> {
    const children = new Set<string>();
    const messages = new Map<string, { role: string; text: string }>();
    const events: ThreadEvent[] = [];

    for (const threadId of await this.database.missionThreads(mission.id)) {
      const thread: ThreadEvent[] = [];

      for (let cursor = 0; ;) {
        const replay = await this.database.threadReplay(threadId, cursor);

        thread.push(...replay.events);

        if (replay.cursor >= replay.watermark || replay.events.length === 0) break;
        cursor = replay.cursor;
      }

      events.push(...withoutRewoundRuns(thread));
    }

    for (const event of events) {
      if (event.type === "run-started") children.add(event.runId);
      if (children.has(event.runId)) continue;
      if (event.type === "message-start")
        messages.set(event.messageId, { role: event.role, text: "" });
      else if (event.type === "message-delta") {
        const message = messages.get(event.messageId);

        if (message) message.text += event.text;
      }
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

    return `# Chef Mission ${JSON.stringify(mission.name)}\n\n${kept || "(No messages yet.)"}\n`;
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
