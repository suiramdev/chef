import { IconFolders } from "@pixilui/icons/react/folders";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect } from "storybook/test";

import { ArchivedMissionsView } from "../../../../src/renderer/pages/settings/ui/ArchivedMissionsView";
import { ArchiveSettingsView } from "../../../../src/renderer/pages/settings/ui/ArchiveSettingsView";
import {
  ProjectListView,
  ProjectRow,
} from "../../../../src/renderer/pages/settings/ui/ProjectsSettingsView";

const meta = {
  title: "Settings/Archive",
  component: ArchiveSettingsView,
  decorators: [
    (Story) => (
      <div className="w-3xl">
        <Story />
      </div>
    ),
  ],
  args: { missions: <ArchivedMissionsView /> },
} satisfies Meta<typeof ArchiveSettingsView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const MissionsOnly: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.queryByRole("heading", { name: "Projects" })).toBeNull();
  },
};

export const WithProjects: Story = {
  args: {
    projects: (
      <ProjectListView label="Archived projects">
        <ProjectRow
          projectId="old-website"
          name="Old website"
          summary="1 repository · 4 missions"
          icon={<IconFolders />}
        />
      </ProjectListView>
    ),
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("link", { name: "Old website" })).toHaveAccessibleDescription(
      "1 repository · 4 missions",
    );
  },
};
