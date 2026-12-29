import { DropdownMenuItem } from "@chef/ui/components/dropdown-menu";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, screen, userEvent, waitFor } from "storybook/test";

import { MessageActions } from "../../../../src/renderer/widgets/chat-transcript/ui/MessageActions";

const meta = {
  title: "Chat transcript/Message actions",
  component: MessageActions,
  decorators: [
    (Story) => (
      <div className="group/message w-xl" tabIndex={-1}>
        <Story />
      </div>
    ),
  ],
  args: {
    text: "The sidebar keeps its scroll position now.",
    createdAt: "2026-07-14T09:30:00.000Z",
    align: "start",
  },
} satisfies Meta<typeof MessageActions>;

export default meta;

type Story = StoryObj<typeof meta>;

export const CopyOnly: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("button", { name: "Copy message" })).toBeInTheDocument();
    await expect(canvas.queryByRole("button", { name: "More actions" })).not.toBeInTheDocument();
  },
};

export const EveryAction: Story = {
  args: {
    onReply: fn(),
    rewind: { role: "assistant", disabledReason: null, onRewind: async () => true },
    fork: { disabledReason: null, onFork: async () => {} },
  },
  play: async ({ args, canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Reply" }));
    await expect(args.onReply).toHaveBeenCalledOnce();
    await userEvent.click(canvas.getByRole("button", { name: "More actions" }));
    await waitFor(async () =>
      expect(await screen.findByRole("menuitem", { name: "Rewind to here" })).toBeVisible(),
    );

    await expect(screen.getByRole("menuitem", { name: "Fork to new mission" })).toBeVisible();
  },
};

export const PluginItemOnly: Story = {
  args: { pluginItems: <DropdownMenuItem>Save as note</DropdownMenuItem> },
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "More actions" }));
    await waitFor(() =>
      expect(screen.getByRole("menuitem", { name: "Save as note" })).toBeVisible(),
    );

    await expect(screen.queryByRole("separator")).not.toBeInTheDocument();
  },
};

export const EveryActionWithPluginItem: Story = {
  args: {
    ...EveryAction.args,
    pluginItems: <DropdownMenuItem>Save as note</DropdownMenuItem>,
  },
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "More actions" }));
    await waitFor(() =>
      expect(screen.getByRole("menuitem", { name: "Save as note" })).toBeVisible(),
    );

    await expect(screen.getByRole("separator")).toBeInTheDocument();
  },
};

export const Rewinding: Story = {
  args: {
    align: "end",
    rewind: { role: "user", disabledReason: null, onRewind: async () => true },
  },
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "More actions" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Rewind to here" }));

    const dialog = await screen.findByRole("alertdialog", { name: "Rewind the conversation?" });

    await expect(dialog).toHaveTextContent("The prompt returns to the composer.");
    await userEvent.click(screen.getByRole("button", { name: "Rewind" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument(), {
      timeout: 5_000,
    });
  },
};

export const Blocked: Story = {
  args: {
    rewind: {
      role: "assistant",
      disabledReason: "Wait for the response to finish.",
      onRewind: async () => false,
    },
    fork: { disabledReason: "Wait for the response to finish.", onFork: async () => {} },
  },
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "More actions" }));
    await expect(await screen.findByRole("menuitem", { name: "Rewind to here" })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
  },
};
