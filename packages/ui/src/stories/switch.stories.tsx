import { Label } from "@chef/ui/components/label";
import { Switch } from "@chef/ui/components/switch";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { useId, useState, type ComponentProps } from "react";
import { expect, userEvent } from "storybook/test";

const nextFrame = () => new Promise((resolve) => requestAnimationFrame(resolve));

function AirplaneMode(args: ComponentProps<typeof Switch>) {
  const id = useId();
  const [checked, setChecked] = useState(false);

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-2">
        <Switch {...args} id={id} checked={checked} onCheckedChange={setChecked} />
        <Label htmlFor={id}>Airplane mode</Label>
      </div>
      <p role="status" className="text-body text-muted-foreground">
        {checked ? "Airplane mode on" : "Airplane mode off"}
      </p>
    </div>
  );
}

const meta = {
  title: "Primitives/Switch",
  component: Switch,
  render: (args) => <AirplaneMode {...args} />,
  args: { size: "default", disabled: false },
  argTypes: {
    size: { control: "select", options: ["sm", "default"] },
    disabled: { control: "boolean" },
    checked: { control: false },
    defaultChecked: { control: false },
    onCheckedChange: { control: false },
  },
} satisfies Meta<typeof Switch>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Controlled: Story = {
  play: async ({ canvas }) => {
    const toggle = canvas.getByRole("switch", { name: "Airplane mode" });
    await expect(toggle).toHaveAttribute("aria-checked", "false");
    await userEvent.click(toggle);
    await expect(toggle).toHaveAttribute("aria-checked", "true");
    await expect(canvas.getByRole("status")).toHaveTextContent("Airplane mode on");
    await expect(toggle).toHaveFocus();
    await userEvent.keyboard(" ");
    await expect(toggle).toHaveAttribute("aria-checked", "false");
    await expect(canvas.getByRole("status")).toHaveTextContent("Airplane mode off");
    await userEvent.keyboard("{Enter}");
    await expect(toggle).toHaveAttribute("aria-checked", "true");
  },
};

export const Small: Story = { args: { size: "sm" } };

export const Disabled: Story = {
  args: { disabled: true },
  play: async ({ canvas }) => {
    const toggle = canvas.getByRole("switch", { name: "Airplane mode" });
    await expect(toggle).toHaveAttribute("aria-disabled", "true");
    await userEvent.click(toggle, { pointerEventsCheck: 0 });
    await expect(toggle).toHaveAttribute("aria-checked", "false");
    await expect(canvas.getByRole("status")).toHaveTextContent("Airplane mode off");
  },
};

export const DragToToggle: Story = {
  play: async ({ canvas }) => {
    const user = userEvent.setup();
    const toggle = canvas.getByRole("switch", { name: "Airplane mode" });
    await user.pointer({
      keys: "[MouseLeft>]",
      target: toggle,
      coords: { clientX: 0, clientY: 0 },
    });

    await user.pointer({ target: toggle, coords: { clientX: 12, clientY: 0 } });
    await user.pointer({ target: toggle, coords: { clientX: 30, clientY: 0 } });
    await user.pointer({
      keys: "[/MouseLeft]",
      target: toggle,
      coords: { clientX: 30, clientY: 0 },
    });

    await expect(toggle).toHaveAttribute("aria-checked", "true");
    await expect(canvas.getByRole("status")).toHaveTextContent("Airplane mode on");

    await user.pointer({
      keys: "[MouseLeft>]",
      target: toggle,
      coords: { clientX: 30, clientY: 0 },
    });

    await user.pointer({ target: toggle, coords: { clientX: 26, clientY: 0 } });
    await user.pointer({
      keys: "[/MouseLeft]",
      target: toggle,
      coords: { clientX: 26, clientY: 0 },
    });

    await expect(toggle).toHaveAttribute("aria-checked", "true");
    await expect(canvas.getByRole("status")).toHaveTextContent("Airplane mode on");
  },
};

export const DragWhileThumbMoves: Story = {
  play: async ({ canvas }) => {
    const toggle = canvas.getByRole("switch", { name: "Airplane mode" });
    await userEvent.click(toggle);
    await expect(toggle).toHaveAttribute("aria-checked", "true");

    const user = userEvent.setup();
    await user.pointer({
      keys: "[MouseLeft>]",
      target: toggle,
      coords: { clientX: 30, clientY: 0 },
    });

    await user.pointer({ target: toggle, coords: { clientX: 0, clientY: 0 } });

    await nextFrame();
    await nextFrame();
    await user.pointer({
      keys: "[/MouseLeft]",
      target: toggle,
      coords: { clientX: 0, clientY: 0 },
    });

    await expect(toggle).toHaveAttribute("aria-checked", "false");
    await expect(canvas.getByRole("status")).toHaveTextContent("Airplane mode off");
  },
};
