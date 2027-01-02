import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent, waitFor } from "storybook/test";

import { PageIconView } from "../../src/renderer/app/pages-view";
import { PageTabPanelView, PageTabView } from "../../src/renderer/app/PageTabsView";
import { TabStrip } from "../../src/renderer/shared/ui/tab-strip";

const tabs = ["home", "scroll", "settings"];

const meta = {
  title: "App/Page tabs",
  component: PageTabView,
  subcomponents: { PageTabPanelView },
  args: {
    tabs,
    tabId: "scroll",
    title: "Fix the sidebar scroll",
    active: true,
    icon: <PageIconView page="mission" />,
    draggable: true,
    onShow: fn(),
    onClose: fn(),
    onReorderKeyDown: fn(),
  },
  render: (args) => (
    <div className="w-lg">
      <TabStrip label="Open pages">
        <PageTabView
          {...args}
          tabId="home"
          title="New mission"
          active={false}
          icon={<PageIconView page="home" />}
        />
        <PageTabView {...args} />
        <PageTabView
          {...args}
          tabId="settings"
          title="Settings"
          active={false}
          icon={<PageIconView page="settings" />}
        />
      </TabStrip>
      <PageTabPanelView tabId="home" active={false}>
        <p className="p-4 text-body">What should Chef work on?</p>
      </PageTabPanelView>
      <PageTabPanelView tabId="scroll" active>
        <p className="p-4 text-body">The sidebar keeps its place now.</p>
      </PageTabPanelView>
      <PageTabPanelView tabId="settings" active={false}>
        <p className="p-4 text-body">General</p>
      </PageTabPanelView>
    </div>
  ),
} satisfies Meta<typeof PageTabView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Several: Story = {
  play: async ({ args, canvas }) => {
    await userEvent.click(canvas.getByRole("tab", { name: "Fix the sidebar scroll" }));
    await userEvent.keyboard("{ArrowRight}");
    await expect(args.onShow).toHaveBeenLastCalledWith("settings");
    await waitFor(() => expect(canvas.getByRole("tab", { name: "Settings" })).toHaveFocus());

    canvas.getByRole("button", { name: "Close tab: New mission" }).focus();
    await userEvent.keyboard("{Enter}");
    await expect(args.onClose).toHaveBeenCalledWith(["home"]);
  },
};

export const Only: Story = {
  args: { tabs: ["scroll"] },
  render: (args) => (
    <TabStrip label="Open pages">
      <PageTabView {...args} />
    </TabStrip>
  ),
  play: async ({ canvas }) => {
    await expect(canvas.queryByRole("button")).toBeNull();
  },
};
