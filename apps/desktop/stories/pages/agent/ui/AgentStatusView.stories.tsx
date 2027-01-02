import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, screen, userEvent } from "storybook/test";

import { AgentMissionRow } from "../../../../src/renderer/pages/agent/ui/AgentSidebarView";
import {
  AgentStatusView,
  ElapsedView,
} from "../../../../src/renderer/pages/agent/ui/AgentStatusView";

const meta = {
  title: "Agent/Status",
  component: AgentStatusView,
  argTypes: { open: { control: false } },
  decorators: [
    (Story) => (
      <div className="flex h-80 w-160 flex-col justify-end">
        <Story />
      </div>
    ),
  ],
  args: { name: "Orbit", working: false, open: false, onOpenChange: fn() },
} satisfies Meta<typeof AgentStatusView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Ready: Story = {
  play: async ({ canvas, args }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Orbit is ready" }));
    await expect(args.onOpenChange).toHaveBeenCalledOnce();
  },
};

export const Working: Story = {
  args: { working: true, elapsed: <ElapsedView time="5.3s" /> },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("button", { name: "Orbit is working" })).toHaveTextContent(
      "5.3s",
    );
  },
};

export const NoMissions: Story = {
  args: { ...Working.args, open: true },
  play: async () => {
    await expect(await screen.findByText("No missions running")).toBeInTheDocument();
  },
};

export const RunningMissions: Story = {
  args: {
    ...Working.args,
    open: true,
    children: (
      <>
        <AgentMissionRow
          missionId="sidebar"
          name="Keep the sidebar in place"
          project="Chef"
          status="In progress"
          finished=""
        />
        <AgentMissionRow
          missionId="release"
          name="Write the release notes"
          project={undefined}
          status="In progress"
          finished=""
        />
      </>
    ),
  },
  play: async () => {
    await expect(await screen.findAllByRole("listitem")).toHaveLength(2);
  },
};
