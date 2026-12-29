import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { expect, fn } from "storybook/test";

import { NotificationsView } from "../../../src/screens/settings/notifications-view";
import { SwitchRow } from "../../../src/settings/parts";

const meta = {
  title: "Screens/Settings/Notifications",
  component: NotificationsView,
  args: {
    access: "granted",
    approvals: true,
    finished: true,
    pullRequests: false,
    sounds: true,
    onAccess: fn(),
    onApprovals: fn(),
    onFinished: fn(),
    onPullRequests: fn(),
    onSounds: fn(),
  },
} satisfies Meta<typeof NotificationsView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Allowed: Story = {
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("switch", { name: "A pull request changes" }));
    await expect(args.onPullRequests).toHaveBeenCalledWith(true);
  },
};

export const NotAskedYet: Story = {
  args: { access: "undetermined" },
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Allow" }));
    await expect(args.onAccess).toHaveBeenCalled();
  },
};

export const Refused: Story = { args: { access: "denied" } };

export const SeveralServers: Story = {
  args: {
    servers: [
      <SwitchRow key="studio" title="Studio" value onChange={fn()} />,
      <SwitchRow key="laptop" title="Laptop" value={false} onChange={fn()} />,
    ],
  },
};
