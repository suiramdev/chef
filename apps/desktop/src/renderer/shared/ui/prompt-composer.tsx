import { IconFileBend } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconFileBend";
import { IconFileText } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconFileText";
import { IconFolder1 } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconFolder1";
import { IconPaperclip2 } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconPaperclip2";
import { IconSparklesTwo } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconSparklesTwo";
import {
  attachmentByteLimit,
  attachmentCountLimit,
  type FileReference,
  type MessageAttachment,
  type Repository,
  type Skill,
} from "@chef/domain";
import type { PromptContext } from "@chef/protocol";
import {
  Composer,
  ComposerChip,
  ComposerContext,
  ComposerControl,
  ComposerDropOverlay,
  ComposerFooter,
  ComposerFooterEnd,
  ComposerFooterStart,
  ComposerInput,
  ComposerMenu,
  ComposerMenuGroup,
  ComposerMenuItem,
  ComposerSubmit,
  type ComposerSubmitProps,
} from "@chef/ui/components/composer";
import { Tooltip, TooltipContent, TooltipTrigger } from "@chef/ui/components/tooltip";
import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type Dispatch,
  type ReactNode,
  type SetStateAction,
} from "react";

import { desktop, userMessage } from "../api";
import { formatByteSize } from "../lib/format-bytes";

export type ComposerAttachment = {
  key: string;
  name: string;
  mediaType: string;
  size: number;
  preview: string | null;
  status: "pending" | "ready" | "error";
  error: string | null;
  attachment: MessageAttachment | null;
};

export type PromptContextDraft = {
  repositoryIds: ReadonlyArray<string>;
  files: ReadonlyArray<FileReference>;
  skill: Skill | null;
  attachments: ReadonlyArray<ComposerAttachment>;
};

export const emptyPromptContext: PromptContextDraft = {
  repositoryIds: [],
  files: [],
  skill: null,
  attachments: [],
};

export function promptContext(draft: PromptContextDraft): PromptContext {
  return {
    repositoryIds: [...draft.repositoryIds],
    files: [...draft.files],
    skill: draft.skill?.name ?? null,
    attachmentIds: draft.attachments.flatMap((item) =>
      item.status === "ready" && item.attachment ? [item.attachment.id] : [],
    ),
  };
}

export function projectIndependentContext(draft: PromptContextDraft): PromptContextDraft {
  return {
    repositoryIds: [],
    files: [],
    skill: draft.skill?.scope === "user" ? draft.skill : null,
    attachments: draft.attachments,
  };
}

function contextIssue(draft: PromptContextDraft) {
  if (draft.attachments.some((item) => item.status === "pending"))
    return "Wait for attachments to finish uploading before sending.";

  if (draft.attachments.some((item) => item.status === "error"))
    return "Remove the attachments that couldn't be attached before sending.";

  return undefined;
}

