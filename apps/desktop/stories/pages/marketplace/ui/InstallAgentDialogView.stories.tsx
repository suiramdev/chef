import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, screen, userEvent } from "storybook/test";

import {
  InstallAgentDialogView,
  RequiredSkill,
} from "../../../../src/renderer/pages/marketplace/ui/InstallAgentDialogView";

const meta = {
  title: "Marketplace/Install agent dialog",
  component: InstallAgentDialogView,
  args: {
    agent: "Reviewer",
    description: "Adds an agent you can edit.",
    name: "Reviewer",
    nameLimit: 40,
    problem: undefined,
    error: undefined,
    pending: false,
    onNameChange: fn(),
    onSubmit: fn(),
    onClose: fn(),
    children: false,
  },
} satisfies Meta<typeof InstallAgentDialogView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Ready: Story = {
  play: async ({ args }) => {
    await expect(await screen.findByText("Mention it as @Reviewer.")).toBeInTheDocument();
    await expect(screen.queryByRole("heading", { name: "Installed with it" })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Install" }));
    await expect(args.onSubmit).toHaveBeenCalledOnce();
  },
};

export const WithSkills: Story = {
  args: {
    description: "Adds an agent you can edit, plus code-review, which it needs.",
    children: (
      <>
        <RequiredSkill
          kind="skill"
          category="coding"
          name="code-review"
          summary="Reviews a change for bugs and missing tests."
          installed={false}
        />
        <RequiredSkill
          kind="pack"
          category="writing"
          name="clear-writing"
          summary="Plain, short text for people."
          installed
        />
      </>
    ),
  },
  play: async () => {
    await expect(await screen.findByText("New")).toBeInTheDocument();
    await expect(screen.getByText("Already installed")).toBeInTheDocument();
  },
};

export const NameTaken: Story = {
  args: { problem: "You already have an agent named Reviewer. Choose another name." },
  play: async () => {
    await expect(await screen.findByRole("button", { name: "Install" })).toBeDisabled();
    await expect(screen.getByRole("textbox", { name: "Name" })).toHaveAttribute(
      "aria-invalid",
      "true",
    );
  },
};

export const Installing: Story = {
  args: { pending: true },
  play: async ({ args }) => {
    await expect(await screen.findByRole("button", { name: "Installing…" })).toBeDisabled();
    await userEvent.keyboard("{Escape}");
    await expect(args.onClose).not.toHaveBeenCalled();
  },
};

export const Failed: Story = {
  args: { error: "Chef couldn’t reach the Marketplace. Try again." },
};
