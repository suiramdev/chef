import { Checkbox } from "@chef/ui/components/checkbox";
import { Input } from "@chef/ui/components/input";
import { Label } from "@chef/ui/components/label";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { useId, useState, type ComponentProps } from "react";
import { expect, userEvent } from "storybook/test";

function LabelledInput({
  disabled = false,
  ...args
}: ComponentProps<typeof Label> & { disabled?: boolean }) {
  const id = useId();
  const [value, setValue] = useState("");

  return (
    <div className="flex w-72 flex-col gap-2">
      <Label {...args} htmlFor={id} />
      <Input
        id={id}
        disabled={disabled}
        placeholder="name@example.com"
        value={value}
        onChange={(event) => setValue(event.target.value)}
      />
      <p role="status" className="text-body text-muted-foreground">
        {value ? `Sending to ${value}` : "No recipient"}
      </p>
    </div>
  );
}

function LabelledCheckbox() {
  const id = useId();
  const [checked, setChecked] = useState(false);

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-2">
        <Checkbox id={id} checked={checked} onCheckedChange={setChecked} />
        <Label htmlFor={id}>Remember me</Label>
      </div>
      <p role="status" className="text-body text-muted-foreground">
        {checked ? "Remembered" : "Not remembered"}
      </p>
    </div>
  );
}

const meta = {
  title: "Primitives/Label",
  component: Label,
  render: (args) => <LabelledInput {...args} />,
  args: { children: "Recipient" },
  argTypes: { htmlFor: { control: false } },
} satisfies Meta<typeof Label>;

export default meta;

type Story = StoryObj<typeof meta>;

export const WithInput: Story = {
  play: async ({ canvas }) => {
    const input = canvas.getByLabelText("Recipient");
    await userEvent.click(canvas.getByText("Recipient"));
    await expect(input).toHaveFocus();
    await userEvent.keyboard("ada@example.com");
    await expect(canvas.getByRole("status")).toHaveTextContent("Sending to ada@example.com");
  },
};

export const WithDisabledInput: Story = {
  render: (args) => (
    <div role="group" data-disabled="true" className="group">
      <LabelledInput {...args} disabled />
    </div>
  ),
  play: async ({ canvas }) => {
    const input = canvas.getByLabelText("Recipient");
    await expect(input).toBeDisabled();
    await userEvent.click(canvas.getByText("Recipient"), { pointerEventsCheck: 0 });
    await expect(input).not.toHaveFocus();
    await userEvent.keyboard("ada@example.com");
    await expect(input).toHaveValue("");
    await expect(canvas.getByRole("status")).toHaveTextContent("No recipient");
  },
};

export const WithCheckbox: Story = {
  render: () => <LabelledCheckbox />,
  play: async ({ canvas }) => {
    const checkbox = canvas.getByRole("checkbox", { name: "Remember me" });
    await expect(checkbox).toHaveAttribute("aria-checked", "false");
    await userEvent.click(canvas.getByText("Remember me"));
    await expect(checkbox).toHaveAttribute("aria-checked", "true");
    await expect(canvas.getByRole("status")).toHaveTextContent("Remembered");
  },
};
