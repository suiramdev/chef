import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent } from "storybook/test";

import {
  CancelSignIn,
  ProviderLoginLink,
  ProviderLoginOption,
  ProviderLoginPrompt,
  ProviderLoginView,
} from "../../../../src/renderer/features/connect-provider/ui/ProviderLoginView";

const choose = fn();
const submit = fn();
const cancelSignIn = fn();

const cancel = (
  <CancelSignIn autoFocus={false} busy={false} cancelling={false} onCancel={cancelSignIn} />
);

const meta = {
  title: "Settings/Provider login",
  component: ProviderLoginView,
  args: {
    waiting: null,
    url: null,
    instructions: null,
    userCode: null,
    verificationUrl: null,
    progress: null,
    error: undefined,
    busy: false,
    cancel,
    onRetry: fn(),
  },
} satisfies Meta<typeof ProviderLoginView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Starting: Story = {
  args: { waiting: "Starting sign-in…" },
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Cancel sign-in" }));
    await expect(cancelSignIn).toHaveBeenCalledOnce();
  },
};

export const OpenPage: Story = {
  args: {
    waiting: "Waiting for you to sign in…",
    url: "https://claude.ai/login",
    instructions: "Come back here once you’ve signed in.",
    links: <ProviderLoginLink url="https://claude.ai/help" label="Get help signing in" />,
  },
};

export const DeviceCode: Story = {
  args: {
    waiting: "Waiting for you to enter the code…",
    userCode: "WDJB-MJHT",
    verificationUrl: "https://github.com/login/device",
    progress: "Checking your plan…",
  },
};

export const ChooseMethod: Story = {
  args: {
    prompt: (
      <ProviderLoginPrompt
        kind="select"
        message="How do you want to sign in?"
        value="browser"
        ready
        busy={false}
        answering={false}
        cancel={cancel}
        onValueChange={choose}
        onSubmit={submit}
      >
        <ProviderLoginOption
          value="browser"
          label="In the browser"
          description="Opens the sign-in page on this computer."
        />
        <ProviderLoginOption value="code" label="With a code" description={null} />
      </ProviderLoginPrompt>
    ),
  },
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole("radio", { name: "With a code" }));
    await expect(choose).toHaveBeenCalledWith("code");
    await userEvent.click(canvas.getByRole("button", { name: "Continue" }));
    await expect(submit).toHaveBeenCalledOnce();
  },
};

export const PasteCode: Story = {
  args: {
    prompt: (
      <ProviderLoginPrompt
        kind="manual_code"
        message="Paste the code from the sign-in page"
        placeholder="Code"
        value=""
        ready={false}
        busy={false}
        answering={false}
        cancel={cancel}
        onValueChange={fn()}
        onSubmit={fn()}
      />
    ),
  },
  play: async ({ canvas }) => {
    await expect(
      canvas.getByRole("textbox", { name: "Paste the code from the sign-in page" }),
    ).toHaveFocus();

    await expect(canvas.getByRole("button", { name: "Continue" })).toBeDisabled();
  },
};

export const SendingSecret: Story = {
  args: {
    prompt: (
      <ProviderLoginPrompt
        kind="secret"
        message="API key"
        value="secret-key"
        ready
        busy
        answering
        cancel={<CancelSignIn autoFocus={false} busy cancelling={false} onCancel={fn()} />}
        onValueChange={fn()}
        onSubmit={fn()}
      />
    ),
  },
};

export const Failed: Story = {
  args: { error: "The sign-in service didn’t answer." },
  play: async ({ args, canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Try again" }));
    await expect(args.onRetry).toHaveBeenCalledOnce();
  },
};
