import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { expect, fn } from "storybook/test";

import { AgentRowView, AgentServerView, AgentsView } from "../../../src/screens/tabs/agents-view";
import { AvatarView } from "../../../src/ui/avatar-view";

const openFixer = fn();

const rows = [
  <AgentRowView
    key="fixer"
    name="Bug Fixer"
    avatar={<AvatarView avatar="chef" size={44} />}
    state="waiting"
    text="Waiting for you in Fix the scaling test"
    connected
    onPress={openFixer}
  />,
  <AgentRowView
    key="writer"
    name="Writer"
    avatar={<AvatarView avatar="chef" size={44} />}
    state="working"
    text="Working in Import recipes from a link and 2 more"
    connected
    onPress={fn()}
  />,
  <AgentRowView
    key="reviewer"
    name="Reviewer"
    avatar={<AvatarView avatar="chef" size={44} />}
    state="unread"
    text="Unread reply"
    connected
    onPress={fn()}
  />,
];

const meta = {
  title: "Screens/Agents",
  component: AgentsView,
  args: {
    empty: false,
    onRefresh: fn(),
    onAdd: fn(),
    onBrowse: fn(),
    children: (
      <AgentServerView title={null} count={3}>
        {rows}
      </AgentServerView>
    ),
  },
} satisfies Meta<typeof AgentsView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const OneServer: Story = {
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: /Bug Fixer/ }));
    await expect(openFixer).toHaveBeenCalled();
    await userEvent.click(canvas.getByRole("button", { name: "Add an agent" }));
    await expect(args.onAdd).toHaveBeenCalled();
  },
};

export const SeveralServers: Story = {
  args: {
    children: [
      <AgentServerView key="studio" title="Studio" count={3}>
        {rows}
      </AgentServerView>,
      <AgentServerView key="laptop" title="Laptop" count={1}>
        <AgentRowView
          name="Designer"
          avatar={<AvatarView avatar="chef" size={44} />}
          state="idle"
          text="Draws the first version"
          connected={false}
          onPress={fn()}
        />
      </AgentServerView>,
    ],
  },
};

export const NoAgents: Story = {
  args: { empty: true, onAdd: undefined, children: undefined },
};
