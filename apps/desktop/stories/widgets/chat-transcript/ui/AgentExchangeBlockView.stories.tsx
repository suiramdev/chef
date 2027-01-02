import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent } from "storybook/test";

import { AgentAvatar } from "../../../../src/renderer/shared/ui/agent-avatar";
import {
  AgentExchangeBlockView,
  AgentExchangeMessageView,
  AgentExchangeNameView,
  AgentExchangeSentView,
} from "../../../../src/renderer/widgets/chat-transcript/ui/AgentExchangeBlockView";
import { MissionLinkView } from "../../../../src/renderer/widgets/chat-transcript/ui/AgentMessageRowView";

const meta = {
  title: "Chat transcript/Agent exchange",
  component: AgentExchangeBlockView,
  decorators: [
    (Story) => (
      <div className="w-xl">
        <Story />
      </div>
    ),
  ],
  args: {
    open: true,
    summary: "Dev and Scout exchanged 2 messages",
    avatars: [
      <AgentAvatar key="dev" avatar="toque-fba634-crown" />,
      <AgentAvatar key="scout" avatar="fox" />,
    ],
    onOpenChange: fn(),
    children: (
      <>
        <AgentExchangeMessageView
          kind="sent"
          avatar={<AgentAvatar avatar="toque-fba634-crown" />}
          sender={<AgentExchangeNameView name="Dev" agentId="dev" />}
          recipient={<AgentExchangeNameView name="Scout" agentId="scout" />}
          sentAt="2026-07-14T09:30:00.000Z"
          time="09:30"
        >
          <AgentExchangeSentView text="Where does the sidebar keep its **scroll position**?" ask />
        </AgentExchangeMessageView>
        <AgentExchangeMessageView
          kind="received"
          avatar={<AgentAvatar avatar="fox" />}
          sender={<AgentExchangeNameView name="Scout" />}
          sentAt="2026-07-14T09:31:00.000Z"
          time={null}
        >
          <AgentExchangeSentView text={null} ask={false} />
        </AgentExchangeMessageView>
      </>
    ),
  },
} satisfies Meta<typeof AgentExchangeBlockView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Open: Story = {
  play: async ({ args, canvas }) => {
    await expect(canvas.getByRole("link", { name: "Dev" })).toBeVisible();
    await expect(canvas.getByText("Asked for an answer.")).toBeVisible();
    await expect(canvas.getByText("The message text wasn't saved.")).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: args.summary }));
    await expect(args.onOpenChange).toHaveBeenCalled();
  },
};

export const Folded: Story = { args: { open: false } };

export const PostedInMission: Story = {
  args: {
    summary: "Dev posted in Fix the sidebar",
    children: (
      <AgentExchangeMessageView
        kind="sent"
        avatar={<AgentAvatar avatar="toque-fba634-crown" />}
        sender={<AgentExchangeNameView name="Dev" agentId="dev" />}
        sentAt="2026-07-14T09:30:00.000Z"
        time="09:30"
      >
        <AgentExchangeSentView
          mission={
            <MissionLinkView
              name="Fix the sidebar"
              missionId="fix-the-sidebar"
              deletedLabel="a deleted mission"
            />
          }
          text="The checks are green."
          ask={false}
        />
      </AgentExchangeMessageView>
    ),
  },
};

export const ReportFromChef: Story = {
  args: {
    summary: "Chef reported on Fix the sidebar",
    avatars: [],
    children: (
      <AgentExchangeMessageView
        kind="report"
        sender={<AgentExchangeNameView name="Chef" />}
        sentAt="2026-07-14T09:30:00.000Z"
        time="09:30"
      >
        <AgentExchangeSentView text="Fix the sidebar is done." ask={false} />
      </AgentExchangeMessageView>
    ),
  },
};
