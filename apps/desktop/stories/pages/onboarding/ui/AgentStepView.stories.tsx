import { Button } from "@chef/ui/components/button";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent } from "storybook/test";

import {
  AddedAgentsView,
  AddedAgentView,
  AgentFormView,
  OwnAgentView,
  RecruiterLoadingView,
  RecruiterView,
} from "../../../../src/renderer/pages/onboarding/ui/AgentStepView";
import { AgentAvatar } from "../../../../src/renderer/shared/ui/agent-avatar";
import { SettingsRow } from "../../../../src/renderer/shared/ui/settings-card";
import { TextInputView } from "../../../../src/renderer/widgets/agent-form/ui/TextInputView";

const meta = {
  title: "Onboarding/Agent",
  component: RecruiterView,
  subcomponents: {
    AddedAgentsView,
    AddedAgentView,
    AgentFormView,
    OwnAgentView,
    RecruiterLoadingView,
  },
  args: {
    avatar: <AgentAvatar avatar="chick" large className="size-24" />,
    name: "Recruiter",
  },
} satisfies Meta<typeof RecruiterView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Recruiter: Story = {};

export const InstallFailed: Story = {
  args: { error: "You already have an agent named Recruiter." },
};

export const Loading: Story = { render: () => <RecruiterLoadingView /> };

const create = fn();

export const CreateYourself: Story = {
  render: () => <OwnAgentView disabled={false} onCreate={create} />,
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Create" }));
    await expect(create).toHaveBeenCalled();
  },
};

export const Added: Story = {
  render: () => (
    <AddedAgentsView onAdd={fn()}>
      <AddedAgentView
        avatar={<AgentAvatar avatar="chick" className="size-8 shrink-0" />}
        name="Recruiter"
        title="Agent designer"
      />
    </AddedAgentsView>
  ),
};

export const Form: Story = {
  render: () => (
    <AgentFormView
      id="agent"
      avatar={<AgentAvatar avatar="dino" large className="size-20" />}
      randomize={
        <Button type="button" size="sm" variant="outline">
          Random
        </Button>
      }
      model={<SettingsRow title="Model" description="Writes this agent’s replies." />}
      onSubmit={fn()}
    >
      <TextInputView
        id="agent-name"
        label="Name"
        value="Basil"
        maxLength={64}
        placeholder="For example, Basil"
        onValueChange={fn()}
      />
    </AgentFormView>
  ),
};
