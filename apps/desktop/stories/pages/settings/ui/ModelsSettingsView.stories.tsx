import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent } from "storybook/test";

import { InstallAgentLink } from "../../../../src/renderer/features/connect-provider/ui/InstallAgentLink";
import {
  AccountsError,
  AccountsLoading,
  AvailableModelsView,
  ModelsSettingsView,
  ModelsUnavailable,
  NoAccounts,
  NoAgents,
} from "../../../../src/renderer/pages/settings/ui/ModelsSettingsView";
import { QuotaPolicyView } from "../../../../src/renderer/pages/settings/ui/QuotaPolicyView";
import { ProviderMark } from "../../../../src/renderer/shared/ui/provider-logo";
import { SettingsRow } from "../../../../src/renderer/shared/ui/settings-card";

const retry = fn();
const addFirst = fn();
const check = fn();

const meta = {
  title: "Settings/Models settings",
  component: ModelsSettingsView,
  args: {
    onAdd: fn(),
    children: <QuotaPolicyView switchAccounts switchModels billedLast onChange={fn()} />,
  },
} satisfies Meta<typeof ModelsSettingsView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const WithAccounts: Story = {
  play: async ({ args, canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Add account" }));
    await expect(args.onAdd).toHaveBeenCalledOnce();
  },
};

export const FirstAccount: Story = {
  args: { onAdd: undefined, children: <NoAccounts onAdd={addFirst} /> },
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Add account" }));
    await expect(addFirst).toHaveBeenCalledOnce();
  },
};

export const NoAgentInstalled: Story = {
  args: {
    onAdd: undefined,
    children: (
      <NoAgents checking={false} onCheck={check}>
        <SettingsRow
          icon={<ProviderMark providerId="claude" name="Claude Code" />}
          title="Claude Code"
        >
          <InstallAgentLink name="Claude Code" url="https://code.claude.com/docs/en/setup" />
        </SettingsRow>
        <SettingsRow icon={<ProviderMark providerId="codex" name="Codex" />} title="Codex">
          <InstallAgentLink name="Codex" url="https://developers.openai.com/codex/cli" />
        </SettingsRow>
      </NoAgents>
    ),
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("button", { name: "Install Codex" })).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: "Check again" }));
    await expect(check).toHaveBeenCalledOnce();
  },
};

export const Loading: Story = {
  args: { onAdd: undefined, children: <AccountsLoading /> },
};

export const Failed: Story = {
  args: {
    onAdd: undefined,
    children: (
      <AccountsError message="The local service didn’t answer." loading={false} onRetry={retry} />
    ),
  },
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Try again" }));
    await expect(retry).toHaveBeenCalledOnce();
  },
};

export const Unavailable: Story = {
  args: { onAdd: undefined, children: <ModelsUnavailable /> },
};

export const AvailableModels: Story = {
  render: () => (
    <AvailableModelsView>
      <AccountsLoading />
    </AvailableModelsView>
  ),
};
