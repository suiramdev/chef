import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, screen, userEvent, waitFor } from "storybook/test";

import {
  AgentChatView,
  AgentIntroView,
} from "../../../../src/renderer/pages/agent/ui/AgentChatView";
import {
  AgentPageView,
  AgentTitleView,
  MissingAgentView,
} from "../../../../src/renderer/pages/agent/ui/AgentPageView";
import {
  AgentSidebarView,
  NoAgentMissions,
} from "../../../../src/renderer/pages/agent/ui/AgentSidebarView";

const act = fn();
const remove = fn();
const copy = fn();

const meta = {
  title: "Agent/Page",
  component: AgentPageView,
  parameters: { layout: "fullscreen" },
  decorators: [
    (Story) => (
      <div className="flex h-160">
        <Story />
      </div>
    ),
  ],
  args: {
    title: (
      <AgentTitleView
        agentId="reviewer"
        name="Reviewer"
        avatar="chef"
        mood={undefined}
        description="Reviews every change before it merges."
        model="Claude Sonnet"
        effort="high"
        asksFirst
        everywhere={false}
        availability="Website, Chef"
        added="Mar 4, 2026"
        onCopy={copy}
        onDelete={remove}
      />
    ),
    sidebarId: "agent-sidebar",
    sidebarOpen: false,
    onToggleSidebar: fn(),
    chat: (
      <AgentChatView
        name="Reviewer"
        status=""
        scrolledUp={false}
        onJump={act}
        transcript={<AgentIntroView name="Reviewer" title="Code reviewer" description="" />}
      >
        {null}
      </AgentChatView>
    ),
  },
} satisfies Meta<typeof AgentPageView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Chat: Story = {
  play: async ({ canvas, args }) => {
    const sidebar = canvas.getByRole("button", { name: "Agent sidebar" });

    await expect(sidebar).toHaveAttribute("aria-expanded", "false");
    await userEvent.click(sidebar);
    await expect(args.onToggleSidebar).toHaveBeenCalledOnce();
  },
};

export const WithSidebar: Story = {
  args: {
    sidebarOpen: true,
    sidebar: (
      <AgentSidebarView
        id="agent-sidebar"
        name="Reviewer"
        title="Code reviewer"
        avatar="chef"
        mood={undefined}
        tab="missions"
        onTabChange={act}
        missions={<NoAgentMissions name="Reviewer" />}
        activity={null}
        details={null}
      />
    ),
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("button", { name: "Agent sidebar" })).toHaveAttribute(
      "aria-controls",
      "agent-sidebar",
    );
  },
};

export const About: Story = {
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Reviewer" }));
    await expect(await screen.findByText("Asks first")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "More actions" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Delete agent" }));
    await expect(remove).toHaveBeenCalledOnce();
    await waitFor(() => expect(screen.queryByText("Asks first")).toBeNull());
  },
};

export const CopyToServer: Story = {
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Reviewer" }));
    await userEvent.click(await screen.findByRole("button", { name: "More actions" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Copy to a server…" }));
    await expect(copy).toHaveBeenCalledOnce();
  },
};

export const Missing: Story = {
  render: () => <MissingAgentView />,
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("link", { name: "Go home" })).toHaveAttribute("href", "/");
  },
};
