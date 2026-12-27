import { ellipsize } from "@chef/client-runtime/ellipsize";
import { forgeCopy, forgeKindOf } from "@chef/client-runtime/forge-copy";
import { formatByteSize } from "@chef/client-runtime/format-bytes";
import {
  projectMention,
  repositoryMention,
  fileMention,
  folderMention,
  missionMention,
  skillMention,
  connectorMention,
  agentMention,
  attachmentMention,
  payloadOf,
  foundForgeItem,
} from "@chef/client-runtime/mentions";
import {
  attachmentByteLimit,
  attachmentCountLimit,
  botAvailableIn,
  type Bot,
  type ContextUsage,
  type ForgeItemKind,
  type ForgeItems,
  type MessageAttachment,
  type Project,
  type Repository,
  type Skill,
  type WorkspaceEntry,
  botAvatar,
  piAvatar,
} from "@chef/domain";
import type { PromptContext } from "@chef/protocol";
import { Button } from "@chef/ui/components/button";
import {
  Composer,
  ComposerControl,
  ComposerDropOverlay,
  ComposerFooter,
  ComposerFooterEnd,
  ComposerFooterStart,
  ComposerMenu,
  ComposerMenuGroup,
  ComposerMenuItem,
  ComposerMenuNote,
  ComposerMenuPopover,
  ComposerWave,
  ComposerSubmit,
  ComposerUsage,
  type ComposerMentionData,
  type ComposerSubmitProps,
} from "@chef/ui/components/composer";
import {
  ComposerEditor,
  type ComposerEditorHandle,
  type ComposerEditorValue,
  type ComposerTrigger,
} from "@chef/ui/components/composer-editor";
import { ForgeItemIcon } from "@chef/ui/components/forge-item-icon";
import { Tooltip, TooltipContent, TooltipTrigger } from "@chef/ui/components/tooltip";
import { IconAi } from "@pixilui/icons/react/ai";
import { IconAttach } from "@pixilui/icons/react/attach";
import { IconChat } from "@pixilui/icons/react/chat";
import { IconConnector } from "@pixilui/icons/react/connector";
import { IconEnhance } from "@pixilui/icons/react/enhance";
import { IconFile } from "@pixilui/icons/react/file";
import { IconFolderOpen } from "@pixilui/icons/react/folder-open";
import { IconFolders } from "@pixilui/icons/react/folders";
import { IconKnowledge } from "@pixilui/icons/react/knowledge";
import { IconStop } from "@pixilui/icons/react/stop";
import {
  useCallback,
  useEffect,
  useId,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type Dispatch,
  type ReactNode,
  type Ref,
  type SetStateAction,
} from "react";

import { desktop, useDesktopState, userMessage } from "../api";
import { playSound } from "../lib/sound";
import { AgentAvatar, AgentAvatarBadge, botAvatarById } from "./agent-avatar";
import { FindBar, isFindShortcut } from "./find";

export type ComposerAttachment = {
  key: string;
  name: string;
  mediaType: string;
  size: number;
  status: "pending" | "ready";
  attachment: MessageAttachment | null;
};

export type PromptComposerHandle = { focus(): void; focusEnd(): void };

export const emptyComposerValue: ComposerEditorValue = { text: "", mentions: [] };

const noBots: ReadonlyArray<Bot> = [];
const noProjects: ReadonlyArray<Project> = [];

function ProjectMentionIcon({ project }: { project: Pick<Project, "image"> | undefined }) {
  return project?.image ? (
    <img src={project.image} alt="" className="size-4 shrink-0 rounded-sm object-cover" />
  ) : (
    <IconFolders aria-hidden="true" />
  );
}

export function mentionIcon(mention: ComposerMentionData): ReactNode | undefined {
  const { target } = payloadOf(mention);

  return target.type === "forge-item" ? <ForgeItemIcon item={target} /> : undefined;
}

function withMention(value: ComposerEditorValue, mention: ComposerMentionData) {
  return {
    ...value,
    mentions: value.mentions.map((item) =>
      item.mention.key === mention.key ? { ...item, mention } : item,
    ),
  };
}

export function withoutMention(value: ComposerEditorValue, key: string): ComposerEditorValue {
  const removed = value.mentions.find((item) => item.mention.key === key);

  if (!removed) return value;

  const end = value.text[removed.end] === " " ? removed.end + 1 : removed.end;
  const shift = end - removed.start;

  return {
    text: value.text.slice(0, removed.start) + value.text.slice(end),
    mentions: value.mentions.flatMap((item) =>
      item === removed
        ? []
        : [
            item.start >= end
              ? { ...item, start: item.start - shift, end: item.end - shift }
              : item,
          ],
    ),
  };
}

