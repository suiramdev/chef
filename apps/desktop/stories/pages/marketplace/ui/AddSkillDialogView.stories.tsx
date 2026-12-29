import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { expect, fn, screen, userEvent } from "storybook/test";

import { AddSkillDialogView } from "../../../../src/renderer/pages/marketplace/ui/AddSkillDialogView";

const meta = {
  title: "Marketplace/Add skill dialog",
  component: AddSkillDialogView,
  args: {
    origin: "source",
    source: "",
    invalid: undefined,
    error: undefined,
    pending: false,
    onSourceChange: fn(),
    onChoose: fn(),
    onSubmit: fn(),
    onClose: fn(),
  },
} satisfies Meta<typeof AddSkillDialogView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const FromSource: Story = {
  args: { source: "vercel-labs/agent-skills" },
  play: async ({ args }) => {
    await expect(await screen.findByRole("link", { name: "skills.sh" })).toBeInTheDocument();
    await expect(screen.queryByRole("button", { name: "Choose…" })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Install" }));
    await expect(args.onSubmit).toHaveBeenCalledOnce();
  },
};

export const FromFolder: Story = {
  args: { origin: "folder" },
  play: async ({ args }) => {
    await userEvent.click(await screen.findByRole("button", { name: "Choose…" }));
    await expect(args.onChoose).toHaveBeenCalledOnce();
  },
};

export const InvalidSource: Story = {
  args: { source: "agent skills" },
  render: function InvalidOnSubmit(args) {
    const [invalid, setInvalid] = useState<string>();

    return (
      <AddSkillDialogView
        {...args}
        invalid={invalid}
        onSubmit={() =>
          setInvalid("Enter a repository like owner/repo, owner/repo@skill, or a Git URL.")
        }
      />
    );
  },
  play: async () => {
    await userEvent.click(await screen.findByRole("button", { name: "Install" }));

    const source = screen.getByRole("textbox", { name: "Source" });

    await expect(source).toHaveFocus();
    await expect(source).toHaveAttribute("aria-invalid", "true");
  },
};

export const Installing: Story = {
  args: { source: "vercel-labs/agent-skills", pending: true },
  play: async () => {
    await expect(await screen.findByRole("button", { name: "Installing…" })).toBeDisabled();
    await expect(screen.queryByRole("button", { name: "Close" })).toBeNull();
  },
};

export const Failed: Story = {
  args: {
    source: "vercel-labs/agent-skills",
    error: "Git couldn’t reach github.com. Check your connection, then try again.",
  },
};
