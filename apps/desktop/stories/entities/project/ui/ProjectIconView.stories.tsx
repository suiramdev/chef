import { IconFolders } from "@pixilui/icons/react/folders";
import type { Meta, StoryObj } from "@storybook/react-vite";

import { ProjectIconView } from "../../../../src/renderer/entities/project/ui/ProjectIconView";

const meta = {
  title: "Entities/Project icon",
  component: ProjectIconView,
  args: { image: null, children: <IconFolders aria-hidden="true" className="size-4" /> },
} satisfies Meta<typeof ProjectIconView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const NoImage: Story = {};

export const Image: Story = { args: { image: "/assets/chef.png" } };
