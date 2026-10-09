import { InlineSelectTrigger } from "@chef/ui/components/inline-select";
import { Select, SelectContent, SelectItem, SelectValue } from "@chef/ui/components/select";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { expect, userEvent, waitFor, within } from "storybook/test";

const projects = [
  { value: "chef", label: "Chef" },
  { value: "storefront", label: "Storefront" },
  { value: "billing-service", label: "Billing service" },
];

function Headline({ disabled = false }: { disabled?: boolean }) {
  const [value, setValue] = useState<string | null>("chef");

  return (
    <div className="flex max-w-xl flex-col gap-3">
      <h1 className="text-3xl font-semibold tracking-tight text-balance">
        What are we cooking today in{" "}
        <Select items={projects} value={value} onValueChange={setValue} disabled={disabled}>
          <InlineSelectTrigger aria-label="Project">
            <SelectValue placeholder="a Project" />
          </InlineSelectTrigger>
          <SelectContent align="start" alignItemWithTrigger={false} sideOffset={8}>
            {projects.map((project) => (
              <SelectItem key={project.value} value={project.value}>
                {project.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>{" "}
        ?
      </h1>
      <p role="status" className="text-sm text-muted-foreground">
        Project: {projects.find((project) => project.value === value)?.label ?? "none"}
      </p>
    </div>
  );
}

const meta = {
  title: "Primitives/Inline Select",
  component: Headline,
  args: { disabled: false },
  argTypes: { disabled: { control: "boolean" } },
} satisfies Meta<typeof Headline>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Headline_: Story = {
  name: "Headline",
  play: async ({ canvas, canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    const trigger = canvas.getByRole("combobox", { name: "Project" });
    await expect(trigger).toHaveTextContent("Chef");

    trigger.focus();
    await userEvent.keyboard("{ArrowDown}");
    await body.findByRole("listbox");
    await waitFor(() => expect(trigger).toHaveAttribute("aria-expanded", "true"));

    await userEvent.click(body.getByRole("option", { name: "Storefront" }));

    await waitFor(() => expect(body.queryByRole("listbox")).not.toBeInTheDocument());
    await expect(trigger).toHaveTextContent("Storefront");
    await expect(canvas.getByRole("status")).toHaveTextContent("Project: Storefront");
    await expect(trigger).toHaveFocus();
  },
};

export const Disabled: Story = {
  args: { disabled: true },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("combobox", { name: "Project" })).toBeDisabled();
  },
};
