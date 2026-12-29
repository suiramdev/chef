import { SidebarProvider } from "@chef/ui/components/sidebar";
import { IconPuzzle } from "@pixilui/icons/react/puzzle";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent } from "storybook/test";

import {
  ChefHeaderView,
  MainNavigationView,
  MoreNavigationView,
  MorePageLinkView,
  NavigationView,
  PageLinkView,
} from "../../src/renderer/app/NavigationView";

const toggleMore = fn();

const meta = {
  title: "App/Navigation",
  component: NavigationView,
  subcomponents: {
    ChefHeaderView,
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
      <MainNavigationView
        disabled={false}
        current="contributions"
        updates={2}
        onNavigate={fn()}
        pages={
          <>
            <PageLinkView
              title="Time tracker"
              path="/plugins/time-tracker/today"
              icon={<IconPuzzle aria-hidden="true" className="size-4 shrink-0" />}
              active={false}
              onNavigate={fn()}
            />
            <MoreNavigationView open onOpenChange={toggleMore} onNavigate={fn()}>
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

    await expect(canvas.getByText("Updates available:")).toBeInTheDocument();
    await userEvent.click(canvas.getByRole("button", { name: "More" }));
    await expect(toggleMore).toHaveBeenCalledOnce();
  },
};

export const Connecting: Story = {
  args: {
    children: (
      <MainNavigationView
        disabled
        updates={0}
        onNavigate={fn()}
        pages={<MoreNavigationView open={false} onOpenChange={fn()} onNavigate={fn()} />}
      />
    ),
  },
};
