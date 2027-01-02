import {
  NavigationMenu,
  NavigationMenuContent,
  NavigationMenuItem,
  NavigationMenuLink,
  NavigationMenuList,
  NavigationMenuTrigger,
  navigationMenuTriggerStyle,
} from "@chef/ui/components/navigation-menu";
import type { Meta, StoryObj } from "@storybook/react-vite";
import type { ReactNode } from "react";
import { expect, userEvent, waitFor, within } from "storybook/test";

function LinkList({ children }: { children: ReactNode }) {
  return <ul className="grid w-96 grid-cols-2 gap-1">{children}</ul>;
}

function PageLink({ href, title, children }: { href: string; title: string; children: string }) {
  return (
    <li>
      <NavigationMenuLink href={href}>
        <span className="flex flex-col gap-0.5">
          <span className="weight-semibold">{title}</span>
          <span className="text-muted-foreground">{children}</span>
        </span>
      </NavigationMenuLink>
    </li>
  );
}

const meta = {
  title: "Primitives/Navigation Menu",
  component: NavigationMenu,
  args: { align: "start" },
  argTypes: {
    align: { control: "inline-radio", options: ["start", "center", "end"] },
    value: { control: false },
    defaultValue: { control: false },
    onValueChange: { control: false },
  },
  render: (args) => (
    <div className="flex min-h-80 justify-center">
      <NavigationMenu {...args} aria-label="Documentation">
        <NavigationMenuList>
          <NavigationMenuItem>
            <NavigationMenuTrigger>Getting started</NavigationMenuTrigger>
            <NavigationMenuContent>
              <LinkList>
                <PageLink href="#introduction" title="Introduction">
                  What the library offers.
                </PageLink>
                <PageLink href="#installation" title="Installation">
                  Add it to a new project.
                </PageLink>
                <PageLink href="#theming" title="Theming">
                  Adapt colors and typography.
                </PageLink>
              </LinkList>
            </NavigationMenuContent>
          </NavigationMenuItem>
          <NavigationMenuItem>
            <NavigationMenuTrigger>Components</NavigationMenuTrigger>
            <NavigationMenuContent>
              <LinkList>
                <PageLink href="#accordion" title="Accordion">
                  Stacked, expandable sections.
                </PageLink>
                <PageLink href="#tabs" title="Tabs">
                  Switch between related panels.
                </PageLink>
                <PageLink href="#tooltip" title="Tooltip">
                  Short hints on hover or focus.
                </PageLink>
                <PageLink href="#pagination" title="Pagination">
                  Move through long lists.
                </PageLink>
              </LinkList>
            </NavigationMenuContent>
          </NavigationMenuItem>
          <NavigationMenuItem>
            <NavigationMenuLink href="#changelog" className={navigationMenuTriggerStyle()}>
              Changelog
            </NavigationMenuLink>
          </NavigationMenuItem>
        </NavigationMenuList>
      </NavigationMenu>
    </div>
  ),
} satisfies Meta<typeof NavigationMenu>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Documentation: Story = {
  play: async ({ canvas, canvasElement }) => {
    const page = within(canvasElement.ownerDocument.body);
    const gettingStarted = canvas.getByRole("button", { name: "Getting started" });
    const componentsTrigger = canvas.getByRole("button", { name: "Components" });

    await expect(gettingStarted).toHaveAttribute("aria-expanded", "false");
    await expect(page.queryByRole("link", { name: /Installation/ })).not.toBeInTheDocument();

    await userEvent.click(gettingStarted);
    await expect(gettingStarted).toHaveAttribute("aria-expanded", "true");
    const installation = await page.findByRole("link", { name: /Installation/ });
    await waitFor(() => expect(installation).toBeVisible());

    await userEvent.keyboard("{Escape}");
    await expect(gettingStarted).toHaveAttribute("aria-expanded", "false");
    await waitFor(() =>
      expect(page.queryByRole("link", { name: /Installation/ })).not.toBeInTheDocument(),
    );

    await expect(gettingStarted).toHaveFocus();

    await userEvent.tab();
    await expect(componentsTrigger).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    await expect(componentsTrigger).toHaveAttribute("aria-expanded", "true");
    const tooltip = await page.findByRole("link", { name: /Tooltip/ });
    await waitFor(() => expect(tooltip).toBeVisible());
    await expect(page.queryByRole("link", { name: /Installation/ })).not.toBeInTheDocument();

    await userEvent.keyboard("{Escape}");
    await expect(componentsTrigger).toHaveAttribute("aria-expanded", "false");
    await waitFor(() =>
      expect(page.queryByRole("link", { name: /Tooltip/ })).not.toBeInTheDocument(),
    );

    await expect(componentsTrigger).toHaveFocus();
  },
};
