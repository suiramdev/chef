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
    description: "Add as many as you like, even from the same provider.",
    showForm: true,
    providerIds: ["anthropic", "openai", "groq"],
    providerId: null,
    providerName: null,
    providerLabel: (provider) =>
      provider === "anthropic" ? "Anthropic" : provider === "openai" ? "OpenAI" : "Groq",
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
    await userEvent.type(screen.getByRole("combobox", { name: "Provider" }), "open");
    await waitFor(() => expect(screen.getByRole("option", { name: /OpenAI/ })).toBeVisible());
    await expect(screen.queryByRole("option", { name: /Groq/ })).toBeNull();
    await userEvent.click(screen.getByRole("option", { name: /OpenAI/ }));
    await expect(args.onProviderChange).toHaveBeenCalled();
  },
};

export const SecondAccount: Story = {
  args: {
    providerId: "anthropic",
    providerName: "Anthropic",
    existing: 1,
    fallbackName: "Account 2",
    oauthLabel: "Claude Pro or Max",
  },
  play: async ({ args }) => {
    const apiKey = await screen.findByRole("radio", { name: /Use an API key/ });

    await expect(apiKey).toHaveAccessibleDescription("Billed per use by Anthropic.");
    await userEvent.click(apiKey);
    await expect(args.onMethodChange).toHaveBeenCalledWith("api_key");
    await userEvent.click(screen.getByRole("button", { name: "Continue" }));
    await expect(args.onSubmit).toHaveBeenCalledOnce();
  },
};

export const Starting: Story = {
  args: { providerId: "groq", providerName: "Groq", starting: true },
};

export const Failed: Story = {
  args: {
    providerId: "openai",
    providerName: "OpenAI",
    failure: "Sign-in didn't complete. Try again.",
  },
};

export const SigningIn: Story = {
  args: {
    title: "Connect to Anthropic",
    showForm: false,
    providerId: "anthropic",
    providerName: "Anthropic",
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
      expect(screen.getByText(/still be signed in to another Anthropic/)).toBeVisible(),
    );

    await expect(screen.queryByRole("button", { name: "Continue" })).toBeNull();
    await userEvent.keyboard("{Escape}");
    await expect(args.onClose).toHaveBeenCalledOnce();
  },
};
