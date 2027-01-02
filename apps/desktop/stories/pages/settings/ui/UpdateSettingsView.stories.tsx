import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent } from "storybook/test";

import { UpdateSettingsView } from "../../../../src/renderer/pages/settings/ui/UpdateSettingsView";

const meta = {
  title: "Settings/Updates",
  component: UpdateSettingsView,
  decorators: [
    (Story) => (
      <div className="w-2xl">
        <Story />
      </div>
    ),
  ],
  args: {
    currentVersion: "1.8.0",
    progress: "Chef is up to date.",
    step: "check",
    onDownload: fn(),
    onApply: fn(),
    onCheck: fn(),
  },
} satisfies Meta<typeof UpdateSettingsView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const UpToDate: Story = {
  play: async ({ args, canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Check for updates" }));
    await expect(args.onCheck).toHaveBeenCalledOnce();
  },
};

export const Checking: Story = { args: { step: "checking", progress: "Checking for updates…" } };

export const Available: Story = {
  args: { step: "download", progress: "Chef 1.9.0 is available." },
  play: async ({ args, canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Download" }));
    await expect(args.onDownload).toHaveBeenCalledOnce();
  },
};

export const Downloading: Story = {
  args: { step: "downloading", progress: "Downloading Chef 1.9.0, 40%." },
  play: async ({ canvas }) => {
    const download = canvas.getByRole("button", { name: "Download" });

    await expect(download).toBeDisabled();
    await expect(download).toHaveAttribute("aria-busy", "true");
  },
};

export const ReadyToRestart: Story = {
  args: { step: "restart", progress: "Chef 1.9.0 is ready." },
  play: async ({ args, canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Restart to update" }));
    await expect(args.onApply).toHaveBeenCalledOnce();
  },
};

export const ReadyToUpdate: Story = {
  args: { step: "update", progress: "Chef 1.9.0 is available." },
};

export const TurnedOff: Story = {
  args: { step: "disabled", progress: "Updates are off in this build." },
};
