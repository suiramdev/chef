import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent } from "storybook/test";

import { OnboardingView } from "../../../../src/renderer/pages/onboarding/ui/SetupPageView";
import { WelcomeView } from "../../../../src/renderer/pages/onboarding/ui/WelcomeView";
import { DitherHero } from "../../../../src/renderer/widgets/dither-hero";

const meta = {
  title: "Onboarding/Welcome",
  component: WelcomeView,
  parameters: { layout: "fullscreen" },
  decorators: [
    (Story) => (
      <OnboardingView sky={<DitherHero wallpaper={null} cover />}>
        <Story />
      </OnboardingView>
    ),
  ],
  args: { onStart: fn(), onSkip: fn(), onConnect: fn() },
} satisfies Meta<typeof WelcomeView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Welcome: Story = {
  play: async ({ args, canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Set up Chef" }));
    await expect(args.onStart).toHaveBeenCalled();
    await userEvent.click(canvas.getByRole("button", { name: "Skip setup" }));
    await expect(args.onSkip).toHaveBeenCalled();
    await userEvent.click(canvas.getByRole("button", { name: "Connect to it" }));
    await expect(args.onConnect).toHaveBeenCalled();
  },
};
