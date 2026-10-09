import { IconAsterisk } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconAsterisk";
import { IconBrain } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconBrain";
import { IconFileText } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconFileText";
import { IconFolder1 } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconFolder1";
import { IconLightning } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconLightning";
import { IconPaperclip2 } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconPaperclip2";
import { IconSparklesTwo } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconSparklesTwo";
import {
  Composer,
  ComposerChip,
  ComposerContext,
  ComposerControl,
  ComposerControlSeparator,
  ComposerDropOverlay,
  ComposerFooter,
  ComposerFooterEnd,
  ComposerFooterStart,
  ComposerInput,
  ComposerMenu,
  ComposerMenuGroup,
  ComposerMenuItem,
  ComposerSubmit,
} from "@chef/ui/components/composer";
import { TooltipProvider } from "@chef/ui/components/tooltip";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { type DragEvent as ReactDragEvent, useId, useLayoutEffect, useRef, useState } from "react";
import { expect, userEvent, waitFor, within } from "storybook/test";

function ComposerDemo({ disabled = false }: { disabled?: boolean }) {
  const [prompt, setPrompt] = useState("");
  const [running, setRunning] = useState(false);
  const [fast, setFast] = useState(false);
  const [lastPrompt, setLastPrompt] = useState<string | null>(null);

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

              if (prompt.trim().length === 0) return;
              setLastPrompt(prompt.trim());
              setPrompt("");
              setRunning(true);
            }}
          />
        }
      >
        <ComposerInput
          aria-label="Message"
          placeholder="Ask Chef to build, fix, or explain…"
          value={prompt}
          disabled={disabled}
          onChange={(event) => setPrompt(event.target.value)}
        />
        <ComposerFooter>
          <ComposerFooterStart>
            <ComposerControl icon={<IconAsterisk />} chevron disabled={disabled}>
              Sonnet 4.5
            </ComposerControl>
            <ComposerControlSeparator />
            <ComposerControl icon={<IconBrain />} chevron disabled={disabled}>
              High
            </ComposerControl>
            <ComposerControl
              icon={<IconLightning />}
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

const repositories = [
  { id: "web", name: "chef-web", path: "/home/dev/chef/apps/web" },
  { id: "daemon", name: "chef-daemon", path: "/home/dev/chef/apps/daemon" },
  { id: "kit", name: "composer-kit", path: "/home/dev/oss/composer-kit" },
];

const files = [
  { repository: "chef-web", path: "packages/ui/src/components/ui/composer.tsx" },
  { repository: "chef-web", path: "apps/desktop/src/renderer/shared/ui/prompt-composer.tsx" },
  { repository: "composer-kit", path: "docs/guides/composer-mentions-and-attachments.md" },
  { repository: "chef-daemon", path: "src/prompt-context.ts" },
];

const skills = [
  { name: "code-review", description: "Review the current branch against repository standards" },
  { name: "diagnosing-bugs", description: "Reproduce, isolate, and fix a failing behavior" },
  { name: "tdd", description: "Build features test-first with red-green-refactor" },
];

type ContextChip = {
  id: string;
  kind: "repository" | "file" | "skill" | "attachment";
  label: string;
  title?: string;
  description?: string;
  thumbnail?: string;
  status?: "pending" | "error";
};

type MenuOption = {
  key: string;
  group: "Repositories" | "Files" | "Skills";
  label: string;
  description: string;
  truncate: "start" | "end";
  chip: Omit<ContextChip, "id">;
};

const chipIcons = {
  repository: <IconFolder1 />,
  file: <IconFileText />,
  skill: <IconSparklesTwo />,
  attachment: <IconPaperclip2 />,
};

const basename = (path: string) => path.slice(path.lastIndexOf("/") + 1);

function formatSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;

  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function menuOptions(trigger: "@" | "/", query: string): MenuOption[] {
  const needle = query.toLowerCase();

  if (trigger === "/") {
    return skills
      .filter((skill) => skill.name.includes(needle))
      .map((skill) => ({
        key: `skill-${skill.name}`,
        group: "Skills",
        label: skill.name,
        description: skill.description,
        truncate: "end",
        chip: { kind: "skill", label: skill.name, description: skill.description },
      }));
  }

  const repositoryOptions: MenuOption[] = repositories
    .filter((repository) => repository.name.includes(needle))
    .map((repository) => ({
      key: `repository-${repository.id}`,
      group: "Repositories",
      label: repository.name,
      description: repository.path,
      truncate: "start",
      chip: { kind: "repository", label: repository.name, description: repository.path },
    }));

  const fileOptions: MenuOption[] =
    needle.length === 0
      ? []
      : files
          .filter((file) => file.path.toLowerCase().includes(needle))
          .map((file) => ({
            key: `file-${file.repository}-${file.path}`,
            group: "Files",
            label: basename(file.path),
            description: file.path,
            truncate: "start",
            chip: {
              kind: "file",
              label: basename(file.path),
              title: file.repository,
              description: file.path,
            },
          }));

  return [...repositoryOptions, ...fileOptions];
}

const initialChips: ContextChip[] = [
  { id: "c1", kind: "repository", label: "chef-web", description: "/home/dev/chef/apps/web" },
  {
    id: "c2",
    kind: "file",
    label: "prompt-composer.tsx",
    title: "chef-web",
    description: "apps/desktop/src/renderer/shared/ui/prompt-composer.tsx",
  },
  {
    id: "c3",
    kind: "skill",
    label: "code-review",
    description: "Review the current branch against repository standards",
  },
  {
    id: "c4",
    kind: "attachment",
    label: "dashboard-mockup.png",
    description: "image/png · 248 KB",
    thumbnail: sampleImage,
  },
  {
    id: "c5",
    kind: "attachment",
    label: "trace-2026-10-09.log",
    description: "Uploading…",
    status: "pending",
  },
  {
    id: "c6",
    kind: "attachment",
    label: "session-recording.mov",
    description: "Larger than 20 MB. Remove it to send.",
    status: "error",
  },
];

