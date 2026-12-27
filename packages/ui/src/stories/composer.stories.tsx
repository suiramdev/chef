import { Button } from "@chef/ui/components/button";
import {
  Composer,
  ComposerChip,
  ComposerContext,
  ComposerControl,
  ComposerControlSeparator,
  ComposerDropOverlay,
  ComposerWave,
  ComposerFooter,
  ComposerFooterEnd,
  ComposerFooterStart,
  ComposerMention,
  type ComposerMentionData,
  ComposerMenu,
  ComposerMenuGroup,
  ComposerMenuItem,
  ComposerMenuNote,
  ComposerMenuPopover,
  ComposerSubmit,
  ComposerToast,
  ComposerToasts,
  ComposerUsage,
} from "@chef/ui/components/composer";
import {
  ComposerEditor,
  type ComposerEditorHandle,
  type ComposerEditorValue,
  type ComposerTrigger,
} from "@chef/ui/components/composer-editor";
import { Spinner } from "@chef/ui/components/spinner";
import { TooltipProvider } from "@chef/ui/components/tooltip";
import { IconAddImage } from "@pixilui/icons/react/add-image";
import { IconAgent } from "@pixilui/icons/react/agent";
import { IconAi } from "@pixilui/icons/react/ai";
import { IconAiBrain } from "@pixilui/icons/react/ai-brain";
import { IconAttach } from "@pixilui/icons/react/attach";
import { IconBolt } from "@pixilui/icons/react/bolt";
import { IconBrandClaude } from "@pixilui/icons/react/brand-claude";
import { IconChat } from "@pixilui/icons/react/chat";
import { IconConnector } from "@pixilui/icons/react/connector";
import { IconFile } from "@pixilui/icons/react/file";
import { IconFolderOpen } from "@pixilui/icons/react/folder-open";
import { IconFolders } from "@pixilui/icons/react/folders";
import { IconIssue } from "@pixilui/icons/react/issue";
import { IconKnowledge } from "@pixilui/icons/react/knowledge";
import { IconPullRequest } from "@pixilui/icons/react/pull-request";
import { IconReply } from "@pixilui/icons/react/reply";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { type DragEvent as ReactDragEvent, type ReactNode, useId, useRef, useState } from "react";
import { expect, userEvent, waitFor, within } from "storybook/test";

const emptyValue: ComposerEditorValue = { text: "", mentions: [] };

function ComposerDemo({ disabled = false }: { disabled?: boolean }) {
  const editor = useRef<ComposerEditorHandle>(null);
  const [prompt, setPrompt] = useState("");
  const [running, setRunning] = useState(false);
  const [fast, setFast] = useState(false);
  const [lastPrompt, setLastPrompt] = useState<string | null>(null);

  function send() {
    if (prompt.trim().length === 0) return;
    setLastPrompt(prompt.trim());
    editor.current?.clear();
    setRunning(true);
  }

  return (
    <div className="flex w-full max-w-2xl flex-col gap-3">
      <p role="status" className="text-sm text-muted-foreground">
        {running ? `Running: ${lastPrompt}` : lastPrompt ? "Idle" : "No message sent"}
      </p>
      <Composer
        render={
          <form
            onSubmit={(event) => {
              event.preventDefault();
              send();
            }}
          />
        }
      >
        <ComposerEditor
          ref={editor}
          aria-label="Message"
          placeholder="Ask Chef to build, fix, or explain…"
          disabled={disabled}
          onChange={(value) => setPrompt(value.text)}
          onSubmit={send}
        />
        <ComposerFooter>
          <ComposerFooterStart>
            <ComposerControl icon={<IconBrandClaude />} chevron disabled={disabled}>
              Sonnet 4.5
            </ComposerControl>
            <ComposerControlSeparator />
            <ComposerControl icon={<IconAiBrain />} chevron disabled={disabled}>
              High
            </ComposerControl>
            <ComposerControl
              icon={<IconBolt />}
              aria-pressed={fast}
              disabled={disabled}
              onClick={() => setFast((value) => !value)}
            >
              Fast
            </ComposerControl>
          </ComposerFooterStart>
          <ComposerFooterEnd>
            {running ? (
              <ComposerSubmit mode="stop" label="Stop run" onStop={() => setRunning(false)} />
            ) : (
              <ComposerSubmit
                mode="send"
                label="Send message"
                disabled={disabled || prompt.trim().length === 0}
              />
            )}
          </ComposerFooterEnd>
        </ComposerFooter>
      </Composer>
    </div>
  );
}

const sampleImage = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#6366f1"/><stop offset="1" stop-color="#f59e0b"/></linearGradient></defs><rect width="40" height="40" fill="url(#g)"/><circle cx="28" cy="12" r="5" fill="#fff" fill-opacity=".85"/><path d="M0 40 14 22l10 10 6-6 10 14z" fill="#1e1b4b" fill-opacity=".55"/></svg>',
)}`;

const byteLimit = 20 * 1024 * 1024;

const basename = (path: string) => path.slice(path.lastIndexOf("/") + 1);

const repositories: ComposerMentionData[] = [
  { id: "web", name: "chef-web", path: "/home/dev/chef/apps/web" },
  { id: "daemon", name: "chef-daemon", path: "/home/dev/chef/apps/daemon" },
  { id: "kit", name: "composer-kit", path: "/home/dev/oss/composer-kit" },
].map((repository) => ({
  key: `repository:${repository.id}`,
  kind: "repository",
  text: `@${repository.name}`,
  label: repository.name,
  description: repository.path,
  payload: { type: "repository", repositoryId: repository.id },
}));

const files: ComposerMentionData[] = [
  { repository: "chef-web", path: "apps/desktop/src/renderer/main.tsx" },
  { repository: "chef-web", path: "packages/ui/src/components/ui/composer.tsx" },
  { repository: "chef-web", path: "apps/desktop/src/renderer/shared/ui/prompt-composer.tsx" },
  { repository: "composer-kit", path: "docs/guides/composer-mentions-and-attachments.md" },
  { repository: "chef-daemon", path: "src/prompt-context.ts" },
].map((file) => ({
  key: `file:${file.repository}:${file.path}`,
  kind: "file",
  text: `@${basename(file.path)}`,
  label: basename(file.path),
  title: file.repository,
  description: file.path,
  payload: { type: "file", repositoryId: file.repository, path: file.path },
}));

const folders: ComposerMentionData[] = [
  { repository: "chef-web", path: "packages/ui" },
  { repository: "chef-daemon", path: "src/agents" },
].map((folder) => ({
  key: `folder:${folder.repository}:${folder.path}`,
  kind: "folder",
  text: `@${basename(folder.path)}`,
  label: basename(folder.path),
  title: folder.repository,
  description: folder.path,
  payload: { type: "folder", repositoryId: folder.repository, path: folder.path },
}));

const projects: ComposerMentionData[] = [
  { id: "p1", name: "Pantry" },
  { id: "p2", name: "Wine cellar" },
].map((project) => ({
  key: `project:${project.id}`,
  kind: "project",
  text: `@${project.name}`,
  label: project.name,
  title: project.name,
  description: "Project",
  payload: { type: "project", projectId: project.id },
}));

const missions: ComposerMentionData[] = [
  { id: "t1", name: "Fix the login redirect" },
  { id: "t2", name: "Polish the settings page" },
  { id: "t3", name: "Draft the release notes" },
].map((mission) => ({
  key: `mission:${mission.id}`,
  kind: "mission",
  text: `#${mission.name}`,
  label: mission.name,
  title: mission.name,
  description: "Mission",
  payload: { type: "mission", missionId: mission.id },
}));

