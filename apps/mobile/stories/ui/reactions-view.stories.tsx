import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { expect, fn } from "storybook/test";

import {
  ReactionBarView,
  ReactionChipView,
  ReactionOptionView,
  ReactionsView,
} from "../../src/ui/reactions-view";
import { Txt } from "../../src/ui/text";
import { MessageView, TranscriptBlockView } from "../../src/ui/transcript-view";

const pick = fn();

const meta = {
  title: "UI/Reactions",
  component: ReactionChipView,
  args: { emoji: "👍", label: "Thumbs up", onPress: fn() },
  render: (args) => (
    <TranscriptBlockView>
      <MessageView label="Agent: Shall I open the pull request?" onHold={fn()}>
        <Txt>Shall I open the pull request?</Txt>
      </MessageView>
      <ReactionsView>
        <ReactionChipView {...args} />
      </ReactionsView>
    </TranscriptBlockView>
  ),
} satisfies Meta<typeof ReactionChipView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Taken: Story = {
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Thumbs up" }));
    await expect(args.onPress).toHaveBeenCalled();
  },
};

export const Waiting: Story = { args: { waiting: true } };

export const JustPicked: Story = { args: { emoji: "🎉", label: "Party popper", picked: true } };

export const Bar: Story = {
  render: () => (
    <ReactionBarView>
      <ReactionOptionView emoji="👍" label="Thumbs up" onPress={pick} />
      <ReactionOptionView emoji="❤️" label="Heart" index={1} reacted onPress={pick} />
    </ReactionBarView>
  ),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole("button", { name: "Heart" }));
    await expect(pick).toHaveBeenCalled();
  },
};
