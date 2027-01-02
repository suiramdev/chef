import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect } from "storybook/test";

import {
  MissionContentView,
  MissionLoadingView,
  MissionNotFoundView,
  MissionScreenView,
  NoConversationView,
  RunStatusView,
} from "../../../../src/renderer/pages/mission/ui/MissionPageView";

const meta = {
  title: "Mission/Page",
  component: MissionScreenView,
  subcomponents: {
    MissionContentView,
    MissionLoadingView,
    MissionNotFoundView,
    NoConversationView,
    RunStatusView,
  },
  parameters: { layout: "fullscreen" },
  decorators: [
    (Story) => (
      <div className="flex h-96">
        <Story />
      </div>
    ),
  ],
  args: {
    header: (
      <header className="border-b p-3 text-body weight-semibold">Fix the sidebar scroll</header>
    ),
    children: (
      <MissionContentView covered={false}>
        <RunStatusView status="running" />
        <p className="p-4 text-body">The sidebar keeps its place now.</p>
      </MissionContentView>
    ),
  },
} satisfies Meta<typeof MissionScreenView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Conversation: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("status")).toHaveTextContent("Agent responding…");
  },
};

export const WithSidebar: Story = {
  args: { sidebar: <aside className="w-80 border-l p-4 text-body">Activity</aside> },
};

export const FileOpen: Story = {
  args: {
    children: (
      <MissionContentView
        covered
        file={
          <div className="absolute inset-0 bg-background p-4 font-mono text-body">README.md</div>
        }
      >
        <button type="button">Reply</button>
      </MissionContentView>
    ),
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByText("Reply").closest("[inert]")).not.toBeNull();
  },
};

export const NoConversation: Story = {
  args: {
    children: (
      <MissionContentView covered={false}>
        <NoConversationView archived={false} />
      </MissionContentView>
    ),
  },
};

export const ArchivedWithoutConversation: Story = {
  args: {
    children: (
      <MissionContentView covered={false}>
        <NoConversationView archived />
      </MissionContentView>
    ),
  },
};

export const Loading: Story = { render: () => <MissionLoadingView /> };

export const NotFound: Story = {
  render: () => <MissionNotFoundView />,
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("region", { name: "Mission not found" })).toBeVisible();
  },
};