const forgeItems: ComposerMentionData[] = [
  { kind: "pull-request", number: 131, title: "Follow the system theme", state: "Open" },
  { kind: "pull-request", number: 98, title: "Read the theme from the store", state: "Merged" },
  { kind: "issue", number: 117, title: "Theme ignores the system setting", state: "Open" },
].map(({ kind, number, title, state }) => ({
  key: `forge-item:${kind}:github.com/kitchen-dev/kitchen#${number}`,
  kind: kind === "issue" ? "issue" : "pull-request",
  text: `#${number} ${title}`,
  label: `#${number} ${title}`,
  title: `kitchen-dev/kitchen#${number}`,
  description: `${state} ${kind === "issue" ? "issue" : "pull request"}`,
  payload: { type: "forge-item", kind, number },
}));

const forgeItemUrl = "https://github.com/kitchen-dev/kitchen/pull/";

const skills: ComposerMentionData[] = [
  { name: "better-ui", description: "Polish UI details: radius, depth, icons, hit areas" },
  { name: "code-review", description: "Review the current branch against repository standards" },
  { name: "diagnosing-bugs", description: "Reproduce, isolate, and fix a failing behavior" },
  { name: "tdd", description: "Build features test-first with red-green-refactor" },
].map((skill) => ({
  key: `skill:${skill.name}`,
  kind: "skill",
  text: `/${skill.name}`,
  label: skill.name,
  description: skill.description,
  payload: { type: "skill", name: skill.name },
}));

const connectors: ComposerMentionData[] = [
  { name: "linear", description: "Issues, projects and cycles" },
  { name: "notion", description: "Pages and databases" },
].map((connector) => ({
  key: `connector:${connector.name}`,
  kind: "connector",
  text: `@${connector.name}`,
  label: connector.name,
  title: connector.name,
  description: connector.description,
  payload: { type: "connector", name: connector.name },
}));

const agents: ComposerMentionData[] = [
  { id: "pi", name: "Pi", title: "Default agent" },
  { id: "dev", name: "Dev", title: "Software developer" },
  { id: "reviewer", name: "Reviewer", title: "Code reviewer" },
].map((agent) => ({
  key: `agent:${agent.id}`,
  kind: "agent",
  text: `@${agent.name}`,
  label: agent.name,
  title: agent.name,
  description: agent.title,
  payload: { type: "bot", botId: agent.id },
}));

const reply: ComposerMentionData = {
  key: "message:m1",
  kind: "message",
  text: "↩ Move the toast to the top right",
  label: "Move the toast to the top right",
  title: "Reply to the agent",
  description: "Move the toast to the top right so it doesn't cover the composer.",
  payload: { type: "message", messageId: "m1" },
};

const mentionIcons = {
  project: <IconFolders />,
  repository: <IconKnowledge />,
  folder: <IconFolderOpen />,
  file: <IconFile />,
  skill: <IconAi />,
  connector: <IconConnector />,
  mission: <IconChat />,
  message: <IconReply />,
  image: <IconAddImage />,
  agent: <IconAgent />,
  issue: <IconIssue />,
  "pull-request": <IconPullRequest />,
};

const mainFile = files[0]!;
const betterUi = skills[0]!;

function sentence(
  strings: TemplateStringsArray,
  ...parts: ReadonlyArray<ComposerMentionData>
): ComposerEditorValue {
  let text = strings[0]!;
  const mentions: Array<ComposerEditorValue["mentions"][number]> = [];

  parts.forEach((mention, index) => {
    mentions.push({ start: text.length, end: text.length + mention.text.length, mention });
    text += mention.text + strings[index + 1]!;
  });

  return { text, mentions };
}

type MenuGroup = {
  label:
    | "Agents"
    | "Projects"
    | "Repositories"
    | "Folders"
    | "Files"
    | "Skills"
    | "Connectors"
    | "Missions"
    | "Pull requests"
    | "Issues";
  options: ComposerMentionData[];
};

function matchingForgeItems(needle: string) {
  const search = needle.startsWith(forgeItemUrl)
    ? `#${needle.slice(forgeItemUrl.length).split("#")[0]}`
    : needle;

  return forgeItems.filter((item) => item.label.toLowerCase().includes(search));
}

function menuGroups(trigger: NonNullable<ComposerTrigger>): MenuGroup[] {
  const needle = trigger.query.toLowerCase();

  if (trigger.character === "!") {
    const found = matchingForgeItems(needle);
    const forgeGroups: MenuGroup[] = [
      { label: "Pull requests", options: found.filter((item) => item.kind === "pull-request") },
      { label: "Issues", options: found.filter((item) => item.kind === "issue") },
    ];

    return forgeGroups.filter((group) => group.options.length > 0);
  }

  const groups: MenuGroup[] =
    trigger.character === "/"
      ? [
          { label: "Skills", options: skills.filter((skill) => skill.label.includes(needle)) },
          {
            label: "Connectors",
            options: connectors.filter((connector) => connector.label.includes(needle)),
          },
        ]
      : trigger.character === "#"
        ? [
            {
              label: "Issues",
              options: matchingForgeItems(needle).filter((item) => item.kind === "issue"),
            },
            {
              label: "Missions",
              options: missions.filter((mission) => mission.label.toLowerCase().includes(needle)),
            },
          ]
        : [
            {
              label: "Agents",
              options: agents.filter((agent) => agent.label.toLowerCase().includes(needle)),
            },
            {
              label: "Repositories",
              options: repositories.filter((repository) => repository.label.includes(needle)),
            },
            {
              label: "Folders",
              options:
                needle.length === 0
                  ? []
                  : folders.filter((folder) => folder.description!.toLowerCase().includes(needle)),
            },
            {
              label: "Files",
              options:
                needle.length === 0
                  ? []
                  : files.filter((file) => file.description!.toLowerCase().includes(needle)),
            },
            {
              label: "Projects",
              options: projects.filter((project) => project.label.toLowerCase().includes(needle)),
            },
            {
              label: "Connectors",
              options: connectors.filter((connector) => connector.label.includes(needle)),
            },
          ];

  return groups.filter((group) => group.options.length > 0);
}

