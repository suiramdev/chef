import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent } from "storybook/test";

import {
  AddressChange,
  ConnectorDetailsView,
  ConnectorUpdateNotice,
  EditedConnector,
  HostChange,
  RetiredConnector,
  SignInChange,
} from "../../../../src/renderer/pages/marketplace/ui/ConnectorDetailsView";
import { ConnectorActionView } from "../../../../src/renderer/pages/marketplace/ui/ConnectorEntryView";
import {
  ConnectorRowView,
  ConnectorStatusView,
} from "../../../../src/renderer/pages/marketplace/ui/ConnectorsSectionView";

const accept = fn();

const connected = (
  <ConnectorActionView
    name="Figma"
    state="connected"
    offline={false}
    onSignIn={fn()}
    onRetry={fn()}
    onConnect={fn()}
  />
);

const meta = {
  title: "Marketplace/Connector details",
  component: ConnectorDetailsView,
  parameters: { layout: "fullscreen" },
  args: {
    logo: "/assets/chef.png",
    name: "Figma",
    summary: "Read your designs and comments.",
    description: "Agents can open a design, read its layers and answer comments.",
    author: "Figma",
    account: true,
    address: "https://example.com/mcp",
    setup: "Turn on the MCP server in the settings of your Figma account.",
    signIn: true,
    actions: (
      <ConnectorActionView
        name="Figma"
        state="not-connected"
        offline={false}
        onSignIn={fn()}
        onRetry={fn()}
        onConnect={fn()}
      />
    ),
  },
} satisfies Meta<typeof ConnectorDetailsView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const NotConnected: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getByText("Before you connect")).toBeVisible();
    await expect(canvas.getByText("Agents act with your account")).toBeVisible();
    await expect(canvas.queryByRole("list", { name: "Connection" })).toBeNull();
  },
};

export const Connected: Story = {
  args: {
    setup: undefined,
    actions: connected,
    connection: (
      <ConnectorRowView
        slug={undefined}
        logo={undefined}
        name="figma"
        transport="http"
        review={false}
        description="https://example.com/mcp"
        status={<ConnectorStatusView text="Connected · 3 tools" />}
        enabled
        busy={false}
        onToggle={fn()}
      >
        {null}
      </ConnectorRowView>
    ),
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("list", { name: "Connection" })).toBeVisible();
  },
};

export const WithoutAccount: Story = {
  args: { logo: undefined, account: false, signIn: false, setup: undefined },
  play: async ({ canvas }) => {
    await expect(canvas.getByText("Not needed")).toBeVisible();
    await expect(canvas.queryByText("Agents act with your account")).toBeNull();
  },
};

export const MovesToAnotherHost: Story = {
  args: {
    setup: undefined,
    actions: connected,
    notice: (
      <ConnectorUpdateNotice name="Figma" disabled={false} onAccept={accept}>
        <HostChange from="example.com" to="mcp.example.org" url="https://mcp.example.org/mcp" />
        <SignInChange signIn />
      </ConnectorUpdateNotice>
    ),
  },
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Accept update" }));
    await expect(accept).toHaveBeenCalledOnce();
  },
};

export const AddressChanges: Story = {
  args: {
    setup: undefined,
    actions: connected,
    notice: (
      <ConnectorUpdateNotice name="Figma" disabled onAccept={fn()}>
        <AddressChange url="https://example.com/v2/mcp" />
        <SignInChange signIn={false} />
      </ConnectorUpdateNotice>
    ),
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("button", { name: "Accept update" })).toBeDisabled();
  },
};

export const Edited: Story = {
  args: { setup: undefined, actions: connected, notice: <EditedConnector /> },
};

export const Retired: Story = {
  args: { setup: undefined, actions: connected, notice: <RetiredConnector /> },
};