export function promptContext(
  value: ComposerEditorValue,
  attachments: ReadonlyArray<ComposerAttachment>,
): PromptContext {
  return {
    mentions: value.mentions.flatMap(({ start, end, mention }) => {
      const { target, attachmentKey } = payloadOf(mention);

      if (target.type !== "attachment" || attachmentKey === undefined)
        return [{ start, end, target }];

      const attachmentId = attachments.find((item) => item.key === attachmentKey)?.attachment?.id;

      return attachmentId
        ? [{ start, end, target: { type: "attachment" as const, attachmentId } }]
        : [];
    }),
    attachmentIds: attachments.flatMap((item) =>
      item.status === "ready" && item.attachment ? [item.attachment.id] : [],
    ),
  };
}

export function projectIndependentValue(value: ComposerEditorValue): ComposerEditorValue {
  return withoutMentions(value, (mention) => payloadOf(mention).projectScoped);
}

export function serverIndependentValue(value: ComposerEditorValue): ComposerEditorValue {
  return withoutMentions(value, (mention) => payloadOf(mention).target.type !== "pi");
}

function withoutMentions(
  value: ComposerEditorValue,
  dropped: (mention: ComposerMentionData) => boolean,
): ComposerEditorValue {
  if (!value.mentions.some(({ mention }) => dropped(mention))) return value;

  const mentions: Array<ComposerEditorValue["mentions"][number]> = [];
  let text = "";
  let cursor = 0;

  for (const item of value.mentions.toSorted((a, b) => a.start - b.start)) {
    text += value.text.slice(cursor, item.start);

    if (dropped(item.mention)) {
      const detached = item.start === 0 || /\s/.test(value.text[item.start - 1]!);
      cursor = detached && value.text[item.end] === " " ? item.end + 1 : item.end;
    } else {
      const start = text.length;
      text += value.text.slice(item.start, item.end);
      mentions.push({ start, end: text.length, mention: item.mention });
      cursor = item.end;
    }
  }

  return { text: text + value.text.slice(cursor), mentions };
}

function sameValue(a: ComposerEditorValue, b: ComposerEditorValue) {
  return (
    a.text === b.text &&
    a.mentions.length === b.mentions.length &&
    a.mentions.every((item, index) => {
      const other = b.mentions[index]!;

      return (
        item.start === other.start &&
        item.end === other.end &&
        item.mention.key === other.mention.key
      );
    })
  );
}

function attachmentIssue(attachments: ReadonlyArray<ComposerAttachment>) {
  if (attachments.some((item) => item.status === "pending"))
    return "Wait for attachments to finish uploading before sending.";

  return undefined;
}

function readBase64(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.addEventListener("load", () => {
      const result = String(reader.result);
      resolve(result.slice(result.indexOf(",") + 1));
    });

    reader.addEventListener("error", () =>
      reject(new Error(`Unable to read ${file.name || "the file"}.`)),
    );

    reader.readAsDataURL(file);
  });
}

function carriesFiles(transfer: DataTransfer) {
  return Array.from(transfer.types).includes("Files");
}

type MenuGroup =
  | "Actions"
  | "Agents"
  | "Repositories"
  | "Folders"
  | "Files"
  | "Projects"
  | "Missions"
  | "Skills"
  | "Connectors"
  | "Pull requests"
  | "Merge requests"
  | "Issues";

const menuLabels: Record<NonNullable<ComposerTrigger>["character"], string> = {
  "@": "Context suggestions",
  "/": "Skills, connectors and actions",
  "#": "Issues and missions",
  "!": "Issues and pull requests",
};

type MenuItem = {
  key: string;
  group: MenuGroup;
  icon: ReactNode;
  label: string;
  description: string;
  truncate: "start" | "end";
  mention: ComposerMentionData | null;
};

function mentionItem(
  group: MenuItem["group"],
  icon: ReactNode,
  description: string,
  truncate: MenuItem["truncate"],
  mention: ComposerMentionData,
): MenuItem {
  return { key: mention.key, group, icon, label: mention.label, description, truncate, mention };
}

const resultLimit = 8;
const mixedResultLimit = 4;
const forgeQueryLimit = 512;

function forgeQueryOf(trigger: ComposerTrigger) {
  if (trigger?.character === "!" || trigger?.character === "#")
    return trigger.query.slice(0, forgeQueryLimit);

  if (trigger?.character !== "@" || trigger.query.includes("/")) return null;

  return trigger.query.length > 1 || /^\d$/.test(trigger.query)
    ? trigger.query.slice(0, forgeQueryLimit)
    : null;
}

function forgeKindOfTrigger(trigger: ComposerTrigger): ForgeItemKind | undefined {
  return trigger?.character === "#" ? "issue" : undefined;
}

type ForgeResults = {
  scope: string;
  query: string;
  kind: ForgeItemKind | undefined;
  items: ForgeItems["items"];
  problems: ReadonlyArray<string>;
  failed: boolean;
};

export function PromptSubmit(props: ComposerSubmitProps) {
  return (
    <Tooltip>
      <TooltipTrigger render={<ComposerSubmit {...props} />} />
      <TooltipContent>{props.label}</TooltipContent>
    </Tooltip>
  );
}

const compact = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 });

const tokens = (count: number) => compact.format(count).replace("K", "k");