function ContextComposerDemo({
  initialPrompt = "",
  chips: defaultChips = [],
  dragging: defaultDragging = false,
}: {
  initialPrompt?: string;
  chips?: ContextChip[];
  dragging?: boolean;
}) {
  const id = useId();
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const pendingCaret = useRef<number | null>(null);
  const nextChip = useRef(0);
  const [prompt, setPrompt] = useState(initialPrompt);
  const [caret, setCaret] = useState(initialPrompt.length);
  const [chips, setChips] = useState(defaultChips);
  const [active, setActive] = useState(0);
  const [dismissed, setDismissed] = useState<string | null>(null);
  const [dragging, setDragging] = useState(defaultDragging);

  useLayoutEffect(() => {
    if (pendingCaret.current === null) return;
    inputRef.current?.setSelectionRange(pendingCaret.current, pendingCaret.current);
    pendingCaret.current = null;
  });

  const match = /(^|\s)([@/])([^\s@/]*)$/.exec(prompt.slice(0, caret));
  const symbol = match?.[2];
  const trigger = symbol === "@" || symbol === "/" ? symbol : null;
  const start = match ? match.index + match[1]!.length : 0;
  const menuKey = trigger ? `${start}${trigger}` : null;
  const options = trigger && menuKey !== dismissed ? menuOptions(trigger, match![3]!) : [];
  const open = options.length > 0;
  const activeIndex = Math.min(active, options.length - 1);
  const groups = (["Repositories", "Files", "Skills"] as const)
    .map((group) => ({ group, options: options.filter((option) => option.group === group) }))
    .filter((entry) => entry.options.length > 0);

  const optionId = (option: MenuOption) => `${id}-${option.key}`;

  function addChip(chip: Omit<ContextChip, "id">) {
    nextChip.current += 1;
    const created = { ...chip, id: `added-${nextChip.current}` };
    setChips((current) => [
      ...current.filter((entry) => !(chip.kind === "skill" && entry.kind === "skill")),
      created,
    ]);

    return created.id;
  }

  function choose(option: MenuOption) {
    setPrompt(prompt.slice(0, start) + prompt.slice(caret));
    setCaret(start);
    pendingCaret.current = start;
    setActive(0);
    addChip(option.chip);
  }

  function removeChip(chipId: string) {
    setChips((current) => current.filter((chip) => chip.id !== chipId));
    inputRef.current?.focus();
  }

  function attach(list: FileList | null) {
    for (const file of Array.from(list ?? [])) {
      const oversized = file.size > byteLimit;
      const chipId = addChip({
        kind: "attachment",
        label: file.name,
        description: oversized ? "Larger than 20 MB. Remove it to send." : "Uploading…",
        status: oversized ? "error" : "pending",
        thumbnail: file.type.startsWith("image/") ? sampleImage : undefined,
      });

      if (oversized) continue;
      setTimeout(() => {
        setChips((current) =>
          current.map((chip) =>
            chip.id === chipId
              ? {
                  ...chip,
                  status: undefined,
                  description: `${file.type || "File"} · ${formatSize(file.size)}`,
                }
              : chip,
          ),
        );
      }, 400);
    }
  }

  const carrying = (event: ReactDragEvent) => event.dataTransfer.types.includes("Files");

  return (
    <TooltipProvider>
      <div className="flex w-full max-w-2xl flex-col gap-3">
        <Composer
          render={<form onSubmit={(event) => event.preventDefault()} />}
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
          <ComposerContext aria-label="Message context">
            {chips.map((chip) => (
              <ComposerChip
                key={chip.id}
                icon={chipIcons[chip.kind]}
                thumbnail={chip.thumbnail}
                status={chip.status}
                title={chip.title}
                description={chip.description}
                onRemove={() => removeChip(chip.id)}
                removeLabel={`Remove ${chip.label}`}
              >
                {chip.kind === "skill" ? `/${chip.label}` : chip.label}
              </ComposerChip>
            ))}
          </ComposerContext>
          {open ? (
            <ComposerMenu id={`${id}-menu`} aria-label={trigger === "/" ? "Skills" : "Mentions"}>
              {groups.map(({ group, options: groupOptions }) => (
                <ComposerMenuGroup key={group} label={group}>
                  {groupOptions.map((option) => (
                    <ComposerMenuItem
                      key={option.key}
                      id={optionId(option)}
                      active={options.indexOf(option) === activeIndex}
                      icon={chipIcons[option.chip.kind]}
                      label={option.label}
                      description={option.description}
                      truncate={option.truncate}
                      onClick={() => choose(option)}
                    />
                  ))}
                </ComposerMenuGroup>
              ))}
            </ComposerMenu>
          ) : null}
          <ComposerInput
            ref={inputRef}
            aria-label="Message"
            role="combobox"
            aria-autocomplete="list"
            aria-expanded={open}
            aria-controls={open ? `${id}-menu` : undefined}
            aria-activedescendant={open ? optionId(options[activeIndex]!) : undefined}
            placeholder="Ask Chef… @ to mention, / for skills"
            value={prompt}
            onChange={(event) => {
              setPrompt(event.target.value);
              setCaret(event.target.selectionStart);
              setActive(0);
            }}
            onSelect={(event) => setCaret(event.currentTarget.selectionStart)}
            onPaste={(event) => {
              if (event.clipboardData.files.length === 0) return;
              event.preventDefault();
              attach(event.clipboardData.files);
            }}
            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing || event.keyCode === 229) return;

              if (open) {
                if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                  event.preventDefault();
                  const step = event.key === "ArrowDown" ? 1 : -1;
                  setActive((activeIndex + step + options.length) % options.length);

                  return;
                }

                if (event.key === "Enter" || event.key === "Tab") {
                  event.preventDefault();
                  choose(options[activeIndex]!);

                  return;
                }

                if (event.key === "Escape") {
                  event.preventDefault();
                  setDismissed(menuKey);

                  return;
                }
              }

              const { selectionStart, selectionEnd } = event.currentTarget;

              if (
                event.key === "Backspace" &&
                selectionStart === 0 &&
                selectionEnd === 0 &&
                chips.length > 0
              ) {
                event.preventDefault();
                setChips(chips.slice(0, -1));
              }
            }}
          />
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
                icon={<IconPaperclip2 />}
                aria-label="Attach files"
                onClick={() => fileInputRef.current?.click()}
              />
              <ComposerControlSeparator />
              <ComposerControl icon={<IconAsterisk />} chevron>
                Sonnet 4.5
              </ComposerControl>
            </ComposerFooterStart>
            <ComposerFooterEnd>
              <ComposerSubmit
                mode="send"
                label="Send message"
                disabled={prompt.trim().length === 0}
              />
            </ComposerFooterEnd>
          </ComposerFooter>
          <ComposerDropOverlay visible={dragging} />
        </Composer>
      </div>
    </TooltipProvider>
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
    const input = canvas.getByRole("textbox", { name: "Message" });
    const send = canvas.getByRole("button", { name: "Send message" });
    await expect(send).toBeDisabled();

    const initialHeight = input.getBoundingClientRect().height;
    await userEvent.click(input);
    await userEvent.type(
      input,
      "Refactor the session store{Enter}Keep the API{Enter}Add tests{Enter}Then summarize{Enter}Thanks",
    );

    await waitFor(() =>
      expect(input.getBoundingClientRect().height).toBeGreaterThan(initialHeight),
    );

    await expect(send).toBeEnabled();

    await userEvent.click(send);
    await expect(canvas.getByRole("status")).toHaveTextContent(
      "Running: Refactor the session store",
    );

    await expect(input).toHaveValue("");
    const stop = await canvas.findByRole("button", { name: "Stop run" });
    await expect(stop).toHaveAttribute("type", "button");

    await userEvent.click(stop);
    await expect(canvas.getByRole("status")).toHaveTextContent("Idle");
    await expect(canvas.getByRole("button", { name: "Send message" })).toHaveAttribute(
      "type",
      "submit",
    );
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
    await expect(canvas.getByRole("textbox", { name: "Message" })).toBeDisabled();
    await expect(canvas.getByRole("button", { name: "Send message" })).toBeDisabled();
    await expect(canvas.getByRole("button", { name: "Sonnet 4.5" })).toBeDisabled();
  },
};

