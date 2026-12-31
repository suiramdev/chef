import { SidebarProvider } from "@chef/ui/components/sidebar";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fireEvent, fn, screen, userEvent } from "storybook/test";

import { AgentEntryView, AgentsGroupView } from "../../src/renderer/app/AgentEntryView";

const meta = {
  title: "App/Agent entry",
  component: AgentEntryView,
  subcomponents: { AgentsGroupView },
  decorators: [
    (Story) => (
      <SidebarProvider className="min-h-0 w-64">
        <div className="w-full bg-sidebar text-sidebar-foreground">
          <Story />
        </div>
      </SidebarProvider>
    ),
  ],
  args: {
    agentId: "dev",
    name: "Dev",
    title: "Software engineer",
    avatar: "toque-fba634-crown",
    mood: "idle",
    current: false,
    selected: false,
    onNavigate: fn(),
    onCopy: fn(),
    onDelete: fn(),
  },
  render: (args) => (
    <AgentsGroupView open disabled={false} empty={false} onOpenChange={fn()} onAdd={fn()}>
      <AgentEntryView {...args} />
    </AgentsGroupView>
  ),
} satisfies Meta<typeof AgentEntryView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Idle: Story = {
  play: async ({ args, canvas }) => {
    const link = canvas.getByRole("link", { name: "Dev, Software engineer" });

    await expect(link).toHaveAttribute("href", "/agents/dev");
    fireEvent.contextMenu(link);
    await userEvent.click(await screen.findByRole("menuitem", { name: "Delete agent" }));
    await expect(args.onDelete).toHaveBeenCalledOnce();
  },
};

export const OnServer: Story = {
  args: { serverName: "Kitchen" },
  play: async ({ args, canvas }) => {
    fireEvent.contextMenu(canvas.getByRole("link", { name: "Dev on Kitchen, Software engineer" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Copy to a server…" }));
    await expect(args.onCopy).toHaveBeenCalledOnce();
    await expect(screen.queryByRole("menuitem", { name: "Edit agent" })).toBeNull();
  },
};

export const NothingToCopyTo: Story = {
  args: { copyBlocker: "No other server is connected." },
  play: async ({ canvas }) => {
    fireEvent.contextMenu(canvas.getByRole("link", { name: "Dev, Software engineer" }));

    const copy = await screen.findByRole("menuitem", { name: /^Copy to a server…/ });

    await expect(copy).toHaveAttribute("aria-disabled", "true");
    await expect(copy).toHaveTextContent("No other server is connected.");
  },
};

export const Working: Story = { args: { mood: "working", shown: "working" } };

export const Waiting: Story = {
  args: { mood: "waiting", shown: "waiting" },
  play: async ({ canvas }) => {
    await expect(
      canvas.getByRole("link", { name: "Dev, Software engineer" }),
    ).toHaveAccessibleDescription("Waiting for you");
  },
};

export const Unread: Story = { args: { mood: "news", shown: "unread" } };

export const Current: Story = { args: { current: true } };

export const Selected: Story = { args: { selected: true } };

export const NoAgents: Story = {
  render: () => <AgentsGroupView open disabled={false} empty onOpenChange={fn()} onAdd={fn()} />,
};
