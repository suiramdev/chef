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
} from "@chef/domain";
import type { PromptContext } from "@chef/protocol";
import {
  ComposerMenuGroup,
  ComposerMenuItem,
  type ComposerMentionData,
  type ComposerSubmitProps,
  type ComposerVoiceSpeaker,
} from "@chef/ui/components/composer";
import {
  ComposerEditor,
  type ComposerEditorHandle,
  type ComposerEditorValue,
  type ComposerTrigger,
} from "@chef/ui/components/composer-editor";
import { Dialog } from "@chef/ui/components/dialog";
import { ForgeItemIcon } from "@chef/ui/components/forge-item-icon";
import { IconAi } from "@pixilui/icons/react/ai";
import { IconChat } from "@pixilui/icons/react/chat";
import { IconConnector } from "@pixilui/icons/react/connector";
import { IconEnhance } from "@pixilui/icons/react/enhance";
import { IconFile } from "@pixilui/icons/react/file";
import { IconFolderOpen } from "@pixilui/icons/react/folder-open";
import { IconKnowledge } from "@pixilui/icons/react/knowledge";
import { useNavigate } from "@tanstack/react-router";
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
import { toast } from "sonner";

import { desktop, useDesktopState, userMessage } from "../api";
import { playSound } from "../lib/sound";
import { useVoice, type VoiceConversation, type VoiceState } from "../lib/voice";
import { PluginPartIcon, pressPluginButton, usePluginHost } from "../plugins";
import { AgentAvatar, AgentAvatarBadge, botAvatarById } from "./agent-avatar";
import { FindBar, isFindShortcut } from "./find";
import { ImageDialogContent } from "./image-dialog";
import { type FileOpener, useMentionOpener } from "./mention-opener";
import {
  AttachButtonView,
  ComposerButtonView,
  DictateButtonView,
  EndConversationButtonView,
  MuteButtonView,
  ProjectMentionIconView,
  PromptComposerView,
  PromptContextUsageView,
  PromptMenuView,
  PromptSubmitView,
  RephraseButtonView,
  RephrasedNoteView,
  StartConversationButtonView,
  VoiceStatusView,
} from "./prompt-composer-view";

export type ComposerAttachment = {
  key: string;
  name: string;
  mediaType: string;
  size: number;
  file: File;
  status: "pending" | "ready";
  attachment: MessageAttachment | null;
};

export type PromptComposerHandle = { focus(): void; focusEnd(): void };

export type BackgroundSend = {
  send(value: ComposerEditorValue, attachments: ReadonlyArray<ComposerAttachment>): Promise<void>;
  onValueChange: Dispatch<SetStateAction<ComposerEditorValue>>;
};

export const noAttachments: ReadonlyArray<ComposerAttachment> = [];

export const emptyComposerValue: ComposerEditorValue = { text: "", mentions: [] };

const voiceSpeakers = {
  idle: "none",
  preparing: "none",
  dictating: "you",
  finishing: "waiting",
  listening: "waiting",
  hearing: "you",
  working: "none",
  speaking: "agent",
} as const satisfies Record<VoiceState, ComposerVoiceSpeaker>;

