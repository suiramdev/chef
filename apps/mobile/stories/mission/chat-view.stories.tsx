import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { StyleSheet, View } from "react-native";
import { expect, fn, screen } from "storybook/test";

import {
  ArchivedNoticeView,
  ChatFooterView,
  MessageMenuView,
  MissionChatView,
  NoMessagesView,
  ReadOnlyNoticeView,
  RewindView,
} from "../../src/mission/chat-view";
import { ComposerEditorView } from "../../src/ui/composer-editor-view";
import { ComposerView } from "../../src/ui/composer-view";
import { ReactionBarView, ReactionOptionView } from "../../src/ui/reactions-view";
import { Txt } from "../../src/ui/text";
import { MessageView } from "../../src/ui/transcript-view";

const restore = fn();
const reply = fn();
const rewind = fn();
const fork = fn();
const confirm = fn();
const react = fn();

const styles = StyleSheet.create({ phone: { height: 520 } });

const meta = {
  title: "Mission/Chat",
  component: MissionChatView,
  args: {
    transcript: (
      <>
        <MessageView mine label="You: Fix the scaling test" onHold={fn()}>
          <Txt>Fix the scaling test</Txt>
        </MessageView>
        <MessageView label="Bug Fixer: The pool had no limit." agent="Bug Fixer" onHold={fn()}>
          <Txt>The pool had no limit. It now stops at four workers.</Txt>
        </MessageView>
      </>
    ),
    footer: (
      <ChatFooterView>
        <ComposerView
          open={false}
          editorHeight={48}
          written={false}
          canSend={false}
          model="Claude Opus 5.5"
          rephrase="hidden"
          onAttach={fn()}
          onRephrase={fn()}
          onModel={fn()}
          onSend={fn()}
        >
          <ComposerEditorView placeholder="Message Bug Fixer" waiting>
            {null}
          </ComposerEditorView>
        </ComposerView>
      </ChatFooterView>
    ),
  },
  decorators: [
    (Story) => (
      <View style={styles.phone}>
        <Story />
      </View>
    ),
  ],
} satisfies Meta<typeof MissionChatView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Conversation: Story = {};

export const ScrolledUp: Story = {
  args: { onLatest: fn() },
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Jump to latest" }));
    await expect(args.onLatest).toHaveBeenCalled();
  },
};

export const NoMessages: Story = { args: { transcript: <NoMessagesView /> } };

export const Archived: Story = {
  args: { footer: <ArchivedNoticeView onRestore={restore} /> },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Restore" }));
    await expect(restore).toHaveBeenCalled();
  },
};

export const ReadOnly: Story = { args: { footer: <ReadOnlyNoticeView /> } };

export const MessageMenu: Story = {
  render: () => (
    <MessageMenuView
      open
      operates
      forkable
      reactions={
        <ReactionBarView>
          <ReactionOptionView emoji="👍" label="Thumbs up" onPress={react} />
          <ReactionOptionView emoji="🎉" label="Party popper" index={1} reacted onPress={react} />
        </ReactionBarView>
      }
      onCopy={fn()}
      onReply={reply}
      onRewind={rewind}
      onFork={fork}
      onClose={fn()}
    />
  ),
  play: async ({ userEvent }) => {
    await userEvent.click(await screen.findByRole("button", { name: "Reply" }));
    await expect(reply).toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: /Rewind to here/ }));
    await expect(rewind).toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: /Fork to a new mission/ }));
    await expect(fork).toHaveBeenCalled();
  },
};

export const MessageMenuBlocked: Story = {
  render: () => (
    <MessageMenuView
      open
      operates
      forkable
      rewindBlocked="Stop the agent first."
      forkBlocked="Stop the agent first."
      onCopy={fn()}
      onReply={fn()}
      onRewind={fn()}
      onFork={fn()}
      onClose={fn()}
    />
  ),
};

export const MessageMenuReadOnly: Story = {
  render: () => (
    <MessageMenuView
      open
      operates={false}
      onCopy={fn()}
      onReply={fn()}
      onRewind={fn()}
      onFork={fn()}
      onClose={fn()}
    />
  ),
  play: async () => {
    await expect(await screen.findByRole("button", { name: "Copy" })).toBeInTheDocument();
    await expect(screen.queryByRole("button", { name: "Reply" })).toBeNull();
  },
};

export const RewindToPrompt: Story = {
  render: () => <RewindView open from="prompt" onRewind={confirm} onClose={fn()} />,
  play: async ({ userEvent }) => {
    await userEvent.click(await screen.findByRole("button", { name: "Rewind" }));
    await expect(confirm).toHaveBeenCalled();
  },
};

export const RewindToResponse: Story = {
  render: () => <RewindView open from="response" busy onRewind={fn()} onClose={fn()} />,
};
