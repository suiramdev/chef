import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, screen, userEvent, waitFor } from "storybook/test";

import {
  NetworkAccessOption,
  NetworkAccessView,
} from "../../../../src/renderer/pages/settings/ui/NetworkAccessView";

const meta = {
  title: "Settings/Network access",
  component: NetworkAccessView,
  decorators: [
    (Story) => (
      <div className="w-2xl">
        <Story />
      </div>
    ),
  ],
  args: {
    on: true,
    supported: true,
    fromEnvironment: false,
    editable: true,
    summary: "On. Through Tailscale at 100.64.0.1:8787.",
    warning: null,
    port: 8787,
    portText: "8787",
    publicUrl: "",
    network: "tailscale",
    networkLabel: "Tailscale",
    networkReach: "Your devices on the same Tailscale network can connect.",
    portProblem: null,
    publicUrlProblem: null,
    listenerProblem: null,
    pending: false,
    settingsShown: false,
    onSettingsOpenChange: fn(),
    onEnable: fn(),
    onDisable: async () => {},
    onNetworkChange: fn(),
    onPublicUrlChange: fn(),
    onPortTextChange: fn(),
    onPortCommit: fn(),
    children: (
      <>
        <NetworkAccessOption value="tailscale" label="Tailscale" selectable running />
        <NetworkAccessOption value="netbird" label="NetBird" selectable={false} running={false} />
        <NetworkAccessOption value="loopback" label="Your own https address" selectable running />
      </>
    ),
  },
} satisfies Meta<typeof NetworkAccessView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const On: Story = {
  play: async ({ canvas }) => {
    await expect(
      canvas.getByRole("switch", { name: "Let paired devices connect" }),
    ).toHaveAccessibleDescription("On. Through Tailscale at 100.64.0.1:8787.");
  },
};

export const Off: Story = {
  args: { on: false, editable: false, summary: "Off. Only this Mac can use Chef." },
  play: async ({ args, canvas }) => {
    await userEvent.click(canvas.getByRole("switch"));
    await expect(args.onEnable).toHaveBeenCalledOnce();
  },
};

export const ConfirmsTurningOff: Story = {
  args: { warning: "Phone is connected and will lose its connection." },
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole("switch"));
    await waitFor(() =>
      expect(
        screen.getByRole("alertdialog", { name: "Stop letting devices connect?" }),
      ).toBeVisible(),
    );
  },
};

export const Settings: Story = {
  args: { settingsShown: true },
  play: async ({ args, canvas }) => {
    await userEvent.type(await canvas.findByRole("textbox", { name: "Port" }), "{Enter}");
    await expect(args.onPortCommit).toHaveBeenCalled();
    await userEvent.click(canvas.getByRole("combobox", { name: "Network" }));
    await userEvent.click(await screen.findByRole("option", { name: "Your own https address" }));
    await expect(args.onNetworkChange).toHaveBeenCalledWith("loopback");
  },
};

export const OwnAddress: Story = {
  args: {
    settingsShown: true,
    network: "loopback",
    networkLabel: "Your own https address",
    networkReach: "Devices connect through a proxy you run.",
    publicUrl: "http://studio.example.com",
    publicUrlProblem: "Use an address that starts with https.",
  },
};

export const PortTaken: Story = {
  args: { on: false, editable: false, portProblem: "Another app uses port 8787." },
};

export const FromEnvironment: Story = { args: { fromEnvironment: true, editable: false } };

export const NotSupported: Story = {
  args: {
    on: false,
    supported: false,
    editable: false,
    summary: "Update Chef on this computer to pair devices.",
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("switch")).toHaveAttribute("aria-disabled", "true");
  },
};

export const TurningOn: Story = { args: { on: false, editable: false, pending: true } };
