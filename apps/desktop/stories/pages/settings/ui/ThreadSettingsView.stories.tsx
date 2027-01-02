import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent } from "storybook/test";

import { ThreadSettingsView } from "../../../../src/renderer/pages/settings/ui/ThreadSettingsView";

const meta = {
  title: "Settings/Behavior",
  component: ThreadSettingsView,
  decorators: [
    (Story) => (
      <div className="p-0 w-2xl flex flex-col gap-10">
        <Story />
      </div>
    ),
  ],
  args: {
    approvalMode: "auto",
    interfaceMode: "when-asked",
    compactionWindow: "200k",
    backgroundCompaction: true,
    watchPullRequests: true,
    suggestPrompts: true,
    keepAwake: false,
    keepAwakeOnBattery: false,
    keepAwakeUnavailable: undefined,
    error: undefined,
    announcement: "",
    onApprovalModeChange: fn(),
    onInterfaceModeChange: fn(),
    onCompactionWindowChange: fn(),
    onBackgroundCompactionChange: fn(),
    onWatchPullRequestsChange: fn(),
    onSuggestPromptsChange: fn(),
    onKeepAwakeChange: fn(),
    onKeepAwakeOnBatteryChange: fn(),
  },
} satisfies Meta<typeof ThreadSettingsView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Defaults: Story = {
  play: async ({ args, canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "400k" }));
    await expect(args.onCompactionWindowChange).toHaveBeenCalledWith("400k");
  },
};

export const AsksAndStaysQuiet: Story = {
  args: {
    approvalMode: "ask",
    interfaceMode: "off",
    compactionWindow: "model-max",
    backgroundCompaction: false,
    watchPullRequests: false,
    suggestPrompts: false,
  },
};

export const NeverAsks: Story = { args: { approvalMode: "yolo", interfaceMode: "auto" } };

export const KeepsAwake: Story = {
  args: { keepAwake: true },
  play: async ({ args, canvas }) => {
    await userEvent.click(canvas.getByRole("switch", { name: "Only when plugged in" }));
    await expect(args.onKeepAwakeOnBatteryChange).toHaveBeenCalledWith(true);
  },
};

export const CannotKeepAwake: Story = {
  args: { keepAwakeUnavailable: "Chef can't keep this system awake." },
};

export const NotSaved: Story = {
  args: { error: "Chef couldn’t save this setting. Try again." },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("alert")).toHaveTextContent("Chef couldn’t save this setting.");
  },
};
