import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, screen, userEvent } from "storybook/test";

import {
  AiReviewCardView,
  ReviewApprovalView,
  ReviewFindingsView,
  ReviewNoticeView,
  ReviewProgressView,
  ReviewSummaryView,
} from "../../../../src/renderer/pages/contributions/ui/AiReviewCardView";
import {
  FindingRowView,
  FindingStatusView,
} from "../../../../src/renderer/pages/contributions/ui/FindingView";
import { PersonAvatar } from "../../../../src/renderer/pages/contributions/ui/item-parts";

const stop = fn();
const allow = fn();
const again = fn();
const publish = fn();
const clear = fn();

const meta = {
  title: "Contributions/AI review card",
  component: AiReviewCardView,
  decorators: [
    (Story) => (
      <div className="w-2xl max-w-full">
        <Story />
      </div>
    ),
  ],
  args: {
    agent: "Reviewer",
    agentIcon: <PersonAvatar name="Reviewer" />,
    verb: "reviewed",
    commit: "4be91d2",
    timestamp: "2026-03-10T11:56:00Z",
    now: Date.parse("2026-03-10T12:00:00Z"),
    onAgain: again,
    children: (
      <>
        <ReviewSummaryView text="Makes **System** the default theme. The main problem is in Settings." />
        <ReviewFindingsView
          heading="2 problems"
          selectable={2}
          selected={1}
          sendMenu={null}
          forgeName="GitHub"
          onSelectAll={fn()}
          onClear={clear}
          onFix={fn()}
          onPublish={publish}
        >
          <FindingRowView
            severity="major"
            title="Choosing System doesn’t update the page"
            place="src/settings/ThemeSetting.tsx:23"
            status={<FindingStatusView>Confirmed</FindingStatusView>}
            open={false}
            selected
            onOpenChange={fn()}
            onSelectedChange={fn()}
            onShowPlace={fn()}
          >
            {null}
          </FindingRowView>
          <FindingRowView
            severity="minor"
            title="No test changes the computer’s theme"
            place="src/theme.test.ts:31"
            status={<FindingStatusView>Not checked</FindingStatusView>}
            open={false}
            onOpenChange={fn()}
            onSelectedChange={fn()}
            onShowPlace={fn()}
          >
            {null}
          </FindingRowView>
        </ReviewFindingsView>
      </>
    ),
  },
} satisfies Meta<typeof AiReviewCardView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Findings: Story = {
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Publish 1 on GitHub…" }));
    await expect(publish).toHaveBeenCalledOnce();
    await userEvent.click(canvas.getByRole("button", { name: "Clear" }));
    await expect(clear).toHaveBeenCalledOnce();
    await userEvent.click(canvas.getByRole("button", { name: "More actions for this review" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Review again…" }));
    await expect(again).toHaveBeenCalledOnce();
  },
};

export const Running: Story = {
  args: {
    verb: "is reading the changes",
    commit: undefined,
    timestamp: undefined,
    onAgain: undefined,
    children: (
      <ReviewProgressView activity="Grep apply" elapsed="1m 40s" stopping={false} onStop={stop} />
    ),
  },
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Stop" }));
    await expect(stop).toHaveBeenCalledOnce();
  },
};

export const NeedsApproval: Story = {
  args: {
    verb: "is reading the changes",
    commit: undefined,
    timestamp: undefined,
    onAgain: undefined,
    children: (
      <ReviewApprovalView
        tool="Bash"
        detail="bun install --frozen-lockfile"
        reason="It downloads packages."
        busy={false}
        onAllow={allow}
        onDeny={fn()}
      />
    ),
  },
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Allow once" }));
    await expect(allow).toHaveBeenCalledOnce();
  },
};

export const OutOfDate: Story = {
  args: {
    outdated: true,
    children: (
      <ReviewNoticeView action="Review again" onAction={fn()}>
        New commits arrived. Some lines may have moved.
      </ReviewNoticeView>
    ),
  },
};

export const FromAFork: Story = {
  args: {
    children: (
      <ReviewSummaryView
        text="**No problems found.** Reads the three changed files."
        readOnlyNote="This comes from a fork, so Reviewer read the code without running it."
      />
    ),
  },
};

export const Failed: Story = {
  args: {
    verb: "didn’t finish",
    commit: undefined,
    onAgain: undefined,
    children: (
      <ReviewNoticeView problem action="Start again" onAction={fn()}>
        The review took longer than 30 minutes, so Chef stopped it.
      </ReviewNoticeView>
    ),
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("alert")).toBeVisible();
  },
};
