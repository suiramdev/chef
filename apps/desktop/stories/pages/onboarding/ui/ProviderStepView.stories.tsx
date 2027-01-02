import { Button } from "@chef/ui/components/button";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent } from "storybook/test";

import {
  ConnectedView,
  OtherProviderRowView,
  ProviderListView,
  ProviderRowView,
  ProvidersLoadingView,
} from "../../../../src/renderer/pages/onboarding/ui/ProviderStepView";
import { ProviderLogo } from "../../../../src/renderer/shared/ui/provider-logo";

const add = fn();

const meta = {
  title: "Onboarding/Providers",
  component: ProviderListView,
  subcomponents: { ConnectedView, OtherProviderRowView, ProviderRowView, ProvidersLoadingView },
  args: {
    children: (
      <>
        <ProviderRowView
          icon={<ProviderLogo providerId="openai" name="ChatGPT" />}
          name="ChatGPT"
          description="Your Plus, Pro or Business plan"
          action={<ConnectedView />}
        />
        <ProviderRowView
          icon={<ProviderLogo providerId="claude-bridge" name="Claude" />}
          name="Claude"
          description="Through Claude Code on this computer"
          action={
            <Button type="button" size="sm" variant="outline">
              Set up
            </Button>
          }
          error="npm isn’t installed on this computer."
        />
        <OtherProviderRowView disabled={false} onAdd={add} />
      </>
    ),
  },
} satisfies Meta<typeof ProviderListView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Providers: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("alert")).toHaveTextContent("npm isn’t installed");
    await userEvent.click(canvas.getByRole("button", { name: "Choose" }));
    await expect(add).toHaveBeenCalled();
  },
};

export const Loading: Story = { render: () => <ProvidersLoadingView /> };
