import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { expect, fn } from "storybook/test";

import {
  ActivityPartView,
  AnalyticsView,
  NothingSpentView,
  PriciestMissionView,
  SpendingBarPart,
  SpendingRowView,
  SpendingView,
} from "../../src/screens/analytics-view";
import { Row } from "../../src/ui/list";

const openPriciest = fn();

const meta = {
  title: "Screens/Analytics",
  component: AnalyticsView,
  args: {
    part: "spending",
    onPart: fn(),
    children: (
      <SpendingView
        cost={42.5}
        missions={31}
        since="2026-10-01T08:00:00.000Z"
        bar={[
          <SpendingBarPart key="reply" kind="reply" ratio={0.8} />,
          <SpendingBarPart key="delegation" kind="delegation" ratio={0.15} />,
          <SpendingBarPart key="title" kind="title" ratio={0.05} />,
        ]}
        averageMission={1.37}
        favoriteModel="Claude Opus 4.5"
        favoriteModelShare={0.72}
        cacheShare={0.91}
        outputTokens={1204500}
        pages={1800}
        priciest={
          <PriciestMissionView name="Fix the scaling test" cost={6.2} onPress={openPriciest} />
        }
      >
        {[
          <SpendingRowView key="reply" kind="reply" count={412} cost={34} />,
          <SpendingRowView key="delegation" kind="delegation" count={1} cost={6.4} />,
          <SpendingRowView key="title" kind="title" count={31} cost={0.004} />,
          <SpendingRowView key="draft" kind="draft" count={0} cost={0} />,
        ]}
      </SpendingView>
    ),
  },
} satisfies Meta<typeof AnalyticsView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Spending: Story = {
  play: async ({ args, canvas, userEvent }) => {
    await expect(canvas.getByText("$42.50")).toBeVisible();
    await expect(canvas.getByText("<$0.01")).toBeInTheDocument();
    await userEvent.click(canvas.getByRole("button", { name: /Priciest mission/ }));
    await expect(openPriciest).toHaveBeenCalled();
    await userEvent.click(canvas.getByText("Activity"));
    await expect(args.onPart).toHaveBeenCalledWith("activity");
  },
};

export const FreeSoFar: Story = {
  args: {
    children: (
      <SpendingView
        cost={0}
        missions={1}
        since={null}
        bar={null}
        averageMission={null}
        cacheShare={null}
        outputTokens={0}
        pages={0}
      >
        <SpendingRowView kind="reply" count={0} cost={0} />
      </SpendingView>
    ),
  },
};

export const NothingSpent: Story = { args: { children: <NothingSpentView /> } };

export const Activity: Story = {
  args: {
    part: "activity",
    children: (
      <ActivityPartView>
        <Row title="Missions" value="12" />
      </ActivityPartView>
    ),
  },
};
