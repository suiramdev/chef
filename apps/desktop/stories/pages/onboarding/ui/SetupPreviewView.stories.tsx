import type { Meta, StoryObj } from "@storybook/react-vite";

import {
  PreviewAgentView,
  PreviewApprovalView,
  PreviewComposerView,
  PreviewEmptyView,
  PreviewMessageBoxView,
  PreviewRowView,
  SetupPreviewView,
} from "../../../../src/renderer/pages/onboarding/ui/SetupPreviewView";
import { AgentAvatar } from "../../../../src/renderer/shared/ui/agent-avatar";

const meta = {
  title: "Onboarding/Window preview",
  component: SetupPreviewView,
  subcomponents: {
    PreviewAgentView,
    PreviewApprovalView,
    PreviewComposerView,
    PreviewEmptyView,
    PreviewMessageBoxView,
    PreviewRowView,
  },
  parameters: { layout: "fullscreen" },
  decorators: [
    (Story) => (
      <div className="relative h-svh overflow-hidden">
        <Story />
      </div>
    ),
  ],
  args: {
    agents: <PreviewEmptyView />,
    missions: <PreviewRowView label="cookbook" pending />,
    children: <PreviewComposerView project="cookbook" model="GPT-5" />,
  },
} satisfies Meta<typeof SetupPreviewView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Composer: Story = {};

export const Agent: Story = {
  args: {
    agents: (
      <PreviewRowView
        icon={<AgentAvatar avatar="chick" className="size-4 shrink-0" />}
        label="Recruiter"
        active
      />
    ),
    children: (
      <PreviewAgentView
        avatar={<AgentAvatar avatar="chick" large className="size-36" />}
        name="Recruiter"
        description="Which job would you most like to stop doing?"
      >
        <PreviewMessageBoxView model="GPT-5" placeholder="Message Recruiter" />
      </PreviewAgentView>
    ),
  },
};

export const AskingFirst: Story = { args: { children: <PreviewApprovalView mode="ask" /> } };

export const AskingForRiskyActions: Story = {
  args: { children: <PreviewApprovalView mode="auto" /> },
};

export const NeverAsking: Story = { args: { children: <PreviewApprovalView mode="yolo" /> } };
