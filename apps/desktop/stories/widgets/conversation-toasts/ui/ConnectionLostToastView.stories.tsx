import { ComposerToasts } from "@chef/ui/components/composer";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent } from "storybook/test";

import { ConnectionLostToastView } from "../../../../src/renderer/widgets/conversation-toasts/ui/ConnectionLostToastView";

const meta = {
  title: "Conversation/Connection lost toast",
  component: ConnectionLostToastView,
  decorators: [
    (Story) => (
      <div className="w-xl">
        <ComposerToasts>
          <Story />
        </ComposerToasts>
      </div>
    ),
  ],
  args: {
    resuming: false,
    message: "The provider closed the connection before the answer was complete.",
    error: undefined,
    disabled: false,
    sending: false,
    onContinue: fn(),
  },
} satisfies Meta<typeof ConnectionLostToastView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Lost: Story = {
  play: async ({ args, canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Continue" }));
    await expect(args.onContinue).toHaveBeenCalledOnce();
  },
};

export const WithoutAMessage: Story = { args: { message: null } };

export const Reconnecting: Story = {
  args: { resuming: true },
  play: async ({ canvas }) => {
    await expect(canvas.getByText("Reconnecting to the model provider…")).toBeInTheDocument();
    await expect(canvas.queryByRole("button", { name: "Continue" })).not.toBeInTheDocument();
  },
};

export const Sending: Story = {
  args: { sending: true },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("button", { name: "Continue" })).toBeDisabled();
  },
};

export const Offline: Story = { args: { disabled: true } };

export const Failed: Story = {
  args: { error: "Chef couldn’t send the message. Try again." },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("alert")).toHaveTextContent("Chef couldn’t send the message");
  },
};
