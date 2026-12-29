import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { expect } from "storybook/test";

import {
  MissingRunView,
  RunView,
} from "../../../../../../src/screens/env/environmentId/mission/missionId/run-view";

const meta = {
  title: "Screens/Mission/Run",
  component: RunView,
  args: {
    kind: "subagent",
    status: "running",
    live: true,
    task: "Find every place that starts a worker.",
    tool: "grep",
    toolDetail: "new Worker(",
    toolCalls: 6,
    tokens: "18.4K",
    effort: "High",
    answer: "Three files start workers so far.",
  },
} satisfies Meta<typeof RunView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Running: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getByText("Using grep")).toBeVisible();
    await expect(canvas.getByText("Answering")).toBeVisible();
  },
};

export const Completed: Story = {
  args: {
    status: "completed",
    live: false,
    answer: "Only `src/workers/pool.ts` starts workers.",
  },
};

export const Failed: Story = {
  args: {
    kind: "mission",
    status: "failed",
    live: false,
    failure: "The provider stopped answering.",
    answer: null,
  },
};

export const JustStarted: Story = {
  args: {
    status: "preparing",
    tool: undefined,
    toolDetail: undefined,
    toolCalls: 0,
    tokens: undefined,
    effort: undefined,
    answer: null,
  },
};

export const Loading: Story = { render: () => <MissingRunView loading /> };

export const Missing: Story = { render: () => <MissingRunView loading={false} /> };
