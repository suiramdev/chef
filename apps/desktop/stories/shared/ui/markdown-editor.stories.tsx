import type { Meta, StoryObj } from "@storybook/react-vite";
import { type ComponentProps, useRef, useState } from "react";
import { expect, fn, userEvent } from "storybook/test";

import { MarkdownEditor } from "../../../src/renderer/shared/ui/markdown-editor";

function Editor(props: Omit<ComponentProps<typeof MarkdownEditor>, "fieldRef">) {
  const [value, setValue] = useState(props.value);
  const field = useRef<HTMLTextAreaElement>(null);

  return <MarkdownEditor {...props} value={value} onChange={setValue} fieldRef={field} />;
}

const meta = {
  title: "Shared/Markdown editor",
  component: Editor,
  decorators: [
    (Story) => (
      <div className="w-xl">
        <Story />
      </div>
    ),
  ],
  args: {
    id: "description",
    value: "",
    disabled: false,
    invalid: false,
    describedBy: undefined,
    onChange: fn(),
  },
} satisfies Meta<typeof Editor>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Empty: Story = {};

export const Written: Story = { args: { value: "Reads the theme from the **system**." } };

export const Invalid: Story = { args: { value: "Too long", invalid: true } };

export const Disabled: Story = { args: { value: "Saving this one", disabled: true } };

export const Compact: Story = {
  args: { compact: true, label: "Comment editor", placeholder: "Leave a comment." },
};

export const Preview: Story = {
  args: { value: "Reads the theme from the **system**." },
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole("tab", { name: "Preview" }));
    await expect(await canvas.findByText("system")).toBeVisible();
    await expect(canvas.queryByRole("toolbar")).toBeNull();
  },
};

export const FormatSelection: Story = {
  args: { value: "system" },
  play: async ({ canvas }) => {
    const field = canvas.getByRole<HTMLTextAreaElement>("textbox");

    field.focus();
    field.select();
    await userEvent.click(canvas.getByRole("button", { name: /^Bold/ }));
    await expect(field).toHaveValue("**system**");
  },
};
