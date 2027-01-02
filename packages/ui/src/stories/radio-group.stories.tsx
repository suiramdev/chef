import { Label } from "@chef/ui/components/label";
import { RadioGroup, RadioGroupItem } from "@chef/ui/components/radio-group";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { useId, useState, type ComponentProps } from "react";
import { expect, userEvent } from "storybook/test";

const PLANS = ["Starter", "Team", "Business", "Enterprise (contact sales)"];

function PlanPicker(args: ComponentProps<typeof RadioGroup>) {
  const baseId = useId();
  const [plan, setPlan] = useState("Starter");

  return (
    <div className="flex w-72 flex-col gap-3">
      <p id={`${baseId}-legend`} className="text-body weight-semibold">
        Plan
      </p>
      <RadioGroup
        {...args}
        aria-labelledby={`${baseId}-legend`}
        value={plan}
        onValueChange={(value) => setPlan(String(value))}
      >
        {PLANS.map((label, index) => (
          <div key={label} className="flex items-center gap-2">
            <RadioGroupItem
              id={`${baseId}-${index}`}
              value={label}
              disabled={label.startsWith("Enterprise")}
            />
            <Label htmlFor={`${baseId}-${index}`}>{label}</Label>
          </div>
        ))}
      </RadioGroup>
      <p role="status" className="text-body text-muted-foreground">
        Selected plan: {plan}
      </p>
    </div>
  );
}

const meta = {
  title: "Primitives/Radio Group",
  component: RadioGroup,
  render: (args) => <PlanPicker {...args} />,
  args: { disabled: false },
  argTypes: {
    disabled: { control: "boolean" },
    value: { control: false },
    defaultValue: { control: false },
    onValueChange: { control: false },
  },
} satisfies Meta<typeof RadioGroup>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Controlled: Story = {
  play: async ({ canvas }) => {
    const group = canvas.getByRole("radiogroup", { name: "Plan" });
    const starter = canvas.getByRole("radio", { name: "Starter" });
    const team = canvas.getByRole("radio", { name: "Team" });
    const business = canvas.getByRole("radio", { name: "Business" });
    const enterprise = canvas.getByRole("radio", { name: "Enterprise (contact sales)" });

    await expect(group).toBeVisible();
    await expect(starter).toHaveAttribute("aria-checked", "true");

    await userEvent.click(team);
    await expect(team).toHaveAttribute("aria-checked", "true");
    await expect(starter).toHaveAttribute("aria-checked", "false");
    await expect(canvas.getByRole("status")).toHaveTextContent("Selected plan: Team");

    await userEvent.keyboard("{ArrowDown}");
    await expect(business).toHaveFocus();
    await expect(business).toHaveAttribute("aria-checked", "true");
    await expect(canvas.getByRole("status")).toHaveTextContent("Selected plan: Business");

    await userEvent.keyboard("{ArrowDown}");
    await expect(enterprise).toHaveAttribute("aria-checked", "false");
    await expect(starter).toHaveFocus();
    await expect(starter).toHaveAttribute("aria-checked", "true");

    await userEvent.click(enterprise, { pointerEventsCheck: 0 });
    await expect(enterprise).toHaveAttribute("aria-checked", "false");
    await expect(canvas.getByRole("status")).toHaveTextContent("Selected plan: Starter");
  },
};

export const Disabled: Story = {
  args: { disabled: true },
  play: async ({ canvas }) => {
    const team = canvas.getByRole("radio", { name: "Team" });
    await userEvent.click(team, { pointerEventsCheck: 0 });
    await expect(team).toHaveAttribute("aria-checked", "false");
    await expect(canvas.getByRole("status")).toHaveTextContent("Selected plan: Starter");
  },
};
