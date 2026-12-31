import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, screen, userEvent } from "storybook/test";

import {
  GuideChangeView,
  GuideHeaderView,
  GuideLoadingView,
  GuideMenuItemView,
  GuideMenuView,
  GuideNoticeView,
  GuideQuestionsView,
  GuideQuestionView,
  GuideSectionLoadingView,
  GuideSectionView,
  GuideStepView,
  GuideTextView,
  UnexplainedFileView,
  UnexplainedView,
} from "../../../../src/renderer/pages/contributions/ui/GuideView";

const ask = fn();
const showStep = fn();
const showFile = fn();

const meta = {
  title: "Contributions/Guide",
  component: GuideSectionView,
  decorators: [
    (Story) => (
      <div className="w-3xl max-w-full">
        <Story />
      </div>
    ),
  ],
  args: {
    id: "section",
    number: 2,
    title: "System becomes the default",
    read: false,
    onReadChange: fn(),
    children: (
      <>
        <GuideTextView text="`initialTheme` decides which theme a page starts with." />
        <GuideChangeView path="src/theme.ts" lines="lines 12–15" onShowFile={showFile}>
          <GuideTextView text="The lines of this section." />
        </GuideChangeView>
        <GuideQuestionsView
          title="System becomes the default"
          question="Why not Light?"
          questionLimit={2000}
          busy={false}
          disabled={false}
          onQuestionChange={fn()}
          onAsk={ask}
        >
          <GuideQuestionView question="Who calls it?" answer="Only `main.ts` does." error={null} />
          <GuideQuestionView question="Is it tested?" answer={null} error={null} />
          <GuideQuestionView
            question="Does it run twice?"
            answer={null}
            error="The model provider didn’t answer."
          />
        </GuideQuestionsView>
      </>
    ),
  },
} satisfies Meta<typeof GuideSectionView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Section: Story = {
  play: async ({ args, canvas }) => {
    await userEvent.click(
      canvas.getByRole("checkbox", { name: "Read System becomes the default" }),
    );

    await expect(args.onReadChange).toHaveBeenCalled();
    await userEvent.click(canvas.getByRole("button", { name: "Show in All files" }));
    await expect(showFile).toHaveBeenCalledOnce();
    await userEvent.click(canvas.getByRole("textbox"));
    await userEvent.keyboard("{Enter}");
    await expect(ask).toHaveBeenCalledOnce();
  },
};

export const Writing: Story = {
  args: { onReadChange: undefined, children: <GuideSectionLoadingView writing /> },
};

export const Waiting: Story = {
  args: { onReadChange: undefined, children: <GuideSectionLoadingView writing={false} /> },
};

export const NotExplained: Story = {
  args: {
    title: "Not explained",
    onReadChange: undefined,
    children: (
      <UnexplainedView>
        <UnexplainedFileView path="bun.lock" additions={212} deletions={180} onShow={fn()} />
        <UnexplainedFileView path="routes.gen.ts" additions={9} deletions={9} onShow={fn()} />
      </UnexplainedView>
    ),
  },
};

export const Header: Story = {
  render: () => (
    <GuideHeaderView
      commit="4be91d2"
      timestamp="2026-03-10T11:54:00Z"
      now={Date.parse("2026-03-10T12:00:00Z")}
      outdated
      onAgain={fn()}
    >
      <GuideNoticeView action="Update it" onAction={fn()}>
        New commits arrived. Updating keeps the sections whose code didn’t change.
      </GuideNoticeView>
    </GuideHeaderView>
  ),
};

export const Progress: Story = {
  render: () => (
    <GuideNoticeView busy action="Stop" onAction={fn()}>
      Writing section 3 of 5…
    </GuideNoticeView>
  ),
};

export const Failed: Story = {
  render: () => (
    <GuideNoticeView problem action="Continue" onAction={fn()}>
      The model provider didn’t answer.
    </GuideNoticeView>
  ),
};

export const Loading: Story = { render: () => <GuideLoadingView /> };

export const Steps: Story = {
  render: () => (
    <ul className="w-58">
      <GuideStepView number={1} title="What this changes" files="3 files" read onShow={fn()} />
      <GuideStepView
        number={2}
        title="System becomes the default"
        files="theme.ts"
        current
        onShow={showStep}
      />
      <GuideStepView number={3} title="Tests" waiting onShow={fn()} />
    </ul>
  ),
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: /System becomes the default/ }));
    await expect(showStep).toHaveBeenCalledOnce();
    await expect(canvas.getByRole("button", { name: /Tests/ })).toBeDisabled();
  },
};

export const Menu: Story = {
  render: () => (
    <GuideMenuView caption="1 of 2 read">
      <GuideMenuItemView number={1} title="What this changes" read onShow={fn()} />
      <GuideMenuItemView number={2} title="Tests" waiting onShow={fn()} />
    </GuideMenuView>
  ),
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: /Sections/ }));
    await expect(
      await screen.findByRole("menuitem", { name: /1\. What this changes/ }),
    ).toBeInTheDocument();
  },
};
