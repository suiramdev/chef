import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, userEvent, waitFor } from "storybook/test";

import {
  PullRequestWakeUpLinkView,
  PullRequestWakeUpRowView,
} from "../../../../src/renderer/widgets/chat-transcript/ui/PullRequestWakeUpRowView";

const meta = {
  title: "Chat transcript/Pull request wake-up",
  decorators: [
    (Story) => (
      <div className="w-xl">
        <Story />
      </div>
    ),
  ],
  component: PullRequestWakeUpRowView,
  args: {
    summary: "Checks failed on chef#412",
    answerer: "Dev",
    text: "The desktop checks failed.\nRead the logs and fix them.",
    children: (
      <PullRequestWakeUpLinkView
        repository="chef"
        number={412}
        url="https://github.com/suiramdev/chef/pull/412"
      />
    ),
  },
} satisfies Meta<typeof PullRequestWakeUpRowView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Folded: Story = {};

export const Open: Story = {
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: /Dev is on it/ }));
    await waitFor(async () =>
      expect(await canvas.findByRole("link", { name: "Open chef#412" })).toBeVisible(),
    );

    await expect(canvas.getByText(/Read the logs/)).toBeVisible();
  },
};

export const NoAgent: Story = {
  args: { answerer: null },
  play: async ({ canvas }) => {
    await expect(
      canvas.getByRole("button", { name: "Checks failed on chef#412. On it." }),
    ).toBeVisible();
  },
};
