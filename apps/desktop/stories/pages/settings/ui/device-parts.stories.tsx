import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect } from "storybook/test";

import {
  CommandLine,
  ConnectionStatus,
  CopyButton,
  CopyLinkButton,
  DeviceIcon,
  Mono,
  Summary,
  SummaryRow,
} from "../../../../src/renderer/pages/settings/ui/device-parts";

const meta = {
  title: "Settings/Device parts",
  component: ConnectionStatus,
  args: {
    tone: "online",
    parts: ["Connected", "Full access"],
  },
} satisfies Meta<typeof ConnectionStatus>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Online: Story = {};

export const Offline: Story = { args: { tone: "offline", parts: ["Last seen yesterday", null] } };

export const Warning: Story = { args: { tone: "warning", parts: ["Update Chef to connect"] } };

export const Blocked: Story = { args: { tone: "blocked", parts: ["Pair it again"] } };

export const Icons: Story = {
  render: () => (
    <div className="flex gap-3 [&_svg]:size-5">
      <DeviceIcon kind="phone" />
      <DeviceIcon kind="tablet" />
      <DeviceIcon kind="computer" />
    </div>
  ),
};

export const Details: Story = {
  render: () => (
    <div className="w-md flex flex-col gap-4">
      <Summary>
        <SummaryRow label="Computer" value="Studio, Linux" />
        <SummaryRow label="Address" value="https://studio.tail1234.ts.net" mono copy />
      </Summary>
      <CommandLine label="command" command="chef-daemon pair" />
      <p className="text-body">
        Run <Mono>chef-daemon</Mono> on the server.
      </p>
    </div>
  ),
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("button", { name: "Copy address" })).toBeVisible();
    await expect(canvas.getByRole("button", { name: "Copy command" })).toBeVisible();
  },
};

export const CopyLink: Story = {
  render: () => <CopyLinkButton link="chef://pair?code=ABCD-EFGH" />,
};

export const LinkNotReady: Story = {
  render: () => <CopyLinkButton link={null} />,
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("button", { name: "Copy link" })).toBeDisabled();
  },
};

export const CopyValue: Story = {
  render: () => <CopyButton label="code" value="ABCD-EFGH" />,
};
