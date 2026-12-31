import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, screen, userEvent, waitFor } from "storybook/test";

import { ReviewButtonView } from "../../../../src/renderer/pages/contributions/ui/ReviewButtonView";

const meta = {
  title: "Contributions/Review button",
  component: ReviewButtonView,
  argTypes: { open: { control: false } },
  args: {
    label: "AI review",
    ai: true,
    opensPanel: true,
    open: false,
    panelLabel: "AI review",
    children: "An agent reads this pull request.",
    onOpenChange: fn(),
    onGo: fn(),
    onManual: fn(),
  },
} satisfies Meta<typeof ReviewButtonView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const NothingYet: Story = {
  play: async ({ args, canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "AI review" }));
    await expect(args.onOpenChange).toHaveBeenCalled();
    await userEvent.click(canvas.getByRole("button", { name: "More ways to review" }));
    await expect(screen.queryByRole("menuitem", { name: "AI review…" })).not.toBeInTheDocument();
    await userEvent.click(await screen.findByRole("menuitem", { name: "Review manually" }));
    await expect(args.onManual).toHaveBeenCalledOnce();
  },
};

export const Running: Story = {
  args: { label: "Reviewing…", opensPanel: false, onAiReview: fn() },
  play: async ({ args, canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Reviewing…" }));
    await expect(args.onGo).toHaveBeenCalledOnce();
  },
};

export const OpenFindings: Story = {
  args: { label: "AI review (3)", opensPanel: false, onAiReview: fn() },
};

export const CommentsToSend: Story = {
  args: { label: "Finish review (1)", ai: false, onManual: undefined, onAiReview: fn() },
  play: async ({ args, canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "More ways to review" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "AI review…" }));
    await expect(args.onAiReview).toHaveBeenCalledOnce();
  },
};

export const PanelOpen: Story = {
  args: { open: true },
  play: async () => {
    const panel = await screen.findByRole("dialog", { name: "AI review" });

    await waitFor(() => expect(panel).toBeVisible());
  },
};

export const OnlyAiReview: Story = {
  args: { onManual: undefined },
  play: async ({ canvas }) => {
    await expect(
      canvas.queryByRole("button", { name: "More ways to review" }),
    ).not.toBeInTheDocument();
  },
};
