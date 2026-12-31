import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, screen, userEvent } from "storybook/test";

import {
  PublishedCommentView,
  PublishFindingsView,
  PublishFormView,
} from "../../../../src/renderer/pages/contributions/ui/PublishFindingsView";

const send = fn();
const leaveOut = fn();

const comments = (
  <>
    <PublishedCommentView
      place="src/settings/ThemeSetting.tsx:23"
      body="Can we call `apply(next)` every time?"
      onBodyChange={fn()}
      onLeaveOut={leaveOut}
    />
    <PublishedCommentView
      place="src/theme.ts:42"
      body="`src/theme.ts:42` still reads the old key."
      inSummary
      onBodyChange={fn()}
      onLeaveOut={fn()}
    />
  </>
);

const meta = {
  title: "Contributions/Publish findings",
  component: PublishFindingsView,
  argTypes: { open: { control: false } },
  args: {
    open: true,
    forgeName: "GitHub",
    viewer: "sam",
    children: (
      <PublishFormView
        summary=""
        count={2}
        sending={false}
        empty={false}
        onSummaryChange={fn()}
        onSend={send}
        onCancel={fn()}
      >
        {comments}
      </PublishFormView>
    ),
    onOpenChange: fn(),
  },
} satisfies Meta<typeof PublishFindingsView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const TwoComments: Story = {
  play: async () => {
    await userEvent.click(
      await screen.findByRole("button", { name: "Leave out src/settings/ThemeSetting.tsx:23" }),
    );

    await expect(leaveOut).toHaveBeenCalledOnce();
    await userEvent.click(screen.getByRole("button", { name: "Publish 2 comments" }));
    await expect(send).toHaveBeenCalledOnce();
  },
};

export const Failed: Story = {
  args: {
    children: (
      <PublishFormView
        summary="One bug in the setting."
        count={2}
        sending={false}
        empty={false}
        error="Nothing was published. GitHub didn’t answer."
        onSummaryChange={fn()}
        onSend={fn()}
        onCancel={fn()}
      >
        {comments}
      </PublishFormView>
    ),
  },
  play: async () => {
    await expect(await screen.findByRole("alert")).toBeInTheDocument();
    await expect(screen.getByRole("button", { name: "Try again" })).toBeEnabled();
  },
};
