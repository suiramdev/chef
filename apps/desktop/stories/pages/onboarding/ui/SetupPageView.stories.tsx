import { Button } from "@chef/ui/components/button";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent } from "storybook/test";

import {
  OnboardingView,
  SetupFooterView,
  SetupHeadingView,
  SetupNoticeView,
  SetupPageView,
} from "../../../../src/renderer/pages/onboarding/ui/SetupPageView";
import {
  PreviewComposerView,
  PreviewEmptyView,
  SetupPreviewView,
} from "../../../../src/renderer/pages/onboarding/ui/SetupPreviewView";
import { DitherHero } from "../../../../src/renderer/widgets/dither-hero";

const back = fn();
const skip = fn();

const meta = {
  title: "Onboarding/Page",
  component: SetupPageView,
  subcomponents: { OnboardingView, SetupFooterView, SetupHeadingView, SetupNoticeView },
  parameters: { layout: "fullscreen" },
  decorators: [
    (Story) => (
      <OnboardingView sky={<DitherHero wallpaper={null} cover />}>
        <Story />
      </OnboardingView>
    ),
  ],
  args: {
    picture: (
      <SetupPreviewView agents={<PreviewEmptyView />} missions={<PreviewEmptyView />}>
        <PreviewComposerView model="No model yet" />
      </SetupPreviewView>
    ),
    footer: (
      <SetupFooterView onBack={back} onSkip={skip}>
        <Button type="button">Continue</Button>
      </SetupFooterView>
    ),
    children: (
      <div className="flex flex-col gap-6">
        <SetupHeadingView
          title="Bring in your first agent"
          description="Each agent has one job, its own instructions and its own model."
        />
        <SetupNoticeView
          title="Couldn’t download Recruiter"
          message="Check your internet connection. You can also create an agent yourself."
          action={
            <Button type="button" size="sm" variant="outline">
              Try again
            </Button>
          }
        />
      </div>
    ),
  },
} satisfies Meta<typeof SetupPageView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const WithNotice: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("heading", { level: 1 })).toHaveFocus();
    await userEvent.click(canvas.getByRole("button", { name: "Skip for now" }));
    await expect(skip).toHaveBeenCalled();
    await userEvent.click(canvas.getByRole("button", { name: "Back" }));
    await expect(back).toHaveBeenCalled();
  },
};
