import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent } from "storybook/test";

import {
  EntryAction,
  EntrySection,
} from "../../../../src/renderer/pages/marketplace/ui/MarketplaceLayout";
import { PluginEntryView } from "../../../../src/renderer/pages/marketplace/ui/PluginEntryView";

const install = fn();
const update = fn();

const meta = {
  title: "Marketplace/Plug-in entry",
  component: PluginEntryView,
  parameters: { layout: "padded" },
  args: {
    slug: "chef-web-access",
    name: "Web access",
    example: false,
    summary: "Lets your agents search and read the web.",
    children: (
      <EntryAction
        name="Web access"
        installed={false}
        update={false}
        busy={false}
        onInstall={install}
        onUpdate={update}
      />
    ),
  },
  render: (args) => (
    <EntrySection title="All plug-ins" count={1}>
      <PluginEntryView {...args} />
    </EntrySection>
  ),
} satisfies Meta<typeof PluginEntryView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const NotInstalled: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("link", { name: "Web access" })).toHaveAttribute(
      "href",
      "/marketplace/plugins/chef-web-access",
    );

    await userEvent.click(canvas.getByRole("button", { name: "Install Web access" }));
    await expect(install).toHaveBeenCalledOnce();
  },
};

export const Example: Story = {
  args: {
    slug: "focus-timer",
    name: "Focus timer",
    example: true,
    summary: "A timer in the sidebar.",
  },
};

export const WithoutAction: Story = { args: { children: null } };