type Attachment = {
  id: string;
  label: string;
  description: string;
  thumbnail?: string;
  status?: "pending" | "error";
};

const initialAttachments: Attachment[] = [
  {
    id: "a1",
    label: "dashboard-mockup.png",
    description: "image/png · 248 KB",
    thumbnail: sampleImage,
  },
  { id: "a2", label: "trace-2026-10-09.log", description: "Uploading…", status: "pending" },
  {
    id: "a3",
    label: "session-recording.mov",
    description: "Larger than 20 MB. Remove it to send.",
    status: "error",
  },
];

function formatSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;

  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function InlineComposerDemo({
  initialValue,
  attachments: defaultAttachments = [],
  dragging: defaultDragging = false,
  autoFocus = false,
}: {
  initialValue?: ComposerEditorValue;
  attachments?: Attachment[];
  dragging?: boolean;
  autoFocus?: boolean;
}) {
  const id = useId();
  const editor = useRef<ComposerEditorHandle>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const nextAttachment = useRef(0);
  const [value, setValue] = useState(initialValue ?? emptyValue);
  const [sent, setSent] = useState<ComposerEditorValue | null>(null);
  const [trigger, setTrigger] = useState<ComposerTrigger>(null);
  const [dismissed, setDismissed] = useState(false);
  const [active, setActive] = useState(0);
  const [attachments, setAttachments] = useState(defaultAttachments);
  const [dragging, setDragging] = useState(defaultDragging);

  const groups = trigger && !dismissed ? menuGroups(trigger) : [];
  const options = groups.flatMap((group) => group.options);
  const open = options.length > 0;
  const unmatched =
    (trigger?.character === "!" || trigger?.character === "#") && !dismissed && !open;

  const activeIndex = Math.min(active, options.length - 1);
  const optionId = (option: ComposerMentionData) => `${id}-${option.key}`;

  function choose(option: ComposerMentionData) {
    editor.current?.insertMention(option);
    setActive(0);
  }

  function send() {
    if (value.text.trim().length === 0) return;
    setSent(value);
    editor.current?.clear();
  }

  function attach(list: FileList | File[] | null) {
    for (const file of Array.from(list ?? [])) {
      nextAttachment.current += 1;
      const attachmentId = `added-${nextAttachment.current}`;
      const oversized = file.size > byteLimit;
      setAttachments((current) => [
        ...current,
        {
          id: attachmentId,
          label: file.name,
          description: oversized ? "Larger than 20 MB. Remove it to send." : "Uploading…",
          status: oversized ? "error" : "pending",
          thumbnail: file.type.startsWith("image/") ? sampleImage : undefined,
        },
      ]);

      if (oversized) continue;
      setTimeout(() => {
        setAttachments((current) =>
          current.map((attachment) =>
            attachment.id === attachmentId
              ? {
                  ...attachment,
                  status: undefined,
                  description: `${file.type || "File"} · ${formatSize(file.size)}`,
                }
              : attachment,
          ),
        );
      }, 400);
    }
  }

  const carrying = (event: ReactDragEvent) => event.dataTransfer.types.includes("Files");

  return (
    <TooltipProvider>
      <div className="flex w-full max-w-2xl flex-col gap-3 pt-48">
        <Composer
          render={
            <form
              onSubmit={(event) => {
                event.preventDefault();
                send();
              }}
            />
          }
          onDragEnter={(event) => {
            if (!carrying(event)) return;
            event.preventDefault();
            setDragging(true);
          }}
          onDragOver={(event) => {
            if (!carrying(event)) return;
            event.preventDefault();
            event.dataTransfer.dropEffect = "copy";
          }}
          onDragLeave={(event) => {
            const next = event.relatedTarget;

            if (next instanceof Node && event.currentTarget.contains(next)) return;

            setDragging(false);
          }}
          onDrop={(event) => {
            if (!carrying(event)) return;
            event.preventDefault();
            setDragging(false);
            attach(event.dataTransfer.files);
          }}
        >
          <ComposerContext aria-label="Attachments">
            {attachments.map((attachment) => (
              <ComposerChip
                key={attachment.id}
                icon={<IconAttach />}
                thumbnail={attachment.thumbnail}
                status={attachment.status}
                description={attachment.description}
                onRemove={() =>
                  setAttachments((current) => current.filter((entry) => entry.id !== attachment.id))
                }
                removeLabel={`Remove ${attachment.label}`}
              >
                {attachment.label}
              </ComposerChip>
            ))}
          </ComposerContext>
          <ComposerEditor
            ref={editor}
            value={initialValue}
            autoFocus={autoFocus}
            aria-label="Message"
            aria-expanded={open}
            aria-controls={open ? `${id}-menu` : undefined}
            aria-activedescendant={open ? optionId(options[activeIndex]!) : undefined}
            placeholder="Ask Chef… @ to mention, / for skills and connectors, # for issues, ! for pull requests"
            onChange={setValue}
            onSubmit={send}
            onPasteFiles={attach}
            onTriggerChange={(next) => {
              setTrigger(next);
              setDismissed(false);
              setActive(0);
            }}
            onMenuKey={(key) => {
              if (!open) return false;

              if (key === "ArrowDown" || key === "ArrowUp") {
                const step = key === "ArrowDown" ? 1 : -1;
                setActive((activeIndex + step + options.length) % options.length);
              } else if (key === "Escape") {
                setDismissed(true);
              } else {
                choose(options[activeIndex]!);
              }

              return true;
            }}
          />
          <ComposerMenuPopover
            open={open || unmatched}
            getAnchorRect={() => trigger?.getAnchorRect() ?? null}
          >
            {unmatched && (
              <ComposerMenuNote>
                No issue or {trigger?.character === "#" ? "mission" : "pull request"} matches “
                {trigger?.query}”
              </ComposerMenuNote>
            )}
            {open && (
              <ComposerMenu
                id={`${id}-menu`}
                aria-label={
                  trigger?.character === "/"
                    ? "Skills and connectors"
                    : trigger?.character === "#"
                      ? "Issues and missions"
                      : trigger?.character === "!"
                        ? "Issues and pull requests"
                        : "Mentions"
                }
              >
                {groups.map((group) => (
                  <ComposerMenuGroup key={group.label} label={group.label}>
                    {group.options.map((option) => (
                      <ComposerMenuItem
                        key={option.key}
                        id={optionId(option)}
                        active={options.indexOf(option) === activeIndex}
                        icon={mentionIcons[option.kind]}
                        label={option.label}
                        description={option.description}
                        truncate={
                          option.kind === "skill" || option.kind === "mission" ? "end" : "start"
                        }
                        onClick={() => choose(option)}
                      />
                    ))}
                  </ComposerMenuGroup>
                ))}
              </ComposerMenu>
            )}
          </ComposerMenuPopover>
          <input
            ref={fileInputRef}
            type="file"
            multiple
            hidden
            aria-label="Files to attach"
            onChange={(event) => {
              attach(event.currentTarget.files);
              event.currentTarget.value = "";
            }}
          />
          <ComposerFooter>
            <ComposerFooterStart>
              <ComposerControl
                icon={<IconAttach />}
                aria-label="Attach files"
                onClick={() => fileInputRef.current?.click()}
              />
              <ComposerControlSeparator />
              <ComposerControl icon={<IconBrandClaude />} chevron>
                Sonnet 4.5
              </ComposerControl>
            </ComposerFooterStart>
            <ComposerFooterEnd>
              <ComposerSubmit
                mode="send"
                label="Send message"
                disabled={value.text.trim().length === 0}
              />
            </ComposerFooterEnd>
          </ComposerFooter>
          <ComposerDropOverlay visible={dragging} />
        </Composer>
        <section aria-label="Sent message" className="text-sm text-muted-foreground">
          {sent ? <SentMessage value={sent} /> : "No message sent"}
        </section>
        <output aria-label="Serialized prompt" className="font-mono text-xs text-muted-foreground">
          {JSON.stringify({
            text: value.text,
            mentions: value.mentions.map(({ start, end, mention }) => ({
              start,
              end,
              key: mention.key,
            })),
          })}
        </output>
      </div>
    </TooltipProvider>
  );
}

