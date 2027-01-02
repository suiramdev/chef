import { Label } from "@chef/ui/components/label";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from "@chef/ui/components/select";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { expect, userEvent, waitFor, within } from "storybook/test";

const fruits: Record<string, string> = {
  apple: "Apple",
  banana: "Banana",
  blueberry: "Blueberry",
  grapes: "Grapes",
  pineapple: "Pineapple",
};

const vegetables: Record<string, string> = { carrot: "Carrot", leek: "Leek" };

function FruitItems() {
  return (
    <>
      <SelectItem value="apple">Apple</SelectItem>
      <SelectItem value="banana">Banana</SelectItem>
      <SelectItem value="blueberry">Blueberry</SelectItem>
      <SelectItem value="grapes" disabled>
        Grapes
      </SelectItem>
      <SelectItem value="pineapple">Pineapple</SelectItem>
    </>
  );
}

function VegetableItems() {
  return (
    <>
      <SelectItem value="carrot">Carrot</SelectItem>
      <SelectItem value="leek">Leek</SelectItem>
    </>
  );
}

type FruitPickerProps = {
  disabled?: boolean;
  size?: "sm" | "default";
};

function FruitPicker({ disabled = false, size = "default" }: FruitPickerProps) {
  const [value, setValue] = useState<string | null>(null);

  return (
    <div className="flex min-w-64 flex-col items-start gap-2">
      <Label htmlFor="select-fruit">Fruit</Label>
      <Select items={fruits} value={value} onValueChange={setValue} disabled={disabled}>
        <SelectTrigger id="select-fruit" size={size} className="w-48">
          <SelectValue placeholder="Select a fruit" />
        </SelectTrigger>
        <SelectContent>
          <SelectGroup>
            <FruitItems />
          </SelectGroup>
        </SelectContent>
      </Select>
      <p role="status" className="text-body text-muted-foreground">
        {value ? `Selected: ${fruits[value]}` : "No fruit selected"}
      </p>
    </div>
  );
}

const meta = {
  title: "Primitives/Select",
  component: FruitPicker,
  args: { disabled: false, size: "default" },
  argTypes: {
    disabled: { control: "boolean" },
    size: { control: "select", options: ["sm", "default"] },
  },
} satisfies Meta<typeof FruitPicker>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Keyboard: Story = {
  play: async ({ canvas, canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    const trigger = canvas.getByRole("combobox", { name: "Fruit" });
    await expect(trigger).toHaveTextContent("Select a fruit");
    await expect(canvas.getByRole("status")).toHaveTextContent("No fruit selected");

    trigger.focus();
    await userEvent.keyboard("{ArrowDown}");
    await body.findByRole("listbox");
    await waitFor(() => expect(trigger).toHaveAttribute("aria-expanded", "true"));
    await waitFor(() => expect(body.getByRole("option", { name: "Apple" })).toHaveFocus());

    const banana = body.getByRole("option", { name: "Banana" });
    await userEvent.keyboard("{ArrowDown}");
    await waitFor(() => expect(banana).toHaveFocus());
    await userEvent.keyboard("{Enter}");

    await waitFor(() => expect(body.queryByRole("listbox")).not.toBeInTheDocument());
    await expect(trigger).toHaveTextContent("Banana");
    await expect(canvas.getByRole("status")).toHaveTextContent("Selected: Banana");
    await expect(trigger).toHaveFocus();
  },
};

export const DisabledOption: Story = {
  play: async ({ canvas, canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    const trigger = canvas.getByRole("combobox", { name: "Fruit" });

    await userEvent.click(trigger);
    const grapes = await body.findByRole("option", { name: "Grapes" });
    await expect(grapes).toHaveAttribute("aria-disabled", "true");

    await userEvent.click(grapes, { pointerEventsCheck: 0 });
    await expect(grapes).not.toHaveAttribute("aria-selected", "true");
    await expect(trigger).toHaveTextContent("Select a fruit");
    await expect(canvas.getByRole("status")).toHaveTextContent("No fruit selected");

    await userEvent.click(body.getByRole("option", { name: "Pineapple" }));
    await waitFor(() => expect(body.queryByRole("listbox")).not.toBeInTheDocument());
    await expect(canvas.getByRole("status")).toHaveTextContent("Selected: Pineapple");
  },
};

export const Small: Story = { args: { size: "sm" } };

export const Disabled: Story = {
  args: { disabled: true },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("combobox", { name: "Fruit" })).toBeDisabled();
  },
};

export const Grouped: Story = {
  render: () => (
    <div className="flex flex-col items-start gap-2">
      <Label htmlFor="select-produce">Produce</Label>
      <Select defaultValue="leek" items={{ ...fruits, ...vegetables }}>
        <SelectTrigger id="select-produce" className="w-48">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectGroup>
            <SelectLabel>Fruits</SelectLabel>
            <FruitItems />
          </SelectGroup>
          <SelectSeparator />
          <SelectGroup>
            <SelectLabel>Vegetables</SelectLabel>
            <VegetableItems />
          </SelectGroup>
        </SelectContent>
      </Select>
    </div>
  ),
};

export const AlignedWithTrigger: Story = {
  render: () => (
    <div className="flex flex-col items-start gap-2">
      <Label htmlFor="select-aligned">Vegetable</Label>
      <Select defaultValue="carrot" items={vegetables}>
        <SelectTrigger id="select-aligned" className="w-48">
          <SelectValue />
        </SelectTrigger>
        <SelectContent alignItemWithTrigger>
          <VegetableItems />
        </SelectContent>
      </Select>
    </div>
  ),
  play: async ({ canvas, canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    const trigger = canvas.getByRole("combobox", { name: "Vegetable" });
    await expect(trigger).toHaveTextContent("Carrot");

    await userEvent.click(trigger);
    const leek = await body.findByRole("option", { name: "Leek" });
    await expect(body.getByRole("option", { name: "Carrot" })).toHaveAttribute(
      "aria-selected",
      "true",
    );

    await userEvent.click(leek);

    await waitFor(() => expect(body.queryByRole("listbox")).not.toBeInTheDocument());
    await expect(trigger).toHaveTextContent("Leek");
    await expect(trigger).toHaveFocus();
  },
};
