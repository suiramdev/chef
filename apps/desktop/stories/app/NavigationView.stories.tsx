import { SidebarProvider } from "@chef/ui/components/sidebar";
import { IconPieChart } from "@pixilui/icons/react/pie-chart";
import { IconPuzzle } from "@pixilui/icons/react/puzzle";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent, waitFor } from "storybook/test";

import {
  ChefHeaderView,
  FooterLinkView,
  FooterNavigationView,
  MainNavigationView,
  MoreNavigationView,
  MorePageLinkView,
  NavigationView,
  PageLinkView,
} from "../../src/renderer/app/NavigationView";

const openSearch = fn();
const toggleMore = fn();

const meta = {
  title: "App/Navigation",
  component: NavigationView,
  subcomponents: {
    ChefHeaderView,
    FooterLinkView,
    FooterNavigationView,
    MainNavigationView,
    MoreNavigationView,
    MorePageLinkView,
    PageLinkView,
  },
  parameters: { layout: "fullscreen" },
  decorators: [
    (Story) => (
      <SidebarProvider className="h-svh">
        <Story />
      </SidebarProvider>
    ),
  ],
  args: {
    header: <ChefHeaderView onNavigate={fn()} />,
    children: (
      <>
        <MainNavigationView
          disabled={false}
          current="contributions"
          inbox={3}
          onNavigate={fn()}
          onSearch={openSearch}
          pages={
            <>
              <PageLinkView
                title="Time tracker"
                path="/plugins/time-tracker/today"
                icon={<IconPuzzle aria-hidden="true" className="size-4 shrink-0" />}
                active={false}
                onNavigate={fn()}
              />
              <MoreNavigationView open onOpenChange={toggleMore}>
                <MorePageLinkView
                  title="Reports"
                  path="/plugins/time-tracker/reports"
                  icon={<IconPuzzle aria-hidden="true" className="size-4 shrink-0" />}
                  active={false}
                  onNavigate={fn()}
                />
              </MoreNavigationView>
            </>
          }
        />
        <FooterNavigationView updates={2} onNavigate={fn()}>
          <FooterLinkView
            title="Analytics"
            path="/analytics"
            icon={<IconPieChart aria-hidden="true" className="size-4" />}
            active
            onNavigate={fn()}
          />
        </FooterNavigationView>
      </>
    ),
  },
} satisfies Meta<typeof NavigationView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Pages: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("link", { name: "Chef home" })).toHaveAttribute("href", "/");
    await expect(canvas.getByRole("link", { name: "Reports" })).toHaveAttribute(
      "href",
      "/plugins/time-tracker/reports",
    );

    await expect(canvas.getByRole("link", { name: "Inbox" })).toHaveAttribute("href", "/inbox");
    await expect(canvas.getByText("Waiting for you:").parentElement).toHaveTextContent(/3$/);
    await expect(canvas.getByText("Updates available: 2")).toBeInTheDocument();

    for (const [name, href] of [
      ["Marketplace", "/marketplace/agents"],
      ["Settings", "/settings/general"],
      ["Analytics", "/analytics"],
    ] as const) {
      const link = canvas.getByRole("link", { name });

      await expect(link).toHaveAttribute("href", href);
    }

    const width = (name: string) =>
      canvas.getByRole("link", { name }).getBoundingClientRect().width;

    const expectExpanded = (expanded: string) =>
      waitFor(async () => {
        for (const name of ["Marketplace", "Settings", "Analytics"])
          if (name === expanded) await expect(width(name)).toBeGreaterThan(150);
          else await expect(width(name)).toBe(28);
      });

    await expectExpanded("Analytics");
    await userEvent.hover(canvas.getByRole("link", { name: "Settings" }));
    await expectExpanded("Settings");
    await userEvent.unhover(canvas.getByRole("link", { name: "Settings" }));
    await expectExpanded("Analytics");
    canvas.getByRole("link", { name: "Marketplace" }).focus();
    await expectExpanded("Marketplace");

    await userEvent.click(canvas.getByRole("button", { name: "Search" }));
    await expect(openSearch).toHaveBeenCalledOnce();
    await userEvent.click(canvas.getByRole("button", { name: "More" }));
    await expect(toggleMore).toHaveBeenCalledOnce();
  },
};

export const Connecting: Story = {
  args: {
    children: <MainNavigationView disabled inbox={0} onNavigate={fn()} onSearch={fn()} />,
  },
};
