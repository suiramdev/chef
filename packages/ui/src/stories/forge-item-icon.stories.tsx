import { ForgeItemIconView } from "@chef/ui/components/forge-item-icon";
import type { Meta, StoryObj } from "@storybook/react-vite";

const meta = {
  title: "Primitives/Forge Item Icon",
  component: ForgeItemIconView,
  args: { kind: "pull-request", state: "open", draft: false },
  argTypes: {
    kind: { control: "inline-radio", options: ["issue", "pull-request"] },
    state: { control: "inline-radio", options: ["open", "merged", "closed"] },
  },
} satisfies Meta<typeof ForgeItemIconView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const OpenPullRequest: Story = {};

export const DraftPullRequest: Story = { args: { draft: true } };

export const MergedPullRequest: Story = { args: { state: "merged" } };

export const ClosedPullRequest: Story = { args: { state: "closed" } };

export const OpenIssue: Story = { args: { kind: "issue" } };

export const ClosedIssue: Story = { args: { kind: "issue", state: "closed" } };
