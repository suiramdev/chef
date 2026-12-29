import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { expect, fn } from "storybook/test";

import {
  ContributionFiltersView,
  ContributionGroupView,
  ContributionRowView,
  ContributionsView,
  ForgeProblemView,
  NoContributionsView,
} from "../../../src/screens/tabs/contributions-view";
import { Loading } from "../../../src/ui/feedback";

const openItem = fn();
const toggleClosed = fn();
const clear = fn();
const fix = fn();

const filters = (
  <ContributionFiltersView
    involving
    closed={false}
    repository={null}
    labels={0}
    onServer={fn()}
    onInvolving={fn()}
    onClosed={toggleClosed}
    onRepository={fn()}
    onLabels={fn()}
  />
);

const meta = {
  title: "Screens/Contributions",
  component: ContributionsView,
  args: {
    kind: "pull-request",
    requests: "Pull requests",
    requestCount: 2,
    issueCount: 5,
    noun: "pull requests",
    query: null,
    newLabel: "New pull request",
    onNew: fn(),
    onKind: fn(),
    onQuery: fn(),
    onSearch: fn(),
    onRefresh: fn(),
    filters,
    children: [
      <ContributionGroupView key="waiting" title="Needs your review" count={1}>
        <ContributionRowView
          icon="pull-request"
          tone="added"
          state="Open"
          title="Scale every ingredient when the servings change"
          repository="chef/recipes"
          reference="#128"
          author="marius"
          notes="Approved · 3 comments"
          updated="2h"
          checks="success"
          onPress={openItem}
        />
      </ContributionGroupView>,
      <ContributionGroupView key="yours" title="Yours" count={1}>
        <ContributionRowView
          icon="pull-request"
          tone="mutedForeground"
          state="Draft"
          title="Import recipes from a link"
          repository="chef/recipes"
          reference="#131"
          author="romain"
          notes="Conflicts"
          conflicting
          updated="1d"
          checks="failure"
          onPress={fn()}
        />
      </ContributionGroupView>,
    ],
  },
} satisfies Meta<typeof ContributionsView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const PullRequests: Story = {
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: /Open\. Scale every ingredient/ }));
    await expect(openItem).toHaveBeenCalled();
    await userEvent.click(canvas.getByRole("button", { name: "Closed" }));
    await expect(toggleClosed).toHaveBeenCalled();
    await userEvent.click(canvas.getByText("Issues 5"));
    await expect(args.onKind).toHaveBeenCalledWith("issue");
  },
};

export const Searching: Story = {
  args: {
    query: "soup",
    filters: (
      <ContributionFiltersView
        server="Studio"
        involving={false}
        closed
        repository="recipes"
        labels={2}
        onServer={fn()}
        onInvolving={fn()}
        onClosed={fn()}
        onRepository={fn()}
        onLabels={fn()}
      />
    ),
    children: (
      <NoContributionsView
        kind="pull-request"
        noun="pull requests"
        narrowed
        repositories={2}
        state="closed"
        onClear={clear}
      />
    ),
  },
  play: async ({ canvas, userEvent }) => {
    await expect(canvas.getByRole("textbox", { name: "Search pull requests" })).toHaveFocus();
    await userEvent.click(canvas.getByRole("button", { name: "Clear filters" }));
    await expect(clear).toHaveBeenCalled();
  },
};

export const SignedOut: Story = {
  args: {
    problems: (
      <ForgeProblemView
        server="Studio"
        hostname="github.com"
        reason="sign-in"
        message="Run gh auth login on Studio."
        onFix={fix}
      />
    ),
  },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Fix" }));
    await expect(fix).toHaveBeenCalled();
  },
};

export const LoadingItems: Story = {
  args: {
    requestCount: undefined,
    issueCount: undefined,
    onNew: undefined,
    children: <Loading label="Loading pull requests" />,
  },
};

export const NoOpenIssues: Story = {
  args: {
    kind: "issue",
    noun: "issues",
    issueCount: 0,
    children: (
      <NoContributionsView
        kind="issue"
        noun="issues"
        narrowed={false}
        repositories={2}
        state="open"
        onClear={fn()}
      />
    ),
  },
};

export const NoRepository: Story = {
  args: {
    requestCount: 0,
    issueCount: 0,
    onNew: undefined,
    children: (
      <NoContributionsView
        kind="pull-request"
        noun="pull requests"
        narrowed={false}
        repositories={0}
        state="open"
        onClear={fn()}
      />
    ),
  },
};
