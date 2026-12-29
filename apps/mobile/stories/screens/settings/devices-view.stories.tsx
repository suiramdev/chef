import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { expect, fn, screen } from "storybook/test";

import {
  DeviceRowView,
  DeviceSheetView,
  DevicesLocked,
  DevicesView,
} from "../../../src/screens/settings/devices-view";

const askRevoke = fn();
const revoke = fn();
const openPhone = fn();

const meta = {
  title: "Screens/Settings/Devices",
  component: DevicesView,
  args: {
    network: "listening",
    address: "https://studio.example.com",
    count: 2,
    children: [
      <DeviceRowView
        key="phone"
        name="Marius’s iPhone"
        phone
        scopes="Read, Operate, Git"
        seen="Online"
        onPress={openPhone}
      />,
      <DeviceRowView
        key="laptop"
        name="Travel laptop"
        phone={false}
        scopes="Read"
        seen="Never seen"
        onPress={fn()}
      />,
    ],
  },
} satisfies Meta<typeof DevicesView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Listening: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: /iPhone/ }));
    await expect(openPhone).toHaveBeenCalled();
  },
};

export const Unreachable: Story = { args: { network: "unreachable" } };

export const Off: Story = {
  args: { network: "off", address: null, count: 0, children: undefined },
};

export const NeedsAdmin: Story = { render: () => <DevicesLocked /> };

export const Renaming: Story = {
  args: {
    sheet: (
      <DeviceSheetView
        open
        device="Travel laptop"
        name="Travel laptop"
        revoking={false}
        onName={fn()}
        onSave={fn()}
        onAskRevoke={askRevoke}
        onRevoke={fn()}
        onClose={fn()}
      />
    ),
  },
  play: async ({ userEvent }) => {
    await expect(await screen.findByRole("button", { name: "Save" })).toHaveAttribute(
      "aria-disabled",
      "true",
    );

    await userEvent.click(screen.getByRole("button", { name: "Revoke access" }));
    await expect(askRevoke).toHaveBeenCalled();
  },
};

export const Revoking: Story = {
  args: {
    sheet: (
      <DeviceSheetView
        open
        device="Travel laptop"
        name="Travel laptop"
        revoking
        onName={fn()}
        onSave={fn()}
        onAskRevoke={fn()}
        onRevoke={revoke}
        onClose={fn()}
      />
    ),
  },
  play: async ({ userEvent }) => {
    await userEvent.click(await screen.findByRole("button", { name: "Revoke access" }));
    await expect(revoke).toHaveBeenCalled();
  },
};
