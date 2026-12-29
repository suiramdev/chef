import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { expect, fn } from "storybook/test";

import { Button } from "../../../src/ui/controls";
import {
  AccessRows,
  ConfirmStepView,
  FailureStepView,
  Heading,
  StepScreen,
  SuccessStepView,
} from "../../../src/ui/pairing/steps-view";

const meta = {
  title: "UI/Pairing/Steps",
  component: FailureStepView,
  args: {
    kind: "failed",
    busy: false,
    onBack: fn(),
    onRetry: fn(),
    onEdit: fn(),
    onScanAgain: fn(),
  },
} satisfies Meta<typeof FailureStepView>;

export default meta;

type Story = StoryObj<typeof meta>;

const pair = fn();

export const Confirm: Story = {
  render: () => (
    <ConfirmStepView
      machineName="Studio"
      platform="Mac"
      address="100.92.41.17:8787"
      network="Tailscale"
      scopes={["operate", "git"]}
      registersDevice
      deviceName="Phone"
      onDeviceName={fn()}
      busy={false}
      onBack={fn()}
      onPair={pair}
    />
  ),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Pair this phone" }));
    await expect(pair).toHaveBeenCalled();
  },
};

export const ConfirmToken: Story = {
  render: () => (
    <ConfirmStepView
      machineName="Server"
      platform="Linux"
      address="chef.example.com"
      network="HTTPS"
      scopes={["operate", "git", "terminal", "admin"]}
      registersDevice={false}
      deviceName=""
      onDeviceName={fn()}
      busy
      onBack={fn()}
      onPair={fn()}
    />
  ),
};

export const ReadOnlyAccess: Story = { render: () => <AccessRows scopes={["read"]} /> };

export const Connecting: Story = {
  render: () => (
    <StepScreen footer={<Button label="Cancel" tone="secondary" onPress={fn()} />}>
      <Heading title="Connecting" lead="Chef is looking for your computer." />
    </StepScreen>
  ),
};

export const Paired: Story = {
  render: () => (
    <SuccessStepView
      machineName="Studio"
      missions={3}
      connected
      notifyApprovals
      onNotifyApprovals={fn()}
      onOpenMissions={fn()}
      onAddAnother={fn()}
    />
  ),
};

export const PairedAndLoading: Story = {
  render: () => (
    <SuccessStepView
      machineName="Studio"
      missions={null}
      connected={false}
      notifyApprovals={false}
      onNotifyApprovals={fn()}
      onOpenMissions={fn()}
      onAddAnother={fn()}
    />
  ),
};

export const Unreachable: Story = {
  args: { kind: "unreachable", host: "192.168.1.20", port: "8787", timedOutAfter: 10 },
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Try again" }));
    await expect(args.onRetry).toHaveBeenCalled();
  },
};

export const UnreachableOverTailscale: Story = {
  args: { kind: "unreachable", host: "100.92.41.17", port: "8787", overlay: "Tailscale" },
};

export const CodeUnusable: Story = { args: { kind: "code-unusable", machineName: "Studio" } };

export const TokenRefused: Story = { args: { kind: "refused", host: "chef.example.com" } };

export const Incompatible: Story = {
  args: { kind: "incompatible", detail: "This app is older than Chef on your computer." },
};

export const Failed: Story = { args: { detail: "Too many tries. Wait a minute." } };
