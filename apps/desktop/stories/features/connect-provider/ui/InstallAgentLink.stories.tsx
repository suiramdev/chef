import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect } from "storybook/test";

import { InstallAgentLink } from "../../../../src/renderer/features/connect-provider/ui/InstallAgentLink";

const meta = {
  title: "Settings/Install agent link",
  component: InstallAgentLink,
  args: { name: "Claude Code", url: "https://code.claude.com/docs/en/setup" },
} satisfies Meta<typeof InstallAgentLink>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Link: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("button", { name: "Install Claude Code" })).toHaveAttribute(
      "href",
      "https://code.claude.com/docs/en/setup",
    );
  },
};
