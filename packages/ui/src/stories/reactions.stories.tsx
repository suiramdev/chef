import {
  ReactionChip,
  ReactionOption,
  ReactionOptions,
  Reactions,
} from "@chef/ui/components/reactions";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { expect, fn, userEvent, waitFor } from "storybook/test";

const meta = {
  title: "Primitives/Reactions",
  component: ReactionChip,
  args: { emoji: "👍", label: "Thumbs up", gesture: "tip", onRemove: fn() },
  render: (args) => (
    <div className="p-16">
      <Reactions>
        <ReactionChip {...args} />
      </Reactions>
    </div>
  ),
} satisfies Meta<typeof ReactionChip>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Playground: Story = {
  play: async ({ args, canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: /^Thumbs up/ }));
    await expect(args.onRemove).toHaveBeenCalledOnce();
  },
};

export const Waiting: Story = { args: { waiting: true } };

export const ReadOnly: Story = { args: { onRemove: undefined } };

function PickAndTakeBack() {
  const [reacted, setReacted] = useState(false);

  return (
    <div className="flex flex-col items-start gap-6 p-16">
      <ReactionOptions label="React">
        <ReactionOption
          emoji="🎉"
          label="Party popper"
          gesture="shake"
          pressed={reacted}
          onPick={() => setReacted(true)}
        />
        <ReactionOption emoji="👀" label="Eyes" gesture="look" index={1} onPick={() => {}} />
      </ReactionOptions>
      <Reactions>
        {reacted && (
          <ReactionChip
            key="🎉"
            emoji="🎉"
            label="Party popper reaction"
            gesture="shake"
            celebrate
            onRemove={() => setReacted(false)}
          />
        )}
      </Reactions>
    </div>
  );
}

export const Reacting: Story = {
  render: () => <PickAndTakeBack />,
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Party popper" }));
    await userEvent.keyboard("{ArrowRight}");
    await expect(canvas.getByRole("button", { name: "Eyes" })).toHaveFocus();
    await userEvent.click(await canvas.findByRole("button", { name: /^Party popper reaction/ }));
    await waitFor(() =>
      expect(
        canvas.queryByRole("button", { name: /^Party popper reaction/ }),
      ).not.toBeInTheDocument(),
    );
  },
};
