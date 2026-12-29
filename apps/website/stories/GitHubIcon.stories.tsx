import type { Meta, StoryObj } from "@storybook/react-vite";

import { GitHubIcon } from "../src/components/GitHubIcon";

const meta = {
  title: "GitHub icon",
  component: GitHubIcon,
} satisfies Meta<typeof GitHubIcon>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {};
