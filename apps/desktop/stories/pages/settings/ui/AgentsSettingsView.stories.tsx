import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fireEvent, fn, screen, userEvent, waitFor } from "storybook/test";

import {
  AddAgentButton,
  AgentListView,
  AgentRow,
  AgentsSettingsView,
  NoAgents,
} from "../../../../src/renderer/pages/settings/ui/AgentsSettingsView";
import { AgentAvatarBadge } from "../../../../src/renderer/shared/ui/agent-avatar";

const add = fn();
const remove = fn();

const meta = {
  title: "Settings/Agents",
  component: AgentsSettingsView,
  decorators: [
    (Story) => (
      <div className="w-3xl">
        <Story />
      </div>
    ),
  ],
  args: {
    addAgent: <AddAgentButton onClick={fn()} />,
    children: (
      <AgentListView>
        <AgentRow
          agentId="dev"
          name="Dev"
          title="Software developer"
          skills="All skills"
          alwaysAsks={false}
          avatar={<AgentAvatarBadge avatar="toque-fba634-crown" mood="idle" className="size-6" />}
          onCopy={fn()}
          onDelete={remove}
        />
        <AgentRow
          agentId="reviewer"
          name="Reviewer"
          title="Reads every change twice"
          skills="2 skills"
          alwaysAsks
          avatar={<AgentAvatarBadge avatar="square-123456-wide" mood="idle" className="size-6" />}
          onCopy={fn()}
          onDelete={fn()}
        />
      </AgentListView>
    ),
  },
} satisfies Meta<typeof AgentsSettingsView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Agents: Story = {
  play: async ({ canvas }) => {
    const reviewer = canvas.getByRole("link", { name: "Reviewer" });

    await expect(reviewer).toHaveAccessibleDescription(
      "Reads every change twice · 2 skills · Always asks",
    );

    await fireEvent.contextMenu(canvas.getByRole("link", { name: "Dev" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Delete agent" }));
    await waitFor(() => expect(remove).toHaveBeenCalledOnce());
  },
};

export const Empty: Story = {
  args: {
    addAgent: false,
    children: <NoAgents addAgent={<AddAgentButton onClick={add} />} />,
  },
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Add agent" }));
    await expect(add).toHaveBeenCalledOnce();
  },
};
