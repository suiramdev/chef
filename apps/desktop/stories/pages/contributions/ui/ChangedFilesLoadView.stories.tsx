import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent } from "storybook/test";

import { ChangedFilesLoadView } from "../../../../src/renderer/pages/contributions/ui/ChangedFilesLoadView";

const meta = {
  title: "Contributions/Changed files load",
  component: ChangedFilesLoadView,
  args: { onRetry: fn() },
} satisfies Meta<typeof ChangedFilesLoadView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Loading: Story = {};

export const Failed: Story = {
  args: { error: "GitHub took too long to answer." },
  play: async ({ args, canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Retry" }));
    await expect(args.onRetry).toHaveBeenCalledOnce();
  },
};
