import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, screen, userEvent } from "storybook/test";

import {
  AddedPart,
  DaemonSafeModeNoticeView,
  OverriddenPart,
  PluginChangesView,
  PluginProblem,
  SafeModeNoticeView,
} from "../../../../src/renderer/pages/marketplace/ui/PluginChangesView";

const meta = {
  title: "Marketplace/Plug-in changes",
  component: PluginChangesView,
  args: { name: "Focus timer", changes: true, problem: undefined, onClose: fn() },
} satisfies Meta<typeof PluginChangesView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Changes: Story = {
  args: {
    children: (
      <>
        <AddedPart sharedWith={undefined}>Page: Focus</AddedPart>
        <AddedPart sharedWith="Compact header">Replaces the home page</AddedPart>
        <OverriddenPart
          address="app/widgets/sidebar/ui/Sidebar#footer"
          status="on"
          sharedWith={undefined}
        />
        <OverriddenPart
          address="app/pages/mission/ui/MissionHeader"
          status="on"
          sharedWith="Compact header"
        />
        <OverriddenPart
          address="app/pages/home/ui/Greeting"
          status="missing"
          sharedWith={undefined}
        />
        <OverriddenPart
          address="app/widgets/composer/ui/SendButton"
          status="changed"
          sharedWith={undefined}
        />
      </>
    ),
  },
  play: async ({ args }) => {
    await expect(await screen.findByText("Also changed by Compact header.")).toBeInTheDocument();
    await expect(screen.getByText("Also replaced by Compact header.")).toBeInTheDocument();
    await expect(screen.getByText("Not in this Chef")).toBeInTheDocument();
    await expect(screen.getByText("Changed in Chef")).toBeInTheDocument();
    await userEvent.keyboard("{Escape}");
    await expect(args.onClose).toHaveBeenCalledOnce();
  },
};

export const Nothing: Story = { args: { changes: false } };

export const Broken: Story = {
  args: { changes: false, problem: "Its interface stopped with an error." },
};

export const ProblemInAList: Story = {
  render: () => <PluginProblem>2 of its changes are off in this Chef</PluginProblem>,
};

const leave = fn();

export const SafeMode: Story = {
  render: () => <SafeModeNoticeView reason="requested" daemonOff onLeave={leave} />,
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Leave safe mode" }));
    await expect(leave).toHaveBeenCalledOnce();
  },
};

export const SafeModeInTheInterface: Story = {
  render: () => <SafeModeNoticeView reason="requested" daemonOff={false} onLeave={leave} />,
};

export const SafeModeAfterAFailedStart: Story = {
  render: () => <SafeModeNoticeView reason="failed-start" daemonOff onLeave={leave} />,
};

const start = fn();

export const ServiceSafeMode: Story = {
  render: () => (
    <DaemonSafeModeNoticeView
      reason="failed-start"
      plugin="Focus timer"
      starting={false}
      onStart={start}
    />
  ),
};

export const ServiceStarting: Story = {
  render: () => (
    <DaemonSafeModeNoticeView reason="requested" plugin={null} starting onStart={start} />
  ),
};
