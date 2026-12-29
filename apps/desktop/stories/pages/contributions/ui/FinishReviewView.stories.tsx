import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, screen, userEvent } from "storybook/test";

import { FinishReviewView } from "../../../../src/renderer/pages/contributions/ui/FinishReviewView";

const meta = {
  title: "Contributions/Finish review",
  component: FinishReviewView,
  args: {
    open: true,
    own: false,
    awaited: true,
    comments: 0,
    outdated: false,
    summary: "",
    verdict: "comment",
    empty: true,
    sending: false,
    onOpenChange: fn(),
    onSummaryChange: fn(),
    onVerdictChange: fn(),
    onSend: fn(),
    onCancel: fn(),
  },
} satisfies Meta<typeof FinishReviewView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Closed: Story = {
  args: { open: false },
  play: async ({ args, canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Review changes" }));
    await expect(args.onOpenChange).toHaveBeenCalled();
  },
};

export const ClosedWithComments: Story = {
  args: { open: false, comments: 3, empty: false },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("button", { name: "Finish review (3)" })).toBeVisible();
  },
};

export const Empty: Story = {
  play: async ({ args }) => {
    await expect(await screen.findByRole("button", { name: "Send review" })).toBeDisabled();
    await userEvent.click(screen.getByRole("radio", { name: "Approve" }));
    await expect(args.onVerdictChange).toHaveBeenCalledWith("approve");
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await expect(args.onCancel).toHaveBeenCalledOnce();
  },
};

export const Written: Story = {
  args: {
    summary: "The empty state needs a way back.",
    verdict: "request-changes",
    comments: 2,
    empty: false,
  },
  play: async ({ args }) => {
    await expect(await screen.findByText("2 comments will be sent")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Send review" }));
    await expect(args.onSend).toHaveBeenCalledOnce();
  },
};

export const OwnPullRequest: Story = {
  args: { own: true, awaited: false },
  play: async () => {
    await expect(await screen.findAllByRole("radio")).toHaveLength(1);
  },
};

export const NewCommitsArrived: Story = { args: { comments: 1, empty: false, outdated: true } };

export const Sending: Story = {
  args: { verdict: "approve", empty: false, sending: true },
  play: async () => {
    await expect(await screen.findByRole("button", { name: "Sending…" })).toBeDisabled();
  },
};

export const Failed: Story = {
  args: {
    verdict: "approve",
    empty: false,
    error: "Your review wasn’t sent. GitHub took too long to answer.",
  },
  play: async () => {
    await expect(await screen.findByRole("alert")).toBeInTheDocument();
    await expect(screen.getByRole("button", { name: "Try again" })).toBeEnabled();
  },
};
