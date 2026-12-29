import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent } from "storybook/test";

import {
  ContributionsPageView,
  ItemTabsPanelView,
  LoadingItemsView,
  NewRequestView,
  NoItemsView,
  NoMatchView,
  NoRepositoriesView,
  ProblemView,
} from "../../../../src/renderer/pages/contributions/ui/ContributionsPageView";
import { ItemFiltersView } from "../../../../src/renderer/pages/contributions/ui/ItemFiltersView";
import {
  ItemListView,
  ItemRowsView,
} from "../../../../src/renderer/pages/contributions/ui/ItemListView";
import { ItemRowView } from "../../../../src/renderer/pages/contributions/ui/ItemRowView";

const changeKind = fn();
const changeQuery = fn();
const enterList = fn();
const clear = fn();
const showAll = fn();

const filters = (
  <ItemFiltersView
    involving
    state="open"
    repository={null}
    chosenLabels={[]}
    onInvolvingChange={fn()}
    onStateChange={fn()}
    onRepositoryChange={fn()}
    onLabelsClear={fn()}
  />
);

const meta = {
  title: "Contributions/Contributions page",
  component: ContributionsPageView,
  parameters: { layout: "fullscreen" },
  decorators: [
    (Story) => (
      <div className="flex h-svh">
        <Story />
      </div>
    ),
  ],
  args: {
    loading: false,
    updated: "3m ago",
    newRequest: <NewRequestView request="pull request" />,
    onRefresh: fn(),
    children: (
      <ItemTabsPanelView
        kind="pull-request"
        requestsLabel="Pull requests"
        requests={1}
        issues={4}
        filters={filters}
        query="side"
        onKindChange={changeKind}
        onQueryChange={changeQuery}
        onEnterList={enterList}
      >
        <ItemListView>
          <ItemRowsView label="Pull requests">
            <ItemRowView
              itemId="github:github.com:kitchen-dev/api:pull-request:42"
              title="Keep the sidebar in place"
              stateLabel="Open pull request"
              kind="pull-request"
              state="open"
              provider="github"
              reference="kitchen-dev/api#42"
              created="2026-03-08T12:00:00Z"
              updated="2026-03-10T09:00:00Z"
              now={Date.parse("2026-03-10T12:00:00Z")}
              focusable
              onOpen={fn()}
            />
          </ItemRowsView>
        </ItemListView>
      </ItemTabsPanelView>
    ),
  },
} satisfies Meta<typeof ContributionsPageView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Items: Story = {
  play: async ({ args, canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Refresh contributions" }));
    await expect(args.onRefresh).toHaveBeenCalledOnce();
    await userEvent.click(canvas.getByRole("tab", { name: /Issues/ }));
    await expect(changeKind).toHaveBeenCalledWith("issue");

    canvas.getByRole("searchbox").focus();
    await userEvent.keyboard("{ArrowDown}");
    await expect(enterList).toHaveBeenCalledOnce();
    await userEvent.keyboard("{Escape}");
    await expect(changeQuery).toHaveBeenCalledWith("");
  },
};

export const Loading: Story = {
  args: {
    loading: true,
    updated: undefined,
    children: (
      <ItemTabsPanelView
        kind="pull-request"
        requestsLabel="Pull requests"
        filters={filters}
        query=""
        onKindChange={fn()}
        onQueryChange={fn()}
        onEnterList={fn()}
      >
        <LoadingItemsView />
      </ItemTabsPanelView>
    ),
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("button", { name: "Refresh contributions" })).toBeDisabled();
    await expect(canvas.getByRole("status")).toHaveTextContent("Loading…");
  },
};

export const RefreshFailed: Story = {
  args: { error: "Couldn’t refresh. Showing the last results." },
  play: async ({ args, canvas }) => {
    await expect(canvas.getByRole("alert")).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: "Retry" }));
    await expect(args.onRefresh).toHaveBeenCalledOnce();
  },
};

export const Problems: Story = {
  args: {
    problems: (
      <>
        <ProblemView
          hostname="github.com"
          reason="sign-in"
          message="Sign in to read its pull requests and issues."
        />
        <ProblemView
          hostname="gitlab.com"
          reason="missing-cli"
          message="Install the GitLab CLI to read gitlab.com."
        />
        <ProblemView
          hostname="git.kitchen.dev"
          reason="failed"
          message="git.kitchen.dev took too long to answer."
        />
      </>
    ),
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByText("You’re signed out of github.com")).toBeVisible();
    await expect(canvas.getByRole("link", { name: "Sign in" })).toBeVisible();
    await expect(canvas.getByRole("link", { name: "Open settings" })).toBeVisible();
  },
};

export const NoRepositories: Story = {
  args: { newRequest: undefined, children: <NoRepositoriesView /> },
};

export const NothingInvolvesYou: Story = {
  args: {
    children: (
      <NoItemsView
        kind="pull-request"
        noun="pull requests"
        state="open"
        involving
        newRequest={<NewRequestView size="sm" request="pull request" />}
        onShowAll={showAll}
      />
    ),
  },
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Show all open" }));
    await expect(showAll).toHaveBeenCalledOnce();
  },
};

export const NoClosedIssues: Story = {
  args: {
    children: (
      <NoItemsView kind="issue" noun="issues" state="closed" involving={false} onShowAll={fn()} />
    ),
  },
};

export const NothingMatchesSearch: Story = {
  args: {
    children: <NoMatchView search="sidebar" noun="issues" onlySearch onClear={clear} />,
  },
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Clear filter" }));
    await expect(clear).toHaveBeenCalledOnce();
  },
};

export const NothingMatchesFilters: Story = {
  args: {
    children: <NoMatchView search="" noun="issues" onlySearch={false} onClear={fn()} />,
  },
};
