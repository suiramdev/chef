import { Button } from "@chef/ui/components/button";
import {
  Composer,
  ComposerControl,
  ComposerControlSeparator,
  ComposerChip,
  ComposerContext,
  ComposerDropOverlay,
  ComposerMentionView,
  ComposerMenu,
  ComposerMenuGroup,
  ComposerMenuItem,
  ComposerMenuNote,
  ComposerMenuPopover,
  ComposerVoiceEnd,
  ComposerVoiceStatus,
  ComposerVoiceText,
  ComposerVoiceWave,
  ComposerWave,
  ComposerFooter,
  ComposerFooterEnd,
  ComposerFooterStart,
  ComposerSubmit,
  ComposerToast,
  ComposerToasts,
  ComposerUsage,
} from "@chef/ui/components/composer";
import {
  ComposerEditor,
  type ComposerEditorHandle,
  type ComposerEditorValue,
} from "@chef/ui/components/composer-editor";
import { Speck } from "@chef/ui/components/speck";
import { IconAgent } from "@pixilui/icons/react/agent";
import { IconAi } from "@pixilui/icons/react/ai";
import { IconAiBrain } from "@pixilui/icons/react/ai-brain";
import { IconAttach } from "@pixilui/icons/react/attach";
import { IconBolt } from "@pixilui/icons/react/bolt";
import { IconBrandClaude } from "@pixilui/icons/react/brand-claude";
import { IconChat } from "@pixilui/icons/react/chat";
import { IconFile } from "@pixilui/icons/react/file";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { useRef, useState } from "react";
import { expect, fn, userEvent, waitFor, within } from "storybook/test";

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
      <p role="status" className="text-body text-muted-foreground">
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
              <ComposerControl icon={<IconAi />}>Claude Opus</ComposerControl>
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
          <ComposerToast key="working" icon={<Speck state="busy" />} title="Working on it…" />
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

