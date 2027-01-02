import { Button } from "@chef/ui/components/button";
import { WithTooltip } from "@chef/ui/components/tooltip";
import { IconAdd } from "@pixilui/icons/react/add";
import { IconArrowRight } from "@pixilui/icons/react/arrow-right";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { expect, fn, userEvent } from "storybook/test";

const meta = {
  title: "Primitives/Button",
  component: Button,
  args: {
    children: "Continue",
    variant: "default",
    size: "default",
    disabled: false,
    loading: false,
    onClick: fn(),
  },
  argTypes: {
    variant: {
      control: "select",
      options: ["default", "outline", "secondary", "ghost", "destructive", "link"],
    },
    size: {
      control: "select",
      options: ["default", "xs", "sm", "lg", "icon", "icon-xs", "icon-sm", "icon-lg"],
    },
    disabled: { control: "boolean" },
    loading: { control: "boolean" },
    shortcut: { control: "text" },
    active: { control: "boolean" },
  },
} satisfies Meta<typeof Button>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Playground: Story = {
  play: async ({ canvas, args }) => {
    const button = canvas.getByRole("button", { name: "Continue" });
    await userEvent.click(button);
    await expect(args.onClick).toHaveBeenCalledTimes(1);
    await expect(button).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    await expect(args.onClick).toHaveBeenCalledTimes(2);
  },
};

export const Variants: Story = {
  render: () => (
    <div className="flex max-w-xl flex-wrap items-center gap-3">
      <Button>Primary</Button>
      <Button variant="secondary">Secondary</Button>
      <Button variant="outline">Outline</Button>
      <Button variant="ghost">Ghost</Button>
      <Button variant="destructive">Delete</Button>
      <Button variant="link">Learn more</Button>
    </div>
  ),
};

export const Sizes: Story = {
  render: () => (
    <div className="flex flex-wrap items-center gap-3">
      <Button variant="outline" size="xs">
        Extra small
      </Button>
      <Button variant="outline" size="sm">
        Small
      </Button>
      <Button>Default size</Button>
      <Button variant="outline" size="lg">
        Large
      </Button>
    </div>
  ),
};

export const WithIcons: Story = {
  render: () => (
    <div className="flex items-center gap-3">
      <Button>
        <IconAdd data-icon="inline-start" />
        Add
      </Button>
      <Button variant="outline">
        Continue
        <IconArrowRight data-icon="inline-end" />
      </Button>
      <Button variant="secondary" leadingIcon={IconAdd}>
        New mission
      </Button>
      <WithTooltip label="Add item">
        <Button size="icon" aria-label="Add item">
          <IconAdd />
        </Button>
      </WithTooltip>
    </div>
  ),
};

export const WithShortcut: Story = {
  render: () => (
    <div className="flex items-center gap-3">
      <Button shortcut="⌘↵">Send</Button>
      <Button variant="outline" shortcut="Esc">
        Cancel
      </Button>
    </div>
  ),
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("button", { name: "Send" })).toHaveAttribute(
      "aria-keyshortcuts",
      "Meta+Enter",
    );

    await expect(canvas.getByRole("button", { name: "Cancel" })).toHaveAttribute(
      "aria-keyshortcuts",
      "Escape",
    );
  },
};

function LoadingDemo() {
  const [saving, setSaving] = useState(false);

  return (
    <Button loading={saving} onClick={() => setSaving(true)}>
      Save changes
    </Button>
  );
}

export const Loading: Story = {
  render: () => <LoadingDemo />,
  play: async ({ canvas }) => {
    const button = canvas.getByRole("button", { name: "Save changes" });
    await expect(button).not.toHaveAttribute("aria-busy");
    await userEvent.click(button);
    await expect(button).toHaveAttribute("aria-busy", "true");
    await expect(button).toBeDisabled();
  },
};

export const Disabled: Story = {
  args: { disabled: true, children: "Unavailable" },
  play: async ({ canvas, args }) => {
    const button = canvas.getByRole("button", { name: "Unavailable" });
    await expect(button).toBeDisabled();
    await userEvent.click(button, { pointerEventsCheck: 0 });
    await expect(args.onClick).not.toHaveBeenCalled();
  },
};