export const ContextTray: Story = {
  render: () => <ContextComposerDemo chips={initialChips} />,
  play: async ({ canvas }) => {
    const tray = canvas.getByRole("list", { name: "Message context" });
    const items = within(tray).getAllByRole("listitem");
    await expect(items).toHaveLength(6);
    await expect(items[4]).toHaveAttribute("aria-busy", "true");
    await expect(canvas.getByRole("button", { name: "Remove chef-web" })).toBeEnabled();
  },
};

export const RemoveContext: Story = {
  render: () => <ContextComposerDemo chips={initialChips} />,
  play: async ({ canvas, canvasElement }) => {
    const tray = canvas.getByRole("list", { name: "Message context" });
    const input = canvas.getByRole("combobox", { name: "Message" });

    const remove = canvas.getByRole("button", { name: "Remove prompt-composer.tsx" });
    remove.focus();
    const tooltipTitle = await within(canvasElement.ownerDocument.body).findByText("chef-web", {
      selector: "[data-slot=tooltip-content] *",
    });

    await waitFor(() => expect(tooltipTitle).toBeVisible());

    await userEvent.click(remove);
    await expect(within(tray).getAllByRole("listitem")).toHaveLength(5);
    await expect(within(tray).queryByText("prompt-composer.tsx")).not.toBeInTheDocument();
    await expect(input).toHaveFocus();

    await userEvent.keyboard("{Backspace}");
    await expect(within(tray).getAllByRole("listitem")).toHaveLength(4);
    await expect(within(tray).queryByText("session-recording.mov")).not.toBeInTheDocument();
  },
};

