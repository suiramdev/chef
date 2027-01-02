import { SidebarProvider } from "@chef/ui/components/sidebar";
import { IconSmartphone } from "@pixilui/icons/react/smartphone";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent } from "storybook/test";

import {
  NextLinkView,
  SetupCardView,
  SetupTaskView,
} from "../../../../src/renderer/pages/onboarding/ui/SetupCardView";

const openAgent = fn();

const meta = {
  title: "Onboarding/Setup card",
  component: SetupCardView,
  subcomponents: { NextLinkView, SetupTaskView },
  decorators: [
    (Story) => (
      <SidebarProvider>
        <div className="w-60">
          <Story />
        </div>
      </SidebarProvider>
    ),
  ],
  args: {
    title: "Finish setup, 1 left",
    onDismiss: fn(),
    children: (
      <>
        <SetupTaskView label="Connect a provider" done onOpen={fn()} />
        <SetupTaskView label="Add an agent" done={false} onOpen={openAgent} />
      </>
    ),
  },
} satisfies Meta<typeof SetupCardView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const FinishSetup: Story = {
  play: async ({ args, canvas }) => {
    await expect(canvas.queryByRole("button", { name: "Connect a provider" })).toBeNull();
    await userEvent.click(canvas.getByRole("button", { name: "Add an agent" }));
    await expect(openAgent).toHaveBeenCalled();
    await userEvent.click(canvas.getByRole("button", { name: "Dismiss" }));
    await expect(args.onDismiss).toHaveBeenCalled();
  },
};

export const AllSet: Story = {
  args: {
    title: "You’re all set. Next:",
    children: (
      <NextLinkView to="/settings/connections" icon={<IconSmartphone aria-hidden="true" />}>
        Pair your phone
      </NextLinkView>
    ),
  },
};
