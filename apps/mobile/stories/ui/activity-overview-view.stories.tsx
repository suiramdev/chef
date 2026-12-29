import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { expect, fn } from "storybook/test";

import {
  ActivityOverviewView,
  ActivityStatView,
  HeatmapDayView,
  HeatmapGapView,
  HeatmapWeekView,
} from "../../src/ui/activity-overview-view";
import { Row } from "../../src/ui/list";

const pickDay = fn();

const meta = {
  title: "UI/Activity overview",
  component: ActivityOverviewView,
  args: {
    period: "week",
    onPeriod: fn(),
    title: "Last 3 weeks",
    summary: "24 prompts",
    stats: (
      <>
        <ActivityStatView label="Missions" value="6" change="2 more than last week" />
        <ActivityStatView label="Prompts" value="24" change="Same as last week" />
        <ActivityStatView label="Agent time" value="3h 20m" change="40m less than last week" />
        <ActivityStatView label="Spend" value="$4.10" change="$1.00 more than last week" />
      </>
    ),
    map: (
      <>
        <HeatmapWeekView>
          <HeatmapGapView />
          <HeatmapDayView label="Mar 3, 0 prompts" level={0} onPress={fn()} />
          <HeatmapDayView label="Mar 4, 2 prompts" level={1} onPress={pickDay} />
        </HeatmapWeekView>
        <HeatmapWeekView>
          <HeatmapDayView label="Mar 9, 4 prompts" level={2} onPress={fn()} />
          <HeatmapDayView label="Mar 10, 8 prompts" level={3} picked onPress={fn()} />
          <HeatmapDayView label="Mar 11, 10 prompts" level={4} onPress={fn()} />
        </HeatmapWeekView>
        <HeatmapWeekView>
          <HeatmapDayView label="Mar 16, 0 prompts" level={0} onPress={fn()} />
          <HeatmapGapView />
          <HeatmapGapView />
        </HeatmapWeekView>
      </>
    ),
    children: (
      <>
        <Row title="Current streak" value="3 days" />
        <Row title="Most active day" value="Tuesday" />
      </>
    ),
  },
} satisfies Meta<typeof ActivityOverviewView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Week: Story = {
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "This month" }));
    await expect(args.onPeriod).toHaveBeenCalledWith("month");
    await userEvent.click(canvas.getByLabelText("Mar 4, 2 prompts"));
    await expect(pickDay).toHaveBeenCalled();
  },
};

export const Month: Story = { args: { period: "month" } };
