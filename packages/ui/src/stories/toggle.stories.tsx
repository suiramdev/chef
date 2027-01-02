import { Toggle } from "@chef/ui/components/toggle";
import { IconBold } from "@pixilui/icons/react/bold";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState, type ComponentProps } from "react";
import { expect, userEvent } from "storybook/test";

function TextFormatting(args: ComponentProps<typeof Toggle>) {
  const [pressed, setPressed] = useState(false);

  return (
    <div className="flex min-w-64 flex-col items-start gap-4">
      <Toggle {...args} aria-label="Bold" pressed={pressed} onPressedChange={setPressed}>
        <IconBold />
      </Toggle>
      <p className={pressed ? "weight-bold" : "font-normal"}>A preview of your text.</p>
      <p role="status" className="text-body text-muted-foreground">
        {pressed ? "Bold on" : "Bold off"}
      </p>
    </div>
  );
}

const meta = {
  title: "Primitives/Toggle",
  component: Toggle,
  render: (args) => <TextFormatting {...args} />,
  args: { variant: "default", size: "default", disabled: false },
  argTypes: {
    variant: { control: "select", options: ["default", "outline"] },
    size: { control: "select", options: ["sm", "default", "lg"] },
    disabled: { control: "boolean" },
    pressed: { control: false },
    defaultPressed: { control: false },
    onPressedChange: { control: false },
  },
} satisfies Meta<typeof Toggle>;

export default meta;

type Story = StoryObj<typeof meta>;

export const TextStyle: Story = {
  play: async ({ canvas }) => {
    const toggle = canvas.getByRole("button", { name: "Bold" });
    await expect(canvas.getByRole("status")).toHaveTextContent("Bold off");
    await userEvent.click(toggle);
    await expect(toggle).toHaveAttribute("aria-pressed", "true");
    await expect(canvas.getByRole("status")).toHaveTextContent("Bold on");
    await userEvent.keyboard(" ");
    await expect(toggle).toHaveAttribute("aria-pressed", "false");
    await expect(canvas.getByRole("status")).toHaveTextContent("Bold off");
  },
};

export const Outline: Story = { args: { variant: "outline" } };

export const Sizes: Story = {
  render: () => (
    <div className="flex items-center gap-3">
      <Toggle size="sm" aria-label="Bold, small">
        <IconBold />
      </Toggle>
      <Toggle aria-label="Bold, default size">
        <IconBold />
      </Toggle>
      <Toggle size="lg" aria-label="Bold, large">
        <IconBold />
      </Toggle>
    </div>
  ),
};

export const Pressed: Story = {
  render: (args) => (
    <Toggle {...args} aria-label="Bold" defaultPressed>
      <IconBold />
    </Toggle>
  ),
};

export const Disabled: Story = {
  args: { disabled: true },
  play: async ({ canvas }) => {
    const toggle = canvas.getByRole("button", { name: "Bold" });
    await expect(toggle).toBeDisabled();
    await userEvent.click(toggle, { pointerEventsCheck: 0 });
    await expect(toggle).toHaveAttribute("aria-pressed", "false");
    await expect(canvas.getByRole("status")).toHaveTextContent("Bold off");
  },
};
