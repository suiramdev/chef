import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { expect, fn } from "storybook/test";

import {
  ApprovalOptionView,
  ApprovalPanelView,
  CredentialFieldsView,
  CredentialFieldView,
  QuestionView,
  ToolRequestView,
} from "../../src/ui/approval-panel-view";
import { AvatarView } from "../../src/ui/avatar-view";

const meta = {
  title: "UI/Approval panel",
  component: ApprovalPanelView,
  args: {
    title: "Run command",
    avatar: <AvatarView avatar="chef" size={24} />,
    confirmLabel: "Allow once",
    onFold: fn(),
    onDeny: fn(),
    onAlways: fn(),
    onConfirm: fn(),
    children: (
      <ToolRequestView
        description="Runs the unit tests"
        target="bun run test"
        always="bun run test"
        input="bun run test --watch=false"
        details={false}
        onDetails={fn()}
      />
    ),
  },
} satisfies Meta<typeof ApprovalPanelView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Command: Story = {
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Allow once" }));
    await expect(args.onConfirm).toHaveBeenCalled();
    await userEvent.click(canvas.getByRole("button", { name: "Deny" }));
    await expect(args.onDeny).toHaveBeenCalled();
  },
};

export const RiskyCommand: Story = {
  args: {
    progress: "2 waiting",
    onAlways: undefined,
    children: (
      <ToolRequestView
        description="Removes the build folder"
        reason="This deletes files outside the project."
        target="rm -rf ../build"
        input="rm -rf ../build"
        details
        onDetails={fn()}
      />
    ),
  },
};

export const Folded: Story = {
  args: { folded: true },
  play: async ({ args, canvas, userEvent }) => {
    await expect(canvas.queryByRole("button", { name: "Deny" })).toBeNull();
    await userEvent.click(canvas.getByRole("button", { name: "Run command" }));
    await expect(args.onFold).toHaveBeenCalled();
  },
};

export const Allowing: Story = { args: { busy: true, pending: "once" } };

export const OneAnswer: Story = {
  args: {
    title: "Bug Fixer has 2 questions",
    progress: "2 of 2",
    quiet: true,
    step: 1,
    confirmLabel: "Send answers",
    onAlways: undefined,
    onBack: fn(),
    children: (
      <QuestionView
        question="Which servings should the test use?"
        other=""
        writing={false}
        onOther={fn()}
      >
        <ApprovalOptionView
          label="Two"
          description="What most recipes start with"
          chosen
          multiple={false}
          onPress={fn()}
        />
        <ApprovalOptionView label="Other" chosen={false} multiple={false} onPress={fn()} />
      </QuestionView>
    ),
  },
};

export const SeveralAnswers: Story = {
  args: {
    title: "Bug Fixer has a question",
    quiet: true,
    confirmLabel: "Send answer",
    onAlways: undefined,
    children: (
      <QuestionView
        question="What should change?"
        other="The unit names"
        writing
        onOther={fn()}
        onWriting={fn()}
      >
        <ApprovalOptionView label="The parser" chosen multiple onPress={fn()} />
        <ApprovalOptionView label="The test" chosen={false} multiple onPress={fn()} />
        <ApprovalOptionView label="Other" chosen multiple onPress={fn()} />
      </QuestionView>
    ),
  },
};

export const Credentials: Story = {
  args: {
    title: "Bug Fixer needs a credential",
    confirmLabel: "Save",
    incomplete: true,
    onAlways: undefined,
    children: (
      <CredentialFieldsView
        reason="To read the error reports"
        fields={<CredentialFieldView label="Sentry token" saved value="" onChange={fn()} />}
      >
        <ApprovalOptionView label="This agent only" chosen multiple={false} onPress={fn()} />
        <ApprovalOptionView label="All agents" chosen={false} multiple={false} onPress={fn()} />
      </CredentialFieldsView>
    ),
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("button", { name: "Save" })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
  },
};
