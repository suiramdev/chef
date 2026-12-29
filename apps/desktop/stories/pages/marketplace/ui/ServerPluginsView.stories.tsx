import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, screen, userEvent, waitFor } from "storybook/test";

import {
  PluginOfferView,
  ServerPluginsView,
} from "../../../../src/renderer/pages/marketplace/ui/ServerPluginsView";

const meta = {
  title: "Marketplace/Plug-ins on your servers",
  component: PluginOfferView,
  parameters: { layout: "padded" },
  args: {
    name: "Focus timer",
    source: "npm:chef-focus-timer",
    version: "0.2.0",
    servers: "Studio and Laptop",
    installing: false,
    onInstall: fn(),
  },
  render: (args) => (
    <ServerPluginsView>
      <PluginOfferView {...args} />
    </ServerPluginsView>
  ),
} satisfies Meta<typeof PluginOfferView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Offer: Story = {
  play: async ({ args, canvas }) => {
    await userEvent.click(
      canvas.getByRole("button", { name: "Install Focus timer on this computer" }),
    );

    await expect(args.onInstall).not.toHaveBeenCalled();
    await userEvent.click(await screen.findByRole("button", { name: "Install" }));
    await expect(args.onInstall).toHaveBeenCalledOnce();
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  },
};

export const Asking: Story = {
  play: async ({ canvas }) => {
    await userEvent.click(
      canvas.getByRole("button", { name: "Install Focus timer on this computer" }),
    );

    await expect(
      await screen.findByRole("alertdialog", { name: "Install Focus timer on this computer?" }),
    ).toHaveTextContent("not from Studio and Laptop. It runs with your permissions");
  },
};

export const Installing: Story = { args: { installing: true } };

export const WithoutVersion: Story = { args: { version: null } };
