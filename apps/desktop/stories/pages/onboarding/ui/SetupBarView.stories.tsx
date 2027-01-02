import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent } from "storybook/test";

import {
  SetupStepsView,
  SetupStepView,
} from "../../../../src/renderer/features/setup/ui/SetupStepsView";
import { SetupBarView } from "../../../../src/renderer/pages/onboarding/ui/SetupBarView";

const meta = {
  title: "Onboarding/First mission bar",
  component: SetupBarView,
  args: {
    onBack: fn(),
    onSkip: fn(),
    steps: (
      <SetupStepsView>
        <SetupStepView label="Provider" state="done" current={false} onOpen={fn()} />
        <SetupStepView label="Project" state="done" current={false} onOpen={fn()} />
        <SetupStepView label="Agent" state="skipped" current={false} onOpen={fn()} />
        <SetupStepView label="Permissions" state="done" current={false} onOpen={fn()} />
        <SetupStepView label="Mission" state="todo" current onOpen={fn()} />
      </SetupStepsView>
    ),
  },
} satisfies Meta<typeof SetupBarView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const LastStep: Story = {
  play: async ({ args, canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Skip for now" }));
    await expect(args.onSkip).toHaveBeenCalled();
  },
};
