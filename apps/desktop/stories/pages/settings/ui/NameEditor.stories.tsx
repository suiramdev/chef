import type { Meta, StoryObj } from "@storybook/react-vite";
import { type ComponentProps, useRef } from "react";
import { expect, fn, userEvent } from "storybook/test";

import { NameEditor } from "../../../../src/renderer/pages/settings/ui/NameEditor";

function NameField(props: Omit<ComponentProps<typeof NameEditor>, "inputRef">) {
  const inputRef = useRef<HTMLInputElement>(null);

  return <NameEditor {...props} inputRef={inputRef} />;
}

const meta = {
  title: "Settings/Name editor",
  component: NameField,
  decorators: [
    (Story) => (
      <div className="w-2xl">
        <Story />
      </div>
    ),
  ],
  args: {
    name: "Phone",
    hint: "Shown on this Mac only.",
    rename: async () => {},
    onClose: fn(),
  },
} satisfies Meta<typeof NameField>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Editing: Story = {
  play: async ({ args, canvas }) => {
    const input = canvas.getByRole("textbox", { name: "Name for Phone" });

    await expect(input).toHaveFocus();
    await userEvent.type(input, "{Escape}");
    await expect(args.onClose).toHaveBeenCalledOnce();
  },
};

export const EmptyName: Story = {
  play: async ({ args, canvas }) => {
    await userEvent.clear(canvas.getByRole("textbox"));
    await userEvent.click(canvas.getByRole("button", { name: "Save" }));
    await expect(canvas.getByRole("alert")).toHaveTextContent(
      "Enter a name between 1 and 64 characters.",
    );

    await expect(args.onClose).not.toHaveBeenCalled();
  },
};

export const Failed: Story = {
  args: {
    rename: async () => {
      throw new Error("The local service didn’t answer.");
    },
  },
  play: async ({ canvas }) => {
    await userEvent.type(canvas.getByRole("textbox"), " 2{Enter}");
    await expect(await canvas.findByRole("alert")).toHaveTextContent(
      "The local service didn’t answer.",
    );
  },
};
