import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, userEvent, waitFor } from "storybook/test";

import { AgentFold, AgentFoldPanel, AgentFoldTrigger } from "../components/ui/agent-fold";

const meta = {
  title: "Agents/Agent Fold",
  component: AgentFold,
  args: { defaultOpen: false },
  render: (args) => (
    <div className="w-80 text-body">
      <AgentFold {...args}>
        <AgentFoldTrigger>
          <span className="weight-semibold">What changed</span>
        </AgentFoldTrigger>
        <AgentFoldPanel>
          <p className="pt-2">The theme is applied before the first paint.</p>
        </AgentFoldPanel>
      </AgentFold>
    </div>
  ),
} satisfies Meta<typeof AgentFold>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Closed: Story = {
  play: async ({ canvas, canvasElement }) => {
    const trigger = canvas.getByRole("button", { name: "What changed" });
    await expect(trigger).toHaveAttribute("aria-expanded", "false");
    await expect(canvas.queryByText(/The theme is applied/)).toBeNull();

    await userEvent.click(trigger);
    await waitFor(() => expect(canvas.getByText(/The theme is applied/)).toBeVisible());
    await expect(canvasElement.querySelector("[data-instant]")).toBeNull();

    await userEvent.keyboard("{Enter}");
    await expect(canvasElement.querySelector("[data-instant]")).not.toBeNull();
    await expect(canvas.queryByText(/The theme is applied/)).toBeNull();
    await expect(trigger).toHaveFocus();
  },
};

export const Open: Story = { args: { defaultOpen: true } };
