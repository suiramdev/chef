import { ComposerMenuGroup, ComposerMenuItem } from "@chef/ui/components/composer";
import { ComposerEditor, type ComposerEditorValue } from "@chef/ui/components/composer-editor";
import { IconFile } from "@pixilui/icons/react/file";
import { IconNote } from "@pixilui/icons/react/note";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { expect, fn, screen, userEvent } from "storybook/test";

import { FindBar } from "../../../src/renderer/shared/ui/find";
import {
  PromptComposerView,
  AttachButtonView,
  ComposerButtonView,
  DictateButtonView,
  EndConversationButtonView,
  MuteButtonView,
  ProjectMentionIconView,
  PromptContextUsageView,
  PromptMenuView,
  PromptSubmitView,
  RephraseButtonView,
  RephrasedNoteView,
  StartConversationButtonView,
  VoiceStatusView,
} from "../../../src/renderer/shared/ui/prompt-composer-view";

const stop = fn();
const undo = fn();

function Editor({ text, busy = false }: { text: string; busy?: boolean }) {
  const [value, setValue] = useState<ComposerEditorValue>({ text, mentions: [] });

  return (
    <ComposerEditor
      id="story-prompt"
      value={value}
      onChange={setValue}
      busy={busy}
      placeholder="Ask Chef to build something"
      aria-label="Message"
    />
  );
}

const meta = {
  title: "Shared/Prompt composer",
  component: PromptComposerView,
  decorators: [
    (Story) => (
      <div className="w-2xl max-w-full" onSubmit={(event) => event.preventDefault()}>
        <Story />
      </div>
    ),
  ],
  args: {
    id: "story",
    formLabel: "New message",
    onSubmit: fn(),
    editor: <Editor text="" />,
    actions: (
      <>
        <AttachButtonView disabled={false} onAttach={fn()} />
        <RephraseButtonView rephrasing={false} disabled={false} onRephrase={fn()} onStop={fn()} />
        <ComposerButtonView label="Insert a template" icon={<IconNote />} />
      </>
    ),
    end: <PromptSubmitView label="Send" />,
    wave: "idle",
    dragging: false,
    onPick: fn(),
    hasRepositories: true,
    suggesting: false,
    rephraseAvailable: true,
    status: "",
  },
} satisfies Meta<typeof PromptComposerView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Empty: Story = {
  play: async ({ args, canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Send" }));
    await expect(args.onSubmit).toHaveBeenCalledOnce();
  },
};

export const Drafted: Story = {
  args: {
    editor: <Editor text="Keep the sidebar where it was when I open a mission." />,
    end: (
      <>
        <PromptContextUsageView usedTokens={48_200} contextWindow={200_000} />
        <PromptSubmitView label="Send" />
      </>
    ),
  },
  play: async ({ canvas }) => {
    await expect(
      canvas.getByRole("meter", { name: "Context used: 48.2k of 200k tokens, 24%" }),
    ).toBeVisible();
  },
};

export const Rephrasing: Story = {
  args: {
    editor: <Editor text="sidebar jumps pls fix" busy />,
    wave: "working",
    status: "Rephrasing your prompt…",
    actions: (
      <>
        <AttachButtonView disabled={false} onAttach={fn()} />
        <RephraseButtonView rephrasing disabled onRephrase={fn()} onStop={stop} />
      </>
    ),
  },
  play: async ({ canvas }) => {
    canvas.getByRole("button", { name: "Stop rephrasing" }).focus();
    await userEvent.keyboard("{Escape}");
    await expect(stop).toHaveBeenCalledOnce();
  },
};

export const Rephrased: Story = {
  args: {
    editor: <Editor text="Keep the sidebar in place when a mission opens." />,
    status: "Prompt rephrased.",
    end: (
      <>
        <RephrasedNoteView onUndo={undo} />
        <PromptSubmitView label="Send" />
      </>
    ),
  },
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Undo" }));
    await expect(undo).toHaveBeenCalledOnce();
  },
};

export const Problem: Story = {
  args: { issue: "Wait for attachments to finish uploading before sending." },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("alert")).toBeVisible();
  },
};

export const DroppingFiles: Story = { args: { dragging: true } };

export const Working: Story = {
  args: { end: <PromptSubmitView mode="stop" label="Stop" onStop={fn()} /> },
};

export const WithHeader: Story = {
  args: { header: <p className="px-4 pt-3 text-body text-muted-foreground">Replying to Dev</p> },
};

export const Finding: Story = {
  args: {
    find: <FindBar label="Find in message" request={1} getTarget={() => null} onClose={fn()} />,
  },
};

