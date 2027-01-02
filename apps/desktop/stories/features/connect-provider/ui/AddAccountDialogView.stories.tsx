import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, screen, userEvent, waitFor } from "storybook/test";

import { AddAccountDialogView } from "../../../../src/renderer/features/connect-provider/ui/AddAccountDialogView";
import {
  CancelSignIn,
  ProviderLoginView,
} from "../../../../src/renderer/features/connect-provider/ui/ProviderLoginView";

const meta = {
  title: "Settings/Add account",
  component: AddAccountDialogView,
  args: {
    title: "Add an account",
    description: "Add as many as you like, even for the same agent.",
    showForm: true,
    providerIds: ["claude", "codex", "opencode"],
    providerId: null,
    providerName: null,
    providerLabel: (provider) =>
      provider === "claude" ? "Claude Code" : provider === "codex" ? "Codex" : "OpenCode",
    existing: 0,
    name: "",
    fallbackName: "Account 1",
    oauthLabel: null,
    method: "oauth",
    failure: undefined,
    starting: false,
    switchAccounts: false,
    onProviderChange: fn(),
    onNameChange: fn(),
    onMethodChange: fn(),
    onSubmit: fn(),
    onClose: fn(),
  },
} satisfies Meta<typeof AddAccountDialogView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const ChoosingProvider: Story = {
  play: async ({ args }) => {
    await expect(await screen.findByRole("button", { name: "Continue" })).toBeDisabled();
    await userEvent.type(screen.getByRole("combobox", { name: "Agent" }), "codex");
    await waitFor(() => expect(screen.getByRole("option", { name: /^Codex/ })).toBeVisible());
    await expect(screen.queryByRole("option", { name: /OpenCode/ })).toBeNull();
    await userEvent.click(screen.getByRole("option", { name: /^Codex/ }));
    await expect(args.onProviderChange).toHaveBeenCalled();
  },
};

export const NothingInstalled: Story = {
  args: { providerIds: [] },
  play: async () => {
    await userEvent.click(await screen.findByRole("combobox", { name: "Agent" }));
    await waitFor(() =>
      expect(screen.getByText("Install a coding agent first, such as Claude Code.")).toBeVisible(),
    );
  },
};

export const SecondAccount: Story = {
  args: {
    providerId: "claude",
    providerName: "Claude Code",
    existing: 1,
    fallbackName: "Account 2",
    oauthLabel: "Sign in with Claude Code",
  },
  play: async ({ args }) => {
    const apiKey = await screen.findByRole("radio", { name: /Use an API key/ });

    await expect(apiKey).toHaveAccessibleDescription(
      "Billed per use by the company that issued the key.",
    );

    await userEvent.click(apiKey);
    await expect(args.onMethodChange).toHaveBeenCalledWith("api_key");
    await userEvent.click(screen.getByRole("button", { name: "Continue" }));
    await expect(args.onSubmit).toHaveBeenCalledOnce();
  },
};

export const Starting: Story = {
  args: { providerId: "opencode", providerName: "OpenCode", starting: true },
};

export const Failed: Story = {
  args: {
    providerId: "codex",
    providerName: "Codex",
    failure: "Sign-in didn't complete. Try again.",
  },
};

export const SigningIn: Story = {
  args: {
    title: "Connect to Claude Code",
    showForm: false,
    providerId: "claude",
    providerName: "Claude Code",
    existing: 1,
    switchAccounts: true,
    login: (
      <ProviderLoginView
        waiting={null}
        url="https://claude.ai/oauth"
        instructions="Approve Chef in your browser, then come back."
        userCode={null}
        verificationUrl={null}
        progress={null}
        error={undefined}
        busy={false}
        cancel={<CancelSignIn autoFocus busy={false} cancelling={false} onCancel={fn()} />}
        onRetry={fn()}
      />
    ),
  },
  play: async ({ args }) => {
    await waitFor(() =>
      expect(screen.getByText(/still be signed in to another Claude Code/)).toBeVisible(),
    );

    await expect(screen.queryByRole("button", { name: "Continue" })).toBeNull();
    await userEvent.keyboard("{Escape}");
    await expect(args.onClose).toHaveBeenCalledOnce();
  },
};
