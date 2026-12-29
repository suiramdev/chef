import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { expect, fn, screen } from "storybook/test";

import {
  LoginAnswerView,
  LoginChoiceView,
  LoginProgressView,
  NewAccountView,
  ProviderLoginView,
  ProviderSearchView,
  SignInAgainView,
} from "../../src/settings/provider-login-view";
import { Row } from "../../src/ui/list";
import { ProviderLogo } from "../../src/ui/provider-logo";

const answer = fn();
const choose = fn();

const meta = {
  title: "Settings/Provider login",
  component: ProviderLoginView,
  args: {
    title: "Connect to Anthropic",
    action: "Sign in",
    onStart: fn(),
    onClose: fn(),
    children: (
      <NewAccountView
        method="oauth"
        onMethod={choose}
        name=""
        onName={fn()}
        placeholder="Account 2"
      />
    ),
  },
} satisfies Meta<typeof ProviderLoginView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const NewAccount: Story = {
  play: async ({ args, userEvent }) => {
    await userEvent.click(await screen.findByText("API key"));
    await expect(choose).toHaveBeenCalledWith("api_key");
    await userEvent.click(screen.getByRole("button", { name: "Sign in" }));
    await expect(args.onStart).toHaveBeenCalled();
  },
};

export const OnlyApiKey: Story = {
  args: {
    title: "Connect to Groq",
    action: "Enter API key",
    children: <NewAccountView method="api_key" name="Work" onName={fn()} placeholder="Account 1" />,
  },
};

export const ChooseProvider: Story = {
  args: {
    title: "Add an account",
    onStart: undefined,
    children: (
      <ProviderSearchView query="" onQuery={fn()}>
        <Row
          media={<ProviderLogo provider="anthropic" />}
          title="Anthropic"
          detail="1 account"
          trail="forward"
          onPress={fn()}
        />
        <Row
          media={<ProviderLogo provider="openai" />}
          title="OpenAI"
          trail="forward"
          onPress={fn()}
        />
      </ProviderSearchView>
    ),
  },
};

export const SignInAgain: Story = {
  args: { title: "Sign in to Work", children: <SignInAgainView provider="Anthropic" /> },
};

export const Failed: Story = {
  args: { failure: "The provider refused the sign-in." },
  play: async () => {
    await expect(await screen.findByRole("button", { name: "Try again" })).toBeVisible();
  },
};

export const DeviceCode: Story = {
  args: {
    title: "Connect to GitHub Copilot",
    onStart: undefined,
    children: (
      <LoginProgressView
        code="WDJB-MJHT"
        progress="Waiting for you to enter the code"
        onCopyCode={fn()}
        links={<Row title="How to sign in" trail="open" onPress={fn()} />}
      />
    ),
  },
};

export const PasteTheCode: Story = {
  args: {
    onStart: undefined,
    children: (
      <LoginProgressView
        instructions="Sign in, then come back here."
        onOpen={fn()}
        onCopyCode={fn()}
      >
        <LoginAnswerView
          message="Paste the code"
          kind="manual_code"
          busy={false}
          onAnswer={answer}
        />
      </LoginProgressView>
    ),
  },
  play: async ({ userEvent }) => {
    await userEvent.type(await screen.findByLabelText("Paste the code"), "abc123");
    await userEvent.click(screen.getByRole("button", { name: "Continue" }));
    await expect(answer).toHaveBeenCalledWith("abc123");
  },
};

export const SecretAnswer: Story = {
  args: {
    onStart: undefined,
    children: (
      <LoginAnswerView
        message="API key"
        kind="secret"
        placeholder="sk-ant-…"
        busy={false}
        onAnswer={fn()}
      />
    ),
  },
};

export const ChooseAnAnswer: Story = {
  args: {
    onStart: undefined,
    children: (
      <LoginChoiceView message="Which plan do you use?">
        <Row title="Personal" detail="Billed to you" trail="forward" onPress={fn()} />
        <Row title="Team" trail="forward" onPress={fn()} />
      </LoginChoiceView>
    ),
  },
};
