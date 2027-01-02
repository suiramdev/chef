import { Button } from "@chef/ui/components/button";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent } from "storybook/test";

import { InstallAgentLink } from "../../../../src/renderer/features/connect-provider/ui/InstallAgentLink";
import {
  ApiKeyRowView,
  CheckAgainRowView,
  MoreAgentsRowView,
  ConnectedView,
  ProviderListView,
  ProviderRowView,
  ProvidersLoadingView,
} from "../../../../src/renderer/pages/onboarding/ui/ProviderStepView";
import { ProviderLogo } from "../../../../src/renderer/shared/ui/provider-logo";

const add = fn();
const check = fn();

const meta = {
  title: "Onboarding/Providers",
  component: ProviderListView,
  subcomponents: {
    ApiKeyRowView,
    CheckAgainRowView,
    MoreAgentsRowView,
    ConnectedView,
    ProviderRowView,
    ProvidersLoadingView,
  },
  args: {
    children: (
      <>
        <ProviderRowView
          icon={<ProviderLogo providerId="claude" name="Claude Code" />}
          name="Claude Code"
          description="Your Claude plan, or an Anthropic API key"
          action={<ConnectedView />}
        />
        <ProviderRowView
          icon={<ProviderLogo providerId="codex" name="Codex" />}
          name="Codex"
          description="Your ChatGPT plan, or an OpenAI API key"
          action={
            <Button type="button" size="sm" variant="outline">
              Sign in
            </Button>
          }
          error="Codex ended the sign-in."
        />
        <ProviderRowView
          icon={<ProviderLogo providerId="opencode" name="OpenCode" />}
          name="OpenCode"
          description="Not installed on this computer"
          action={<InstallAgentLink name="OpenCode" url="https://opencode.ai/docs" />}
        />
        <ApiKeyRowView disabled={false} onAdd={add} />
        <MoreAgentsRowView count={17} onShow={check} />
        <CheckAgainRowView loading={false} onCheck={check} />
      </>
    ),
  },
} satisfies Meta<typeof ProviderListView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Providers: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("alert")).toHaveTextContent("Codex ended the sign-in.");
    await userEvent.click(canvas.getByRole("button", { name: "Add key" }));
    await expect(add).toHaveBeenCalled();
    await userEvent.click(canvas.getByRole("button", { name: "Check again" }));
    await expect(check).toHaveBeenCalled();
  },
};

export const Loading: Story = { render: () => <ProvidersLoadingView /> };
