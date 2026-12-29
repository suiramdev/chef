import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent, waitFor } from "storybook/test";

import {
  ApprovalQuestionView,
  ApprovalRequestView,
  QuestionChoiceView,
  QuestionOptionView,
} from "../../../../src/renderer/widgets/chat-transcript/ui/ApprovalRequestView";

const meta = {
  title: "Chat transcript/Approval request",
  component: ApprovalRequestView,
  decorators: [
    (Story) => (
      <div className="w-xl">
        <Story />
      </div>
    ),
  ],
  args: {
    approvalId: "run-tests",
    kind: "command",
    title: "Run command",
    description: "Run the desktop tests",
    target: "bun test apps/desktop/tests",
    input: '{ "command": "bun test apps/desktop/tests" }',
    alwaysLabel: "`bun test` in this project",
    onAllow: fn(),
    onAlwaysAllow: fn(),
    onDeny: fn(),
  },
} satisfies Meta<typeof ApprovalRequestView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Command: Story = {
  play: async ({ args, canvas }) => {
    const request = canvas.getByRole("region", { name: "Agent approval" });

    request.focus();
    await userEvent.keyboard("{Enter}");
    await expect(args.onAllow).toHaveBeenCalledOnce();
    await userEvent.keyboard("{Escape}");
    await expect(args.onDeny).toHaveBeenCalledOnce();
    await userEvent.click(canvas.getByRole("button", { name: "Always allow" }));
    await expect(args.onAlwaysAllow).toHaveBeenCalledOnce();
  },
};

export const Details: Story = {
  play: async ({ args, canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Request details" }));
    await waitFor(async () => expect(await canvas.findByText(args.input)).toBeVisible());
  },
};

export const RiskyEdit: Story = {
  args: {
    kind: "edit",
    title: "Edit file",
    description: "Edit",
    target: "/etc/hosts",
    input: '{ "file_path": "/etc/hosts" }',
    reason: "The file is outside the project.",
    alwaysLabel: undefined,
  },
  play: async ({ canvas }) => {
    await expect(canvas.queryByRole("button", { name: "Always allow" })).not.toBeInTheDocument();
  },
};

export const DelegatedMission: Story = {
  args: {
    kind: "mission",
    title: "Approve a delegated mission",
    delegatedTools: "Tools: Read, Grep, Glob (read-only, the default)",
    description: undefined,
    target: undefined,
    task: "Find where the sidebar keeps its scroll position.",
    alwaysLabel: undefined,
  },
};

export const OneChoice: Story = {
  args: {
    kind: "question",
    title: "The agent has a question",
    description: undefined,
    target: undefined,
    alwaysLabel: undefined,
    answering: true,
    children: (
      <ApprovalQuestionView
        question="Which sidebar should change?"
        busy={false}
        otherAnswer=""
        onOtherAnswerChange={fn()}
      >
        <QuestionChoiceView
          question="Which sidebar should change?"
          value="Missions"
          disabled={false}
          onValueChange={fn()}
        >
          <QuestionOptionView
            id="missions"
            label="Missions"
            description="The list on the left"
            multiple={false}
            checked
            disabled={false}
            onCheckedChange={fn()}
          />
          <QuestionOptionView
            id="activity"
            label="Activity"
            multiple={false}
            checked={false}
            disabled={false}
            onCheckedChange={fn()}
          />
        </QuestionChoiceView>
      </ApprovalQuestionView>
    ),
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("radio", { name: /Missions/ })).toBeChecked();
    await expect(canvas.getByRole("button", { name: "Send answers" })).toBeEnabled();
  },
};

export const SeveralChoices: Story = {
  args: {
    ...OneChoice.args,
    error: "Answer each question before continuing, or deny this request.",
    children: (
      <ApprovalQuestionView
        question="Which platforms?"
        errorId="approval-run-tests-error"
        busy={false}
        otherAnswer=""
        onOtherAnswerChange={fn()}
      >
        <QuestionOptionView
          id="desktop"
          label="Desktop"
          multiple
          checked
          disabled={false}
          onCheckedChange={fn()}
        />
        <QuestionOptionView
          id="mobile"
          label="Mobile"
          multiple
          checked={false}
          disabled={false}
          onCheckedChange={fn()}
        />
      </ApprovalQuestionView>
    ),
  },
  play: async ({ args, canvas }) => {
    await expect(canvas.getByRole("checkbox", { name: "Desktop" })).toBeChecked();
    await expect(
      canvas.getByRole("group", { name: "Which platforms?" }),
    ).toHaveAccessibleDescription(args.error);
  },
};

export const Allowing: Story = { args: { pending: "once" } };
