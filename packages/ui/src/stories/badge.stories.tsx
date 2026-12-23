import { Badge } from "@chef/ui/components/badge";
import { IconDone } from "@pixilui/icons/react/done";
import { IconWarning } from "@pixilui/icons/react/warning";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect } from "storybook/test";

const meta = {
  title: "Primitives/Badge",
  component: Badge,
  args: { children: "New", variant: "default" },
  argTypes: {
    variant: {
      control: "select",
      options: ["default", "secondary", "destructive", "outline", "ghost", "link", "solid", "dot"],
    },
    size: { control: "inline-radio", options: ["default", "compact"] },
    color: {
      control: "select",
      options: [
        "accent",
        "gray",
        "red",
        "orange",
        "amber",
        "green",
        "teal",
        "blue",
        "violet",
        "pink",
      ],
    },
    children: { control: "text" },
    render: { control: false },
  },
} satisfies Meta<typeof Badge>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Playground: Story = {};

export const Variants: Story = {
  render: () => (
    <div className="flex flex-wrap items-center gap-2">
      <Badge>Default</Badge>
      <Badge variant="secondary">Secondary</Badge>
      <Badge variant="destructive">Destructive</Badge>
      <Badge variant="outline">Outline</Badge>
      <Badge variant="ghost">Ghost</Badge>
      <Badge variant="link">Link</Badge>
    </div>
  ),
};

export const WithIcons: Story = {
  render: () => (
    <div className="flex flex-wrap items-center gap-2">
      <Badge variant="secondary">
        <IconDone data-icon="inline-start" />
        Verified
      </Badge>
      <Badge variant="destructive">
        <IconWarning data-icon="inline-start" />
        Expired
      </Badge>
      <Badge variant="outline">12 unread</Badge>
    </div>
  ),
};

export const Colors: Story = {
  render: () => (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant="solid" color="green">
          Merged
        </Badge>
        <Badge variant="solid" color="amber">
          Draft
        </Badge>
        <Badge variant="solid" color="red">
          Failed
        </Badge>
        <Badge variant="solid" color="blue">
          Review
        </Badge>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant="dot" color="green">
          Running
        </Badge>
        <Badge variant="dot" color="amber">
          Waiting
        </Badge>
        <Badge variant="dot">Idle</Badge>
        <Badge variant="ghost" color="red">
          Blocked
        </Badge>
      </div>
    </div>
  ),
  play: async ({ canvas }) => {
    await expect(canvas.getByText("Running")).toBeVisible();
    await expect(canvas.getByText("Merged").closest("[data-slot=badge]")).not.toBeNull();
  },
};

export const Sizes: Story = {
  render: () => (
    <div className="flex items-center gap-2">
      <Badge size="compact">Compact</Badge>
      <Badge>Default</Badge>
    </div>
  ),
};

export const AsLink: Story = {
  render: () => (
    <Badge variant="outline" render={<a href="#changelog" />}>
      Changelog
    </Badge>
  ),
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("link", { name: "Changelog" })).toHaveAttribute(
      "href",
      "#changelog",
    );
  },
};
