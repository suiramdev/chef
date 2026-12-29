import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect } from "storybook/test";

import {
  MissionReportsView,
  MissionReportView,
} from "../../../../src/renderer/widgets/chat-transcript/ui/MissionReportsView";

const meta = {
  title: "Chat transcript/Mission reports",
  decorators: [
    (Story) => (
      <div className="w-xl">
        <Story />
      </div>
    ),
  ],
  component: MissionReportsView,
  args: {
    title: "A mission reported",
    children: <MissionReportView kind="done" name="Fix the sidebar" missionId="fix-the-sidebar" />,
  },
} satisfies Meta<typeof MissionReportsView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const One: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("link", { name: "Fix the sidebar" })).toBeVisible();
  },
};

export const Several: Story = {
  args: {
    title: "4 missions reported",
    children: (
      <>
        <MissionReportView kind="done" name="Fix the sidebar" missionId="fix-the-sidebar" />
        <MissionReportView kind="failed" name="Update the icons" missionId="update-the-icons" />
        <MissionReportView kind="waiting" name="Release the app" missionId="release-the-app" />
        <MissionReportView kind="done" name="Clean the logs" />
      </>
    ),
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByText("Clean the logs (deleted)")).toBeVisible();
  },
};
