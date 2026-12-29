import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect } from "storybook/test";

import {
  CommitRowView,
  CommitsTabView,
} from "../../../../src/renderer/pages/contributions/ui/CommitsTabView";

const now = Date.parse("2026-03-10T12:00:00Z");

const meta = {
  title: "Contributions/Commits tab",
  component: CommitsTabView,
  decorators: [
    (Story) => (
      <div className="w-2xl max-w-full">
        <Story />
      </div>
    ),
  ],
  args: {
    shown: 2,
    total: 2,
    url: "https://github.com/kitchen-dev/api/pull/42",
    forgeName: "GitHub",
    children: (
      <>
        <CommitRowView
          sha="4f2c9ab81d3e5f60718293a4b5c6d7e8f9012345"
          title="Keep the sidebar in place when a mission opens"
          author="sam"
          timestamp="2026-03-10T09:00:00Z"
          now={now}
          url="https://github.com/kitchen-dev/api/commit/4f2c9ab"
          forgeName="GitHub"
        />
        <CommitRowView
          sha="0a1b2c3d4e5f60718293a4b5c6d7e8f901234567"
          title="Cover the narrow layout"
          author={null}
          timestamp="2026-03-08T12:00:00Z"
          now={now}
          url={null}
          forgeName="GitHub"
        />
      </>
    ),
  },
} satisfies Meta<typeof CommitsTabView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const All: Story = {
  play: async ({ canvas }) => {
    await expect(
      canvas.getByRole("link", { name: "Open commit 4f2c9ab on GitHub" }),
    ).toHaveAttribute("href", "https://github.com/kitchen-dev/api/commit/4f2c9ab");

    await expect(canvas.getByRole("button", { name: "Copy commit 0a1b2c3" })).toBeVisible();
  },
};

export const Truncated: Story = {
  args: { total: 140 },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("link", { name: "See them all on GitHub" })).toBeVisible();
  },
};

export const Empty: Story = { args: { shown: 0, total: 0, children: undefined } };
