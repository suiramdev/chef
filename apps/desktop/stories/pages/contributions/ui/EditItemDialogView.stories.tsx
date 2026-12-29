import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, screen, userEvent } from "storybook/test";

import { EditItemDialogView } from "../../../../src/renderer/pages/contributions/ui/EditItemDialogView";
import { TitleDescriptionForm } from "../../../../src/renderer/shared/ui/title-description-form";

const meta = {
  title: "Contributions/Edit item dialog",
  component: EditItemDialogView,
  argTypes: { open: { control: false } },
  args: {
    open: true,
    noun: "pull request",
    reference: "#42",
    forgeName: "GitHub",
    onOpenChange: fn(),
    children: (
      <TitleDescriptionForm
        label="Edit pull request"
        submitLabel="Save changes"
        busyLabel="Saving…"
        initialTitle="Tidy the settings page"
        initialBody="Groups the settings by topic."
        onSubmit={async () => {}}
        onCancel={fn()}
      />
    ),
  },
} satisfies Meta<typeof EditItemDialogView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Open: Story = {
  play: async ({ args }) => {
    const dialog = await screen.findByRole("dialog", { name: "Edit pull request #42" });

    await expect(dialog).toHaveAccessibleDescription("Changes are saved to GitHub.");
    await userEvent.click(screen.getByRole("button", { name: "Close" }));
    await expect(args.onOpenChange).toHaveBeenCalled();
  },
};

export const Closed: Story = {
  args: { open: false },
  play: async () => {
    await expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  },
};