const noBots: ReadonlyArray<Bot> = [];
const noProjects: ReadonlyArray<Project> = [];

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
  spoken?: PromptContext["spoken"],
): PromptContext {
  return {
    spoken,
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
  return withoutMentions(value, (mention) => payloadOf(mention).target.type !== "assistant");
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

function withText(value: ComposerEditorValue, text: string): ComposerEditorValue {
  const shorter = Math.min(value.text.length, text.length);
  let start = 0;
  let end = 0;

  while (start < shorter && value.text[start] === text[start]) start++;

  while (end < shorter - start && value.text.at(-1 - end) === text.at(-1 - end)) end++;

  const shift = text.length - value.text.length;

  return {
    text,
    mentions: value.mentions.flatMap((item) => {
      if (item.end <= start) return [item];

      return item.start >= value.text.length - end
        ? [{ ...item, start: item.start + shift, end: item.end + shift }]
        : [];
    }),
  };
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
  return <PromptSubmitView {...props} />;
}

function AttachedImage({ image, onClose }: { image: ComposerAttachment | null; onClose(): void }) {
  const [shown, setShown] = useState<ComposerAttachment | null>(null);
  const [src, setSrc] = useState<string>();
  const file = shown?.file;

  if (image && image !== shown) setShown(image);

  useEffect(() => {
    if (!file) return;
    const url = URL.createObjectURL(file);
    setSrc(url);

    return () => URL.revokeObjectURL(url);
  }, [file]);

  return (
    <Dialog open={image !== null} onOpenChange={(open) => !open && onClose()}>
      {shown && (
        <ImageDialogContent title={shown.name} description={formatByteSize(shown.size)} src={src} />
      )}
    </Dialog>
  );
}

async function sendAway({
  draft,
  attachments,
  rewriting,
  background,
  onAttachmentsChange,
}: {
  draft: ComposerEditorValue;
  attachments: ReadonlyArray<ComposerAttachment>;
  rewriting: Promise<ComposerEditorValue>;
  background: BackgroundSend;
  onAttachmentsChange: Dispatch<SetStateAction<ReadonlyArray<ComposerAttachment>>>;
}) {
  const progress = toast.loading("Rephrasing your message, then sending it");
  const message = await rewriting.catch(() => draft);

  await background.send(message, attachments).then(
    () => toast.dismiss(progress),
    (failure) => {
      background.onValueChange((current) => (current.text.trim() ? current : draft));
      onAttachmentsChange((current) => (current.length > 0 ? current : attachments));
      toast.error("Your message wasn't sent", {
        id: progress,
        description: userMessage(failure),
        action: {
          label: "Copy message",
          onClick: () => void navigator.clipboard.writeText(draft.text),
        },
      });
    },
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
  fileOpener,
  onSubmit,
  background,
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
  conversation = null,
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
  fileOpener?: FileOpener;
  onSubmit(): void;
  background?: BackgroundSend;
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
  conversation?: VoiceConversation | null;
  submit: ReactNode;
}) {
  const id = useId();
  const { view, server } = useDesktopState();
  const serverId = server?.id;
  const form = useRef<HTMLFormElement>(null);
  const editor = useRef<ComposerEditorHandle>(null);
  const activeRephrase = useRef<string | null>(null);
  const [rephrasing, setRephrasing] = useState(false);
  const sendsRephrased = useRef(false);
  const continueAway = useRef<(() => void) | null>(null);
  const settledText = useRef<string | null>(null);
  const [submitRephrased, setSubmitRephrased] = useState(false);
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
      if (!activeRephrase.current || !continueAway.current) return;
      activeRephrase.current = null;
      setRephrasing(false);
      continueAway.current();
    },
    [],
  );

  useEffect(
    () => () => {
      const rephraseId = activeRephrase.current;
      activeRephrase.current = null;
      setRephrasing(false);
      setRephrased(null);

      if (!rephraseId) return;
      void desktop.cancelRephrase(rephraseId, serverId).catch(() => undefined);

      if (sendsRephrased.current)
        toast.error("Your message wasn't sent, because rephrasing was interrupted. Send it again.");
    },
    [serverId, missionId, chatBotId],
  );

  useEffect(() => {
    if (!submitRephrased) return;
    setSubmitRephrased(false);
    settledText.current = shown.current.text;
    form.current?.requestSubmit();
  }, [submitRephrased]);

  useEffect(() => {
    if (!landed) return;
    const timer = setTimeout(() => setLanded(false), 1000);

    return () => clearTimeout(timer);
  }, [landed]);

  const navigate = useNavigate();
  const [submitAfterVoice, setSubmitAfterVoice] = useState(false);
  const voice = useVoice({
    conversation,
    startDictation: () => {
      setRephrased(null);

      return editor.current!.dictate();
    },
    onSetup: () =>
      toast("Voice isn't set up yet", {
        description: "Download the voice models, or connect a speech server.",
        action: { label: "Set up", onClick: () => void navigate({ to: "/settings/voice" }) },
      }),
    onProblem: setNotice,
  });

  const dictating = voice.state === "dictating" || voice.state === "finishing";
  const conversing = voice.state !== "idle" && !dictating;
  const voiceWas = useRef(voice.state);

  useEffect(() => {
    const before = voiceWas.current;

    voiceWas.current = voice.state;

    if (before === "idle" && conversing) document.getElementById(`${id}-end`)?.focus();
    if (before !== "idle" && voice.state === "idle") editor.current?.focus();
  }, [voice.state, conversing, id]);

  useEffect(() => {
    if (!submitAfterVoice || voice.state !== "idle") return;
    setSubmitAfterVoice(false);
    form.current?.requestSubmit();
  }, [submitAfterVoice, voice.state]);

  const conversationText = () => {
    const name = conversation?.name ?? "the agent";

    if (voice.state === "hearing") return { text: voice.text, muted: false };
    if (voice.state === "speaking") return { text: "", muted: false };
    if (voice.state === "working")
      return { text: conversation?.activity ?? "Keep talking to add something", muted: true };

    return {
      text: voice.muted ? "Your microphone is off" : `Say something to ${name}`,
      muted: true,
    };
  };

  const listeningLabel = voice.muted ? "Muted" : voice.preparing ? "Getting ready" : "Listening";
  const answererLabel = conversation?.name ?? "The agent";
  const voiceStatus = {
    idle: "",
    preparing: listeningLabel,
    dictating: listeningLabel,
    finishing: "Finishing",
    listening: listeningLabel,
    hearing: listeningLabel,
    working: `${answererLabel} is working`,
    speaking: `${answererLabel} is speaking`,
  }[voice.state];

  const pluginButtons = usePluginHost((state) => state.additions.buttons.composer);
  const pluginDraft = {
    get text() {
      return shown.current.text;
    },
    setText(text: string) {
      const next = withText(shown.current, text);

      shown.current = next;
      editor.current?.setValue(next);
      setRephrased(null);
      onValueChange(next);
      setRefocused((count) => count + 1);
    },
  };

  const rephraseAvailable =
    view.status === "ready" && view.snapshot.rephraseSettings.enabled && agentAccountId !== null;

  const rephraseAutomatic =
    rephraseAvailable && view.status === "ready" && view.snapshot.rephraseSettings.automatic;

  const rephraseBlocked = disabled || rephrasing || dictating || !value.text.trim();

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
  const bots = view.status === "ready" ? view.snapshot.bots : noBots;
  const chatBot = bots.find((bot) => bot.id === chatBotId);
  const attached = (project: Project) =>
    chatBot !== undefined && botAvailableIn(chatBot, project.id);

  const mentionableProjects = projects
    .filter((project) => project.archivedAt === null && project.id !== projectId)
    .toSorted((a, b) => Number(attached(b)) - Number(attached(a)));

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

      if (target.type === "bot") return <AgentAvatar avatar={botAvatarById(bots, target.botId)} />;
      if (target.type === "project")
        return (
          <ProjectMentionIconView
            image={projects.find((item) => item.id === target.projectId)?.image}
          />
        );

      return mentionIcon(mention);
    },
    [bots, projects],
  );

  const [viewedImage, setViewedImage] = useState<ComposerAttachment | null>(null);

  const attachmentOpener = useCallback(
    (key: string) => {
      const image = attachments.find(
        (item) => item.key === key && item.mediaType.startsWith("image/"),
      );

      return image && (() => setViewedImage(image));
    },
    [attachments],
  );

  const mentionOpener = useMentionOpener({ attachmentOpener, fileOpener });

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
              <AgentAvatarBadge avatar={botAvatar(agent)} className="size-5" />,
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
              <ProjectMentionIconView image={project.image} />,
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

  async function rephrase(send = false) {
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
    sendsRephrased.current = send;
    setRephrasing(true);
    setRephrased(null);
    setNotice(undefined);
    document.getElementById(`${id}-rephrase`)?.focus();

    const rewriting = desktop
      .rephrasePrompt({
        rephraseId,
        agentAccountId,
        prompt: draft.text,
        context: promptContext(draft, attachments),
      })
      .then((result): ComposerEditorValue => ({
        text: result.prompt,
        mentions: result.mentions.flatMap(({ start, end, source }) => {
          const mention = draft.mentions[source]?.mention;

          return mention ? [{ start, end, mention }] : [];
        }),
      }));

    continueAway.current =
      send && background
        ? () => {
            background.onValueChange(emptyComposerValue);
            onAttachmentsChange(noAttachments);
            void sendAway({ draft, attachments, rewriting, background, onAttachmentsChange });
          }
        : null;

    try {
      const result = await rewriting;

      if (activeRephrase.current !== rephraseId) return;
      onValueChange(result);
      settledText.current = result.text;
      setRephrased(draft);
      setLanded(true);
      setSubmitRephrased(send);
    } catch (failure) {
      if (activeRephrase.current === rephraseId) {
        settledText.current = draft.text;
        setNotice(
          send
            ? `${userMessage(failure)} Or send your message again to send it as you wrote it.`
            : userMessage(failure),
        );
      }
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
    settledText.current = shown.current.text;
    setRephrasing(false);
    setRefocused((count) => count + 1);
    void desktop.cancelRephrase(rephraseId, serverId).catch(() => undefined);
  }

  function undoRephrase() {
    if (!rephrased) return;
    settledText.current = rephrased.text;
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
            file,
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
    <>
      <PromptComposerView
        id={id}
        ref={form}
        formLabel={formLabel}
        onSubmit={(event) => {
          event.preventDefault();

          if (disabled || blocked || rephrasing || conversing) return;

          if (dictating) {
            setSubmitAfterVoice(true);
            void voice.finishDictation();

            return;
          }

          const pending = attachmentIssue(attachments);

          if (pending) {
            setNotice(pending);
            editor.current?.focus();

            return;
          }

          const { text } = shown.current;

          if (rephraseAutomatic && text.trim() && text !== settledText.current) {
            void rephrase(true);

            return;
          }

          playSound("submit");
          onSubmit();
        }}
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
        find={
          findRequest > 0 && (
            <FindBar
              label="Find in message"
              request={findRequest}
              getTarget={promptInput}
              onClose={closeFind}
            />
          )
        }
        header={header}
        menu={
          <PromptMenuView
            id={`${id}-menu`}
            label={trigger ? menuLabels[trigger.character] : undefined}
            notes={notes}
            getAnchorRect={() => trigger?.getAnchorRect() ?? null}
          >
            {listed &&
              groups.map(({ group, entries }) => (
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
          </PromptMenuView>
        }
        editor={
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
            mentionOpener={mentionOpener}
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
        }
        issue={issue}
        actions={
          conversing ? (
            <MuteButtonView muted={voice.muted} onToggle={voice.toggleMute} />
          ) : (
            <>
              <AttachButtonView disabled={disabled} onAttach={() => picker.current?.click()} />
              {rephraseAvailable && (
                <RephraseButtonView
                  id={`${id}-rephrase`}
                  rephrasing={rephrasing}
                  disabled={rephraseBlocked}
                  onRephrase={() => void rephrase()}
                  onStop={stopRephrasing}
                />
              )}
              {pluginButtons.map((button) => (
                <ComposerButtonView
                  key={button.key}
                  label={button.label}
                  icon={<PluginPartIcon part={button} className="size-3.5" />}
                  disabled={disabled || rephrasing}
                  onClick={() =>
                    pressPluginButton(button, {
                      draft: pluginDraft,
                      projectId,
                      missionId,
                      agentId: chatBotId,
                    })
                  }
                />
              ))}
              {controls}
            </>
          )
        }
        end={
          conversing ? (
            <>
              <VoiceStatusView>{voiceStatus}</VoiceStatusView>
              <EndConversationButtonView id={`${id}-end`} onEnd={voice.end} />
            </>
          ) : (
            <>
              <VoiceStatusView>{voiceStatus}</VoiceStatusView>
              {rephrased && !issue && <RephrasedNoteView onUndo={undoRephrase} />}
              {contextUsage && (
                <PromptContextUsageView
                  usedTokens={contextUsage.usedTokens}
                  contextWindow={contextUsage.contextWindow}
                />
              )}
              <DictateButtonView
                dictating={voice.state === "dictating"}
                disabled={disabled || rephrasing || voice.state === "finishing"}
                onDictate={voice.dictate}
                onFinish={() => void voice.finishDictation()}
              />
              {conversation && !dictating && (
                <StartConversationButtonView
                  disabled={disabled || blocked || rephrasing}
                  onStart={voice.converse}
                />
              )}
              {submit}
            </>
          )
        }
        wave={rephrasing ? "working" : landed ? "landed" : "idle"}
        voice={voiceSpeakers[voice.state]}
        voiceLevel={voice.level}
        conversation={conversing ? conversationText().text : undefined}
        conversationMuted={conversing && conversationText().muted}
        dragging={dragging}
        pickerRef={picker}
        onPick={(event) => {
          attach(Array.from(event.currentTarget.files ?? []));
          event.currentTarget.value = "";
          editor.current?.focus();
        }}
        hasRepositories={repositories.length > 0}
        suggesting={Boolean(suggestion && !value.text)}
        rephraseAvailable={rephraseAvailable}
        status={
          rephrasing
            ? "Rephrasing your prompt…"
            : notes.length > 0
              ? notes.join(" ")
              : rephrased
                ? "Prompt rephrased."
                : ""
        }
      />
      <AttachedImage image={viewedImage} onClose={() => setViewedImage(null)} />
    </>
  );
}