function SentMessage({ value }: { value: ComposerEditorValue }) {
  const parts: ReactNode[] = [];
  let cursor = 0;

  for (const { start, end, mention } of value.mentions) {
    parts.push(value.text.slice(cursor, start));
    parts.push(<ComposerMention key={`${mention.key}-${start}`} mention={mention} />);
    cursor = end;
  }

  parts.push(value.text.slice(cursor));

  return <p className="whitespace-pre-wrap text-foreground">{parts}</p>;
}

type Serialized = {
  text: string;
  mentions: Array<{ start: number; end: number; key: string }>;
};

type StatusQueries = {
  getByRole: (role: "status", options: { name: string }) => HTMLElement;
};

async function expectSerialized(canvas: StatusQueries, expected: Serialized) {
  await waitFor(() =>
    expect(
      JSON.parse(canvas.getByRole("status", { name: "Serialized prompt" }).textContent!),
    ).toEqual(expected),
  );
}

const meta = {
  title: "Primitives/Composer",
  component: ComposerDemo,
  args: { disabled: false },
  parameters: { layout: "padded" },
} satisfies Meta<typeof ComposerDemo>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Overview: Story = {};

export const SendAndStop: Story = {
  play: async ({ canvas }) => {
    const input = canvas.getByRole("combobox", { name: "Message" });
    const send = canvas.getByRole("button", { name: "Send message" });
    await expect(send).toBeDisabled();

    const initialHeight = input.getBoundingClientRect().height;
    await userEvent.click(input);
    await userEvent.keyboard(
      "Refactor the session store{Shift>}{Enter}{/Shift}Keep the API{Shift>}{Enter}{/Shift}Add tests{Shift>}{Enter}{/Shift}Then summarize{Shift>}{Enter}{/Shift}Thanks",
    );

    await waitFor(() =>
      expect(input.getBoundingClientRect().height).toBeGreaterThan(initialHeight),
    );

    await expect(send).toBeEnabled();

    await userEvent.click(send);
    await expect(canvas.getByRole("status")).toHaveTextContent(
      "Running: Refactor the session store",
    );

    await waitFor(() => expect(input).toHaveTextContent(""));

    const stop = await canvas.findByRole("button", { name: "Stop run" });
    await expect(stop).toHaveAttribute("type", "button");
    await userEvent.click(stop);
    await expect(canvas.getByRole("status")).toHaveTextContent("Idle");

    await userEvent.click(input);
    await userEvent.keyboard("Ship it{Enter}");
    await expect(canvas.getByRole("status")).toHaveTextContent("Running: Ship it");
  },
};

export const ToggleControl: Story = {
  play: async ({ canvas }) => {
    const fast = canvas.getByRole("button", { name: "Fast" });
    await expect(fast).toHaveAttribute("aria-pressed", "false");
    await userEvent.click(fast);
    await expect(fast).toHaveAttribute("aria-pressed", "true");
  },
};

export const Disabled: Story = {
  args: { disabled: true },
  play: async ({ canvas }) => {
    const input = canvas.getByRole("combobox", { name: "Message" });
    await expect(input).toHaveAttribute("aria-disabled", "true");
    await expect(input).toHaveAttribute("contenteditable", "false");
    await expect(canvas.getByRole("button", { name: "Send message" })).toBeDisabled();
    await expect(canvas.getByRole("button", { name: "Sonnet 4.5" })).toBeDisabled();
  },
};

export const InlineMentions: Story = {
  render: () => (
    <InlineComposerDemo
      initialValue={sentence`Update ${mainFile} to change the background in red ${betterUi} `}
    />
  ),
  play: async ({ canvas }) => {
    const input = canvas.getByRole("combobox", { name: "Message" });
    await waitFor(() => expect(within(input).getByText("@main.tsx")).toBeVisible());
    await expect(input).toHaveTextContent(/better-ui skill/);
    await expectSerialized(canvas, {
      text: "Update @main.tsx to change the background in red /better-ui ",
      mentions: [
        { start: 7, end: 16, key: mainFile.key },
        { start: 49, end: 59, key: betterUi.key },
      ],
    });
  },
};

export const ReplyMention: Story = {
  render: () => (
    <InlineComposerDemo initialValue={sentence`${reply} and keep it in ${mainFile} `} />
  ),
  play: async ({ canvas }) => {
    const input = canvas.getByRole("combobox", { name: "Message" });
    await waitFor(() =>
      expect(within(input).getByText("Move the toast to the top right")).toBeVisible(),
    );

    await expectSerialized(canvas, {
      text: "↩ Move the toast to the top right and keep it in @main.tsx ",
      mentions: [
        { start: 0, end: 33, key: reply.key },
        { start: 49, end: 58, key: mainFile.key },
      ],
    });
  },
};

export const MentionMenu: Story = {
  render: () => <InlineComposerDemo initialValue={sentence`Explain how @comp`} autoFocus />,
  play: async ({ canvas, canvasElement }) => {
    const input = canvas.getByRole("combobox", { name: "Message" });
    const body = within(canvasElement.ownerDocument.body);
    const menu = await body.findByRole("listbox", { name: "Mentions" });

    await expect(input).toHaveAttribute("aria-expanded", "true");
    await expect(input).toHaveAttribute("aria-controls", menu.id);
    await expect(input).toHaveFocus();
    await expect(within(menu).getByRole("group", { name: "Repositories" })).toBeVisible();
    const filesGroup = within(menu).getByRole("group", { name: "Files" });
    await expect(within(filesGroup).getAllByRole("option")).toHaveLength(3);

    const menuBox = menu.getBoundingClientRect();
    const inputBox = input.getBoundingClientRect();
    await expect(menuBox.bottom).toBeLessThanOrEqual(inputBox.top + 24);
  },
};

