import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent } from "storybook/test";

import { MergedToastView } from "../../../../src/renderer/pages/mission/ui/MergedToastView";

const meta = {
  title: "Mission/Merged toast",
  component: MergedToastView,
  decorators: [
    (Story) => (
      <div className="w-2xl">
        <Story />
      </div>
    ),
  ],
  args: {
    title: "Pull request #42 is merged.",
    pending: false,
    onDismiss: fn(),
    onDelete: fn(),
    onArchive: fn(),
  },
} satisfies Meta<typeof MergedToastView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const OnePullRequest: Story = {
  play: async ({ args, canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Archive" }));
    await expect(args.onArchive).toHaveBeenCalledOnce();
    await userEvent.click(canvas.getByRole("button", { name: "Delete…" }));
    await expect(args.onDelete).toHaveBeenCalledOnce();
    await userEvent.click(canvas.getByRole("button", { name: "Close toast" }));
    await expect(args.onDismiss).toHaveBeenCalledOnce();
  },
};

export const SeveralPullRequests: Story = { args: { title: "2 pull requests are merged." } };

export const Archiving: Story = {
  args: { pending: true },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("button", { name: "Archive" })).toBeDisabled();
  },
};
