import { Button } from "@chef/ui/components/button";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent } from "storybook/test";

import {
  EntrySwitch,
  InstallEntryButton,
} from "../../../../src/renderer/pages/marketplace/ui/MarketplaceLayout";
import {
  PluginDetailsView,
  PluginInChef,
  UpdatePluginButton,
} from "../../../../src/renderer/pages/marketplace/ui/PluginDetailsView";

const install = fn();
const update = fn();
const toggle = fn();

const meta = {
  title: "Marketplace/Plug-in details",
  component: PluginDetailsView,
  parameters: { layout: "fullscreen" },
  args: {
    name: "Web access",
    example: false,
    summary: "Lets your agents search and read the web.",
    description: "Adds a search tool and a page reader for every agent.",
    version: undefined,
    changes: "Chef’s local service",
    author: "Chef",
    license: "MIT",
    source: "npm:chef-web-access",
  },
} satisfies Meta<typeof PluginDetailsView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const NotInstalled: Story = {
  args: { actions: <InstallEntryButton installing={false} onInstall={install} /> },
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Install" }));
    await expect(install).toHaveBeenCalledOnce();
    await expect(canvas.queryByText("Installed")).toBeNull();
  },
};

export const Installing: Story = {
  args: { actions: <InstallEntryButton installing onInstall={install} /> },
};

export const Installed: Story = {
  args: {
    version: "1.4.0",
    actions: <UpdatePluginButton updating={false} onUpdate={update} />,
    children: (
      <PluginInChef name="Web access" status="Off">
        <EntrySwitch name="Web access" enabled={false} busy={false} onToggle={toggle} />
      </PluginInChef>
    ),
  },
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole("switch", { name: "Enable Web access" }));
    await expect(toggle).toHaveBeenCalledWith(true, expect.anything());
  },
};

export const Updating: Story = {
  args: { version: "1.4.0", actions: <UpdatePluginButton updating onUpdate={update} /> },
};

export const Example: Story = {
  args: {
    name: "Focus timer",
    example: true,
    summary: "A timer in the sidebar.",
    description: "Counts down while you work, and stays quiet until the time is up.",
    version: "0.2.0",
    changes: "Chef’s interface, Chef’s local service",
    author: "Chef",
    source: "npm:chef-focus-timer",
    children: (
      <PluginInChef name="Focus timer" status="On">
        <Button type="button" variant="outline" size="sm">
          Turn on new part
        </Button>
        <EntrySwitch name="Focus timer" enabled busy={false} onToggle={toggle} />
      </PluginInChef>
    ),
  },
};
