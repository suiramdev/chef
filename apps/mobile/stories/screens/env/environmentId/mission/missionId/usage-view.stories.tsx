import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { expect, fn } from "storybook/test";

import {
  ModelCostView,
  UsageView,
} from "../../../../../../src/screens/env/environmentId/mission/missionId/usage-view";

const meta = {
  title: "Screens/Mission/Usage",
  component: UsageView,
  args: {
    spent: "$1.24",
    input: "48.2K",
    output: "12.9K",
    cacheRead: "1.3M",
    cacheWrite: "96K",
    queryTime: "4m 12s",
    apiTime: "3m 40s",
    onRetry: fn(),
    children: (
      <>
        <ModelCostView name="Claude Opus 5.5" cost="$0.93" percent={75} />
        <ModelCostView name="Claude Haiku 4.5" cost="$0.31" percent={25} />
      </>
    ),
  },
} satisfies Meta<typeof UsageView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Reported: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getByText("Cost by model")).toBeVisible();
  },
};

export const Partial: Story = { args: { partial: true } };

export const NotReported: Story = {
  args: {
    spent: "Not reported",
    input: "Not reported",
    output: "Not reported",
    cacheRead: "Not reported",
    cacheWrite: "Not reported",
    queryTime: "Not reported",
    apiTime: "Not reported",
    children: undefined,
  },
  play: async ({ canvas }) => {
    await expect(canvas.queryByText("Cost by model")).toBeNull();
  },
};

export const Loading: Story = { args: { loading: true, children: undefined } };

export const Failed: Story = {
  args: { error: "Studio didn’t answer.", children: undefined },
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Try again" }));
    await expect(args.onRetry).toHaveBeenCalled();
  },
};
