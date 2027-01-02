import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent } from "storybook/test";

import {
  SetupStepsView,
  SetupStepView,
} from "../../../../src/renderer/features/setup/ui/SetupStepsView";

const openProvider = fn();

const meta = {
  title: "Setup/Steps",
  component: SetupStepsView,
  subcomponents: { SetupStepView },
  args: {
    children: (
      <>
        <SetupStepView label="Provider" state="done" current={false} onOpen={openProvider} />
        <SetupStepView label="Project" state="skipped" current={false} onOpen={fn()} />
        <SetupStepView label="Agent" state="todo" current onOpen={fn()} />
        <SetupStepView label="Permissions" state="todo" current={false} onOpen={fn()} />
        <SetupStepView label="Mission" state="todo" current={false} onOpen={fn()} />
      </>
    ),
  },
} satisfies Meta<typeof SetupStepsView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const OnTheThirdStep: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("button", { name: "Agent" })).toHaveAttribute(
      "aria-current",
      "step",
    );

    await expect(canvas.getByRole("button", { name: "Project skipped" })).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: "Provider done" }));
    await expect(openProvider).toHaveBeenCalled();
  },
};
