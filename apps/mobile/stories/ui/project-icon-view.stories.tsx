import type { Meta, StoryObj } from "@storybook/react-native-web-vite";

import { ProjectIconView } from "../../src/ui/project-icon-view";

const picture =
  "data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 8 8%22%3E%3Crect width=%228%22 height=%228%22 fill=%22teal%22/%3E%3C/svg%3E";

const meta = {
  title: "UI/Project icon",
  component: ProjectIconView,
} satisfies Meta<typeof ProjectIconView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Project: Story = {};

export const Picture: Story = { args: { image: picture } };

export const RepositoryAvatar: Story = { args: { avatar: picture } };

export const GitHub: Story = { args: { forge: "github" } };

export const GitLab: Story = { args: { forge: "gitlab" } };

export const NoProject: Story = { args: { empty: true } };
