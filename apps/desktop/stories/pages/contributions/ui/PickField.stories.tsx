import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, screen, userEvent } from "storybook/test";

import { BranchOption, PickField } from "../../../../src/renderer/pages/contributions/ui/PickField";

const meta = {
  title: "Contributions/Pick field",
  component: PickField,
  decorators: [
    (Story) => (
      <div className="flex w-80">
        <Story />
      </div>
    ),
  ],
  args: {
    label: "Into",
    placeholder: "Choose a branch",
    search: "Search branches",
    empty: "No branch matches.",
    items: ["main", "release", "chef/tidy-settings"],
    value: "main",
    disabled: false,
    onChange: fn(),
  },
} satisfies Meta<typeof PickField>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Chosen: Story = {
  play: async ({ args, canvas }) => {
    await userEvent.click(canvas.getByRole("combobox", { name: "Into: main" }));
    await userEvent.click(await screen.findByRole("option", { name: "release" }));
    await expect(args.onChange).toHaveBeenCalledWith("release");
  },
};

export const NothingChosen: Story = { args: { value: null } };

export const Disabled: Story = {
  args: { disabled: true },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("combobox", { name: "Into: main" })).toBeDisabled();
  },
};

export const NoMatch: Story = {
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole("combobox", { name: "Into: main" }));
    await userEvent.type(
      await screen.findByRole("combobox", { name: "Search branches" }),
      "nothing like it",
    );

    await expect(await screen.findByText("No branch matches.")).toBeVisible();
  },
};

export const WithMissionNames: Story = {
  args: {
    label: "From",
    value: "chef/tidy-settings",
    children: (branch) => (
      <BranchOption
        branch={branch}
        missionName={branch.startsWith("chef/") ? "Tidy the settings page" : undefined}
      />
    ),
  },
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole("combobox", { name: "From: chef/tidy-settings" }));
    await expect(await screen.findByText("Tidy the settings page")).toBeInTheDocument();
  },
};
