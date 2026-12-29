import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent } from "storybook/test";

import {
  CredentialFieldView,
  CredentialFormView,
  CredentialReasonView,
} from "../../../../src/renderer/widgets/chat-transcript/ui/CredentialFormView";

const meta = {
  title: "Chat transcript/Credential request",
  component: CredentialFormView,
  decorators: [
    (Story) => (
      <div className="w-xl">
        <Story />
      </div>
    ),
  ],
  args: {
    id: "credential",
    approvalId: "github-token",
    label: "The agent needs a credential",
    audience: "agent",
    onAudienceChange: fn(),
    onDeny: fn(),
    onSubmit: fn(),
    children: (
      <CredentialFieldView
        id="credential-token"
        errorId="credential-error"
        label="GitHub token"
        saved={false}
        reason={<CredentialReasonView>To open the pull request.</CredentialReasonView>}
        value=""
        visible={false}
        failed={false}
        busy={false}
        onValueChange={fn()}
        onToggleVisible={fn()}
      />
    ),
  },
} satisfies Meta<typeof CredentialFormView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const OneField: Story = {
  play: async ({ args, canvas }) => {
    await expect(canvas.getByLabelText("GitHub token")).toHaveAttribute("type", "password");
    await userEvent.click(canvas.getByRole("button", { name: "Deny" }));
    await expect(args.onDeny).toHaveBeenCalledOnce();
  },
};

export const SeveralFields: Story = {
  args: {
    label: "The agent needs credentials",
    audience: "all",
    reason: <CredentialReasonView>To send the release email.</CredentialReasonView>,
    children: (
      <>
        <CredentialFieldView
          id="credential-user"
          errorId="credential-error"
          label="User name"
          saved
          value="release@chef.dev"
          visible
          failed={false}
          busy={false}
          onValueChange={fn()}
          onToggleVisible={fn()}
        />
        <CredentialFieldView
          id="credential-password"
          errorId="credential-error"
          label="Password"
          saved={false}
          value="correct horse"
          visible={false}
          failed={false}
          busy={false}
          onValueChange={fn()}
          onToggleVisible={fn()}
        />
      </>
    ),
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByLabelText("User name")).toHaveAccessibleDescription(
      "· Replaces the saved one",
    );

    await expect(canvas.getByRole("button", { name: "Hide User name" })).toBeVisible();
  },
};

export const Missing: Story = {
  args: {
    error: "Enter the GitHub token, or deny this request.",
    children: (
      <CredentialFieldView
        id="credential-token"
        errorId="credential-error"
        label="GitHub token"
        saved={false}
        reason={<CredentialReasonView>To open the pull request.</CredentialReasonView>}
        value=""
        visible={false}
        failed
        busy={false}
        onValueChange={fn()}
        onToggleVisible={fn()}
      />
    ),
  },
  play: async ({ args, canvas }) => {
    await expect(canvas.getByLabelText("GitHub token")).toHaveAccessibleDescription(args.error);
  },
};

export const Saving: Story = { args: { pending: "allow" } };

export const Denying: Story = { args: { pending: "deny" } };
