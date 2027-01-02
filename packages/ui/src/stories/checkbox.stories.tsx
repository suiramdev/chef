import { Checkbox } from "@chef/ui/components/checkbox";
import { Label } from "@chef/ui/components/label";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { useId, useState, type ComponentProps } from "react";
import { expect, userEvent } from "storybook/test";

function Terms(args: ComponentProps<typeof Checkbox>) {
  const id = useId();
  const [checked, setChecked] = useState(false);

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-2">
        <Checkbox {...args} id={id} checked={checked} onCheckedChange={setChecked} />
        <Label htmlFor={id}>Accept the terms</Label>
      </div>
      <p role="status" className="text-body text-muted-foreground">
        {checked ? "Terms accepted" : "Terms not accepted"}
      </p>
    </div>
  );
}

type Channel = "email" | "push";

const CHANNELS: Channel[] = ["email", "push"];

function Notifications() {
  const baseId = useId();
  const [selected, setSelected] = useState<Channel[]>(["email"]);
  const allSelected = selected.length === CHANNELS.length;

  function toggle(channel: Channel, checked: boolean) {
    setSelected((current) =>
      checked ? [...current, channel] : current.filter((item) => item !== channel),
    );
  }

  return (
    <div className="flex w-72 flex-col gap-3">
      <div className="flex items-center gap-2">
        <Checkbox
          id={`${baseId}-all`}
          checked={allSelected}
          indeterminate={selected.length > 0 && !allSelected}
          onCheckedChange={(checked) => setSelected(checked ? CHANNELS : [])}
        />
        <Label htmlFor={`${baseId}-all`}>All notifications</Label>
      </div>
      <div className="flex flex-col gap-3 pl-6">
        <div className="flex items-center gap-2">
          <Checkbox
            id={`${baseId}-email`}
            checked={selected.includes("email")}
            onCheckedChange={(checked) => toggle("email", checked)}
          />
          <Label htmlFor={`${baseId}-email`}>Email</Label>
        </div>
        <div className="flex items-center gap-2">
          <Checkbox
            id={`${baseId}-push`}
            checked={selected.includes("push")}
            onCheckedChange={(checked) => toggle("push", checked)}
          />
          <Label htmlFor={`${baseId}-push`}>Push</Label>
        </div>
        <div className="flex items-center gap-2">
          <Checkbox id={`${baseId}-sms`} disabled />
          <Label htmlFor={`${baseId}-sms`}>SMS (unavailable)</Label>
        </div>
      </div>
      <p role="status" className="text-body text-muted-foreground">
        {selected.length} of {CHANNELS.length} channels on
      </p>
    </div>
  );
}

const meta = {
  title: "Primitives/Checkbox",
  component: Checkbox,
  render: (args) => <Terms {...args} />,
  args: { disabled: false, "aria-invalid": false },
  argTypes: {
    disabled: { control: "boolean" },
    "aria-invalid": { control: "boolean" },
    checked: { control: false },
    defaultChecked: { control: false },
    indeterminate: { control: false },
    onCheckedChange: { control: false },
  },
} satisfies Meta<typeof Checkbox>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Controlled: Story = {
  play: async ({ canvas }) => {
    const checkbox = canvas.getByRole("checkbox", { name: "Accept the terms" });
    await expect(checkbox).toHaveAttribute("aria-checked", "false");
    await userEvent.click(checkbox);
    await expect(checkbox).toHaveAttribute("aria-checked", "true");
    await expect(canvas.getByRole("status")).toHaveTextContent("Terms accepted");
    await expect(checkbox).toHaveFocus();
    await userEvent.keyboard(" ");
    await expect(checkbox).toHaveAttribute("aria-checked", "false");
    await expect(canvas.getByRole("status")).toHaveTextContent("Terms not accepted");
  },
};

export const Invalid: Story = { args: { "aria-invalid": true } };

export const Disabled: Story = {
  args: { disabled: true },
  play: async ({ canvas }) => {
    const checkbox = canvas.getByRole("checkbox", { name: "Accept the terms" });
    await expect(checkbox).toHaveAttribute("aria-disabled", "true");
    await userEvent.click(checkbox, { pointerEventsCheck: 0 });
    await expect(checkbox).toHaveAttribute("aria-checked", "false");
    await expect(canvas.getByRole("status")).toHaveTextContent("Terms not accepted");
  },
};

export const Indeterminate: Story = {
  render: () => <Notifications />,
  play: async ({ canvas }) => {
    const all = canvas.getByRole("checkbox", { name: "All notifications" });
    const push = canvas.getByRole("checkbox", { name: "Push" });
    const sms = canvas.getByRole("checkbox", { name: "SMS (unavailable)" });

    await expect(all).toHaveAttribute("aria-checked", "mixed");
    await userEvent.click(push);
    await expect(push).toHaveAttribute("aria-checked", "true");
    await expect(all).toHaveAttribute("aria-checked", "true");
    await expect(canvas.getByRole("status")).toHaveTextContent("2 of 2 channels on");

    await userEvent.click(all);
    await expect(all).toHaveAttribute("aria-checked", "false");
    await expect(canvas.getByRole("checkbox", { name: "Email" })).toHaveAttribute(
      "aria-checked",
      "false",
    );

    await expect(canvas.getByRole("status")).toHaveTextContent("0 of 2 channels on");

    await userEvent.click(sms, { pointerEventsCheck: 0 });
    await expect(sms).toHaveAttribute("aria-checked", "false");
  },
};
