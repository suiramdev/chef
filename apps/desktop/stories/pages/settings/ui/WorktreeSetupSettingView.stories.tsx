import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent } from "storybook/test";

import { WorktreeSetupSettingView } from "../../../../src/renderer/pages/settings/ui/WorktreeSetupSettingView";

const meta = {
  title: "Settings/New worktrees",
  component: WorktreeSetupSettingView,
  args: {
    repositoryName: "chef",
    files: "",
    command: "",
    saving: false,
    error: undefined,
    onSave: fn(),
  },
} satisfies Meta<typeof WorktreeSetupSettingView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const NothingSet: Story = {
  play: async ({ args, canvas }) => {
    const save = canvas.getByRole("button", { name: "Save" });

    await expect(save).toBeDisabled();
    await userEvent.type(canvas.getByLabelText("Files to copy"), " .env{Enter}{Enter}.env{Enter}");
    await userEvent.type(canvas.getByLabelText("Setup command"), "bun install");
    await userEvent.click(save);
    await expect(args.onSave).toHaveBeenCalledWith({ files: [".env"], command: "bun install" });
  },
};

export const Set: Story = {
  args: { files: ".env\napps/api/.env.local", command: "bun install" },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("button", { name: "Save" })).toBeDisabled();
  },
};

export const Refused: Story = {
  args: { files: ".env", error: "../secrets leaves the repository." },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("alert")).toHaveTextContent("../secrets leaves the repository.");
  },
};

export const Saving: Story = { args: { files: ".env", saving: true } };
