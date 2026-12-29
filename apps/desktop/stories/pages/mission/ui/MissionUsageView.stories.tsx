import { Popover, PopoverContent, PopoverTrigger } from "@chef/ui/components/popover";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, screen, userEvent, waitFor } from "storybook/test";

import {
  MissionCostButtonView,
  MissionUsageDetailsView,
  ModelCostView,
  ModelShareView,
} from "../../../../src/renderer/pages/mission/ui/MissionUsageView";

const openUsage = fn();

const meta = {
  title: "Mission/Usage",
  component: MissionUsageDetailsView,
  subcomponents: { MissionCostButtonView, ModelCostView, ModelShareView },
  decorators: [
    (Story) => (
      <Popover defaultOpen>
        <PopoverTrigger>Mission</PopoverTrigger>
        <PopoverContent className="w-84">
          <Story />
        </PopoverContent>
      </Popover>
    ),
  ],
  args: {
    cost: 1.2345,
    state: null,
    shares: (
      <>
        <ModelShareView order={0} share={0.8} />
        <ModelShareView order={1} share={0.2} />
      </>
    ),
    children: (
      <>
        <ModelCostView
          model="opus"
          name="Opus"
          order={0}
          share={0.8}
          showShare
          cost={0.9876}
          partial={false}
        />
        <ModelCostView
          model="haiku"
          name="Haiku"
          order={1}
          share={0.2}
          showShare
          cost={0.2469}
          partial
        />
      </>
    ),
    inputTokens: 12400,
    outputTokens: 3100,
    cacheReadTokens: 88000,
    cacheWriteTokens: null,
    durationMs: 64000,
    apiDurationMs: 820,
    reportedQueries: 4,
    queryCount: 4,
    runCount: 2,
    tokensPartial: false,
    onBack: fn(),
  },
} satisfies Meta<typeof MissionUsageDetailsView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Complete: Story = {
  play: async ({ args }) => {
    const back = await screen.findByRole("button", { name: "Back to mission details" });

    await waitFor(() => expect(back).toHaveFocus());
    await userEvent.click(screen.getByRole("button", { name: "More info" }));
    await expect(await screen.findByText("Cache write tokens")).toBeInTheDocument();
    await userEvent.click(back);
    await expect(args.onBack).toHaveBeenCalledOnce();
  },
};

export const Loading: Story = { args: { state: "Loading" } };

export const Stale: Story = {
  args: { state: "Stale" },
  play: async () => {
    await expect(
      await screen.findByText("History could not sync. Showing last reported usage."),
    ).toBeInTheDocument();
  },
};

export const Partial: Story = { args: { state: "Partial", tokensPartial: true, queryCount: 6 } };

export const NoCost: Story = {
  args: { cost: null, state: "Partial", shares: undefined, children: undefined },
};

export const CostButton: Story = {
  render: () => (
    <div className="flex flex-col items-start gap-2">
      <MissionCostButtonView cost={1.2345} state={null} onClick={openUsage} />
      <MissionCostButtonView cost={0.00001} state="Partial" onClick={fn()} />
      <MissionCostButtonView cost={null} state="Stale" onClick={fn()} />
      <MissionCostButtonView cost={null} state="Loading" onClick={fn()} />
    </div>
  ),
  play: async () => {
    const cost = await screen.findByRole("button", { name: "Mission usage: $1.2345" });

    await waitFor(() => expect(cost).toBeVisible());
    await userEvent.click(cost);
    await expect(openUsage).toHaveBeenCalledOnce();
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Mission usage: loading" })).toBeVisible(),
    );
  },
};
