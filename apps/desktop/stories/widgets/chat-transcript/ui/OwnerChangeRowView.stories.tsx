import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect } from "storybook/test";

import { OwnerChangeRowView } from "../../../../src/renderer/widgets/chat-transcript/ui/OwnerChangeRowView";

const meta = {
  title: "Chat transcript/Owner change",
  decorators: [
    (Story) => (
      <div className="w-xl">
        <Story />
      </div>
    ),
  ],
  component: OwnerChangeRowView,
  args: { lead: "You handed", name: "this mission", trail: " to Dev" },
} satisfies Meta<typeof OwnerChangeRowView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const ThisMission: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("note")).toHaveTextContent("You handed this mission to Dev");
  },
};

export const TakenBack: Story = {
  args: { lead: "You took back", trail: " from Dev" },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("note")).toHaveTextContent("You took back this mission from Dev");
  },
};

export const OtherMission: Story = {
  args: { name: "Fix the sidebar", missionId: "fix-the-sidebar" },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("link", { name: "Fix the sidebar" })).toBeVisible();
  },
};

export const WithNote: Story = {
  args: { lead: "Dev took over", trail: " from Scout", note: "The tests are left to write." },
};
