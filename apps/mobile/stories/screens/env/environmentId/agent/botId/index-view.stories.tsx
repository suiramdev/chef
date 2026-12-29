import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { StyleSheet, View } from "react-native";
import { expect, fn, screen } from "storybook/test";

import {
  AgentChatView,
  AgentHelloView,
  AgentMessageMenuView,
  AgentReadOnlyView,
  EarlierMessagesView,
  MissingAgentChatView,
} from "../../../../../../src/screens/env/environmentId/agent/botId/index-view";
import { AvatarView } from "../../../../../../src/ui/avatar-view";
import { ComposerEditorView } from "../../../../../../src/ui/composer-editor-view";
import { ComposerView } from "../../../../../../src/ui/composer-view";
import { Txt } from "../../../../../../src/ui/text";
import { MessageView } from "../../../../../../src/ui/transcript-view";

const earlier = fn();
const reply = fn();

const styles = StyleSheet.create({ phone: { height: 560 } });

const meta = {
  title: "Screens/Agent/Chat",
  component: AgentChatView,
  args: {
    name: "Bug Fixer",
    title: "Finds out why it breaks",
    onProfile: fn(),
    onWaiting: fn(),
    transcript: (
      <>
        <EarlierMessagesView onLoad={earlier} />
        <MessageView label="Bug Fixer: The test is fixed." agent="Bug Fixer" onHold={fn()}>
          <Txt>The test is fixed.</Txt>
        </MessageView>
      </>
    ),
    children: (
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
    ),
  },
  decorators: [
    (Story) => (
      <View style={styles.phone}>
        <Story />
      </View>
    ),
  ],
} satisfies Meta<typeof AgentChatView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Conversation: Story = {
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "About Bug Fixer" }));
    await expect(args.onProfile).toHaveBeenCalled();
    await userEvent.click(canvas.getByRole("button", { name: "Load earlier messages" }));
    await expect(earlier).toHaveBeenCalled();
  },
};

export const WaitingOnYou: Story = {
  args: { waiting: "Fix the scaling test" },
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Open" }));
    await expect(args.onWaiting).toHaveBeenCalled();
  },
};

export const FirstMessage: Story = {
  args: {
    transcript: (
      <AgentHelloView
        avatar={<AvatarView avatar="fox" size={92} />}
        name="Bug Fixer"
        description="Reproduces a bug, then fixes its cause."
      />
    ),
  },
};

export const ReadOnly: Story = { args: { children: <AgentReadOnlyView /> } };

export const MessageMenu: Story = {
  args: {
    menu: <AgentMessageMenuView open onCopy={fn()} onReply={reply} onClose={fn()} />,
  },
  play: async ({ userEvent }) => {
    await userEvent.click(await screen.findByRole("button", { name: "Reply" }));
    await expect(reply).toHaveBeenCalled();
  },
};

export const Missing: Story = { render: () => <MissingAgentChatView /> };
