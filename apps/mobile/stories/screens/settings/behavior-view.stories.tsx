import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { expect, fn, screen } from "storybook/test";

import { BehaviorView } from "../../../src/screens/settings/behavior-view";

const meta = {
  title: "Screens/Settings/Behavior",
  component: BehaviorView,
  args: {
    approvalMode: "ask",
    generativeUi: "when-asked",
    compactionWindow: "200k",
    backgroundCompaction: true,
    watchPullRequests: true,
    suggestPrompts: false,
    editable: true,
    onApprovalMode: fn(),
    onGenerativeUi: fn(),
    onCompactionWindow: fn(),
    onBackgroundCompaction: async () => true,
    onWatchPullRequests: async () => true,
    onSuggestPrompts: async () => true,
  },
} satisfies Meta<typeof BehaviorView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Editable: Story = {};

export const ReadOnly: Story = {
  args: {
    approvalMode: "yolo",
    generativeUi: "off",
    compactionWindow: "model-max",
    editable: false,
  },
  play: async ({ canvas }) => {
    await expect(canvas.queryByRole("button")).toBeNull();
  },
};

export const ChoosingApprovals: Story = {
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: /Approve agent actions/ }));
    await userEvent.click(await screen.findByRole("button", { name: /YOLO/ }));
    await expect(args.onApprovalMode).toHaveBeenCalledWith("yolo");
  },
};

export const ChoosingWindow: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: /Compaction window/ }));
    await expect(
      await screen.findByText("Models with less context use their own limit."),
    ).toBeVisible();
  },
};
