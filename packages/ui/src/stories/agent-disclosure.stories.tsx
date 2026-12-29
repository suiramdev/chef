import { Button } from "@chef/ui/components/button";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { expect, userEvent, waitFor } from "storybook/test";

import { AgentDisclosure } from "../components/agentui/components/agents/agent-disclosure";

function Disclosure() {
  const [open, setOpen] = useState(false);

  return (
    <div className="flex w-80 flex-col items-start gap-2">
      <Button
        variant="outline"
        aria-expanded={open}
        aria-controls="disclosure-details"
        onClick={() => setOpen((current) => !current)}
      >
        Details
      </Button>
      <AgentDisclosure id="disclosure-details" open={open}>
        <a href="#changelog">Read the changelog</a>
      </AgentDisclosure>
    </div>
  );
}

const meta = {
  title: "Agents/Agent Disclosure",
  component: AgentDisclosure,
  args: { open: true, children: "The tests passed on the second run." },
} satisfies Meta<typeof AgentDisclosure>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Open: Story = {};

export const Toggled: Story = {
  render: () => <Disclosure />,
  play: async ({ canvas }) => {
    const details = canvas.getByRole("button", { name: "Details" });
    await expect(canvas.queryByRole("link", { name: "Read the changelog" })).toBeNull();

    await userEvent.click(details);
    await waitFor(() =>
      expect(canvas.getByRole("link", { name: "Read the changelog" })).toBeVisible(),
    );

    await userEvent.click(details);
    await expect(canvas.queryByRole("link", { name: "Read the changelog" })).toBeNull();
    await userEvent.tab();
    await expect(canvas.getByText("Read the changelog")).not.toHaveFocus();
  },
};
