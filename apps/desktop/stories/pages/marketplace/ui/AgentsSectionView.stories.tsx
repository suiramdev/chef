import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, screen, userEvent, waitFor } from "storybook/test";

import {
  AgentMenuView,
  AgentUpdateNoticeView,
  DesignerBannerView,
  InstalledAgentView,
  NewAgentButton,
} from "../../../../src/renderer/pages/marketplace/ui/AgentsSectionView";
import { EntrySection } from "../../../../src/renderer/pages/marketplace/ui/MarketplaceLayout";

const add = fn();

const review = fn();

const update = fn();

const remove = fn();

const meta = {
  title: "Marketplace/Agents",
  component: DesignerBannerView,
  decorators: [
    (Story) => (
      <div className="w-3xl">
        <Story />
      </div>
    ),
  ],
  args: { slug: "dr-eggbot", name: "Dr. Eggbot", avatar: "chef", agentId: undefined },
} satisfies Meta<typeof DesignerBannerView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Designer: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("link", { name: "View Dr. Eggbot" })).toHaveAttribute(
      "href",
      "/marketplace/agents/dr-eggbot",
    );
  },
};

export const DesignerInstalled: Story = {
  args: { agentId: "eggbot" },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("link", { name: "Message Dr. Eggbot" })).toHaveAttribute(
      "href",
      "/agents/eggbot",
    );
  },
};

export const NewAgent: Story = {
  render: () => <NewAgentButton onAdd={add} />,
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "New agent" }));
    await expect(add).toHaveBeenCalledOnce();
  },
};

export const UpdateAvailable: Story = {
  render: () => (
    <AgentUpdateNoticeView
      name="Reviewer"
      version="1.2.0"
      installedVersion="1.1.0"
      edited={undefined}
      onUpdate={fn()}
    />
  ),
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("status")).toHaveTextContent("You have 1.1.0.");
  },
};

export const UpdateOfAnEditedAgent: Story = {
  render: () => (
    <AgentUpdateNoticeView
      name="Reviewer"
      version="1.2.0"
      installedVersion="1.1.0"
      edited="name and instructions"
      onUpdate={review}
    />
  ),
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Review update" }));
    await expect(review).toHaveBeenCalledOnce();
  },
};

export const Installed: Story = {
  render: () => (
    <EntrySection title="Your agents" layout="list">
      <InstalledAgentView
        agentId="reviewer"
        slug="reviewer"
        avatar="chef"
        name="Reviewer"
        title="Code reviewer"
        version="1.1.0"
        edited
        outdated
        retired={false}
      >
        <AgentMenuView agentId="reviewer" name="Reviewer" onUpdate={update} onRemove={remove} />
      </InstalledAgentView>
      <InstalledAgentView
        agentId="planner"
        slug="planner"
        avatar="triangle-ff8a00-round"
        name="Planner"
        title="Release planner"
        version="0.9.0"
        edited={false}
        outdated={false}
        retired
      >
        <AgentMenuView agentId="planner" name="Planner" onRemove={fn()} />
      </InstalledAgentView>
      <InstalledAgentView
        agentId="writer"
        slug={undefined}
        avatar="chef"
        name="Writer"
        title="Docs writer"
        version={undefined}
        edited={false}
        outdated={false}
        retired={false}
      >
        <AgentMenuView agentId="writer" name="Writer" onRemove={fn()} />
      </InstalledAgentView>
    </EntrySection>
  ),
  play: async ({ canvas }) => {
    await expect(canvas.getByText("Code reviewer · 1.1.0")).toBeVisible();
    await expect(canvas.queryByRole("link", { name: "Writer" })).toBeNull();

    await userEvent.click(canvas.getByRole("button", { name: "More actions for Reviewer" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Update" }));
    await expect(update).toHaveBeenCalledOnce();
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());

    await userEvent.click(canvas.getByRole("button", { name: "More actions for Reviewer" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Remove…" }));
    await expect(remove).toHaveBeenCalledOnce();
  },
};
