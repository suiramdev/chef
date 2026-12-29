import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, waitFor } from "storybook/test";

import { RepositoryIconView } from "../../../../src/renderer/entities/repository/ui/RepositoryIconView";

const meta = {
  title: "Entities/Repository icon",
  component: RepositoryIconView,
  args: {},
} satisfies Meta<typeof RepositoryIconView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Unknown: Story = {};

export const GitHub: Story = { args: { provider: "github" } };

export const GitLab: Story = { args: { provider: "gitlab" } };

export const Gitea: Story = { args: { provider: "gitea" } };

export const Forgejo: Story = { args: { provider: "forgejo" } };

export const Avatar: Story = { args: { provider: "github", avatarUrl: "/assets/chef.png" } };

export const AvatarFails: Story = {
  args: { provider: "github", avatarUrl: "/assets/gone.png" },
  play: async ({ canvasElement }) => {
    await waitFor(() => expect(canvasElement.querySelector("img")).toBeNull());
    await expect(canvasElement.querySelector("svg")).toBeVisible();
  },
};
