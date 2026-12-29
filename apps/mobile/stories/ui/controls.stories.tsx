import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { expect, fn } from "storybook/test";

import { Button, Chip, ChipStrip, IconButton, Speck, Spinner, Switch } from "../../src/ui/controls";

const meta = {
  title: "UI/Controls",
  component: Button,
  args: { label: "Start mission", onPress: fn() },
} satisfies Meta<typeof Button>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Primary: Story = {
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Start mission" }));
    await expect(args.onPress).toHaveBeenCalled();
  },
};

export const Secondary: Story = { args: { tone: "secondary" } };

export const Outline: Story = { args: { tone: "outline" } };

export const Ghost: Story = { args: { tone: "ghost" } };

export const Destructive: Story = { args: { label: "Delete", tone: "destructive" } };

export const WithIcon: Story = { args: { label: "Scan QR code", icon: "qr-code" } };

export const Compact: Story = { args: { size: "compact", icon: "check" } };

export const Small: Story = { args: { size: "sm" } };

export const Busy: Story = { args: { busy: true } };

export const Disabled: Story = { args: { disabled: true } };

export const IconButtons: Story = {
  render: () => (
    <>
      <IconButton icon="close" label="Close" onPress={fn()} />
      <IconButton icon="search" label="Search" tone="filled" onPress={fn()} />
      <IconButton icon="check" label="Done" tone="solid" onPress={fn()} />
      <IconButton icon="check" label="Saving" busy onPress={fn()} />
      <IconButton icon="check" label="Unavailable" disabled onPress={fn()} />
    </>
  ),
};

export const Switches: Story = {
  render: () => (
    <>
      <Switch label="Notifications" value onChange={fn()} />
      <Switch label="Sounds" value={false} onChange={fn()} />
      <Switch label="Background work" value disabled onChange={fn()} />
    </>
  ),
};

export const Chips: Story = {
  render: () => (
    <ChipStrip>
      <Chip label="All" count={12} active onPress={fn()} />
      <Chip label="Mine" icon="check" onPress={fn()} />
      <Chip label="Bug" dot="crimson" onPress={fn()} />
    </ChipStrip>
  ),
};

export const Specks: Story = {
  render: () => (
    <>
      <Speck state="idle" />
      <Speck state="busy" />
      <Speck state="unread" />
      <Speck state="attention" />
    </>
  ),
};

export const Spinning: Story = { render: () => <Spinner size={32} /> };
