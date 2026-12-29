import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, screen, userEvent } from "storybook/test";

import {
  InstructionsComparison,
  UpdateEntryDialogView,
} from "../../../../src/renderer/pages/marketplace/ui/UpdateEntryDialogView";

const meta = {
  title: "Marketplace/Update entry",
  component: UpdateEntryDialogView,
  args: {
    agent: false,
    name: "review-pr",
    version: "1.3.0",
    edited: "SKILL.md",
    onClose: fn(),
    onUpdate: fn(),
  },
} satisfies Meta<typeof UpdateEntryDialogView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Skill: Story = {
  play: async ({ args }) => {
    await expect(await screen.findByRole("radio", { name: /^Keep a copy of mine/ })).toBeChecked();

    await userEvent.click(screen.getByRole("radio", { name: /^Replace mine/ }));
    await userEvent.click(screen.getByRole("button", { name: "Update" }));
    await expect(args.onUpdate).toHaveBeenCalledWith("replace");
  },
};

export const Agent: Story = {
  args: {
    agent: true,
    name: "Reviewer",
    edited: "instructions",
    children: (
      <InstructionsComparison
        version="1.3.0"
        yours="Review every change. Ask before you suggest a rewrite."
        latest="Review every change. Start with the riskiest file, then check the tests."
      />
    ),
  },
  play: async ({ args }) => {
    await expect(
      await screen.findByRole("region", { name: "Your instructions" }),
    ).toHaveTextContent("Ask before you suggest a rewrite.");

    await userEvent.click(screen.getByRole("button", { name: "Update" }));
    await expect(args.onUpdate).toHaveBeenCalledWith("keep");
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await expect(args.onClose).toHaveBeenCalledOnce();
  },
};
