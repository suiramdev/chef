import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent } from "storybook/test";

import {
  AccountsError,
  AccountsLoading,
  AvailableModelsView,
  ModelsSettingsView,
  ModelsUnavailable,
  NoAccounts,
} from "../../../../src/renderer/pages/settings/ui/ModelsSettingsView";
import { QuotaPolicyView } from "../../../../src/renderer/pages/settings/ui/QuotaPolicyView";

const retry = fn();
const addFirst = fn();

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