export const MentionKeyboard: Story = {
  render: () => <InlineComposerDemo initialValue={sentence`Explain how @comp`} autoFocus />,
  play: async ({ canvas, canvasElement }) => {
    const input = canvas.getByRole("combobox", { name: "Message" });
    const body = within(canvasElement.ownerDocument.body);
    const menu = await body.findByRole("listbox", { name: "Mentions" });

    await userEvent.keyboard("{ArrowDown}");
    const options = within(menu).getAllByRole("option");
    await expect(options[1]).toHaveAttribute("aria-selected", "true");
    await expect(input).toHaveAttribute("aria-activedescendant", options[1]!.id);

    await userEvent.keyboard("{Enter}");
    await waitFor(() => expect(body.queryByRole("listbox")).not.toBeInTheDocument());
    await waitFor(() => expect(within(input).getByText("@composer.tsx")).toBeVisible());
    await expectSerialized(canvas, {
      text: "Explain how @composer.tsx ",
      mentions: [{ start: 12, end: 25, key: files[1]!.key }],
    });

    await userEvent.keyboard("and @chef");
    await expect(await body.findByRole("listbox", { name: "Mentions" })).toBeVisible();
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(body.queryByRole("listbox")).not.toBeInTheDocument());
    await expect(input).toHaveAttribute("aria-expanded", "false");
    await expectSerialized(canvas, {
      text: "Explain how @composer.tsx and @chef",
      mentions: [{ start: 12, end: 25, key: files[1]!.key }],
    });
  },
};

export const AgentMention: Story = {
  render: () => <InlineComposerDemo initialValue={sentence`Ask @rev`} autoFocus />,
  play: async ({ canvas, canvasElement }) => {
    const input = canvas.getByRole("combobox", { name: "Message" });
    const body = within(canvasElement.ownerDocument.body);
    const menu = await body.findByRole("listbox", { name: "Mentions" });

    await expect(within(menu).getByRole("group", { name: "Agents" })).toBeVisible();
    await userEvent.keyboard("{Enter}");
    await waitFor(() =>
      expect(input.querySelector('[data-kind="agent"]')).toHaveTextContent("Reviewer"),
    );

    await expectSerialized(canvas, {
      text: "Ask @Reviewer ",
      mentions: [{ start: 4, end: 13, key: agents[2]!.key }],
    });
  },
};

export const MentionOnce: Story = {
  render: () => <InlineComposerDemo initialValue={sentence`Explain how @comp`} autoFocus />,
  play: async ({ canvas, canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);

    await body.findByRole("listbox", { name: "Mentions" });
    await userEvent.keyboard("{ArrowDown}{Enter}");
    await waitFor(() => expect(body.queryByRole("listbox")).not.toBeInTheDocument());

    await userEvent.keyboard("and @comp");
    await body.findByRole("listbox", { name: "Mentions" });
    await userEvent.keyboard("{ArrowDown}{Enter}");
    await waitFor(() => expect(body.queryByRole("listbox")).not.toBeInTheDocument());
    await expectSerialized(canvas, {
      text: "Explain how @composer.tsx and ",
      mentions: [{ start: 12, end: 25, key: files[1]!.key }],
    });
  },
};

export const PickSkill: Story = {
  render: () => <InlineComposerDemo initialValue={sentence`Fix the card `} autoFocus />,
  play: async ({ canvas, canvasElement }) => {
    const input = canvas.getByRole("combobox", { name: "Message" });
    const body = within(canvasElement.ownerDocument.body);

    await userEvent.keyboard("/");
    const menu = await body.findByRole("listbox", { name: "Skills and connectors" });
    const groups = within(menu).getAllByRole("group");
    await expect(groups).toHaveLength(2);
    await expect(groups[0]).toHaveAccessibleName("Skills");
    await expect(groups[1]).toHaveAccessibleName("Connectors");

    await userEvent.keyboard("bet");
    await waitFor(() => expect(within(menu).getAllByRole("option")).toHaveLength(1));
    await userEvent.click(within(menu).getByRole("option", { name: /better-ui/ }));

    await waitFor(() => expect(body.queryByRole("listbox")).not.toBeInTheDocument());
    await expect(input).toHaveFocus();
    await expect(input).toHaveTextContent(/better-ui skill/);
    await expectSerialized(canvas, {
      text: "Fix the card /better-ui ",
      mentions: [{ start: 13, end: 23, key: betterUi.key }],
    });
  },
};

export const PickFolder: Story = {
  render: () => <InlineComposerDemo initialValue={sentence`Restyle `} autoFocus />,
  play: async ({ canvas, canvasElement }) => {
    const input = canvas.getByRole("combobox", { name: "Message" });
    const body = within(canvasElement.ownerDocument.body);

    await userEvent.keyboard("@packages/ui");
    const menu = await body.findByRole("listbox", { name: "Mentions" });
    const group = within(menu).getByRole("group", { name: "Folders" });
    await userEvent.click(within(group).getByRole("option", { name: /packages\/ui/ }));

    await waitFor(() => expect(body.queryByRole("listbox")).not.toBeInTheDocument());
    await expect(input).toHaveFocus();
    await expect(input.querySelector('[data-kind="folder"]')).toHaveTextContent("ui");
    await expectSerialized(canvas, {
      text: "Restyle @ui ",
      mentions: [{ start: 8, end: 11, key: folders[0]!.key }],
    });
  },
};

export const PickProject: Story = {
  render: () => <InlineComposerDemo initialValue={sentence`Compare with `} autoFocus />,
  play: async ({ canvas, canvasElement }) => {
    const input = canvas.getByRole("combobox", { name: "Message" });
    const body = within(canvasElement.ownerDocument.body);

    await userEvent.keyboard("@cellar");
    const menu = await body.findByRole("listbox", { name: "Mentions" });
    const group = within(menu).getByRole("group", { name: "Projects" });
    await expect(within(group).getAllByRole("option")).toHaveLength(1);
    await userEvent.keyboard("{Enter}");

    await waitFor(() => expect(body.queryByRole("listbox")).not.toBeInTheDocument());
    await expect(input.querySelector('[data-kind="project"]')).toHaveTextContent("Wine cellar");
    await expectSerialized(canvas, {
      text: "Compare with @Wine cellar ",
      mentions: [{ start: 13, end: 25, key: projects[1]!.key }],
    });
  },
};

