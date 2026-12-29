import { SelectItem } from "@chef/ui/components/select";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fireEvent, fn, screen, userEvent } from "storybook/test";

import {
  ActivityOverviewView,
  ActivityHeatmapView,
  DeltaView,
  HeatmapDayView,
  HeatmapMonthView,
  HeatmapWeekView,
  PeriodSelectView,
  ProjectSelectView,
  StatNoteView,
  StatsView,
  StatView,
} from "../../../../src/renderer/widgets/activity-overview/ui/ActivityOverviewView";

const changePeriod = fn();

const months = (
  <>
    <HeatmapMonthView label="Mar" />
    {Array.from({ length: 17 }, (_, week) => (
      <HeatmapMonthView key={week} label={week === 7 ? "May" : undefined} />
    ))}
  </>
);

const levels = [0, 1, 2, 3, 4] as const;

const weeks = Array.from({ length: 18 }, (_, week) => (
  <HeatmapWeekView key={week}>
    {Array.from({ length: 7 }, (_day, day) => {
      const level = levels[(week * 3 + day * 2) % 5];

      return (
        <HeatmapDayView
          key={day}
          date={new Date(Date.UTC(2026, 2, 2 + week * 7 + day)).toISOString().slice(0, 10)}
          prompts={(level ?? 0) * 2}
          level={level}
        />
      );
    })}
  </HeatmapWeekView>
));

const meta = {
  title: "Activity/Overview",
  component: ActivityOverviewView,
  parameters: { layout: "fullscreen" },
  args: {
    loading: false,
    onRetry: fn(),
    filters: (
      <>
        <PeriodSelectView period="week" onPeriodChange={changePeriod} />
        <ProjectSelectView value="all" label="All projects" onValueChange={fn()}>
          <SelectItem value="all">All projects</SelectItem>
          <SelectItem value="kitchen">Kitchen</SelectItem>
        </ProjectSelectView>
      </>
    ),
    stats: (
      <>
        <StatView label="Missions started" value="12">
          <DeltaView direction="up" amount="3" period="week" />
        </StatView>
        <StatView label="Prompts sent" value="184">
          <DeltaView direction="down" amount="21" period="week" />
        </StatView>
        <StatView label="Agent time" value="6h 12m">
          <DeltaView direction="same" amount="0m" period="week" />
        </StatView>
        <StatView label="Spend" value="$4.80">
          <DeltaView direction="up" amount="$1.10" directionIsNeutral period="week" />
        </StatView>
      </>
    ),
    children: (
      <>
        <ActivityHeatmapView weeks={18} total={498} months={months}>
          {weeks}
        </ActivityHeatmapView>
        <StatsView>
          <StatView label="Current streak" value="3 days">
            <StatNoteView>Since Mar 7</StatNoteView>
          </StatView>
          <StatView label="Most active day" value="—">
            <StatNoteView>No prompts yet</StatNoteView>
          </StatView>
        </StatsView>
      </>
    ),
  },
} satisfies Meta<typeof ActivityOverviewView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Ready: Story = {
  play: async ({ canvas, canvasElement }) => {
    const day = canvasElement.querySelector("[data-date='2026-03-04']")!;

    fireEvent.pointerOver(day);
    await expect(canvas.getByText("8 prompts on Wed, Mar 4")).toBeVisible();
    await userEvent.click(canvas.getByRole("combobox", { name: "Period" }));
    await userEvent.click(await screen.findByRole("option", { name: "This month" }));
    await expect(changePeriod).toHaveBeenCalledWith("month");
  },
};

export const Loading: Story = {
  args: {
    loading: true,
    stats: (
      <>
        <StatView label="Missions started" />
        <StatView label="Prompts sent" />
        <StatView label="Agent time" />
        <StatView label="Spend" />
      </>
    ),
    children: undefined,
  },
};

export const Failed: Story = {
  args: { error: "Couldn’t refresh your activity. Showing the last numbers." },
  play: async ({ args, canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Retry" }));
    await expect(args.onRetry).toHaveBeenCalledOnce();
  },
};

export const Compact: Story = {
  args: { compact: true },
  decorators: [
    (Story) => (
      <div className="w-80">
        <Story />
      </div>
    ),
  ],
};

export const NoPrompts: Story = {
  args: {
    children: (
      <ActivityHeatmapView weeks={18} total={0} recipient=" to Dev" months={months}>
        {Array.from({ length: 18 }, (_, week) => (
          <HeatmapWeekView key={week}>
            {levels.map((day) => (
              <HeatmapDayView key={day} date={`2026-03-0${day + 2}`} />
            ))}
            <HeatmapDayView />
            <HeatmapDayView />
          </HeatmapWeekView>
        ))}
      </ActivityHeatmapView>
    ),
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByText("No prompts to Dev in the last 18 weeks yet")).toBeVisible();
  },
};
