import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, screen, userEvent } from "storybook/test";

import { BaseBranchSettingView } from "../../../../src/renderer/pages/settings/ui/BaseBranchSettingView";

const meta = {
  title: "Settings/Base branch",
  component: BaseBranchSettingView,
  args: {
    repositoryName: "chef",
    branches: ["main", "next", "release-1.8"],
    gitDefault: "main",
    baseBranch: null,
    unavailable: undefined,
    disabled: false,
    onChange: fn(),
  },
} satisfies Meta<typeof BaseBranchSettingView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const GitDefault: Story = {
  play: async ({ args, canvas }) => {
    const trigger = canvas.getByRole("combobox", { name: "Base branch of chef" });

    await expect(trigger).toHaveTextContent("main (default)");
    await userEvent.click(trigger);
    await userEvent.type(
      await screen.findByRole("combobox", { name: "Search base branches of chef" }),
      "next",
    );

    await userEvent.click(await screen.findByRole("option", { name: "next" }));
    await expect(args.onChange).toHaveBeenCalledWith("next");
  },
};

export const Chosen: Story = {
  args: { baseBranch: "next" },
  play: async ({ args, canvas }) => {
    await userEvent.click(canvas.getByRole("combobox", { name: "Base branch of chef" }));
    await userEvent.click(await screen.findByRole("option", { name: "main (default)" }));
    await expect(args.onChange).toHaveBeenCalledWith(null);
  },
};

export const Missing: Story = { args: { baseBranch: "gone" } };

export const Unavailable: Story = {
  args: { branches: [], gitDefault: null, unavailable: "The folder no longer exists." },
};

export const Saving: Story = { args: { disabled: true } };