export const PickMission: Story = {
  render: () => <InlineComposerDemo initialValue={sentence`Continue from `} autoFocus />,
  play: async ({ canvas, canvasElement }) => {
    const input = canvas.getByRole("combobox", { name: "Message" });
    const body = within(canvasElement.ownerDocument.body);

    await userEvent.keyboard("#");
    const menu = await body.findByRole("listbox", { name: "Issues and missions" });
    const groups = within(menu).getAllByRole("group");
    await expect(groups).toHaveLength(2);
    await expect(groups[0]).toHaveAccessibleName("Issues");
    await expect(groups[1]).toHaveAccessibleName("Missions");
    await expect(within(groups[1]!).getAllByRole("option")).toHaveLength(3);

    await userEvent.keyboard("pol");
    await waitFor(() => expect(within(menu).getAllByRole("option")).toHaveLength(1));
    await userEvent.keyboard("{Enter}");

    await waitFor(() => expect(body.queryByRole("listbox")).not.toBeInTheDocument());
    await expect(input.querySelector('[data-kind="mission"]')).toHaveTextContent(
      "Polish the settings page",
    );

    await expectSerialized(canvas, {
      text: "Continue from #Polish the settings page ",
      mentions: [{ start: 14, end: 39, key: missions[1]!.key }],
    });

    await userEvent.keyboard("# heading");
    await expect(body.queryByRole("listbox")).not.toBeInTheDocument();
  },
};

export const PickForgeItem: Story = {
  render: () => <InlineComposerDemo autoFocus />,
  play: async ({ canvas, canvasElement }) => {
    const input = canvas.getByRole("combobox", { name: "Message" });
    const body = within(canvasElement.ownerDocument.body);
    const menuName = { name: "Issues and pull requests" };

    await userEvent.type(input, "Well done! ");
    await expect(body.queryByRole("listbox")).not.toBeInTheDocument();
    await userEvent.keyboard("done!");
    await expect(body.queryByRole("listbox")).not.toBeInTheDocument();

    await userEvent.keyboard(" !");
    const menu = await body.findByRole("listbox", menuName);
    await expect(within(menu).getAllByRole("option")).toHaveLength(3);
    await userEvent.keyboard(" ");
    await waitFor(() => expect(body.queryByRole("listbox")).not.toBeInTheDocument());

    await userEvent.keyboard("!darkk");
    await expect(
      await body.findByText("No issue or pull request matches “darkk”"),
    ).toBeInTheDocument();

    await expect(body.queryByRole("listbox")).not.toBeInTheDocument();
    await userEvent.keyboard(
      `{Backspace}{Backspace}{Backspace}{Backspace}{Backspace}${forgeItemUrl}131#discussion_r1`,
    );

    const pasted = await body.findByRole("listbox", menuName);
    await waitFor(() => expect(within(pasted).getAllByRole("option")).toHaveLength(1));
    await userEvent.keyboard("{Enter}");

    await waitFor(() => expect(body.queryByRole("listbox")).not.toBeInTheDocument());
    await expect(input.querySelector('[data-kind="pull-request"]')).toHaveTextContent(
      "#131 Follow the system theme",
    );

    await expectSerialized(canvas, {
      text: "Well done! done! ! #131 Follow the system theme ",
      mentions: [{ start: 19, end: 47, key: forgeItems[0]!.key }],
    });
  },
};

export const AtomicChips: Story = {
  render: () => <InlineComposerDemo initialValue={sentence`Fix ${mainFile} now`} autoFocus />,
  play: async ({ canvas }) => {
    const input = canvas.getByRole("combobox", { name: "Message" });
    await waitFor(() => expect(input).toHaveFocus());

    await userEvent.keyboard("{ArrowLeft}{ArrowLeft}{ArrowLeft}{ArrowLeft}{ArrowLeft}X");
    await expectSerialized(canvas, {
      text: "Fix X@main.tsx now",
      mentions: [{ start: 5, end: 14, key: mainFile.key }],
    });

    await userEvent.keyboard("{ArrowRight}Y");
    await expectSerialized(canvas, {
      text: "Fix X@main.tsxY now",
      mentions: [{ start: 5, end: 14, key: mainFile.key }],
    });

    await userEvent.keyboard("{Backspace}{Backspace}");
    await expectSerialized(canvas, { text: "Fix X now", mentions: [] });
    await expect(within(input).queryByText("main.tsx")).not.toBeInTheDocument();
  },
};

export const MultilineOffsets: Story = {
  render: () => <InlineComposerDemo autoFocus />,
  play: async ({ canvas, canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    const input = canvas.getByRole("combobox", { name: "Message" });
    await waitFor(() => expect(input).toHaveFocus());

    await userEvent.keyboard("Look at @chef-w");
    await body.findByRole("listbox", { name: "Mentions" });
    await userEvent.keyboard("{Tab}");
    await userEvent.keyboard("{Shift>}{Enter}{/Shift}then /tdd");
    await body.findByRole("listbox", { name: "Skills and connectors" });
    await userEvent.keyboard("{Enter}please");

    await expectSerialized(canvas, {
      text: "Look at @chef-web \nthen /tdd please",
      mentions: [
        { start: 8, end: 17, key: repositories[0]!.key },
        { start: 24, end: 28, key: skills[3]!.key },
      ],
    });

    await userEvent.keyboard("{Enter}");
    const sent = canvas.getByRole("region", { name: "Sent message" });
    await expect(sent).toHaveTextContent(/Look at @chef-web.*then tdd skill.*please/);
    await expectSerialized(canvas, { text: "", mentions: [] });
  },
};

export const PastePlainText: Story = {
  render: () => <InlineComposerDemo initialValue={sentence`Note: `} autoFocus />,
  play: async ({ canvas }) => {
    const input = canvas.getByRole("combobox", { name: "Message" });
    await waitFor(() => expect(input).toHaveFocus());

    const text = new DataTransfer();
    text.setData("text/plain", "bold words\nsecond line");
    text.setData("text/html", "<b>bold</b> <i>words</i><br>second line");
    input.dispatchEvent(
      new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData: text }),
    );

    await expectSerialized(canvas, { text: "Note: bold words\nsecond line", mentions: [] });
    await expect(input.querySelector("b, i, strong, em")).toBeNull();

    const image = new DataTransfer();
    image.items.add(new File(["fake png"], "pasted.png", { type: "image/png" }));
    input.dispatchEvent(
      new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData: image }),
    );

    const tray = await canvas.findByRole("list", { name: "Attachments" });
    await expect(within(tray).getByRole("listitem")).toHaveTextContent("pasted.png");
    await expectSerialized(canvas, { text: "Note: bold words\nsecond line", mentions: [] });
  },
};

export const InlineMarkdown: Story = {
  render: () => <InlineComposerDemo autoFocus />,
  play: async ({ canvas }) => {
    const input = canvas.getByRole("combobox", { name: "Message" });
    await waitFor(() => expect(input).toHaveFocus());

    await userEvent.keyboard("Publish a **major** from `beta` now");

    await expect(within(input).getByText("major").closest("strong")).not.toBeNull();
    await expect(within(input).getByText("beta").closest("code")).not.toBeNull();
    await expect(input).not.toHaveTextContent("**");
    await expect(input).not.toHaveTextContent("`");
    await expectSerialized(canvas, {
      text: "Publish a **major** from `beta` now",
      mentions: [],
    });

    await userEvent.keyboard("{Control>}a{/Control}{Control>}b{/Control}");
    await expectSerialized(canvas, {
      text: "**Publish a major from `beta` now**",
      mentions: [],
    });
  },
};

