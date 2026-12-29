import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, screen, userEvent } from "storybook/test";

import {
  RelocateRepositoryDialogView,
  RelocateRepositoryFormView,
} from "../../../../src/renderer/pages/settings/ui/RelocateRepositoryDialogView";

const submit = fn();
const browse = fn();

const meta = {
  title: "Settings/Relocate repository dialog",
  component: RelocateRepositoryDialogView,
  args: {
    name: "chef",
    open: true,
    onOpenChange: fn(),
    children: (
      <RelocateRepositoryFormView
        name="chef"
        remoteUrl="https://github.com/chef/chef.git"
        path="/Users/sam/work/chef"
        pending={false}
        canSave
        error={undefined}
        onPathChange={fn()}
        onBrowse={browse}
        onSubmit={submit}
        onCancel={fn()}
      />
    ),
  },
} satisfies Meta<typeof RelocateRepositoryDialogView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const NewPath: Story = {
  play: async () => {
    await userEvent.click(await screen.findByRole("button", { name: "Browse…" }));
    await expect(browse).toHaveBeenCalledOnce();
    await userEvent.click(screen.getByRole("button", { name: "Save location" }));
    await expect(submit).toHaveBeenCalledOnce();
  },
};

export const Closed: Story = {
  args: { open: false },
  play: async ({ args, canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Change location of chef" }));
    await expect(args.onOpenChange).toHaveBeenCalled();
  },
};

export const Saving: Story = {
  args: {
    children: (
      <RelocateRepositoryFormView
        name="chef"
        remoteUrl={null}
        path="/Users/sam/work/chef"
        pending
        canSave={false}
        error={undefined}
        onPathChange={fn()}
        onBrowse={fn()}
        onSubmit={fn()}
        onCancel={fn()}
      />
    ),
  },
};

export const WrongFolder: Story = {
  args: {
    children: (
      <RelocateRepositoryFormView
        name="chef"
        remoteUrl="https://github.com/chef/chef.git"
        path="/Users/sam/Downloads"
        pending={false}
        canSave
        error="This folder isn’t a Git repository."
        onPathChange={fn()}
        onBrowse={fn()}
        onSubmit={fn()}
        onCancel={fn()}
      />
    ),
  },
};