function SuggestionDemo({ suggestionKey }: { suggestionKey?: "Tab" | "Space" }) {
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
          suggestionKey={suggestionKey}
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

export const SuggestionWithSpace: Story = {
  render: () => <SuggestionDemo suggestionKey="Space" />,
  play: async ({ canvas }) => {
    const suggestion =
      "Run the full test suite, then open a pull request with a summary of the changes";

    const input = canvas.getByRole("combobox", { name: "Message" });
    const clear = async () => {
      await userEvent.keyboard("{Control>}a{/Control}{Backspace}");
      await waitFor(() => expect(canvas.getByText("Space")).toBeVisible());
    };

    await expect(input).toHaveAttribute("aria-placeholder", suggestion);
    await userEvent.click(input);

    await userEvent.keyboard("Hi there");
    await waitFor(() => expect(input.textContent).toBe("Hi there"));
    await clear();

    await userEvent.paste(" ");
    await waitFor(() => expect(input.textContent).toBe(" "));
    await clear();

    input.dispatchEvent(
      new InputEvent("beforeinput", {
        bubbles: true,
        cancelable: true,
        inputType: "insertText",
        data: "Hello ",
      }),
    );

    await waitFor(() => expect(input.textContent).toBe("Hello "));
    await clear();

    await userEvent.keyboard(" ");
    await waitFor(() => expect(input.textContent).toBe(suggestion));
    await userEvent.keyboard(" now");
    await waitFor(() => expect(input.textContent).toBe(`${suggestion} now`));
    await clear();

    await userEvent.keyboard("Other");
    await waitFor(() => expect(input.textContent).toBe("Other"));
  },
};

export const Mentions: Story = {
  render: () => (
    <p className="max-w-md text-body leading-7">
      Ask <ComposerMentionView kind="agent" prefix="@" label="Reviewer" title="Code reviewer" /> to
      run <ComposerMentionView kind="skill" label="code-review" /> on{" "}
      <ComposerMentionView
        kind="file"
        prefix="@"
        label="main.tsx"
        description="src/renderer/main.tsx"
      />{" "}
      for <ComposerMentionView kind="pull-request" label="#131 Follow the system theme" />, which
      closes <ComposerMentionView kind="issue" label="#117 Theme ignores the system setting" /> in{" "}
      <ComposerMentionView kind="repository" prefix="@" label="chef-web" />,{" "}
      <ComposerMentionView kind="folder" prefix="@" label="ui" /> and{" "}
      <ComposerMentionView kind="project" prefix="@" label="Pantry" />.
    </p>
  ),
  play: async ({ canvas, canvasElement }) => {
    const file = canvas.getByText("@main.tsx").closest<HTMLElement>("[data-kind]")!;
    await expect(file).toHaveTextContent("@main.tsx, src/renderer/main.tsx");
    await expect(canvas.getByText("skill")).toBeVisible();
    await expect(
      canvas.getByText("@chef-web").closest<HTMLElement>("[data-kind]"),
    ).not.toHaveAttribute("tabindex");

    await userEvent.tab();
    await userEvent.tab();
    await expect(file).toHaveFocus();
    await waitFor(() =>
      expect(
        within(canvasElement.ownerDocument.body).getByText("src/renderer/main.tsx"),
      ).toBeVisible(),
    );
  },
};

const openPullRequest = fn();

export const OpenableMention: Story = {
  render: () => (
    <p className="max-w-md text-body leading-7">
      Compare{" "}
      <ComposerMentionView
        kind="pull-request"
        label="#131 Follow the system theme"
        onOpen={openPullRequest}
      />{" "}
      with <ComposerMentionView kind="file" prefix="@" label="main.tsx" />.
    </p>
  ),
  play: async ({ canvas }) => {
    const mention = canvas.getByRole("button", { name: /Follow the system theme/ });

    await expect(canvas.getAllByRole("button")).toHaveLength(1);
    await userEvent.click(mention);
    await expect(openPullRequest).toHaveBeenCalledTimes(1);

    mention.focus();
    await userEvent.keyboard("{Enter}");
    await userEvent.keyboard(" ");
    await expect(openPullRequest).toHaveBeenCalledTimes(3);
  },
};

const pick = fn();

export const Menu: Story = {
  render: () => (
    <div className="w-80">
      <ComposerMenu aria-label="Mentions">
        <ComposerMenuGroup label="Agents">
          <ComposerMenuItem
            id="menu-reviewer"
            icon={<IconAgent />}
            label="Reviewer"
            description="Code reviewer"
            active
          />
        </ComposerMenuGroup>
        <ComposerMenuGroup label="Files">
          <ComposerMenuItem
            id="menu-composer"
            icon={<IconFile />}
            label="composer.tsx"
            description="packages/ui/src/components/ui/composer.tsx"
            truncate="start"
            onClick={pick}
          />
          <ComposerMenuItem
            id="menu-main"
            icon={<IconFile />}
            label="main.tsx"
            description="apps/desktop/src/renderer/main.tsx"
            truncate="start"
          />
        </ComposerMenuGroup>
      </ComposerMenu>
    </div>
  ),
  play: async ({ canvas }) => {
    const menu = canvas.getByRole("listbox", { name: "Mentions" });
    const files = within(menu).getByRole("group", { name: "Files" });
    await expect(within(files).getAllByRole("option")).toHaveLength(2);
    await expect(canvas.getByRole("option", { name: /Reviewer/ })).toHaveAttribute(
      "aria-selected",
      "true",
    );

    const composer = canvas.getByRole("option", { name: /composer\.tsx/ });
    await userEvent.click(composer);
    await expect(pick).toHaveBeenCalled();
    await expect(composer).not.toHaveFocus();
  },
};

function AnchoredMenu() {
  const anchor = useRef<HTMLSpanElement>(null);
  const [open, setOpen] = useState(true);

  return (
    <div className="flex max-w-md flex-col gap-3 pt-40">
      <p className="text-body">
        Open <span ref={anchor}>!dark</span>
      </p>
      <Button variant="outline" onClick={() => setOpen((current) => !current)}>
        Toggle the menu
      </Button>
      <ComposerMenuPopover
        open={open}
        getAnchorRect={() => anchor.current?.getBoundingClientRect() ?? null}
      >
        <ComposerMenuNote>No issue or pull request matches “dark”</ComposerMenuNote>
      </ComposerMenuPopover>
    </div>
  );
}

export const MenuWithoutMatch: Story = {
  render: () => <AnchoredMenu />,
  play: async ({ canvas, canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    const note = await body.findByText(/^No issue or pull request matches/);
    await waitFor(() =>
      expect(note.getBoundingClientRect().bottom).toBeLessThanOrEqual(
        canvas.getByText("!dark").getBoundingClientRect().top,
      ),
    );

    await userEvent.click(canvas.getByRole("button", { name: "Toggle the menu" }));
    await expect(body.queryByText(/^No issue or pull request matches/)).toBeNull();
  },
};

function Tray() {
  const [picture, setPicture] = useState(true);

  return (
    <Composer className="max-w-2xl">
      <ComposerContext aria-label="Attachments">
        {picture ? (
          <ComposerChip
            key="picture"
            icon={<IconAttach />}
            description="image/png · 248 KB"
            onRemove={() => setPicture(false)}
            removeLabel="Remove dashboard-mockup.png"
          >
            dashboard-mockup.png
          </ComposerChip>
        ) : null}
        <ComposerChip key="log" status="pending" description="Uploading…">
          session.log
        </ComposerChip>
        <ComposerChip
          key="recording"
          icon={<IconAttach />}
          status="error"
          description="Larger than 20 MB. Remove it to send."
        >
          session-recording.mov
        </ComposerChip>
      </ComposerContext>
      <ComposerFooter>
        <ComposerFooterStart>
          <ComposerControl icon={<IconAttach />} aria-label="Attach files" />
        </ComposerFooterStart>
        <ComposerFooterEnd>
          <ComposerSubmit label="Send message" />
        </ComposerFooterEnd>
      </ComposerFooter>
    </Composer>
  );
}

export const Attachments: Story = {
  render: () => <Tray />,
  play: async ({ canvas }) => {
    const tray = canvas.getByRole("list", { name: "Attachments" });
    const items = within(tray).getAllByRole("listitem");
    await expect(items).toHaveLength(3);
    await expect(items[1]).toHaveAttribute("aria-busy", "true");

    await userEvent.click(canvas.getByRole("button", { name: "Remove dashboard-mockup.png" }));
    await expect(within(tray).getAllByRole("listitem")).toHaveLength(2);
  },
};

export const DropTarget: Story = {
  render: () => (
    <Composer className="max-w-2xl">
      <ComposerEditor aria-label="Message" placeholder="Write a message…" />
      <ComposerDropOverlay visible />
    </Composer>
  ),
  play: async ({ canvas }) => {
    await waitFor(() => expect(canvas.getByText("Drop files to attach")).toBeVisible());
  },
};

const endVoice = fn();

export const VoiceConversation: Story = {
  render: () => (
    <Composer className="isolate max-w-2xl">
      <ComposerVoiceText>Can you also check it on Windows?</ComposerVoiceText>
      <ComposerFooter>
        <ComposerFooterStart />
        <ComposerFooterEnd>
          <ComposerVoiceStatus>Listening</ComposerVoiceStatus>
          <ComposerVoiceEnd onClick={endVoice}>End</ComposerVoiceEnd>
        </ComposerFooterEnd>
      </ComposerFooter>
      <ComposerVoiceWave speaker="you" level={() => 0.6} />
    </Composer>
  ),
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("status")).toHaveTextContent("Listening");
    await userEvent.click(canvas.getByRole("button", { name: "End" }));
    await expect(endVoice).toHaveBeenCalledOnce();
  },
};