function withoutLast(draft: PromptContextDraft): PromptContextDraft {
  if (draft.attachments.length > 0)
    return { ...draft, attachments: draft.attachments.slice(0, -1) };

  if (draft.skill) return { ...draft, skill: null };
  if (draft.files.length > 0) return { ...draft, files: draft.files.slice(0, -1) };

  return { ...draft, repositoryIds: draft.repositoryIds.slice(0, -1) };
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

type Trigger = { kind: "mention" | "skill"; start: number; end: number; query: string };

function findTrigger(text: string, caret: number): Trigger | undefined {
  const before = text.slice(0, caret);
  const skill = /(?:^|\s)\/([^\s/]*)$/.exec(before);

  if (skill)
    return { kind: "skill", start: caret - skill[1]!.length - 1, end: caret, query: skill[1]! };

  const mention = /(?:^|\s)@([^\s@]*)$/.exec(before);

  if (mention)
    return {
      kind: "mention",
      start: caret - mention[1]!.length - 1,
      end: caret,
      query: mention[1]!,
    };

  return undefined;
}

type MenuItem = {
  key: string;
  group: "Repositories" | "Files" | "Skills";
  icon: ReactNode;
  label: string;
  description: string;
  truncate: "start" | "end";
  add(): void;
};

const fileResultLimit = 8;

export function PromptSubmit(props: ComposerSubmitProps) {
  return (
    <Tooltip>
      <TooltipTrigger render={<ComposerSubmit {...props} />} />
      <TooltipContent>{props.label}</TooltipContent>
    </Tooltip>
  );
}

export function PromptComposer({
  value,
  onValueChange,
  context,
  onContextChange,
  projectId,
  threadId,
  agentAccountId,
  repositories,
  onSubmit,
  formLabel,
  label,
  placeholder,
  rows,
  disabled = false,
  blocked = false,
  error,
  autoFocus = false,
  inputRef,
  controls,
  submit,
}: {
  value: string;
  onValueChange(value: string): void;
  context: PromptContextDraft;
  onContextChange: Dispatch<SetStateAction<PromptContextDraft>>;
  projectId: string | null;
  threadId: string | null;
  agentAccountId: string | null;
  repositories: ReadonlyArray<Repository>;
  onSubmit(): void;
  formLabel: string;
  label: string;
  placeholder: string;
  rows: number;
  disabled?: boolean;
  blocked?: boolean;
  error?: string;
  autoFocus?: boolean;
  inputRef?: (element: HTMLTextAreaElement | null) => void;
  controls?: ReactNode;
  submit: ReactNode;
}) {
  const id = useId();
  const input = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const caret = useRef<number | null>(null);
  const previews = useRef(new Set<string>());
  const [trigger, setTrigger] = useState<Trigger>();
  const [cursor, setCursor] = useState(0);
  const [notice, setNotice] = useState<string>();
  const [dragging, setDragging] = useState(false);
  const [fileResults, setFileResults] = useState<{
    scope: string;
    files: ReadonlyArray<FileReference>;
  }>();

  const [skillResults, setSkillResults] = useState<{
    scope: string;
    skills: ReadonlyArray<Skill>;
  }>();

  const fileQuery = trigger?.kind === "mention" ? trigger.query : "";
  const fileScope = `${projectId}:${threadId}`;
  const skillScope = `${projectId}:${threadId}:${agentAccountId}`;

  useEffect(() => {
    if (autoFocus) input.current?.focus({ preventScroll: true });
  }, [autoFocus]);

  useLayoutEffect(() => {
    if (caret.current === null) return;
    input.current?.setSelectionRange(caret.current, caret.current);
    caret.current = null;
  });

  useEffect(() => {
    if (projectId === null || fileQuery === "") return;
    let current = true;
    const timer = setTimeout(() => {
      desktop.searchFiles({ projectId, threadId, query: fileQuery }).then(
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
  }, [projectId, threadId, fileQuery, fileScope]);

  useEffect(() => {
    if (projectId === null || agentAccountId === null) return;
    let current = true;

    desktop.listSkills({ projectId, threadId, agentAccountId }).then(
      (skills) => {
        if (current) setSkillResults({ scope: skillScope, skills });
      },
      () => {
        if (current) setSkillResults({ scope: skillScope, skills: [] });
      },
    );

    return () => {
      current = false;
    };
  }, [projectId, threadId, agentAccountId, skillScope]);

  useEffect(() => {
    const current = new Set(context.attachments.flatMap((item) => item.preview ?? []));

    for (const url of previews.current) if (!current.has(url)) URL.revokeObjectURL(url);
    previews.current = current;
  }, [context.attachments]);

  useEffect(
    () => () => {
      for (const url of previews.current) URL.revokeObjectURL(url);
      previews.current = new Set();
    },
    [],
  );

  const items: MenuItem[] = [];

  if (trigger?.kind === "mention") {
    const query = trigger.query.toLocaleLowerCase();

    for (const repository of repositories)
      if (
        !context.repositoryIds.includes(repository.id) &&
        repository.name.toLocaleLowerCase().includes(query)
      )
        items.push({
          key: `repository:${repository.id}`,
          group: "Repositories",
          icon: <IconFolder1 />,
          label: repository.name,
          description: repository.repositoryPath,
          truncate: "start",
          add: () =>
            onContextChange((current) =>
              current.repositoryIds.includes(repository.id)
                ? current
                : { ...current, repositoryIds: [...current.repositoryIds, repository.id] },
            ),
        });

    const files = fileQuery !== "" && fileResults?.scope === fileScope ? fileResults.files : [];
    const firstFile = items.length;

    for (const file of files) {
      if (items.length - firstFile === fileResultLimit) break;
      const repository = repositories.find((item) => item.id === file.repositoryId);

      if (
        !repository ||
        context.files.some(
          (item) => item.repositoryId === file.repositoryId && item.path === file.path,
        )
      )
        continue;

      items.push({
        key: `file:${file.repositoryId}:${file.path}`,
        group: "Files",
        icon: <IconFileText />,
        label: file.path.slice(file.path.lastIndexOf("/") + 1),
        description: `${repository.name}/${file.path}`,
        truncate: "start",
        add: () =>
          onContextChange((current) =>
            current.files.some(
              (item) => item.repositoryId === file.repositoryId && item.path === file.path,
            )
              ? current
              : { ...current, files: [...current.files, file] },
          ),
      });
    }
  }

  if (trigger?.kind === "skill" && skillResults?.scope === skillScope) {
    const query = trigger.query.toLocaleLowerCase();

    for (const skill of skillResults.skills)
      if (skill.name !== context.skill?.name && skill.name.toLocaleLowerCase().includes(query))
        items.push({
          key: `skill:${skill.scope}:${skill.name}`,
          group: "Skills",
          icon: <IconSparklesTwo />,
          label: skill.name,
          description: skill.description,
          truncate: "end",
          add: () =>
            onContextChange((current) =>
              current.skill?.name === skill.name ? current : { ...current, skill },
            ),
        });
  }

  const listed = trigger !== undefined && items.length > 0;
  const active = Math.min(cursor, Math.max(0, items.length - 1));
  const groups = (["Repositories", "Files", "Skills"] as const).flatMap((group) => {
    const entries = items.flatMap((item, index) => (item.group === group ? [{ item, index }] : []));

    return entries.length > 0 ? [{ group, entries }] : [];
  });

  function inspectTrigger(text: string, position: number) {
    setTrigger(findTrigger(text, position));
    setCursor(0);
  }

  function choose(item: MenuItem) {
    if (!trigger) return;
    caret.current = trigger.start;
    onValueChange(value.slice(0, trigger.start) + value.slice(trigger.end));
    setNotice(undefined);
    item.add();
    setTrigger(undefined);
    input.current?.focus();
  }

  function stage(entry: ComposerAttachment, file: File) {
    const settle = (patch: Partial<ComposerAttachment>) =>
      onContextChange((current) => ({
        ...current,
        attachments: current.attachments.map((item) =>
          item.key === entry.key ? { ...item, ...patch } : item,
        ),
      }));

    readBase64(file)
      .then((data) =>
        desktop.stageAttachment({ name: entry.name, mediaType: entry.mediaType, data }),
      )
      .then(
        (attachment) => settle({ status: "ready", attachment }),
        (failure) => settle({ status: "error", error: userMessage(failure) }),
      );
  }

  function attach(files: ReadonlyArray<File>) {
    if (disabled || files.length === 0) return;
    const room = attachmentCountLimit - context.attachments.length;
    const problems: string[] = [];
    const accepted: File[] = [];

    for (const file of files) {
      if (file.size > attachmentByteLimit)
        problems.push(
          `${file.name || "This file"} is larger than ${formatByteSize(attachmentByteLimit)}.`,
        );
      else if (accepted.length < room) accepted.push(file);
      else if (!problems.includes(`You can attach up to ${attachmentCountLimit} files.`))
        problems.push(`You can attach up to ${attachmentCountLimit} files.`);
    }

    const entries = accepted.map((file) => ({
      file,
      entry: {
        key: crypto.randomUUID(),
        name: (file.name || "attachment").slice(-255),
        mediaType: file.type || "application/octet-stream",
        size: file.size,
        preview: file.type.startsWith("image/") ? URL.createObjectURL(file) : null,
        status: "pending",
        error: null,
        attachment: null,
      } satisfies ComposerAttachment,
    }));

    onContextChange((current) => ({
      ...current,
      attachments: [...current.attachments, ...entries.map((item) => item.entry)],
    }));

    setNotice(problems.length > 0 ? problems.join(" ") : undefined);

    for (const { entry, file } of entries) stage(entry, file);
  }

  function removal(label: string, update: (current: PromptContextDraft) => PromptContextDraft) {
    if (disabled) return {};

    return {
      removeLabel: label,
      onRemove: () => {
        setNotice(undefined);
        onContextChange(update);
        input.current?.focus();
      },
    };
  }

  const issue = error ?? notice;
  const contextual =
    context.repositoryIds.length > 0 ||
    context.files.length > 0 ||
    context.skill !== null ||
    context.attachments.length > 0;

  return (
    <form
      aria-label={formLabel}
      className="w-full"
      onSubmit={(event) => {
        event.preventDefault();

        if (disabled || blocked) return;

        const pending = contextIssue(context);

        if (pending) {
          setNotice(pending);
          input.current?.focus();

          return;
        }

        onSubmit();
      }}
    >
      <Composer
        onDragEnter={(event) => {
          if (disabled || !carriesFiles(event.dataTransfer)) return;
          event.preventDefault();
          setDragging(true);
        }}
        onDragOver={(event) => {
          if (disabled || !carriesFiles(event.dataTransfer)) return;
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
          input.current?.focus();
        }}
      >
        {contextual && (
          <ComposerContext aria-label="Message context">
            {context.repositoryIds.map((repositoryId) => {
              const repository = repositories.find((item) => item.id === repositoryId);
              const name = repository?.name ?? "Unavailable repository";

              return (
                <ComposerChip
                  key={repositoryId}
                  icon={<IconFolder1 />}
                  title={name}
                  description={repository?.repositoryPath}
                  {...removal(`Remove repository ${name}`, (current) => ({
                    ...current,
                    repositoryIds: current.repositoryIds.filter((item) => item !== repositoryId),
                  }))}
                >
                  {name}
                </ComposerChip>
              );
            })}
            {context.files.map((file) => {
              const repository = repositories.find((item) => item.id === file.repositoryId);

              return (
                <ComposerChip
                  key={`${file.repositoryId}:${file.path}`}
                  icon={<IconFileText />}
                  title={file.path}
                  description={repository?.name}
                  {...removal(`Remove file ${file.path}`, (current) => ({
                    ...current,
                    files: current.files.filter(
                      (item) => item.repositoryId !== file.repositoryId || item.path !== file.path,
                    ),
                  }))}
                >
                  {file.path.slice(file.path.lastIndexOf("/") + 1)}
                </ComposerChip>
              );
            })}
            {context.skill && (
              <ComposerChip
                icon={<IconSparklesTwo />}
                title={`Skill: ${context.skill.name}`}
                description={context.skill.description}
                {...removal(`Remove skill ${context.skill.name}`, (current) => ({
                  ...current,
                  skill: null,
                }))}
              >
                {context.skill.name}
              </ComposerChip>
            )}
            {context.attachments.map((item) => (
              <ComposerChip
                key={item.key}
                icon={<IconFileBend />}
                thumbnail={item.preview ?? undefined}
                status={item.status === "ready" ? undefined : item.status}
                title={item.name}
                description={
                  item.status === "error"
                    ? item.error
                    : item.status === "pending"
                      ? `Attaching · ${formatByteSize(item.size)}`
                      : formatByteSize(item.size)
                }
                {...removal(`Remove attachment ${item.name}`, (current) => ({
                  ...current,
                  attachments: current.attachments.filter((entry) => entry.key !== item.key),
                }))}
              >
                {item.preview ? item.name : `${item.name} · ${formatByteSize(item.size)}`}
              </ComposerChip>
            ))}
          </ComposerContext>
        )}
        {listed && (
          <ComposerMenu
            id={`${id}-menu`}
            aria-label={trigger.kind === "skill" ? "Skills" : "Context suggestions"}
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
        <label htmlFor={`${id}-prompt`} className="sr-only">
          {label}
        </label>
        <ComposerInput
          id={`${id}-prompt`}
          name="prompt"
          ref={(element) => {
            input.current = element;
            inputRef?.(element);
          }}
          autoComplete="off"
          rows={rows}
          value={value}
          disabled={disabled}
          placeholder={placeholder}
          aria-invalid={!!issue}
          aria-describedby={issue ? `${id}-error` : `${id}-help`}
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={listed}
          aria-controls={listed ? `${id}-menu` : undefined}
          aria-activedescendant={listed ? `${id}-option-${active}` : undefined}
          onChange={(event) => {
            setNotice(undefined);
            onValueChange(event.target.value);
            inspectTrigger(event.target.value, event.target.selectionStart);
          }}
          onFocus={(event) => {
            if (event.currentTarget.selectionStart === event.currentTarget.selectionEnd)
              inspectTrigger(event.currentTarget.value, event.currentTarget.selectionStart);
          }}
          onClick={(event) => {
            if (event.currentTarget.selectionStart === event.currentTarget.selectionEnd)
              inspectTrigger(event.currentTarget.value, event.currentTarget.selectionStart);
          }}
          onSelect={(event) => {
            const { value: text, selectionStart, selectionEnd } = event.currentTarget;

            if (selectionStart !== selectionEnd) setTrigger(undefined);
            else if (trigger?.end !== selectionStart) inspectTrigger(text, selectionStart);
          }}
          onBlur={() => setTrigger(undefined)}
          onPaste={(event) => {
            const images = Array.from(event.clipboardData.files).filter((file) =>
              file.type.startsWith("image/"),
            );

            if (images.length === 0 || disabled) return;
            if (!event.clipboardData.types.includes("text/plain")) event.preventDefault();
            attach(images);
          }}
          onKeyDown={(event) => {
            if (
              event.nativeEvent.isComposing ||
              event.nativeEvent.keyCode === 229 ||
              event.defaultPrevented
            )
              return;

            const modified = event.shiftKey || event.metaKey || event.ctrlKey || event.altKey;

            if (listed && !modified) {
              if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                event.preventDefault();
                setCursor(
                  (active + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length,
                );

                return;
              }

              if (event.key === "Enter" || event.key === "Tab") {
                event.preventDefault();
                choose(items[active]!);

                return;
              }
            }

            if (trigger && event.key === "Escape") {
              event.preventDefault();
              setTrigger(undefined);

              return;
            }

            if (
              event.key === "Backspace" &&
              !modified &&
              event.currentTarget.selectionStart === 0 &&
              event.currentTarget.selectionEnd === 0 &&
              contextual
            ) {
              event.preventDefault();
              setNotice(undefined);
              onContextChange(withoutLast);

              return;
            }

            if (event.key === "Enter" && !modified) {
              event.preventDefault();
              event.currentTarget.form?.requestSubmit();
            }
          }}
        />
        <ComposerFooter>
          <ComposerFooterStart>
            <Tooltip>
              <TooltipTrigger
                render={
                  <ComposerControl
                    icon={<IconPaperclip2 />}
                    aria-label="Attach files"
                    disabled={disabled}
                    onClick={() => picker.current?.click()}
                  />
                }
              />
              <TooltipContent>Attach files</TooltipContent>
            </Tooltip>
            {controls}
          </ComposerFooterStart>
          <ComposerFooterEnd>{submit}</ComposerFooterEnd>
        </ComposerFooter>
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
          input.current?.focus();
        }}
      />
      <p id={`${id}-help`} className="sr-only">
        {repositories.length > 0
          ? "Type @ to add a repository or file, or / to use a skill. Attach files with the paperclip button, by dropping them, or by pasting images. Enter to send, Shift+Enter for a new line."
          : "Type / to use a skill. Attach files with the paperclip button, by dropping them, or by pasting images. Enter to send, Shift+Enter for a new line. You can add repositories to this Project in Settings."}
      </p>
      {issue && (
        <p id={`${id}-error`} role="alert" className="mt-2 px-1 text-sm text-destructive">
          {issue}
        </p>
      )}
    </form>
  );
}