export const EnterWithoutSubmit: Story = {
  render: () => <ComposerEditor aria-label="Prompt" />,
  play: async ({ canvas, userEvent }) => {
    const prompt = canvas.getByLabelText("Prompt");

    await userEvent.click(prompt);
    await userEvent.keyboard("First{Enter}Second");
    await waitFor(() => expect(prompt.querySelectorAll("br")).toHaveLength(1));
    await expect(prompt).toHaveTextContent("FirstSecond");
  },
};

export const InlineMarkdownSend: Story = {
  render: () => <InlineComposerDemo autoFocus />,
  play: async ({ canvas }) => {
    const input = canvas.getByRole("combobox", { name: "Message" });
    await waitFor(() => expect(input).toHaveFocus());

    await userEvent.keyboard("Run `ls`{ArrowLeft}{ArrowRight}{Enter}");
    await expect(canvas.getByRole("region", { name: "Sent message" })).toHaveTextContent(
      "Run `ls`",
    );

    await expectSerialized(canvas, { text: "", mentions: [] });

    await userEvent.keyboard("then **ship**{ArrowLeft}{ArrowRight}{Enter}");
    await expectSerialized(canvas, { text: "", mentions: [] });

    await userEvent.keyboard("next");
    await expect(input.querySelector("code, strong")).toBeNull();
    await expectSerialized(canvas, { text: "next", mentions: [] });
  },
};

export const InlineMarkdownValue: Story = {
  render: () => (
    <InlineComposerDemo
      initialValue={sentence`Sync ${mainFile} to **main** with \`dev\`\n\`\`\`\n**raw**\n\`\`\``}
      autoFocus
    />
  ),
  play: async ({ canvas }) => {
    const input = canvas.getByRole("combobox", { name: "Message" });
    await waitFor(() => expect(input).toHaveFocus());

    await expect(within(input).getByText("main").closest("strong")).not.toBeNull();
    await expect(within(input).getByText("dev").closest("code")).not.toBeNull();
    await expect(input).toHaveTextContent("**raw**");
    await expectSerialized(canvas, {
      text: "Sync @main.tsx to **main** with `dev`\n```\n**raw**\n```",
      mentions: [{ start: 5, end: 14, key: mainFile.key }],
    });

    await userEvent.keyboard("{Control>}a{/Control}{Backspace}");
    const text = new DataTransfer();
    text.setData("text/plain", "Keep `main` **green**");
    input.dispatchEvent(
      new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData: text }),
    );

    await expectSerialized(canvas, { text: "Keep `main` **green**", mentions: [] });
    await expect(within(input).getByText("green").closest("strong")).not.toBeNull();
  },
};

export const ImeComposition: Story = {
  render: () => <InlineComposerDemo initialValue={sentence`Translate `} autoFocus />,
  play: async ({ canvas }) => {
    const input = canvas.getByRole("combobox", { name: "Message" });
    await waitFor(() => expect(input).toHaveFocus());

    input.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true, data: "" }));
    input.dispatchEvent(
      new KeyboardEvent("keydown", {
        bubbles: true,
        cancelable: true,
        key: "Enter",
        keyCode: 229,
        isComposing: true,
      }),
    );

    input.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true, data: "" }));
    input.dispatchEvent(
      new KeyboardEvent("keydown", { bubbles: true, cancelable: true, key: "Enter", keyCode: 229 }),
    );

    await expect(canvas.getByRole("region", { name: "Sent message" })).toHaveTextContent(
      "No message sent",
    );

    await userEvent.keyboard("{Enter}");
    await expect(canvas.getByRole("region", { name: "Sent message" })).toHaveTextContent(
      "Translate",
    );
  },
};

export const AttachmentTray: Story = {
  render: () => <InlineComposerDemo attachments={initialAttachments} />,
  play: async ({ canvas }) => {
    const tray = canvas.getByRole("list", { name: "Attachments" });
    const items = within(tray).getAllByRole("listitem");
    await expect(items).toHaveLength(3);
    await expect(items[1]).toHaveAttribute("aria-busy", "true");

    await userEvent.click(canvas.getByRole("button", { name: "Remove dashboard-mockup.png" }));
    await expect(within(tray).getAllByRole("listitem")).toHaveLength(2);
  },
};

export const DropOverlay: Story = {
  render: () => <InlineComposerDemo attachments={initialAttachments.slice(0, 1)} dragging />,
  play: async ({ canvas }) => {
    await expect(canvas.getByText("Drop files to attach")).toBeVisible();
  },
};

export const DropFiles: Story = {
  render: () => <InlineComposerDemo dragging />,
  play: async ({ canvas, canvasElement }) => {
    const overlay = canvas.getByText("Drop files to attach");
    await expect(overlay).toBeVisible();

    const transfer = new DataTransfer();
    transfer.items.add(new File(["fake png"], "wireframe.png", { type: "image/png" }));
    transfer.items.add(
      new File([new Uint8Array(byteLimit + 1)], "capture.mov", { type: "video/quicktime" }),
    );

    const composer = canvasElement.querySelector("form")!;
    composer.dispatchEvent(
      new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: transfer }),
    );

    await waitFor(() => expect(overlay).not.toBeVisible());
    const tray = canvas.getByRole("list", { name: "Attachments" });
    const items = within(tray).getAllByRole("listitem");
    await expect(items).toHaveLength(2);
    await expect(items[0]).toHaveAttribute("aria-busy", "true");
    await waitFor(() => expect(items[0]).not.toHaveAttribute("aria-busy"));
    await expect(items[0]).toHaveTextContent("image/png · 8 B");
    await expect(items[1]).toHaveTextContent("Larger than 20 MB");

    composer.dispatchEvent(
      new DragEvent("dragenter", { bubbles: true, cancelable: true, dataTransfer: transfer }),
    );

    await waitFor(() => expect(overlay).toBeVisible());
  },
};

function RephraseDemo() {
  const editor = useRef<ComposerEditorHandle>(null);
  const [busy, setBusy] = useState(false);
  const [landed, setLanded] = useState(false);

  function rephrase() {
    setBusy(true);
    setLanded(false);
    setTimeout(() => {
      editor.current?.setValue({
        text: "Add a Rephrase action to the composer that rewrites the prompt with AI, using attached images as context.",
        mentions: [],
      });

      setBusy(false);
      setLanded(true);
      setTimeout(() => setLanded(false), 1000);
    }, 600);
  }

  return (
    <div className="w-full max-w-2xl">
      <Composer>
        <ComposerEditor
          ref={editor}
          aria-label="Message"
          value={{ text: "add a btn to rephrase my prompt w/ ai + screenshot", mentions: [] }}
          busy={busy}
        />
        <ComposerFooter>
          <ComposerFooterStart>
            <ComposerControl icon={<IconAi />} disabled={busy} onClick={rephrase}>
              Rephrase
            </ComposerControl>
          </ComposerFooterStart>
          <ComposerFooterEnd>
            <ComposerSubmit label="Send message" disabled={busy} />
          </ComposerFooterEnd>
        </ComposerFooter>
        <ComposerWave state={busy ? "working" : landed ? "landed" : "idle"} />
      </Composer>
    </div>
  );
}

