import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { expect, fn, userEvent } from "storybook/test";

import {
  WaitingMissionView,
  WaitingOnYouView,
} from "../../../../src/renderer/pages/agent/ui/WaitingOnYouView";
import { ApprovalRequestView } from "../../../../src/renderer/widgets/chat-transcript/ui/ApprovalRequestView";

const answer = fn();

const meta = {
  title: "Agent/Waiting on you",
  component: WaitingOnYouView,
  decorators: [
    (Story) => (
      <div className="w-2xl max-w-full">
        <Story />
      </div>
    ),
  ],
  args: {
    count: "2 missions",
    open: true,
    onOpenChange: fn(),
    children: (
      <>
        <WaitingMissionView missionId="sidebar" name="Keep the sidebar in place" needs="1 approval">
          <ApprovalRequestView
            approvalId="run-tests"
            kind="command"
            title="Run command"
            target="bun test apps/desktop/tests"
            input='{ "command": "bun test apps/desktop/tests" }'
            onAllow={answer}
            onDeny={answer}
          />
        </WaitingMissionView>
        <WaitingMissionView missionId="release" name="Write the release notes" needs="1 question">
          <p className="text-body">Which version is this for?</p>
        </WaitingMissionView>
      </>
    ),
  },
  render: function Toggled(args) {
    const [open, setOpen] = useState(args.open);

    return (
      <WaitingOnYouView
        {...args}
        open={open}
        onOpenChange={(next) => {
          args.onOpenChange(next);
          setOpen(next);
        }}
      />
    );
  },
} satisfies Meta<typeof WaitingOnYouView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Open: Story = {
  play: async ({ canvas, args }) => {
    await expect(canvas.getByRole("region", { name: "Waiting on you" })).toBeInTheDocument();

    await expect(canvas.getByRole("link", { name: "Write the release notes" })).toHaveAttribute(
      "href",
      "/missions/release",
    );

    await userEvent.click(canvas.getByRole("button", { name: /Waiting on you/ }));
    await expect(args.onOpenChange).toHaveBeenCalledWith(false);
  },
};

export const Closed: Story = {
  args: { open: false },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("button", { name: /Waiting on you/ })).toHaveAttribute(
      "aria-expanded",
      "false",
    );
  },
};
