import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent } from "storybook/test";

import { AgentDetailsView } from "../../../../src/renderer/pages/agent/ui/AgentDetailsView";

const meta = {
  title: "Agent/Details",
  component: AgentDetailsView,
  decorators: [
    (Story) => (
      <div className="flex h-160 w-90 flex-col border">
        <Story />
      </div>
    ),
  ],
  args: {
    agentId: "reviewer",
    description: "Reviews every change before it merges.",
    instructions: "Start with the riskiest file. Ask before you suggest a rewrite.",
    model: "Claude Sonnet",
    effort: "high",
    approvals: "Asks before every command or file edit",
    worksIn: "Website, Chef",
    skills: "review-pr",
    connectors: "github",
    added: "Mar 4, 2026",
    onDelete: fn(),
  },
} satisfies Meta<typeof AgentDetailsView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Ready: Story = {
  play: async ({ canvas, args }) => {
    await expect(canvas.getByRole("link", { name: "Edit agent" })).toHaveAttribute(
      "href",
      "/settings/agents/reviewer",
    );

    await userEvent.click(canvas.getByRole("button", { name: "Delete agent" }));
    await expect(args.onDelete).toHaveBeenCalledOnce();
  },
};

export const LongInstructions: Story = {
  args: {
    instructions:
      "Read the description first, then the tests, then the code. Start with the riskiest file: anything that writes to disk, runs a command or changes what an agent may do. For each problem, say what goes wrong, when it happens and how you know. Leave style to the linter. If a change is larger than it needs to be, say which part can go. Never approve a change you haven’t run. When you’re unsure, ask one question and wait for the answer. Finish with a short list, the most serious problem first, and say so plainly when you found nothing.",
  },
  play: async ({ canvas }) => {
    const toggle = canvas.getByRole("button", { name: "Show all instructions" });

    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await userEvent.click(toggle);
    await expect(canvas.getByText(/say so plainly when you found nothing\.$/)).toBeInTheDocument();
    await expect(canvas.getByRole("button", { name: "Show less" })).toBeInTheDocument();
  },
};

export const Bare: Story = {
  args: {
    description: "",
    instructions: "",
    model: "Pi’s default model",
    effort: null,
    approvals: "Follows the mission’s approval mode",
    worksIn: "Every Project, and missions outside Projects",
    skills: "No skills",
    connectors: "None",
  },
};
