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
import type { ComponentProps, ReactNode } from "react";
import { expect, userEvent } from "storybook/test";

function Member({
  initials,
  name,
  email,
  role,
  ...args
}: Pick<ComponentProps<typeof Item>, "variant" | "size"> & {
  initials: string;
  name: string;
  email: string;
  role: string;
}) {
  return (
    <Item {...args} role="listitem">
      <ItemMedia>
        <Avatar>
          <AvatarFallback>{initials}</AvatarFallback>
        </Avatar>
      </ItemMedia>
      <ItemContent>
        <ItemTitle>{name}</ItemTitle>
        <ItemDescription>{email}</ItemDescription>
      </ItemContent>
      <ItemActions>
        <Badge variant="secondary">{role}</Badge>
      </ItemActions>
    </Item>
  );
}

function SettingsLink({ href, title, icon }: { href: string; title: string; icon: ReactNode }) {
  return (
    <div role="listitem">
      <Item size="sm" render={<a href={href} />}>
        <ItemMedia variant="icon">{icon}</ItemMedia>
        <ItemContent>
          <ItemTitle>{title}</ItemTitle>
        </ItemContent>
        <ItemActions>
          <IconForward className="size-4" />
        </ItemActions>
      </Item>
    </div>
  );
}

const meta = {
  title: "Primitives/Item",
  component: Item,
  args: { variant: "outline", size: "default" },
  argTypes: {
    variant: { control: "select", options: ["default", "outline", "muted"] },
    size: { control: "select", options: ["default", "sm", "xs"] },
    render: { control: false },
  },
  render: ({ variant, size }) => (
    <ItemGroup aria-label="Team members" className="w-md">
      <Member
        variant={variant}
        size={size}
        initials="AM"
        name="Alex Morgan"
        email="alex@example.com"
        role="Owner"
      />
      <Member
        variant={variant}
        size={size}
        initials="JL"
        name="Jordan Lee"
        email="jordan@example.com"
        role="Editor"
      />
      <Member
        variant={variant}
        size={size}
        initials="RK"
        name="Riley Kim"
        email="riley@example.com"
        role="Viewer"
      />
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
    <div className="w-md rounded-control border p-1">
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

export const NavigationGroup: Story = {
  render: () => (
    <ItemGroup aria-label="Settings" className="w-md">
      <SettingsLink href="#general" title="General" icon={<IconSettings />} />
      <SettingsLink href="#security" title="Security" icon={<IconGuardrail />} />
      <SettingsLink href="#storage" title="Storage" icon={<IconKnowledge />} />
    </ItemGroup>
  ),
  play: async ({ canvas }) => {
    const list = canvas.getByRole("list", { name: "Settings" });
    await expect(canvas.getAllByRole("listitem")).toHaveLength(3);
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
