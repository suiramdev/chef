import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { expect, fn } from "storybook/test";

import { Button } from "../../src/ui/controls";
import { Banner, Empty, Loading, Mark, Pill, Problem } from "../../src/ui/feedback";

const retry = fn();

const meta = {
  title: "UI/Feedback",
  component: Banner,
  args: { title: "Chef is up to date", icon: "check" },
} satisfies Meta<typeof Banner>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Neutral: Story = { args: { detail: "Checked a minute ago" } };

export const Good: Story = { args: { tone: "good" } };

export const Warning: Story = {
  args: {
    title: "This computer is offline",
    detail: "Open Chef on it to connect again.",
    tone: "warn",
    icon: "warning",
    action: <Button label="Retry" size="sm" tone="secondary" onPress={fn()} />,
  },
};

export const Bad: Story = {
  args: { title: "The mission stopped", tone: "bad", icon: "warning" },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("alert")).toBeVisible();
  },
};

export const Marks: Story = {
  render: () => (
    <>
      <Mark icon="laptop" />
      <Mark icon="check" tone="good" />
      <Mark icon="warning" tone="warn" />
      <Mark icon="close" tone="bad" />
    </>
  ),
};

export const Nothing: Story = {
  render: () => (
    <Empty
      icon="search"
      title="No missions yet"
      detail="Start one, and follow it from here."
      action={<Button label="New mission" onPress={fn()} />}
    />
  ),
};

export const LoadingMissions: Story = { render: () => <Loading label="Loading missions" /> };

export const Failed: Story = {
  render: () => <Problem message="The computer didn’t answer." onRetry={retry} />,
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Try again" }));
    await expect(retry).toHaveBeenCalled();
  },
};

export const Pills: Story = {
  render: () => (
    <>
      <Pill label="Draft" />
      <Pill label="Merged" tone="good" icon="check" />
      <Pill label="Waiting" tone="warn" />
      <Pill label="Failed" tone="bad" icon="close" />
    </>
  ),
};