function PromptContextUsage({ usage: { usedTokens, contextWindow } }: { usage: ContextUsage }) {
  const percent = Math.round((usedTokens / contextWindow) * 100);

  return (
    <ComposerUsage
      percent={percent}
      label={`Context used: ${tokens(usedTokens)} of ${tokens(contextWindow)} tokens, ${percent}%`}
    />
  );
}

export function PromptComposer({
  ref,
  value,
  onValueChange,
  attachments,
  onAttachmentsChange,
  projectId,
  missionId,
  chatBotId = null,
  agentAccountId,
  repositories,
  onSubmit,
  formLabel,
  label,
  placeholder,
  suggestion = null,
  disabled = false,
  blocked = false,
  error,
  autoFocus = false,
  header,
  controls,
  contextUsage = null,
  submit,
}: {
  ref?: Ref<PromptComposerHandle>;
  value: ComposerEditorValue;
  onValueChange(value: ComposerEditorValue): void;
  attachments: ReadonlyArray<ComposerAttachment>;
  onAttachmentsChange: Dispatch<SetStateAction<ReadonlyArray<ComposerAttachment>>>;
  projectId: string | null;
  missionId: string | null;
  chatBotId?: string | null;
  agentAccountId: string | null;
  repositories: ReadonlyArray<Repository>;
  onSubmit(): void;
  formLabel: string;
  label: string;
  placeholder: string;
  suggestion?: string | null;
  disabled?: boolean;
  blocked?: boolean;
  error?: string;
  autoFocus?: boolean;
  header?: ReactNode;
  controls?: ReactNode;
  contextUsage?: ContextUsage | null;
  submit: ReactNode;
}) {
  const id = useId();
  const { view, server } = useDesktopState();
  const serverId = server?.id;
  const form = useRef<HTMLFormElement>(null);
  const editor = useRef<ComposerEditorHandle>(null);
  const activeRephrase = useRef<string | null>(null);
  const [rephrasing, setRephrasing] = useState(false);
  const [refocused, setRefocused] = useState(0);
  const [rephrased, setRephrased] = useState<ComposerEditorValue | null>(null);
  const [landed, setLanded] = useState(false);
  const shown = useRef(value);
  const picker = useRef<HTMLInputElement>(null);
  const [trigger, setTrigger] = useState<ComposerTrigger>(null);
  const latestTrigger = useRef<ComposerTrigger>(null);
  const [dismissed, setDismissed] = useState<string>();
  const [cursor, setCursor] = useState<string | null>(null);
  const [notice, setNotice] = useState<string>();
  const [dragging, setDragging] = useState(false);
  const [findRequest, setFindRequest] = useState(0);
  const [fileResults, setFileResults] = useState<{
    scope: string;
    files: ReadonlyArray<WorkspaceEntry>;
  }>();

  const [forgeResults, setForgeResults] = useState<ForgeResults>();
  const [skills, setSkills] = useState<ReadonlyArray<Skill>>([]);

  const fileQuery = trigger?.character === "@" ? trigger.query : "";
  const fileScope = `${projectId}:${missionId}`;
  const forgeScope = `${serverId}:${projectId}`;
  const forgeQuery = forgeQueryOf(trigger);
  const searchedKind = forgeKindOfTrigger(trigger);

  useImperativeHandle(
    ref,
    () => ({
      focus: () => editor.current?.focus(),
      // SAFETY: the editor only moves the DOM caret on setValue once it is focused, so the value is rewritten a frame after focusing.
      focusEnd: () => {
        const target = shown.current;

        editor.current?.focus();
        requestAnimationFrame(() => {
          if (shown.current === target) editor.current?.setValue(target);
        });
      },
    }),
    [],
  );

  const chipped = useRef(new Set<string>());

  useEffect(() => {
    const present = new Set(
      value.mentions.flatMap(({ mention }) => payloadOf(mention).attachmentKey ?? []),
    );

    // SAFETY: only chips seen before can be deleted; a just-attached file joins the value a render later.
    const deleted = [...chipped.current].filter((key) => !present.has(key));

    chipped.current = present;

    if (deleted.length > 0)
      onAttachmentsChange((current) => current.filter((item) => !deleted.includes(item.key)));
  }, [value, onAttachmentsChange]);

  useEffect(() => {
    // SAFETY: an upload can finish before its chip reaches the value, so readiness is applied whenever both exist.
    const upgraded = value.mentions.reduce((next, { mention }) => {
      const { target, attachmentKey } = payloadOf(mention);
      const ready = attachments.find((item) => item.key === attachmentKey)?.attachment;

      return target.type === "attachment" && !target.attachmentId && ready
        ? withMention(next, attachmentMention({ ...ready, key: attachmentKey! }, ready.id))
        : next;
    }, value);

    if (upgraded !== value) onValueChange(upgraded);
  }, [value, attachments, onValueChange]);

  useEffect(() => {
    if (refocused === 0) return;
    const frame = requestAnimationFrame(() => editor.current?.focus());

    return () => cancelAnimationFrame(frame);
  }, [refocused]);

  useLayoutEffect(() => {
    if (value === shown.current) return;
    shown.current = value;
    editor.current?.setValue(value);
  }, [value]);

  useEffect(() => {
    if (!value.text) setFindRequest(0);
  }, [value.text]);

  useEffect(() => {
    if (projectId === null || fileQuery === "") return;
    let current = true;
    const timer = setTimeout(() => {
      desktop.searchFiles({ projectId, missionId, query: fileQuery }).then(
        (files) => {
          if (current) setFileResults({ scope: fileScope, files });
        },
        () => {
          if (current) setFileResults({ scope: fileScope, files: [] });
        },
      );
    }, 120);

    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [projectId, missionId, fileQuery, fileScope]);

  useEffect(() => {
    if (forgeQuery === null) return;
    let current = true;
    const settle = (results: Pick<ForgeResults, "items" | "problems" | "failed">) => {
      if (current)
        setForgeResults({ scope: forgeScope, query: forgeQuery, kind: searchedKind, ...results });
    };

    const timer = setTimeout(() => {
      desktop.searchForgeItems(projectId, forgeQuery, searchedKind, serverId).then(
        ({ items, problems }) =>
          settle({
            items,
            problems: [...new Set(problems.map((problem) => problem.message))],
            failed: false,
          }),
        (failure) => settle({ items: [], problems: [userMessage(failure)], failed: true }),
      );
    }, 200);

    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [projectId, serverId, forgeQuery, searchedKind, forgeScope]);

  useEffect(() => {
    let current = true;

    desktop
      .listSkills(
        30_000,
        projectId === null ? undefined : { type: "project", projectId, missionId },
        serverId,
      )
      .then(
        (listed) => {
          if (current) setSkills(listed);
        },
        () => {
          if (current) setSkills([]);
        },
      );

    return () => {
      current = false;
    };
  }, [projectId, missionId, serverId]);

  useEffect(
    () => () => {
      const rephraseId = activeRephrase.current;
      activeRephrase.current = null;
      setRephrasing(false);
      setRephrased(null);

      if (rephraseId) void desktop.cancelRephrase(rephraseId, serverId).catch(() => undefined);
    },
    [serverId],
  );

  useEffect(() => {
    if (!landed) return;
    const timer = setTimeout(() => setLanded(false), 1000);

    return () => clearTimeout(timer);
  }, [landed]);

  const rephraseAvailable =
    view.status === "ready" && view.snapshot.rephraseSettings.enabled && agentAccountId !== null;

  const rephraseBlocked = disabled || rephrasing || !value.text.trim();

  const mentionableMissions =
    view.status === "ready"
      ? view.snapshot.missions
          .filter(
            (mission) =>
              (chatBotId !== null || mission.projectId === projectId) &&
              mission.id !== missionId &&
              mission.archivedAt === null,
          )
          .toSorted((a, b) => b.lastActivityAt.localeCompare(a.lastActivityAt))
      : [];

  const mentionableAgents =
    view.status === "ready"
      ? view.snapshot.bots.filter((bot) =>
          chatBotId === null
            ? botAvailableIn(bot, projectId)
            : bot.archivedAt === null && bot.id !== chatBotId,
        )
      : [];

  const projects = view.status === "ready" ? view.snapshot.projects : noProjects;
  const mentionableProjects = projects.filter(
    (project) => project.archivedAt === null && project.id !== projectId,
  );

  const bots = view.status === "ready" ? view.snapshot.bots : noBots;

  const answererId =
    chatBotId ??
    (view.status === "ready"
      ? view.snapshot.missions.find((mission) => mission.id === missionId)?.ownerBotId
      : null);

  const answerer = bots.find((bot) => bot.id === answererId);

  function mentionableConnectors(draft: ComposerEditorValue) {
    if (view.status !== "ready") return [];

    const usable = view.snapshot.mcpServers.filter(
      (item) => item.enabled && item.exposure !== "hidden",
    );

    if (!answerer) return usable;

    const reached = new Set(answerer.mcpServers);

    for (const { mention } of draft.mentions) {
      const { target } = payloadOf(mention);

      if (chatBotId !== null || target.type !== "bot") continue;

      for (const name of bots.find((bot) => bot.id === target.botId)?.mcpServers ?? [])
        reached.add(name);
    }

    return usable.filter((item) => reached.has(item.name));
  }

  const renderMentionIcon = useCallback(
    (mention: ComposerMentionData) => {
      const { target } = payloadOf(mention);

      if (target.type === "pi") return <AgentAvatar avatar={piAvatar} />;
      if (target.type === "bot") return <AgentAvatar avatar={botAvatarById(bots, target.botId)} />;
      if (target.type === "project")
        return (
          <ProjectMentionIcon project={projects.find((item) => item.id === target.projectId)} />
        );

      return mentionIcon(mention);
    },
    [bots, projects],
  );

  function forgeSearch(current: NonNullable<ComposerTrigger>) {
    const results = forgeResults?.scope === forgeScope ? forgeResults : undefined;
    const settled =
      results?.query === current.query.slice(0, forgeQueryLimit) &&
      results.kind === forgeKindOfTrigger(current);

    return { results, settled };
  }

  function menuNotes(current: ComposerTrigger, found: number): ReadonlyArray<string> {
    if (current === null || dismissed === `${current.character}${current.query}`) return [];
    if (current.character === "@" && current.query === "")
      return [
        repositories.length > 0
          ? "Keep typing to find files, folders, issues and pull requests"
          : "Keep typing to find issues and pull requests",
      ];

    if (current.character !== "!" && current.character !== "#") return [];
    const { results, settled } = forgeSearch(current);

    if (!results || !settled) return ["Searching…"];
    if (found > 0 || results.items.length > 0 || results.failed)
      return current.query
        ? results.problems
        : [...results.problems, "Search by title or number, or paste a link"];

    const { request } = forgeCopy(
      forgeKindOf(repositories.map((repository) => repository.provider)) === "gitlab"
        ? "gitlab"
        : "github",
    );

    const sought = current.character === "#" ? "issue or mission" : `issue or ${request}`;

    return [
      current.query
        ? `No ${sought} matches “${ellipsize(current.query, 60)}”`
        : `No ${sought} to show`,
      ...results.problems,
    ];
  }

  function missionItems(query: string, mentioned: ReadonlySet<string>, limit: number) {
    return mentionableMissions
      .map((mission) => ({ mission, mention: missionMention(mission) }))
      .filter(
        ({ mission, mention }) =>
          !mentioned.has(mention.key) && mission.name.toLocaleLowerCase().includes(query),
      )
      .slice(0, limit)
      .map(({ mission, mention }) =>
        mentionItem(
          "Missions",
          <IconChat />,
          mission.workspaces.flatMap((workspace) => workspace.branch ?? []).join(", "),
          "end",
          mention,
        ),
      );
  }

  function menuItems(current: ComposerTrigger, draft: ComposerEditorValue) {
    const mentioned = new Set(draft.mentions.map(({ mention }) => mention.key));
    const items: MenuItem[] = [];

    if (current === null || dismissed === `${current.character}${current.query}`) return items;

    const query = current.query.toLocaleLowerCase();
    const everything = current.character === "@";
    const limit = everything ? mixedResultLimit : resultLimit;

    if (everything) {
      for (const agent of mentionableAgents) {
        const mention = agentMention(agent);

        if (!mentioned.has(mention.key) && mention.label.toLocaleLowerCase().includes(query))
          items.push(
            mentionItem(
              "Agents",
              <AgentAvatarBadge avatar={agent ? botAvatar(agent) : piAvatar} className="size-5" />,
              mention.description ?? "",
              "end",
              mention,
            ),
          );
      }

      for (const repository of repositories) {
        const mention = repositoryMention(repository);

        if (!mentioned.has(mention.key) && repository.name.toLocaleLowerCase().includes(query))
          items.push(
            mentionItem(
              "Repositories",
              <IconKnowledge />,
              repository.repositoryPath,
              "start",
              mention,
            ),
          );
      }

      const entries =
        current.query !== "" && fileResults?.scope === fileScope ? fileResults.files : [];

      for (const kind of ["folder", "file"] as const) {
        const first = items.length;

        for (const entry of entries) {
          if (items.length - first === resultLimit) break;
          const repository = repositories.find((item) => item.id === entry.repositoryId);

          if (entry.kind !== kind || !repository) continue;
          const mention =
            kind === "folder" ? folderMention(entry, repository) : fileMention(entry, repository);

          if (!mentioned.has(mention.key))
            items.push(
              mentionItem(
                kind === "folder" ? "Folders" : "Files",
                kind === "folder" ? <IconFolderOpen /> : <IconFile />,
                `${repository.name}/${entry.path}`,
                "start",
                mention,
              ),
            );
        }
      }

      const first = items.length;

      for (const project of mentionableProjects) {
        if (items.length - first === limit) break;
        const mention = projectMention(project);

        if (!mentioned.has(mention.key) && project.name.toLocaleLowerCase().includes(query))
          items.push(
            mentionItem(
              "Projects",
              <ProjectMentionIcon project={project} />,
              project.repositories.map((repository) => repository.name).join(", "),
              "end",
              mention,
            ),
          );
      }
    }

    if (everything) items.push(...missionItems(query, mentioned, limit));

    if (
      current.character === "/" &&
      rephraseAvailable &&
      "rephrase".startsWith(query) &&
      draft.text.replace(`/${current.query}`, "").trim() !== ""
    )
      items.push({
        key: "action:rephrase",
        group: "Actions",
        icon: <IconEnhance />,
        label: "rephrase",
        description: "Rewrite this prompt with AI",
        truncate: "end",
        mention: null,
      });

    if (everything || current.character === "/") {
      const first = items.length;

      for (const skill of skills) {
        if (everything && items.length - first === limit) break;
        const mention = skillMention(skill);

        if (!mentioned.has(mention.key) && skill.name.toLocaleLowerCase().includes(query))
          items.push(mentionItem("Skills", <IconAi />, skill.description, "end", mention));
      }
    }

    if (everything || current.character === "/") {
      const first = items.length;

      for (const connector of mentionableConnectors(draft)) {
        if (everything && items.length - first === limit) break;
        const mention = connectorMention(connector);

        if (!mentioned.has(mention.key) && connector.name.toLocaleLowerCase().includes(query))
          items.push(
            mentionItem("Connectors", <IconConnector />, connector.description, "end", mention),
          );
      }
    }

    if (forgeQueryOf(current) !== null) {
      const { results, settled } = forgeSearch(current);
      const found = (results?.items ?? []).map((item) => ({ item, mention: foundForgeItem(item) }));
      const requests = found.filter(({ item }) => item.kind === "pull-request");
      const requestGroup =
        requests.length > 0 && requests.every(({ item }) => item.provider === "gitlab")
          ? "Merge requests"
          : "Pull requests";

      const kinds =
        current.character === "#" ? (["issue"] as const) : (["pull-request", "issue"] as const);

      for (const kind of kinds) {
        const first = items.length;

        for (const { item, mention } of found) {
          if (items.length - first === limit) break;

          if (
            item.kind === kind &&
            !mentioned.has(mention.key) &&
            (settled || mention.label.toLocaleLowerCase().includes(query))
          )
            items.push(
              mentionItem(
                kind === "issue" ? "Issues" : requestGroup,
                <ForgeItemIcon item={item} />,
                item.repository,
                "end",
                mention,
              ),
            );
        }
      }
    }

    if (current.character === "#") items.push(...missionItems(query, mentioned, limit));

    return items;
  }

  const items = menuItems(trigger, value);
  const listed = items.length > 0;
  const notes = menuNotes(trigger, items.length);

  const active = Math.max(
    0,
    items.findIndex((item) => item.key === cursor),
  );

  const groups = [...new Set(items.map((item) => item.group))].map((group) => ({
    group,
    entries: items.flatMap((item, index) => (item.group === group ? [{ item, index }] : [])),
  }));

  function choose(item: MenuItem) {
    setNotice(undefined);

    if (item.mention === null) {
      editor.current?.removeTrigger();
      setTimeout(() => void rephrase());

      return;
    }

    editor.current?.insertMention(item.mention);
    editor.current?.focus();
  }

  async function rephrase() {
    const draft = shown.current;

    if (disabled || activeRephrase.current || agentAccountId === null) return;
    if (!draft.text.trim()) {
      setNotice("Write a prompt before rephrasing it.");
      editor.current?.focus();

      return;
    }

    const pending = attachmentIssue(attachments);

    if (pending) {
      setNotice(pending.replace("sending", "rephrasing"));

      return;
    }

    const rephraseId = crypto.randomUUID();
    activeRephrase.current = rephraseId;
    setRephrasing(true);
    setRephrased(null);
    setNotice(undefined);
    document.getElementById(`${id}-rephrase`)?.focus();

    try {
      const result = await desktop.rephrasePrompt({
        rephraseId,
        agentAccountId,
        prompt: draft.text,
        context: promptContext(draft, attachments),
      });

      if (activeRephrase.current !== rephraseId) return;
      onValueChange({
        text: result.prompt,
        mentions: result.mentions.flatMap(({ start, end, source }) => {
          const mention = draft.mentions[source]?.mention;

          return mention ? [{ start, end, mention }] : [];
        }),
      });

      setRephrased(draft);
      setLanded(true);
    } catch (failure) {
      if (activeRephrase.current === rephraseId) setNotice(userMessage(failure));
    } finally {
      if (activeRephrase.current === rephraseId) {
        activeRephrase.current = null;
        setRephrasing(false);
        setRefocused((count) => count + 1);
      }
    }
  }

  function stopRephrasing() {
    const rephraseId = activeRephrase.current;

    if (!rephraseId) return;
    activeRephrase.current = null;
    setRephrasing(false);
    setRefocused((count) => count + 1);
    void desktop.cancelRephrase(rephraseId, serverId).catch(() => undefined);
  }

  function undoRephrase() {
    if (!rephrased) return;
    onValueChange(rephrased);
    setRephrased(null);
    editor.current?.focus();
  }

  function menuKey(key: "ArrowUp" | "ArrowDown" | "Enter" | "Tab" | "Escape") {
    const current = latestTrigger.current;
    const rendered = current === trigger;
    const entries = rendered ? items : menuItems(current, shown.current);

    if (current === null) return false;

    if (entries.length === 0) {
      if (key !== "Escape" || menuNotes(current, 0).length === 0) return false;
      setDismissed(`${current.character}${current.query}`);

      return true;
    }

    const position = rendered ? active : 0;

    if (key === "ArrowDown" || key === "ArrowUp")
      setCursor(
        entries[(position + (key === "ArrowDown" ? 1 : -1) + entries.length) % entries.length]!.key,
      );
    else if (key === "Escape") setDismissed(`${current.character}${current.query}`);
    else choose(entries[position]!);

    return true;
  }

  function stage(entry: ComposerAttachment, file: File) {
    const settle = (patch: Partial<ComposerAttachment>) =>
      onAttachmentsChange((current) =>
        current.map((item) => (item.key === entry.key ? { ...item, ...patch } : item)),
      );

    readBase64(file)
      .then((data) =>
        desktop.stageAttachment({ name: entry.name, mediaType: entry.mediaType, data }, serverId),
      )
      .then(
        (attachment) => settle({ status: "ready", attachment }),
        (failure) => {
          onAttachmentsChange((current) => current.filter((item) => item.key !== entry.key));
          onValueChange(withoutMention(shown.current, attachmentMention(entry).key));
          setNotice(`${entry.name} couldn't be attached. ${userMessage(failure)}`);
        },
      );
  }

  function attach(files: ReadonlyArray<File>) {
    if (disabled || rephrasing || files.length === 0) return;
    const room = attachmentCountLimit - attachments.length;
    const problems: string[] = [];
    const accepted: Array<{ file: File; entry: ComposerAttachment }> = [];

    for (const file of files) {
      const name = (file.name || "attachment").slice(-255);
      const mediaType = file.type || "application/octet-stream";
      const attached = [...attachments, ...accepted.map(({ entry }) => entry)].some(
        (item) => item.name === name && item.size === file.size && item.mediaType === mediaType,
      );

      if (attached) problems.push(`${file.name || "This file"} is already attached.`);
      else if (file.size > attachmentByteLimit)
        problems.push(
          `${file.name || "This file"} is larger than ${formatByteSize(attachmentByteLimit)}.`,
        );
      else if (accepted.length < room)
        accepted.push({
          file,
          entry: {
            key: crypto.randomUUID(),
            name,
            mediaType,
            size: file.size,
            status: "pending",
            attachment: null,
          },
        });
      else if (!problems.includes(`You can attach up to ${attachmentCountLimit} files.`))
        problems.push(`You can attach up to ${attachmentCountLimit} files.`);
    }

    onAttachmentsChange((current) => [...current, ...accepted.map((item) => item.entry)]);
    setNotice(problems.length > 0 ? problems.join(" ") : undefined);

    for (const { entry } of accepted) editor.current?.insertMention(attachmentMention(entry));
    for (const { entry, file } of accepted) stage(entry, file);
  }

  const promptInput = () => document.getElementById(`${id}-prompt`);

  function closeFind(current: Range | undefined) {
    setFindRequest(0);
    promptInput()?.focus();

    if (current)
      window
        .getSelection()
        ?.setBaseAndExtent(
          current.startContainer,
          current.startOffset,
          current.endContainer,
          current.endOffset,
        );
  }

  const issue = error ?? notice;

  return (
    <form
      ref={form}
      aria-label={formLabel}
      className="w-full"
      onSubmit={(event) => {
        event.preventDefault();

        if (disabled || blocked || rephrasing) return;

        const pending = attachmentIssue(attachments);

        if (pending) {
          setNotice(pending);
          editor.current?.focus();

          return;
        }

        playSound("submit");
        onSubmit();
      }}
    >
      <Composer
        onKeyDown={(event) => {
          const inside = event.target instanceof Node && event.currentTarget.contains(event.target);

          if (!inside || !value.text || !isFindShortcut(event)) return;
          event.preventDefault();
          setFindRequest((current) => current + 1);
        }}
        onDragEnter={(event) => {
          if (disabled || rephrasing || !carriesFiles(event.dataTransfer)) return;
          event.preventDefault();
          setDragging(true);
        }}
        onDragOver={(event) => {
          if (disabled || rephrasing || !carriesFiles(event.dataTransfer)) return;
          event.preventDefault();
          event.dataTransfer.dropEffect = "copy";
        }}
        onDragLeave={(event) => {
          const target = event.relatedTarget;

          if (!(target instanceof Node && event.currentTarget.contains(target))) setDragging(false);
        }}
        onDrop={(event) => {
          if (!carriesFiles(event.dataTransfer)) return;
          event.preventDefault();
          setDragging(false);
          attach(Array.from(event.dataTransfer.files));
          editor.current?.focus();
        }}
      >
        {findRequest > 0 && (
          <div className="px-2 pt-2">
            <FindBar
              label="Find in message"
              request={findRequest}
              getTarget={promptInput}
              onClose={closeFind}
            />
          </div>
        )}
        {header}
        <ComposerMenuPopover
          open={listed || notes.length > 0}
          getAnchorRect={() => trigger?.getAnchorRect() ?? null}
        >
          {listed && (
            <ComposerMenu
              id={`${id}-menu`}
              aria-label={trigger ? menuLabels[trigger.character] : undefined}
            >
              {groups.map(({ group, entries }) => (
                <ComposerMenuGroup key={group} label={group}>
                  {entries.map(({ item, index }) => (
                    <ComposerMenuItem
                      key={item.key}
                      id={`${id}-option-${index}`}
                      active={index === active}
                      icon={item.icon}
                      label={item.label}
                      description={item.description}
                      truncate={item.truncate}
                      onClick={() => choose(item)}
                    />
                  ))}
                </ComposerMenuGroup>
              ))}
            </ComposerMenu>
          )}
          {notes.map((note) => (
            <ComposerMenuNote key={note}>{note}</ComposerMenuNote>
          ))}
        </ComposerMenuPopover>
        <ComposerEditor
          ref={editor}
          id={`${id}-prompt`}
          value={value}
          onChange={(next) => {
            if (sameValue(next, shown.current)) return;
            shown.current = next;
            setNotice(undefined);
            setRephrased(null);
            onValueChange(next);
          }}
          onTriggerChange={(next) => {
            latestTrigger.current = next;
            setTrigger(next);
            setCursor(null);

            if (next === null) setDismissed(undefined);
          }}
          onMenuKey={menuKey}
          onSubmit={() => form.current?.requestSubmit()}
          onPasteFiles={attach}
          placeholder={placeholder}
          suggestion={disabled || rephrasing ? undefined : (suggestion ?? undefined)}
          renderMentionIcon={renderMentionIcon}
          disabled={disabled}
          busy={rephrasing}
          autoFocus={autoFocus}
          aria-label={label}
          aria-invalid={!!issue}
          aria-describedby={issue ? `${id}-error` : `${id}-help`}
          aria-expanded={listed}
          aria-controls={listed ? `${id}-menu` : undefined}
          aria-activedescendant={listed ? `${id}-option-${active}` : undefined}
        />
        {issue && (
          <p id={`${id}-error`} role="alert" className="px-4 pb-1 text-sm text-destructive">
            {issue}
          </p>
        )}
        <ComposerFooter>
          <ComposerFooterStart>
            <Tooltip>
              <TooltipTrigger
                render={
                  <ComposerControl
                    icon={<IconAttach />}
                    aria-label="Attach files"
                    disabled={disabled}
                    onClick={() => picker.current?.click()}
                  />
                }
              />
              <TooltipContent>Attach files</TooltipContent>
            </Tooltip>
            {rephraseAvailable && (
              <Tooltip>
                <TooltipTrigger
                  render={
                    <ComposerControl
                      id={`${id}-rephrase`}
                      icon={rephrasing ? <IconStop fill="currentColor" /> : <IconEnhance />}
                      aria-label={rephrasing ? "Stop rephrasing" : "Rephrase prompt"}
                      disabled={!rephrasing && rephraseBlocked}
                      onClick={() => (rephrasing ? stopRephrasing() : void rephrase())}
                      onKeyDown={(event) => {
                        if (event.key === "Escape" && rephrasing) {
                          event.preventDefault();
                          stopRephrasing();
                        }
                      }}
                    />
                  }
                />
                <TooltipContent>
                  {rephrasing ? "Stop rephrasing (Esc)" : "Rephrase prompt with AI"}
                </TooltipContent>
              </Tooltip>
            )}
            {controls}
          </ComposerFooterStart>
          <ComposerFooterEnd>
            {rephrased && !issue && (
              <span className="flex items-center gap-1 ps-1.5 text-sm text-muted-foreground motion-safe:animate-in motion-safe:fade-in-0 motion-safe:zoom-in-95 motion-safe:duration-300 motion-reduce:animate-in motion-reduce:fade-in-0">
                <IconAi aria-hidden="true" className="size-4 text-chart-2" />
                Rephrased
                <Button type="button" variant="ghost" size="sm" onClick={undoRephrase}>
                  Undo
                </Button>
              </span>
            )}
            {contextUsage && <PromptContextUsage usage={contextUsage} />}
            {submit}
          </ComposerFooterEnd>
        </ComposerFooter>
        <ComposerWave state={rephrasing ? "working" : landed ? "landed" : "idle"} />
        <ComposerDropOverlay visible={dragging} />
      </Composer>
      <input
        ref={picker}
        type="file"
        multiple
        hidden
        tabIndex={-1}
        aria-hidden
        onChange={(event) => {
          attach(Array.from(event.currentTarget.files ?? []));
          event.currentTarget.value = "";
          editor.current?.focus();
        }}
      />
      <p id={`${id}-help`} className="sr-only">
        {`Type @ to mention an agent, a project, a mission, a skill, a connector, an issue or a pull request${repositories.length > 0 ? ", or a repository, folder or file" : ""}. To search one kind, type # for issues and missions, ! for issues and pull requests, or / for skills and connectors. Attach files with the paperclip button, by dropping them, or by pasting them. Enter to send, Shift+Enter for a new line.${repositories.length > 0 ? "" : " You can add repositories to this Project in Settings."}`}
        {suggestion && !value.text && " Press Tab to use the suggested message."}
        {rephraseAvailable &&
          " Type /rephrase or use the Rephrase button to rewrite your prompt with AI."}
      </p>
      <p role="status" className="sr-only">
        {rephrasing
          ? "Rephrasing your prompt…"
          : notes.length > 0
            ? notes.join(" ")
            : rephrased
              ? "Prompt rephrased."
              : ""}
      </p>
    </form>
  );
}
