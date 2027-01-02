import { Button } from "@chef/ui/components/button";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, screen, userEvent } from "storybook/test";

import { PersonAvatar } from "../../../../src/renderer/pages/contributions/ui/item-parts";
import {
  ReviewerOptionView,
  StartAiReviewView,
} from "../../../../src/renderer/pages/contributions/ui/StartAiReviewView";

const meta = {
  title: "Contributions/Start AI review",
  component: StartAiReviewView,
  decorators: [
    (Story) => (
      <div className="w-96 max-w-full">
        <Story />
      </div>
    ),
  ],
  args: {
    noun: "pull request",
    forgeName: "GitHub",
    agentId: null,
    modelPicker: <Button variant="outline">Opus</Button>,
    ready: true,
    note: "",
    noteLimit: 2000,
    starting: false,
    children: (
      <>
        <ReviewerOptionView id="reviewer" name="Reviewer" icon={<PersonAvatar name="Reviewer" />} />
        <ReviewerOptionView id="lead" name="Lead" icon={<PersonAvatar name="Lead" />} />
      </>
    ),
    onAgentChange: fn(),
    onNoteChange: fn(),
    onStart: fn(),
    onCancel: fn(),
  },
} satisfies Meta<typeof StartAiReviewView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Ready: Story = {
  play: async ({ args, canvas }) => {
    await userEvent.click(canvas.getByRole("combobox", { name: "Reviewer" }));
    await userEvent.click(await screen.findByRole("option", { name: "Lead" }));
    await expect(args.onAgentChange).toHaveBeenCalledWith("lead");
    await userEvent.click(canvas.getByRole("button", { name: "Start review" }));
    await expect(args.onStart).toHaveBeenCalledOnce();
  },
};

export const WithAnAgent: Story = {
  args: {
    agentId: "reviewer",
    agentName: "Reviewer",
    agentIcon: <PersonAvatar name="Reviewer" />,
    modelPicker: undefined,
  },
  play: async ({ args, canvas }) => {
    await userEvent.click(canvas.getByRole("combobox", { name: "Reviewer" }));
    await userEvent.click(await screen.findByRole("option", { name: "Default" }));
    await expect(args.onAgentChange).toHaveBeenCalledWith(null);
  },
};

export const WithoutModelProvider: Story = {
  args: { ready: false },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("button", { name: "Start review" })).toBeDisabled();
  },
};

export const WithoutAgents: Story = {
  args: { children: undefined },
  play: async ({ canvas }) => {
    await expect(canvas.queryByRole("combobox", { name: "Reviewer" })).not.toBeInTheDocument();
  },
};

export const Starting: Story = {
  args: { note: "Check the disk cache.", starting: true },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("button", { name: "Start review" })).toBeDisabled();
  },
};

export const Failed: Story = {
  args: { error: "The review didn’t start. GitHub took too long to answer." },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("alert")).toBeVisible();
    await expect(canvas.getByRole("button", { name: "Try again" })).toBeEnabled();
  },
};
