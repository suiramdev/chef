import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { expect, fn } from "storybook/test";

import { Switch } from "../../src/ui/controls";
import { Pill } from "../../src/ui/feedback";
import { Group, Note, PlainRows, Row, SectionHeader } from "../../src/ui/list";

const meta = {
  title: "UI/List",
  component: Row,
  args: { title: "Appearance" },
} satisfies Meta<typeof Row>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Plain: Story = {};

export const Pressed: Story = {
  args: {
    detail: "Light, dark or the same as the phone",
    icon: "search",
    trail: "forward",
    onPress: fn(),
  },
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button"));
    await expect(args.onPress).toHaveBeenCalled();
  },
};

export const WithValue: Story = { args: { value: "Dark", trail: "choose", onPress: fn() } };

export const Checked: Story = { args: { title: "Dark", trail: "check", onPress: fn() } };

export const WithBadge: Story = { args: { badge: <Pill label="New" tone="good" /> } };

export const WithControl: Story = {
  args: { title: "Notifications", control: <Switch label="Notifications" value onChange={fn()} /> },
};

export const Destructive: Story = {
  args: { title: "Forget this computer", icon: "warning", tone: "destructive", onPress: fn() },
};

export const Dim: Story = { args: { title: "Offline laptop", tone: "dim" } };

export const Grouped: Story = {
  render: () => (
    <>
      <SectionHeader title="Computers" count={2} />
      <Group>
        <Row title="Studio" detail="Connected" icon="laptop" trail="forward" onPress={fn()} />
        <Row title="Laptop" detail="Offline" icon="laptop" trail="forward" onPress={fn()} />
      </Group>
      <Note>Chef keeps working when this phone is locked.</Note>
    </>
  ),
};

export const Rows: Story = {
  render: () => (
    <PlainRows>
      <Row title="README.md" />
      <Row title="package.json" />
    </PlainRows>
  ),
};
