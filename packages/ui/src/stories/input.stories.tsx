import { Input } from "@chef/ui/components/input";
import { Label } from "@chef/ui/components/label";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { useId, useState, type ComponentProps } from "react";
import { expect, userEvent } from "storybook/test";

function DisplayName(args: ComponentProps<typeof Input>) {
  const id = useId();
  const [value, setValue] = useState("");

  return (
    <div className="flex w-72 flex-col gap-2">
      <Label htmlFor={id}>Display name</Label>
      <Input {...args} id={id} value={value} onChange={(event) => setValue(event.target.value)} />
      <p role="status" className="text-body text-muted-foreground">
        {value ? `Hello, ${value}` : "No name yet"}
      </p>
    </div>
  );
}

const meta = {
  title: "Primitives/Input",
  component: Input,
  render: (args) => <DisplayName {...args} />,
  args: { placeholder: "Ada Lovelace", disabled: false, "aria-invalid": false },
  argTypes: {
    placeholder: { control: "text" },
    disabled: { control: "boolean" },
    "aria-invalid": { control: "boolean" },
    value: { control: false },
    defaultValue: { control: false },
    onChange: { control: false },
  },
} satisfies Meta<typeof Input>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Controlled: Story = {
  play: async ({ canvas }) => {
    const input = canvas.getByLabelText("Display name");
    await expect(canvas.getByRole("status")).toHaveTextContent("No name yet");
    await userEvent.type(input, "Ada");
    await expect(input).toHaveValue("Ada");
    await expect(canvas.getByRole("status")).toHaveTextContent("Hello, Ada");
    await userEvent.clear(input);
    await expect(canvas.getByRole("status")).toHaveTextContent("No name yet");
  },
};

export const Invalid: Story = { args: { "aria-invalid": true } };

export const Disabled: Story = {
  args: { disabled: true },
  play: async ({ canvas }) => {
    const input = canvas.getByLabelText("Display name");
    await expect(input).toBeDisabled();
    await userEvent.type(input, "Ada", { pointerEventsCheck: 0 });
    await expect(input).toHaveValue("");
    await expect(canvas.getByRole("status")).toHaveTextContent("No name yet");
  },
};

export const Types: Story = {
  render: () => (
    <div className="grid w-72 gap-4">
      <div className="grid gap-2">
        <Label htmlFor="input-types-email">Email</Label>
        <Input id="input-types-email" type="email" placeholder="name@example.com" />
      </div>
      <div className="grid gap-2">
        <Label htmlFor="input-types-password">Password</Label>
        <Input id="input-types-password" type="password" defaultValue="correct horse" />
      </div>
      <div className="grid gap-2">
        <Label htmlFor="input-types-quantity">Quantity</Label>
        <Input id="input-types-quantity" type="number" min={1} max={10} defaultValue={2} />
      </div>
      <div className="grid gap-2">
        <Label htmlFor="input-types-file">Attachment</Label>
        <Input id="input-types-file" type="file" />
      </div>
    </div>
  ),
};

function Quantity() {
  const [value, setValue] = useState("2");

  return (
    <div className="grid w-72 gap-2">
      <Label htmlFor="input-quantity-stepper">Quantity</Label>
      <Input
        id="input-quantity-stepper"
        type="number"
        min={1}
        max={3}
        value={value}
        onChange={(event) => setValue(event.target.value)}
      />
      <p role="status" className="text-body text-muted-foreground">
        {value} selected
      </p>
    </div>
  );
}

export const NumberStepper: Story = {
  render: () => <Quantity />,
  play: async ({ canvas }) => {
    const input = canvas.getByLabelText("Quantity");
    const increase = canvas.getByRole("button", { name: "Increase" });
    const decrease = canvas.getByRole("button", { name: "Decrease" });
    await userEvent.click(increase);
    await expect(input).toHaveValue(3);
    await expect(canvas.getByRole("status")).toHaveTextContent("3 selected");
    await userEvent.click(increase);
    await expect(input).toHaveValue(3);
    await userEvent.click(decrease);
    await userEvent.click(decrease);
    await expect(input).toHaveValue(1);
    await expect(canvas.getByRole("status")).toHaveTextContent("1 selected");
  },
};

export const Compact: Story = { args: { size: "compact" } };
