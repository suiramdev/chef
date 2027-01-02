import { ToggleGroup, ToggleGroupItem } from "@chef/ui/components/toggle-group";
import { IconAlignCenter } from "@pixilui/icons/react/align-center";
import { IconAlignJustify } from "@pixilui/icons/react/align-justify";
import { IconAlignLeft } from "@pixilui/icons/react/align-left";
import { IconAlignRight } from "@pixilui/icons/react/align-right";
import { IconBold } from "@pixilui/icons/react/bold";
import { IconItalic } from "@pixilui/icons/react/italic";
import { IconStrikethrough } from "@pixilui/icons/react/strikethrough";
import { IconUnderline } from "@pixilui/icons/react/underline";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState, type ComponentProps } from "react";
import { expect, userEvent } from "storybook/test";

type ToggleGroupArgs = ComponentProps<typeof ToggleGroup>;

function TextAlignment(args: ToggleGroupArgs) {
  const [value, setValue] = useState<string[]>(["left"]);

  return (
    <div className="flex min-w-64 flex-col items-start gap-4">
      <ToggleGroup {...args} aria-label="Text alignment" value={value} onValueChange={setValue}>
        <ToggleGroupItem value="left" aria-label="Align left">
          <IconAlignLeft />
        </ToggleGroupItem>
        <ToggleGroupItem value="center" aria-label="Align center">
          <IconAlignCenter />
        </ToggleGroupItem>
        <ToggleGroupItem value="right" aria-label="Align right">
          <IconAlignRight />
        </ToggleGroupItem>
        <ToggleGroupItem value="justify" aria-label="Justify" disabled>
          <IconAlignJustify />
        </ToggleGroupItem>
      </ToggleGroup>
      <p role="status" className="text-body text-muted-foreground">
        Alignment: {value[0] ?? "none"}
      </p>
    </div>
  );
}

function TextFormatting(args: ToggleGroupArgs) {
  const [value, setValue] = useState<string[]>([]);

  return (
    <div className="flex min-w-64 flex-col items-start gap-4">
      <ToggleGroup
        {...args}
        multiple
        aria-label="Text formatting"
        value={value}
        onValueChange={setValue}
      >
        <ToggleGroupItem value="bold" aria-label="Bold">
          <IconBold />
        </ToggleGroupItem>
        <ToggleGroupItem value="italic" aria-label="Italic">
          <IconItalic />
        </ToggleGroupItem>
        <ToggleGroupItem value="underline" aria-label="Underline">
          <IconUnderline />
        </ToggleGroupItem>
        <ToggleGroupItem value="strikethrough" aria-label="Strikethrough" disabled>
          <IconStrikethrough />
        </ToggleGroupItem>
      </ToggleGroup>
      <p
        className={[
          value.includes("bold") ? "weight-bold" : "",
          value.includes("italic") ? "italic" : "",
          value.includes("underline") ? "underline" : "",
        ].join(" ")}
      >
        A preview of your text.
      </p>
      <p role="status" className="text-body text-muted-foreground">
        Formatting: {value.length > 0 ? value.join(", ") : "none"}
      </p>
    </div>
  );
}

