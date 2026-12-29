import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent } from "storybook/test";

import { DeviceRowView } from "../../../../src/renderer/pages/settings/ui/DeviceRowView";
import {
  DeviceList,
  DevicesLoading,
  DevicesSectionView,
  DevicesUnreachable,
  NoDevices,
} from "../../../../src/renderer/pages/settings/ui/DevicesSectionView";

const meta = {
  title: "Settings/Devices",
  component: DevicesSectionView,
  decorators: [
    (Story) => (
      <div className="w-2xl">
        <Story />
      </div>
    ),
  ],
  args: {
    here: "this Mac",
    onPair: fn(),
    children: (
      <DeviceList>
        <DeviceRowView
          name="Phone"
          kind="phone"
          online
          status="Connected"
          access="Full access"
          here="this Mac"
          rename={async () => {}}
          remove={async () => {}}
          onChangeAccess={fn()}
        />
        <DeviceRowView
          name="Laptop"
          kind="computer"
          online={false}
          status="Last seen yesterday"
          access="Read only"
          here="this Mac"
          rename={async () => {}}
          remove={async () => {}}
          onChangeAccess={fn()}
        />
      </DeviceList>
    ),
  },
} satisfies Meta<typeof DevicesSectionView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const TwoDevices: Story = {
  play: async ({ args, canvas }) => {
    await expect(canvas.getAllByRole("listitem")).toHaveLength(2);
    await userEvent.click(canvas.getByRole("button", { name: "Pair a device" }));
    await expect(args.onPair).toHaveBeenCalled();
  },
};

export const Empty: Story = { args: { children: <NoDevices /> } };

export const Loading: Story = { args: { onPair: undefined, children: <DevicesLoading /> } };

export const Unreachable: Story = {
  args: {
    children: (
      <>
        <DevicesUnreachable
          here="this Mac"
          message="Tailscale isn’t running."
          pending={false}
          onRetry={fn()}
        />
        <NoDevices />
      </>
    ),
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("button", { name: "Try again" })).toBeEnabled();
  },
};

export const Retrying: Story = {
  args: {
    children: (
      <DevicesUnreachable
        here="this Mac"
        message="Tailscale isn’t running."
        pending
        onRetry={fn()}
      />
    ),
  },
};
