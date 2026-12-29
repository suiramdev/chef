import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn } from "storybook/test";

import {
  GeneralSettingsView,
  MachineNameForm,
  MachineNameRow,
} from "../../../../src/renderer/pages/settings/ui/GeneralSettingsView";
import { UpdateSettingsView } from "../../../../src/renderer/pages/settings/ui/UpdateSettingsView";

const meta = {
  title: "Settings/General",
  component: GeneralSettingsView,
  decorators: [
    (Story) => (
      <div className="w-2xl">
        <Story />
      </div>
    ),
  ],
  args: {
    machineId: "3f1c9a52-7d0e",
    announcement: "",
    children: <MachineNameRow name="Studio Mac" onRename={fn()} />,
  },
} satisfies Meta<typeof GeneralSettingsView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Page: Story = {
  args: {
    updates: (
      <UpdateSettingsView
        currentVersion="1.8.0"
        progress="Chef is up to date."
        step="check"
        onDownload={fn()}
        onApply={fn()}
        onCheck={fn()}
      />
    ),
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("button", { name: "Rename Studio Mac" })).toBeVisible();
  },
};

export const Renaming: Story = {
  args: {
    children: (
      <MachineNameForm
        name="Studio Mac"
        pending={false}
        error={null}
        onNameChange={fn()}
        onSave={fn()}
        onCancel={fn()}
      />
    ),
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("textbox", { name: "Name for this computer" })).toHaveFocus();
  },
};

export const InvalidName: Story = {
  args: {
    children: (
      <MachineNameForm
        name=""
        pending={false}
        error="Enter a name between 1 and 64 characters."
        onNameChange={fn()}
        onSave={fn()}
        onCancel={fn()}
      />
    ),
  },
  play: async ({ canvas }) => {
    await expect(
      canvas.getByRole("textbox", { name: "Name for this computer" }),
    ).toHaveAccessibleDescription("Enter a name between 1 and 64 characters.");
  },
};

export const SavingName: Story = {
  args: {
    children: (
      <MachineNameForm
        name="Studio"
        pending
        error={null}
        onNameChange={fn()}
        onSave={fn()}
        onCancel={fn()}
      />
    ),
  },
};
