import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { expect, fn } from "storybook/test";

import { ServerRowView, ServersView } from "../../../src/screens/servers/index-view";

const openStudio = fn();

const meta = {
  title: "Screens/Servers",
  component: ServersView,
  args: {
    onAdd: fn(),
    onScan: fn(),
    onEnterAddress: fn(),
    children: [
      <ServerRowView
        key="studio"
        name="Studio"
        linux={false}
        network="Home network"
        missions={12}
        state="connected"
        onPress={openStudio}
      />,
      <ServerRowView
        key="build"
        name="Build box"
        linux
        network="Tailscale"
        missions={1}
        state="offline"
        onPress={fn()}
      />,
    ],
  },
} satisfies Meta<typeof ServersView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const TwoServers: Story = {
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: /Studio/ }));
    await expect(openStudio).toHaveBeenCalled();
    await userEvent.click(canvas.getByRole("button", { name: "Enter address" }));
    await expect(args.onEnterAddress).toHaveBeenCalled();
  },
};

export const NoServers: Story = { args: { children: null } };

export const EveryState: Story = {
  args: {
    children: (["idle", "connecting", "incompatible", "unauthorized", "revoked"] as const).map(
      (state) => (
        <ServerRowView
          key={state}
          name="Studio"
          linux={false}
          network="Home network"
          missions={null}
          state={state}
          onPress={fn()}
        />
      ),
    ),
  },
};