export const ContextUsage: Story = {
  render: () => (
    <div className="flex w-full max-w-2xl flex-col gap-3">
      {[38, 0, 104].map((percent) => (
        <Composer key={percent}>
          <ComposerFooter>
            <ComposerFooterStart>
              <ComposerControl icon={<IconAi />}>Fixture Opus</ComposerControl>
            </ComposerFooterStart>
            <ComposerFooterEnd>
              <ComposerUsage
                percent={percent}
                label={`Context used: ${percent * 2}k of 200k tokens, ${percent}%`}
              />
              <ComposerSubmit label="Send message" />
            </ComposerFooterEnd>
          </ComposerFooter>
        </Composer>
      ))}
    </div>
  ),
  play: async ({ canvas, canvasElement }) => {
    const label = "Context used: 76k of 200k tokens, 38%";
    const usage = canvas.getByRole("meter", { name: label });

    await expect(usage).toHaveTextContent("38%");
    await expect(usage).toHaveAttribute("aria-valuenow", "38");

    for (let step = 0; step < 5 && document.activeElement !== usage; step += 1)
      await userEvent.tab();

    await expect(usage).toHaveFocus();
    await waitFor(() =>
      expect(within(canvasElement.ownerDocument.body).getByText(label)).toBeVisible(),
    );

    const full = canvas.getByRole("meter", { name: /104%$/ });

    await expect(full).toHaveTextContent("104%");
    await expect(full).toHaveAttribute("aria-valuenow", "100");
  },
};

function ToastsDemo() {
  const [working, setWorking] = useState(false);
  const [notice, setNotice] = useState(true);

  return (
    <div className="flex w-full max-w-2xl flex-col">
      <ComposerToasts className="mx-6">
        {working && (
          <ComposerToast
            key="working"
            icon={<Spinner role={undefined} aria-label={undefined} />}
            title="Working on it…"
          />
        )}
        {notice && (
          <ComposerToast
            key="notice"
            icon={<IconChat />}
            title="Two things to know"
            onDismiss={() => setNotice(false)}
            action={
              <Button type="button" size="sm" variant="outline">
                Learn more
              </Button>
            }
          >
            <ul className="list-disc pl-10">
              <li>A toast can hold a list.</li>
              <li>It can also hold an action.</li>
            </ul>
          </ComposerToast>
        )}
      </ComposerToasts>
      <Composer>
        <ComposerFooter>
          <ComposerFooterStart>
            <ComposerControl aria-pressed={working} onClick={() => setWorking(!working)}>
              Work
            </ComposerControl>
          </ComposerFooterStart>
          <ComposerFooterEnd>
            <ComposerSubmit label="Send message" />
          </ComposerFooterEnd>
        </ComposerFooter>
      </Composer>
    </div>
  );
}

export const Toasts: Story = {
  render: () => <ToastsDemo />,
  play: async ({ canvas }) => {
    const work = canvas.getByRole("button", { name: "Work" });

    await expect(canvas.getByText("A toast can hold a list.")).toBeVisible();

    await userEvent.click(work);
    await waitFor(() => expect(canvas.getByText("Working on it…")).toBeVisible());

    await userEvent.click(canvas.getByRole("button", { name: "Close toast" }));
    await waitFor(() => expect(canvas.queryByText("Two things to know")).toBeNull());
    await expect(canvas.getByText("Working on it…")).toBeVisible();

    await userEvent.click(work);
    await waitFor(() => expect(canvas.queryByText("Working on it…")).toBeNull());
  },
};

export const Rephrasing: Story = {
  render: () => <RephraseDemo />,
  play: async ({ canvas, canvasElement }) => {
    const input = canvas.getByRole("combobox", { name: "Message" });
    const composer = canvasElement.querySelector<HTMLElement>("[data-slot=composer]")!;
    await expect(composer.querySelector("[data-slot=composer-wave]")).toBeNull();

    await userEvent.click(canvas.getByRole("button", { name: "Rephrase" }));
    await expect(input).toHaveAttribute("aria-busy", "true");
    await expect(input).toHaveAttribute("contenteditable", "false");
    await expect(input).not.toHaveAttribute("aria-disabled");
    await expect(composer.querySelector("[data-slot=composer-wave]")).toHaveAttribute(
      "data-state",
      "working",
    );

    await waitFor(() => expect(input).toHaveTextContent(/Add a Rephrase action/));
    await expect(input).not.toHaveAttribute("aria-busy");
    await waitFor(() => expect(input).toHaveAttribute("contenteditable", "true"));
  },
};

function SuggestionDemo() {
  const [value, setValue] = useState(emptyValue);

  return (
    <div className="w-full max-w-md">
      <Composer>
        <ComposerEditor
          aria-label="Message"
          value={value}
          onChange={setValue}
          placeholder="Write a message…"
          suggestion="Run the full test suite, then open a pull request with a summary of the changes"
        />
        <ComposerFooter>
          <ComposerFooterEnd>
            <ComposerSubmit label="Send message" />
          </ComposerFooterEnd>
        </ComposerFooter>
      </Composer>
    </div>
  );
}

export const Suggestion: Story = {
  render: () => <SuggestionDemo />,
  play: async ({ canvas }) => {
    const suggestion =
      "Run the full test suite, then open a pull request with a summary of the changes";

    const input = canvas.getByRole("combobox", { name: "Message" });
    const send = canvas.getByRole("button", { name: "Send message" });

    await expect(input).toHaveAttribute("aria-placeholder", suggestion);
    await expect(canvas.getByText("Tab")).toBeVisible();

    await userEvent.click(input);
    await userEvent.tab({ shift: true });
    await expect(input).not.toHaveFocus();
    await expect(input).toHaveTextContent("");

    await userEvent.click(input);
    await userEvent.keyboard("Hi");
    await userEvent.tab();
    await expect(input).toHaveTextContent(/^Hi$/);
    await expect(send).toHaveFocus();

    await userEvent.click(input);
    await userEvent.keyboard("{Backspace}{Backspace}");
    await waitFor(() => expect(canvas.getByText("Tab")).toBeVisible());
    await userEvent.tab();
    await waitFor(() => expect(input).toHaveTextContent(suggestion));
    await expect(input).toHaveFocus();
    await expect(canvas.queryByText("Tab")).toBeNull();

    await userEvent.tab();
    await expect(send).toHaveFocus();
  },
};