export const Suggestions: Story = {
  args: {
    menu: (
      <PromptMenuView
        id="suggestions"
        label="Context suggestions"
        notes={["Keep typing to find issues and pull requests"]}
        getAnchorRect={() => new DOMRect(40, 320, 0, 20)}
      >
        <ComposerMenuGroup label="Files">
          <ComposerMenuItem
            id="suggestion-file"
            active
            icon={<IconFile />}
            label="Sidebar.tsx"
            description="kitchen/src/app/Sidebar.tsx"
            truncate="start"
          />
        </ComposerMenuGroup>
        <ComposerMenuGroup label="Projects">
          <ComposerMenuItem
            id="suggestion-project"
            icon={<ProjectMentionIconView />}
            label="Kitchen"
          />
          <ComposerMenuItem
            id="suggestion-image"
            icon={<ProjectMentionIconView image="/assets/chef.png" />}
            label="Chef"
          />
        </ComposerMenuGroup>
      </PromptMenuView>
    ),
  },
  play: async () => {
    await expect(
      await screen.findByRole("listbox", { name: "Context suggestions" }),
    ).toBeInTheDocument();

    await expect(screen.getByRole("option", { name: /Sidebar.tsx/ })).toHaveAttribute(
      "aria-selected",
      "true",
    );
  },
};

export const NoSuggestions: Story = {
  args: {
    menu: (
      <PromptMenuView
        id="suggestions"
        notes={["No issue or mission matches “sidebar”"]}
        getAnchorRect={() => new DOMRect(40, 320, 0, 20)}
      />
    ),
  },
  play: async () => {
    await expect(
      await screen.findByText("No issue or mission matches “sidebar”"),
    ).toBeInTheDocument();

    await expect(screen.queryByRole("listbox")).toBeNull();
  },
};

const dictate = fn();
const finishDictation = fn();
const converse = fn();
const mute = fn();
const endConversation = fn();

const talking = (status: string) => (
  <>
    <VoiceStatusView>{status}</VoiceStatusView>
    <EndConversationButtonView onEnd={endConversation} />
  </>
);

export const VoiceReady: Story = {
  args: {
    end: (
      <>
        <DictateButtonView
          dictating={false}
          disabled={false}
          onDictate={dictate}
          onFinish={finishDictation}
        />
        <StartConversationButtonView disabled={false} onStart={converse} />
        <PromptSubmitView label="Send" />
      </>
    ),
  },
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Dictate" }));
    await expect(dictate).toHaveBeenCalledOnce();
    await userEvent.click(canvas.getByRole("button", { name: "Start voice conversation" }));
    await expect(converse).toHaveBeenCalledOnce();
  },
};

export const Dictating: Story = {
  args: {
    editor: <Editor text="Check why the login test fails on the CI, and fix it if it is a" />,
    voice: "you",
    voiceLevel: () => 0.6,
    end: (
      <>
        <VoiceStatusView>Listening</VoiceStatusView>
        <DictateButtonView
          dictating
          disabled={false}
          onDictate={dictate}
          onFinish={finishDictation}
        />
        <PromptSubmitView label="Send" />
      </>
    ),
  },
  play: async ({ canvas }) => {
    canvas.getByRole("button", { name: "Stop dictating" }).focus();
    await userEvent.keyboard("{Escape}");
    await expect(finishDictation).toHaveBeenCalledOnce();
  },
};

export const ConversationWaiting: Story = {
  args: {
    voice: "waiting",
    conversation: "Say something to Lead",
    conversationMuted: true,
    actions: <MuteButtonView muted={false} onToggle={mute} />,
    end: talking("Listening"),
  },
  play: async ({ canvas }) => {
    await expect(canvas.queryByRole("combobox")).toBeNull();
    await userEvent.click(canvas.getByRole("button", { name: "Mute" }));
    await expect(mute).toHaveBeenCalledOnce();
    await userEvent.click(canvas.getByRole("button", { name: "End" }));
    await expect(endConversation).toHaveBeenCalledOnce();
  },
};

export const ConversationYouSpeak: Story = {
  args: {
    voice: "you",
    voiceLevel: () => 0.6,
    conversation: "Can you also check it on Windows?",
    actions: <MuteButtonView muted={false} onToggle={mute} />,
    end: talking("Listening"),
  },
};

export const ConversationAgentWorks: Story = {
  args: {
    conversation: "Reading the CI log",
    conversationMuted: true,
    actions: <MuteButtonView muted onToggle={mute} />,
    end: talking("Lead is working"),
  },
};

export const ConversationAgentSpeaks: Story = {
  args: {
    voice: "agent",
    voiceLevel: () => 0.6,
    conversation: "",
    actions: <MuteButtonView muted={false} onToggle={mute} />,
    end: talking("Lead is speaking"),
  },
};
