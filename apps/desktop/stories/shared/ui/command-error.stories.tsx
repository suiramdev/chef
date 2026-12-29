import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect } from "storybook/test";

import { CommandError } from "../../../src/renderer/shared/ui/command-error";

const meta = {
  title: "Shared/Command error",
  component: CommandError,
  decorators: [
    (Story) => (
      <div className="w-96">
        <Story />
      </div>
    ),
  ],
  args: { message: "Couldn’t push the branch" },
} satisfies Meta<typeof CommandError>;

export default meta;

type Story = StoryObj<typeof meta>;

export const OneLine: Story = {};

export const WithOutput: Story = {
  args: {
    message:
      "Couldn’t push the branch\nremote: Permission to team/api.git denied\nfatal: unable to access the repository",
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByText("remote: Permission to team/api.git denied")).toBeVisible();
  },
};
