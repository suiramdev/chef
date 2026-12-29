import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent } from "storybook/test";

import { SettingsCard } from "../../../../src/renderer/shared/ui/settings-card";
import {
  CheckListView,
  CheckListItemView,
  SkillsError,
} from "../../../../src/renderer/widgets/agent-form/ui/CheckListView";

const retry = fn();

const meta = {
  title: "Agents/Check list",
  component: CheckListView,
  decorators: [
    (Story) => (
      <SettingsCard className="w-lg">
        <Story />
      </SettingsCard>
    ),
  ],
  args: {
    label: "Skills",
    checked: 1,
    total: 2,
    disabled: false,
    onCheckAll: fn(),
    children: (
      <>
        <CheckListItemView
          id="skill-docs"
          label="Write docs"
          description="Keeps the guides true to the code."
          checked
          disabled={false}
          onCheckedChange={fn()}
        />
        <CheckListItemView
          id="skill-old"
          label="release-notes"
          badge="Not installed"
          checked={false}
          disabled={false}
          onCheckedChange={fn()}
        />
      </>
    ),
  },
} satisfies Meta<typeof CheckListView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const SomeChecked: Story = {
  play: async ({ args, canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Skills" }));
    await expect(await canvas.findByRole("checkbox", { name: /^Write docs/ })).toBeChecked();
    await userEvent.click(canvas.getByRole("checkbox", { name: "Select all skills" }));
    await expect(args.onCheckAll).toHaveBeenCalledWith(true);
  },
};

export const Summary: Story = {
  args: { checked: 2, summary: "All" },
  play: async ({ canvas }) => {
    await expect(canvas.queryByRole("checkbox")).toBeNull();
    await userEvent.click(canvas.getByRole("button", { name: "Skills" }));
    await expect(
      await canvas.findByRole("checkbox", { name: "Deselect all skills" }),
    ).toBeVisible();
  },
};

export const Failed: Story = {
  args: {
    checked: 0,
    total: 0,
    summary: "",
    notice: <SkillsError message="The local service didn’t answer." onRetry={retry} />,
  },
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Skills" }));
    await userEvent.click(await canvas.findByRole("button", { name: "Try again" }));
    await expect(retry).toHaveBeenCalledOnce();
  },
};
