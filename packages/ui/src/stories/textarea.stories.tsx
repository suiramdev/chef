import { Label } from "@chef/ui/components/label";
import { Textarea } from "@chef/ui/components/textarea";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { useId, useState, type ComponentProps } from "react";
import { expect, userEvent } from "storybook/test";

const MAX_LENGTH = 200;

function Feedback(args: ComponentProps<typeof Textarea>) {
  const id = useId();
  const [value, setValue] = useState("");

  return (
    <div className="flex w-80 flex-col gap-2">
      <Label htmlFor={id}>Feedback</Label>
      <Textarea
        {...args}
        id={id}
        maxLength={MAX_LENGTH}
        value={value}
        onChange={(event) => setValue(event.target.value)}
      />
      <p role="status" className="text-body text-muted-foreground">
        {value.length} / {MAX_LENGTH} characters
      </p>
    </div>
  );
}

const meta = {
  title: "Primitives/Textarea",
  component: Textarea,
  render: (args) => <Feedback {...args} />,
  args: { placeholder: "Tell us what you think", disabled: false, "aria-invalid": false },
  argTypes: {
    placeholder: { control: "text" },
    disabled: { control: "boolean" },
    "aria-invalid": { control: "boolean" },
    value: { control: false },
    defaultValue: { control: false },
    onChange: { control: false },
  },
} satisfies Meta<typeof Textarea>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Controlled: Story = {
  play: async ({ canvas }) => {
    const textarea = canvas.getByLabelText("Feedback");
    await expect(canvas.getByRole("status")).toHaveTextContent("0 / 200 characters");
    await userEvent.type(textarea, "Great release{Enter}Thanks");
    await expect(textarea).toHaveValue("Great release\nThanks");
    await expect(canvas.getByRole("status")).toHaveTextContent("20 / 200 characters");
  },
};

export const Invalid: Story = { args: { "aria-invalid": true } };

export const Disabled: Story = {
  args: { disabled: true },
  play: async ({ canvas }) => {
    const textarea = canvas.getByLabelText("Feedback");
    await expect(textarea).toBeDisabled();
    await userEvent.type(textarea, "Hello", { pointerEventsCheck: 0 });
    await expect(textarea).toHaveValue("");
    await expect(canvas.getByRole("status")).toHaveTextContent("0 / 200 characters");
  },
};
