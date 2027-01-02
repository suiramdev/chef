import {
  type Bot,
  type FileReference,
  type ForgeItem,
  type McpServer,
  type MessageAttachment,
  type MessageContext,
  type MentionTarget,
  type Mission,
  type Project,
  type PromptMention,
  type Repository,
  type Skill,
} from "@chef/domain";

import { ellipsize } from "./ellipsize";
import { forgeCopy } from "./forge-copy";
import { forgeItemReference, forgeItemTarget } from "./forge-item-id";
import { formatByteSize } from "./format-bytes";

export type MentionKind =
  | "agent"
  | "connector"
  | "file"
  | "folder"
  | "image"
  | "issue"
  | "message"
  | "mission"
  | "project"
  | "pull-request"
  | "repository"
  | "skill";

export type MentionData = {
  key: string;
  kind: MentionKind;
  text: string;
  label: string;
  title?: string | undefined;
  description?: string | undefined;
  payload: unknown;
};

export type MentionedValue = {
  text: string;
  mentions: ReadonlyArray<{ start: number; end: number; mention: MentionData }>;
};

export type MentionPayload = {
  target: MentionTarget;
  projectScoped: boolean;
  attachmentKey?: string;
};

export function payloadOf(mention: MentionData) {
  // SAFETY: every mention in the editor is built by the mention constructors below.
  return mention.payload as MentionPayload;
}

function basename(path: string) {
  return path.slice(path.lastIndexOf("/") + 1);
}

export function projectMention(project: Pick<Project, "id" | "name">): MentionData {
  return {
    key: `project:${project.id}`,
    kind: "project",
    text: `@${project.name}`,
    label: project.name,
    title: project.name,
    description: "Project",
    payload: {
      target: { type: "project", projectId: project.id },
      projectScoped: false,
    } satisfies MentionPayload,
  };
}

export function repositoryMention(repository: Repository): MentionData {
  return {
    key: `repository:${repository.id}`,
    kind: "repository",
    text: `@${repository.name}`,
    label: repository.name,
    title: repository.name,
    description: repository.repositoryPath,
    payload: {
      target: { type: "repository", repositoryId: repository.id },
      projectScoped: true,
    } satisfies MentionPayload,
  };
}

export function fileMention(file: FileReference, repository: Repository): MentionData {
  return {
    key: `file:${file.repositoryId}:${file.path}`,
    kind: "file",
    text: `@${basename(file.path)}`,
    label: basename(file.path),
    title: repository.name,
    description: file.path,
    payload: {
      target: { type: "file", repositoryId: file.repositoryId, path: file.path },
      projectScoped: true,
    } satisfies MentionPayload,
  };
}

export function folderMention(folder: FileReference, repository: Repository): MentionData {
  return {
    key: `folder:${folder.repositoryId}:${folder.path}`,
    kind: "folder",
    text: `@${basename(folder.path)}`,
    label: basename(folder.path),
    title: repository.name,
    description: folder.path,
    payload: {
      target: { type: "folder", repositoryId: folder.repositoryId, path: folder.path },
      projectScoped: true,
    } satisfies MentionPayload,
  };
}

export function missionMention(mission: Pick<Mission, "id" | "name">): MentionData {
  return {
    key: `mission:${mission.id}`,
    kind: "mission",
    text: `#${mission.name}`,
    label: mission.name,
    title: mission.name,
    description: "Mission",
    payload: {
      target: { type: "mission", missionId: mission.id },
      projectScoped: true,
    } satisfies MentionPayload,
  };
}

export function skillMention(skill: Skill): MentionData {
  return {
    key: `skill:${skill.name}`,
    kind: "skill",
    text: `/${skill.name}`,
    label: skill.name,
    title: skill.name,
    description: skill.description || undefined,
    payload: {
      target: { type: "skill", name: skill.name },
      projectScoped: false,
    } satisfies MentionPayload,
  };
}

export function connectorMention(connector: Pick<McpServer, "name" | "description">): MentionData {
  return {
    key: `connector:${connector.name}`,
    kind: "connector",
    text: `@${connector.name}`,
    label: connector.name,
    title: connector.name,
    description: connector.description || "Connector",
    payload: {
      target: { type: "connector", name: connector.name },
      projectScoped: false,
    } satisfies MentionPayload,
  };
}

export function agentMention(agent: Pick<Bot, "id" | "name" | "title">): MentionData {
  return {
    key: `agent:${agent.id}`,
    kind: "agent",
    text: `@${agent.name}`,
    label: agent.name,
    title: agent.name,
    description: agent.title,
    payload: {
      target: { type: "bot", botId: agent.id },
      projectScoped: false,
    } satisfies MentionPayload,
  };
}

export type ForgeItemMentionTarget = Extract<MentionTarget, { type: "forge-item" }>;

const forgeStateLabels: Record<ForgeItemMentionTarget["state"], string> = {
  open: "Open",
  merged: "Merged",
  closed: "Closed",
};

