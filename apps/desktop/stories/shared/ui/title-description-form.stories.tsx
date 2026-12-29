import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent, waitFor } from "storybook/test";

import { TitleDescriptionForm } from "../../../src/renderer/shared/ui/title-description-form";

const meta = {
  title: "Shared/Title and description form",
  component: TitleDescriptionForm,
  decorators: [
    (Story) => (
      <div className="w-xl">
        <Story />
      </div>
    ),
  ],
  args: {
    label: "Create a pull request",
    submitLabel: "Create",
    busyLabel: "Creating…",
    initialTitle: "",
    onSubmit: async () => {},
    onCancel: fn(),
  },
} satisfies Meta<typeof TitleDescriptionForm>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Empty: Story = {
  play: async ({ args, canvas }) => {
    await expect(canvas.getByRole("textbox", { name: "Title" })).toHaveFocus();
    await userEvent.click(canvas.getByRole("button", { name: "Cancel" }));
    await expect(args.onCancel).toHaveBeenCalledOnce();
  },
};

export const Filled: Story = {
  args: {
    initialTitle: "Follow the system theme",
    initialBody: "Reads the theme from the system **every time** it changes.",
    note: "Chef pushes the branch first.",
  },
};

export const Failed: Story = {
  args: {
    initialTitle: "Follow the system theme",
    onSubmit: async () => {
      throw new Error("The branch isn’t on GitHub yet.");
    },
  },
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Create" }));
    await expect(await canvas.findByRole("alert")).toHaveTextContent(
      "The branch isn’t on GitHub yet.",
    );

    await waitFor(() => expect(canvas.getByRole("textbox", { name: "Title" })).toHaveFocus());
  },
};