const meta = {
  title: "Primitives/Toggle Group",
  component: ToggleGroup,
  render: (args) => <TextAlignment {...args} />,
  args: {
    variant: "default",
    size: "default",
    orientation: "horizontal",
    spacing: 0.5,
    disabled: false,
  },
  argTypes: {
    variant: { control: "select", options: ["default", "outline"] },
    size: { control: "select", options: ["sm", "default", "lg"] },
    orientation: { control: "inline-radio", options: ["horizontal", "vertical"] },
    spacing: { control: { type: "number", min: 0, max: 4, step: 0.5 } },
    disabled: { control: "boolean" },
    multiple: { control: false },
    value: { control: false },
    defaultValue: { control: false },
    onValueChange: { control: false },
  },
} satisfies Meta<typeof ToggleGroup>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Single: Story = {
  play: async ({ canvas }) => {
    const left = canvas.getByRole("button", { name: "Align left" });
    const center = canvas.getByRole("button", { name: "Align center" });
    const right = canvas.getByRole("button", { name: "Align right" });
    const justify = canvas.getByRole("button", { name: "Justify" });
    await expect(left).toHaveAttribute("aria-pressed", "true");
    await expect(canvas.getByRole("status")).toHaveTextContent("Alignment: left");

    await userEvent.click(center);
    await expect(center).toHaveAttribute("aria-pressed", "true");
    await expect(left).toHaveAttribute("aria-pressed", "false");
    await expect(canvas.getByRole("status")).toHaveTextContent("Alignment: center");

    await userEvent.keyboard("{ArrowRight}");
    await expect(right).toHaveFocus();
    await expect(center).toHaveAttribute("aria-pressed", "true");
    await userEvent.keyboard("{Enter}");
    await expect(right).toHaveAttribute("aria-pressed", "true");
    await expect(center).toHaveAttribute("aria-pressed", "false");
    await expect(canvas.getByRole("status")).toHaveTextContent("Alignment: right");

    await expect(justify).toBeDisabled();
    await userEvent.click(justify, { pointerEventsCheck: 0 });
    await expect(justify).toHaveAttribute("aria-pressed", "false");
    await expect(canvas.getByRole("status")).toHaveTextContent("Alignment: right");
  },
};

export const Multiple: Story = {
  args: { variant: "outline" },
  render: (args) => <TextFormatting {...args} />,
  play: async ({ canvas }) => {
    const bold = canvas.getByRole("button", { name: "Bold" });
    const italic = canvas.getByRole("button", { name: "Italic" });
    const strikethrough = canvas.getByRole("button", { name: "Strikethrough" });
    await expect(canvas.getByRole("status")).toHaveTextContent("Formatting: none");

    await userEvent.click(bold);
    await userEvent.keyboard("{ArrowRight}");
    await expect(italic).toHaveFocus();
    await userEvent.keyboard(" ");
    await expect(bold).toHaveAttribute("aria-pressed", "true");
    await expect(italic).toHaveAttribute("aria-pressed", "true");
    await expect(canvas.getByRole("status")).toHaveTextContent("Formatting: bold, italic");

    await userEvent.click(bold);
    await expect(bold).toHaveAttribute("aria-pressed", "false");
    await expect(canvas.getByRole("status")).toHaveTextContent("Formatting: italic");

    await expect(strikethrough).toBeDisabled();
    await userEvent.click(strikethrough, { pointerEventsCheck: 0 });
    await expect(strikethrough).toHaveAttribute("aria-pressed", "false");
    await expect(canvas.getByRole("status")).toHaveTextContent("Formatting: italic");
  },
};

export const Outline: Story = { args: { variant: "outline" } };

export const Attached: Story = { args: { variant: "outline", spacing: 0 } };

export const Vertical: Story = {
  args: { orientation: "vertical", spacing: 0, variant: "outline" },
  play: async ({ canvas }) => {
    const center = canvas.getByRole("button", { name: "Align center" });
    await userEvent.click(center);
    await expect(center).toHaveAttribute("aria-pressed", "true");
    await userEvent.keyboard("{ArrowDown}");
    await expect(canvas.getByRole("button", { name: "Align right" })).toHaveFocus();
    await userEvent.keyboard("{ArrowUp}{ArrowUp}");
    await expect(canvas.getByRole("button", { name: "Align left" })).toHaveFocus();
  },
};

export const Small: Story = { args: { size: "sm" } };

export const Disabled: Story = {
  args: { disabled: true },
  play: async ({ canvas }) => {
    const center = canvas.getByRole("button", { name: "Align center" });
    await expect(center).toBeDisabled();
    await userEvent.click(center, { pointerEventsCheck: 0 });
    await expect(canvas.getByRole("status")).toHaveTextContent("Alignment: left");
  },
};
