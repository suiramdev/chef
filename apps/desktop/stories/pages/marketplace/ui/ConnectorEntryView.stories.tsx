import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent } from "storybook/test";

import {
  ConnectorActionView,
  ConnectorEntryView,
  ReviewConnectorUpdate,
} from "../../../../src/renderer/pages/marketplace/ui/ConnectorEntryView";

const connect = fn();

const signIn = fn();

const retry = fn();

const meta = {
  title: "Marketplace/Connector entry",
  component: ConnectorEntryView,
  decorators: [
    (Story) => (
      <ul className="w-96">
        <Story />
      </ul>
    ),
  ],
  args: {
    slug: "figma",
    logo: "/assets/chef.png",
    name: "Figma",
    description: "Read your designs and comments.",
    children: (
      <ConnectorActionView
        name="Figma"
        state="not-connected"
        offline={false}
        onSignIn={fn()}
        onRetry={fn()}
        onConnect={connect}
      />
    ),
  },
} satisfies Meta<typeof ConnectorEntryView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const NotConnected: Story = {
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Connect Figma" }));
    await expect(connect).toHaveBeenCalledOnce();
  },
};

export const Offline: Story = {
  args: {
    logo: undefined,
    children: (
      <ConnectorActionView
        name="Figma"
        state="not-connected"
        offline
        onSignIn={fn()}
        onRetry={fn()}
        onConnect={fn()}
      />
    ),
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("button", { name: "Connect Figma" })).toBeDisabled();
  },
};

export const Connecting: Story = {
  args: {
    children: (
      <ConnectorActionView
        name="Figma"
        state="connecting"
        offline={false}
        onSignIn={fn()}
        onRetry={fn()}
        onConnect={fn()}
      />
    ),
  },
};

export const SignInNeeded: Story = {
  args: {
    children: (
      <ConnectorActionView
        name="Figma"
        state="sign-in-required"
        offline={false}
        onSignIn={signIn}
        onRetry={fn()}
        onConnect={fn()}
      />
    ),
  },
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Sign in to Figma" }));
    await expect(signIn).toHaveBeenCalledOnce();
  },
};

export const WaitingForSignIn: Story = {
  args: {
    children: (
      <ConnectorActionView
        name="Figma"
        state="waiting-for-sign-in"
        signInUrl="https://example.com/sign-in"
        offline={false}
        onSignIn={fn()}
        onRetry={fn()}
        onConnect={fn()}
      />
    ),
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByLabelText("Open the Figma sign-in page")).toHaveAttribute(
      "href",
      "https://example.com/sign-in",
    );
  },
};

export const Connected: Story = {
  args: {
    children: (
      <ConnectorActionView
        name="Figma"
        state="connected"
        offline={false}
        onSignIn={fn()}
        onRetry={fn()}
        onConnect={fn()}
      />
    ),
  },
};

export const Failed: Story = {
  args: {
    description: "Couldn’t connect",
    children: (
      <ConnectorActionView
        name="Figma"
        state="failed"
        offline={false}
        onSignIn={fn()}
        onRetry={retry}
        onConnect={fn()}
      />
    ),
  },
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Try Figma again" }));
    await expect(retry).toHaveBeenCalledOnce();
  },
};

export const Off: Story = {
  args: {
    children: (
      <ConnectorActionView
        name="Figma"
        state="off"
        offline={false}
        onSignIn={fn()}
        onRetry={fn()}
        onConnect={fn()}
      />
    ),
  },
};

export const UpdateToReview: Story = {
  args: { children: <ReviewConnectorUpdate slug="figma" name="Figma" /> },
  play: async ({ canvas }) => {
    await expect(canvas.getByLabelText("Review the Figma update")).toHaveAttribute(
      "href",
      "/marketplace/connectors/figma",
    );
  },
};
