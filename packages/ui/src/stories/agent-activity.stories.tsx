import { AgentActivity, type AgentActivityItem } from "@chef/ui/agentui/agent-activity";
import { Button } from "@chef/ui/components/button";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { expect, userEvent, waitFor } from "storybook/test";

const items: AgentActivityItem[] = [
  {
    id: "mission",
    type: "text",
    content: <p>Review the shared component exports and report any missing dependencies.</p>,
  },
  { id: "tools", type: "text", content: <p>Allowed tools: Read, Grep, Glob.</p> },
  {
    id: "output",
    type: "text",
    content: (
      <p>
        The public exports are present. <a href="#review-result">Read the review result</a>.
      </p>
    ),
  },
];

function ActivityExample() {
  const [complete, setComplete] = useState(false);

  return (
    <div className="grid w-full max-w-xl gap-4">
      <AgentActivity
        items={complete ? items : items.slice(0, 2)}
        status={complete ? "complete" : "working"}
        activeLabel="Reviewing component exports"
        summary="Component review completed"
      />
      <Button disabled={complete} onClick={() => setComplete(true)}>
        Receive completed run
      </Button>
    </div>
  );
}

const meta = {
  title: "Agents/Agent Activity",
  component: AgentActivity,
  args: { items, status: "complete", summary: "Component review completed" },
  decorators: [
    (Story) => (
      <div className="w-full max-w-xl">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof AgentActivity>;

export default meta;

type Story = StoryObj<typeof meta>;

export const WorkingToComplete: Story = {
  render: () => <ActivityExample />,
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("status")).toHaveTextContent("Reviewing component exports");
    await userEvent.click(canvas.getByRole("button", { name: "Receive completed run" }));
    const trigger = canvas.getByRole("button", { name: "Component review completed" });
    await expect(trigger).toHaveAttribute("aria-expanded", "false");
    await expect(
      canvas.queryByRole("link", { name: "Read the review result" }),
    ).not.toBeInTheDocument();

    await waitFor(() =>
      expect(canvas.queryByText("Allowed tools: Read, Grep, Glob.")).not.toBeInTheDocument(),
    );

    await userEvent.click(trigger);
    await userEvent.keyboard("{Enter}");
    await userEvent.keyboard("{Enter}");
    await expect(trigger).toHaveAttribute("aria-expanded", "true");
    await waitFor(() =>
      expect(canvas.getByRole("link", { name: "Read the review result" })).toBeVisible(),
    );

    await userEvent.tab();
    await expect(canvas.getByRole("link", { name: "Read the review result" })).toHaveFocus();
    await userEvent.tab({ shift: true });
    await userEvent.keyboard(" ");
    await expect(trigger).toHaveAttribute("aria-expanded", "false");
    await expect(trigger).toHaveFocus();
  },
};

function CollapsedActivityExample() {
  const [complete, setComplete] = useState(false);

  return (
    <div className="grid w-full max-w-xl gap-4">
      <AgentActivity
        items={complete ? items : items.slice(0, 2)}
        status={complete ? "complete" : "working"}
        expandWhileWorking={false}
        activeLabel="Reviewing component exports"
        summary="Component review completed"
      />
      <Button disabled={complete} onClick={() => setComplete(true)}>
        Receive completed run
      </Button>
    </div>
  );
}

export const CollapsedWhileWorking: Story = {
  render: () => <CollapsedActivityExample />,
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("status")).toHaveTextContent("Reviewing component exports");
    const live = canvas.getByRole("button", { name: "Reviewing component exports" });
    await expect(live).toHaveAttribute("aria-expanded", "false");
    await expect(canvas.queryByText("Allowed tools: Read, Grep, Glob.")).not.toBeInTheDocument();

    await userEvent.click(live);
    await expect(live).toHaveAttribute("aria-expanded", "true");
    await waitFor(() => expect(canvas.getByText("Allowed tools: Read, Grep, Glob.")).toBeVisible());

    await userEvent.click(canvas.getByRole("button", { name: "Receive completed run" }));
    const trigger = canvas.getByRole("button", { name: "Component review completed" });
    await expect(trigger).toHaveAttribute("aria-expanded", "true");
  },
};

export const Completed: Story = {
  play: async ({ canvas }) => {
    const trigger = canvas.getByRole("button", { name: "Component review completed" });
    await userEvent.click(trigger);
    await waitFor(() =>
      expect(canvas.getByRole("region", { name: "Component review completed" })).toBeVisible(),
    );

    await userEvent.keyboard("{Enter}");
    await expect(trigger).toHaveAttribute("aria-expanded", "false");
    await waitFor(() =>
      expect(canvas.queryByText("Allowed tools: Read, Grep, Glob.")).not.toBeInTheDocument(),
    );

    await userEvent.keyboard("{Enter}");
    await waitFor(() =>
      expect(canvas.getByRole("link", { name: "Read the review result" })).toBeVisible(),
    );
  },
};

export const LongContent: Story = {
  args: {
    defaultOpen: true,
    summary:
      "Completed review of packages/ui/src/components/agentui/components/agents/agent-activity",
    items: [
      {
        id: "path",
        type: "text",
        content:
          "packages/ui/src/components/agentui/components/agents/agent-activity/very-long-repository-workspace-name",
      },
      ...Array.from({ length: 12 }, (_, index): AgentActivityItem => ({
        id: `entry-${index}`,
        type: "text",
        content: (
          <p>
            Review note {index + 1}: the delegated output stays available in the scrollable activity
            region.
          </p>
        ),
      })),
    ],
  },
};

function ScrollWhileWorkingExample() {
  const [count, setCount] = useState(14);

  return (
    <div className="grid w-full max-w-xl gap-4">
      <AgentActivity
        items={Array.from({ length: count }, (_, index): AgentActivityItem => ({
          id: `live-${index}`,
          type: "text",
          content: <p>Live note {index + 1}: streaming thought while the agent works.</p>,
        }))}
        status="working"
        expandWhileWorking={false}
        defaultOpen
        activeLabel="Thinking through the run"
      />
      <Button onClick={() => setCount((value) => value + 1)}>Add step</Button>
    </div>
  );
}

export const ScrollWhileWorking: Story = {
  render: () => <ScrollWhileWorkingExample />,
  play: async ({ canvas }) => {
    const viewport = canvas
      .getByRole("region", { name: "Thinking through the run" })
      .querySelector<HTMLElement>("[tabindex='0']");

    if (!viewport) throw new Error("Scrollable viewport missing");
    const node = viewport;

    const atBottom = () => node.scrollHeight - node.clientHeight - node.scrollTop <= 4;
    await waitFor(() => expect(atBottom()).toBe(true));

    await userEvent.click(canvas.getByRole("button", { name: "Add step" }));
    await waitFor(() => expect(atBottom()).toBe(true));

    node.scrollTop = 0;
    node.dispatchEvent(new Event("scroll"));
    await userEvent.click(canvas.getByRole("button", { name: "Add step" }));
    await waitFor(() => expect(canvas.getByText(/Live note 16:/)).toBeInTheDocument());
    await expect(node.scrollTop).toBe(0);

    node.scrollTop = node.scrollHeight;
    node.dispatchEvent(new Event("scroll"));
    await userEvent.click(canvas.getByRole("button", { name: "Add step" }));
    await waitFor(() => expect(canvas.getByText(/Live note 17:/)).toBeInTheDocument());
    await waitFor(() => expect(atBottom()).toBe(true));
  },
};