export const MentionMenu: Story = {
  render: () => <ContextComposerDemo initialPrompt="Explain how @comp" />,
  play: async ({ canvas }) => {
    const input = canvas.getByRole("combobox", { name: "Message" });
    const menu = canvas.getByRole("listbox", { name: "Mentions" });
    await expect(input).toHaveAttribute("aria-expanded", "true");
    await expect(within(menu).getByRole("group", { name: "Repositories" })).toBeVisible();
    const filesGroup = within(menu).getByRole("group", { name: "Files" });
    await expect(within(filesGroup).getAllByRole("option")).toHaveLength(3);
  },
};

export const MentionKeyboard: Story = {
  render: () => <ContextComposerDemo initialPrompt="Explain how @comp" />,
  play: async ({ canvas }) => {
    const input = canvas.getByRole<HTMLTextAreaElement>("combobox", { name: "Message" });
    const menu = canvas.getByRole("listbox", { name: "Mentions" });

    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
    await userEvent.keyboard("{ArrowDown}");
    const options = within(menu).getAllByRole("option");
    await expect(options[1]).toHaveAttribute("aria-selected", "true");
    await expect(input).toHaveAttribute("aria-activedescendant", options[1]!.id);

    await userEvent.keyboard("{Enter}");
    await expect(canvas.queryByRole("listbox")).not.toBeInTheDocument();
    await expect(input).toHaveValue("Explain how ");
    const tray = canvas.getByRole("list", { name: "Message context" });
    await expect(within(tray).getByRole("listitem")).toHaveTextContent("composer.tsx");

    await userEvent.keyboard("@chef");
    await expect(await canvas.findByRole("listbox", { name: "Mentions" })).toBeVisible();
    await userEvent.keyboard("{Escape}");
    await expect(canvas.queryByRole("listbox")).not.toBeInTheDocument();
    await expect(input).toHaveValue("Explain how @chef");
  },
};

export const SkillsMenu: Story = {
  render: () => <ContextComposerDemo initialPrompt="/" />,
  play: async ({ canvas }) => {
    const menu = canvas.getByRole("listbox", { name: "Skills" });
    await expect(within(menu).getAllByRole("option")).toHaveLength(3);
  },
};

export const PickSkill: Story = {
  render: () => <ContextComposerDemo initialPrompt="/" />,
  play: async ({ canvas }) => {
    const input = canvas.getByRole<HTMLTextAreaElement>("combobox", { name: "Message" });
    const menu = canvas.getByRole("listbox", { name: "Skills" });

    input.focus();
    input.setSelectionRange(1, 1);
    await userEvent.keyboard("dia");
    await expect(within(menu).getAllByRole("option")).toHaveLength(1);
    await userEvent.click(within(menu).getByRole("option", { name: /diagnosing-bugs/ }));

    await expect(input).toHaveValue("");
    await expect(input).toHaveFocus();
    const tray = canvas.getByRole("list", { name: "Message context" });
    await expect(within(tray).getByRole("listitem")).toHaveTextContent("/diagnosing-bugs");
  },
};

export const DropOverlay: Story = {
  render: () => <ContextComposerDemo chips={initialChips.slice(0, 2)} dragging />,
  play: async ({ canvas }) => {
    await expect(canvas.getByText("Drop files to attach")).toBeVisible();
  },
};

export const DropFiles: Story = {
  render: () => <ContextComposerDemo dragging />,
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
    const tray = canvas.getByRole("list", { name: "Message context" });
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