export function forgeItemMention(target: ForgeItemMentionTarget): MentionData {
  const { kind, provider, hostname, repository, title, state, draft } = target;
  const reference = forgeItemReference(target);
  const text = `${reference} ${title}`;
  const noun = kind === "issue" ? "issue" : forgeCopy(provider).request;

  return {
    key: `forge-item:${kind}:${hostname}/${repository}#${target.number}`,
    kind,
    text,
    label: text,
    title: `${repository}${reference}`,
    description: `${draft && state === "open" ? "Draft" : forgeStateLabels[state]} ${noun}`,
    payload: { target, projectScoped: true } satisfies MentionPayload,
  };
}

const messageLabelLimit = 32;

export function messageMention(
  target: Extract<MentionTarget, { type: "message" }>,
  author: string,
): MentionData {
  const label = ellipsize(target.excerpt.replace(/\s+/g, " ").trim(), messageLabelLimit);

  return {
    key: `message:${target.messageId}`,
    kind: "message",
    text: `↩ ${label}`,
    label,
    title: `Reply to ${author}`,
    description: target.excerpt,
    payload: { target, projectScoped: true } satisfies MentionPayload,
  };
}

export function attachmentMention(
  entry: { key: string; name: string; mediaType: string; size: number },
  attachmentId = "",
): MentionData {
  return {
    key: `attachment:${entry.key}`,
    kind: entry.mediaType.startsWith("image/") ? "image" : "file",
    text: entry.name,
    label: entry.name,
    title: entry.name,
    description: attachmentId
      ? formatByteSize(entry.size)
      : `Attaching · ${formatByteSize(entry.size)}`,
    payload: {
      target: { type: "attachment", attachmentId },
      projectScoped: true,
      attachmentKey: entry.key,
    } satisfies MentionPayload,
  };
}

export const unnamedAgent = "Agent";

export const withoutAtSign = (text: string) => text.replace(/^@/, "");

export function sentMention(
  target: MentionTarget,
  text: string,
  repositories: ReadonlyArray<Repository>,
): MentionData {
  if (target.type === "attachment")
    return attachmentMention(
      { key: target.attachmentId, name: text, mediaType: "application/octet-stream", size: 0 },
      target.attachmentId,
    );

  if (target.type === "skill")
    return {
      key: `skill:${target.name}`,
      kind: "skill",
      text,
      label: target.name,
      payload: { target, projectScoped: false } satisfies MentionPayload,
    };

  if (target.type === "connector") return connectorMention({ name: target.name, description: "" });

  if (target.type === "mission")
    return missionMention({ id: target.missionId, name: text.replace(/^#/, "") || "Mission" });

  if (target.type === "project")
    return projectMention({ id: target.projectId, name: withoutAtSign(text) || "Project" });

  if (target.type === "forge-item") {
    const mention = forgeItemMention(target);

    return text ? { ...mention, text, label: text } : mention;
  }

  if (target.type === "message")
    return messageMention(target, target.role === "user" ? "you" : "the agent");

  if (target.type === "assistant")
    return {
      key: "agent:assistant",
      kind: "agent",
      text,
      label: unnamedAgent,
      payload: { target, projectScoped: false } satisfies MentionPayload,
    };

  if (target.type === "bot")
    return {
      ...agentMention({
        id: target.botId,
        name: withoutAtSign(text) || unnamedAgent,
        title: "Agent",
      }),
      description: undefined,
    };

  const repository = repositories.find((item) => item.id === target.repositoryId);

  if (target.type === "repository")
    return repository
      ? repositoryMention(repository)
      : {
          key: `repository:${target.repositoryId}`,
          kind: "repository",
          text,
          label: withoutAtSign(text),
          description: "No longer in this project",
          payload: { target, projectScoped: true } satisfies MentionPayload,
        };

  return repository
    ? (target.type === "folder" ? folderMention : fileMention)(target, repository)
    : {
        key: `${target.type}:${target.repositoryId}:${target.path}`,
        kind: target.type,
        text,
        label: basename(target.path),
        title: target.path,
        description: "No longer in this project",
        payload: { target, projectScoped: true } satisfies MentionPayload,
      };
}

export function sentValue(
  text: string,
  mentions: ReadonlyArray<PromptMention>,
  repositories: ReadonlyArray<Repository>,
): MentionedValue {
  return {
    text,
    mentions: mentions.map(({ start, end, target }) => ({
      start,
      end,
      mention: sentMention(target, text.slice(start, end), repositories),
    })),
  };
}

const forgeTitleLimit = 1024;

export function foundForgeItem(item: ForgeItem): MentionData {
  return forgeItemMention({
    type: "forge-item",
    ...forgeItemTarget(item),
    title: item.title.slice(0, forgeTitleLimit),
    state: item.state,
    draft: item.draft,
  });
}

export function unmentionedAttachments({
  attachments,
  mentions,
}: MessageContext): MessageAttachment[] {
  return attachments.filter(
    (attachment) =>
      !mentions.some(
        ({ target }) => target.type === "attachment" && target.attachmentId === attachment.id,
      ),
  );
}
