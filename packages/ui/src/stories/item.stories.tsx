import { Avatar, AvatarFallback } from "@chef/ui/components/avatar";
import { Badge } from "@chef/ui/components/badge";
import { Button } from "@chef/ui/components/button";
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemMedia,
  ItemSeparator,
  ItemTitle,
} from "@chef/ui/components/item";
import { IconForward } from "@pixilui/icons/react/forward";
import { IconGuardrail } from "@pixilui/icons/react/guardrail";
import { IconKnowledge } from "@pixilui/icons/react/knowledge";
import { IconSettings } from "@pixilui/icons/react/settings";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, userEvent } from "storybook/test";

const members = [
  { initials: "AM", name: "Alex Morgan", email: "alex@example.com", role: "Owner" },
  { initials: "JL", name: "Jordan Lee", email: "jordan@example.com", role: "Editor" },
  { initials: "RK", name: "Riley Kim", email: "riley@example.com", role: "Viewer" },
];

const meta = {
  title: "Primitives/Item",
  component: Item,
  args: { variant: "outline", size: "default" },
  argTypes: {
    variant: { control: "select", options: ["default", "outline", "muted"] },
    size: { control: "select", options: ["default", "sm", "xs"] },
    render: { control: false },
  },
  render: (args) => (
    <ItemGroup aria-label="Team members" className="w-md">
      {members.map((member) => (
        <Item key={member.email} {...args} role="listitem">
          <ItemMedia>
            <Avatar>
              <AvatarFallback>{member.initials}</AvatarFallback>
            </Avatar>
          </ItemMedia>
          <ItemContent>
            <ItemTitle>{member.name}</ItemTitle>
            <ItemDescription>{member.email}</ItemDescription>
          </ItemContent>
          <ItemActions>
            <Badge variant="secondary">{member.role}</Badge>
          </ItemActions>
        </Item>
      ))}
    </ItemGroup>
  ),
} satisfies Meta<typeof Item>;

export default meta;

type Story = StoryObj<typeof meta>;

export const MemberList: Story = {};

export const Variants: Story = {
  render: () => (
    <div className="flex w-md flex-col gap-4">
      {(["default", "outline", "muted"] as const).map((variant) => (
        <Item key={variant} variant={variant}>
          <ItemContent>
            <ItemTitle>Two-factor authentication</ItemTitle>
            <ItemDescription>Add an extra layer of security to your account.</ItemDescription>
          </ItemContent>
          <ItemActions>
            <Button size="sm" variant="outline">
              Enable
            </Button>
          </ItemActions>
        </Item>
      ))}
    </div>
  ),
};

export const Links: Story = {
  render: () => (
    <div className="w-md rounded-lg border p-1">
      <Item size="sm" render={<a href="#general" />}>
        <ItemMedia variant="icon">
          <IconSettings />
        </ItemMedia>
        <ItemContent>
          <ItemTitle>General</ItemTitle>
        </ItemContent>
        <ItemActions>
          <IconForward className="size-4" />
        </ItemActions>
      </Item>
      <ItemSeparator className="my-1" />
      <Item size="sm" render={<a href="#security" />}>
        <ItemMedia variant="icon">
          <IconGuardrail />
        </ItemMedia>
        <ItemContent>
          <ItemTitle>Security</ItemTitle>
        </ItemContent>
        <ItemActions>
          <IconForward className="size-4" />
        </ItemActions>
      </Item>
      <ItemSeparator className="my-1" />
      <Item size="sm" render={<a href="#storage" />}>
        <ItemMedia variant="icon">
          <IconKnowledge />
        </ItemMedia>
        <ItemContent>
          <ItemTitle>Storage</ItemTitle>
          <ItemDescription>4.2 GB of 10 GB used</ItemDescription>
        </ItemContent>
        <ItemActions>
          <IconForward className="size-4" />
        </ItemActions>
      </Item>
    </div>
  ),
};

const sections = [
  { href: "#general", title: "General", icon: IconSettings },
  { href: "#security", title: "Security", icon: IconGuardrail },
  { href: "#storage", title: "Storage", icon: IconKnowledge },
];

export const NavigationGroup: Story = {
  render: () => (
    <ItemGroup aria-label="Settings" className="w-md">
      {sections.map(({ href, title, icon: Icon }) => (
        <div key={href} role="listitem">
          <Item size="sm" render={<a href={href} />}>
            <ItemMedia variant="icon">
              <Icon />
            </ItemMedia>
            <ItemContent>
              <ItemTitle>{title}</ItemTitle>
            </ItemContent>
            <ItemActions>
              <IconForward className="size-4" />
            </ItemActions>
          </Item>
        </div>
      ))}
    </ItemGroup>
  ),
  play: async ({ canvas }) => {
    const list = canvas.getByRole("list", { name: "Settings" });
    await expect(canvas.getAllByRole("listitem")).toHaveLength(sections.length);
    const links = canvas.getAllByRole("link");
    await userEvent.hover(links[1]!);
    await userEvent.tab();
    await expect(links[0]).toHaveFocus();
    await userEvent.tab();
    await expect(links[1]).toHaveFocus();
    await expect(links[1]).toHaveAttribute("href", "#security");
    await userEvent.unhover(list);
  },
};
