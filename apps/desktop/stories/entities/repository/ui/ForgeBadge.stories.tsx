import type { Meta, StoryObj } from "@storybook/react-vite";

import { ForgeBadge } from "../../../../src/renderer/entities/repository/ui/ForgeBadge";

const meta = {
  title: "Entities/Forge badge",
  component: ForgeBadge,
  args: { provider: "github" },
} satisfies Meta<typeof ForgeBadge>;

export default meta;

type Story = StoryObj<typeof meta>;

export const GitHub: Story = {};

export const GitLab: Story = { args: { provider: "gitlab" } };

export const Gitea: Story = { args: { provider: "gitea" } };

export const Forgejo: Story = { args: { provider: "forgejo" } };

export const Unknown: Story = { args: { provider: null } };
