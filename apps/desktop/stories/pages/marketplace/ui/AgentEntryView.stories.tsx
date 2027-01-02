import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent } from "storybook/test";

import { AgentEntryView } from "../../../../src/renderer/pages/marketplace/ui/AgentEntryView";
import { EntryAction } from "../../../../src/renderer/pages/marketplace/ui/MarketplaceLayout";

const install = fn();

const update = fn();

const meta = {
  title: "Marketplace/Agent entry",
  component: AgentEntryView,
  decorators: [
    (Story) => (
      <ul className="w-96">
        <Story />
      </ul>
    ),
  ],
  args: {
    slug: "reviewer",
    avatar: "chef",
    name: "Reviewer",
    summary: "Finds bugs before you merge.",
    installing: false,
    children: (
      <EntryAction
        name="Reviewer"
        installed={false}
        update={false}
        busy={false}
        onInstall={install}
        onUpdate={fn()}
      />
    ),
  },
} satisfies Meta<typeof AgentEntryView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const NotInstalled: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("link", { name: "Reviewer" })).toHaveAttribute(
      "href",
      "/marketplace/agents/reviewer",
    );

    await userEvent.click(canvas.getByRole("button", { name: "Install Reviewer" }));
    await expect(install).toHaveBeenCalledOnce();
  },
};

export const Installing: Story = {
  args: {
    installing: true,
    children: (
      <EntryAction
        name="Reviewer"
        installed={false}
        update={false}
        busy
        onInstall={fn()}
        onUpdate={fn()}
      />
    ),
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("button", { name: "Install Reviewer" })).toBeDisabled();
  },
};

export const UpdateAvailable: Story = {
  args: {
    children: (
      <EntryAction
        name="Reviewer"
        installed
        update
        busy={false}
        onInstall={fn()}
        onUpdate={update}
      />
    ),
  },
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Update Reviewer" }));
    await expect(update).toHaveBeenCalledOnce();
  },
};
