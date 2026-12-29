import { ComposerToast } from "@chef/ui/components/composer";
import { IconWarning } from "@pixilui/icons/react/warning";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent } from "storybook/test";

import { ConnectionLostToastView } from "../../../../src/renderer/widgets/conversation-toasts/ui/ConnectionLostToastView";
import { ConversationToastsView } from "../../../../src/renderer/widgets/conversation-toasts/ui/ConversationToastsView";

const meta = {
  title: "Conversation/Toasts",
  component: ConversationToastsView,
  decorators: [
    (Story) => (
      <div className="w-xl">
        <Story />
      </div>
    ),
  ],
  args: { compacting: true, onDismiss: fn() },
} satisfies Meta<typeof ConversationToastsView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Compacting: Story = {
  play: async ({ args, canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Close toast" }));
    await expect(args.onDismiss).toHaveBeenCalledOnce();
  },
};

export const WithAnother: Story = {
  args: {
    children: <ComposerToast key="offline" icon={<IconWarning />} title="Studio is offline" />,
  },
};

export const ConnectionLost: Story = {
  args: {
    compacting: false,
    connectionLost: (
      <ConnectionLostToastView
        resuming={false}
        message="The provider closed the connection."
        error={undefined}
        disabled={false}
        sending={false}
        onContinue={fn()}
      />
    ),
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("button", { name: "Continue" })).toBeEnabled();
  },
};
