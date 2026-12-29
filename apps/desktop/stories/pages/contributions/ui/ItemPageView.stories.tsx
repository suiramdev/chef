import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent } from "storybook/test";

import {
  IssueContentView,
  IssueMetaView,
  ItemMainView,
  ItemMetaView,
  ItemPageView,
  ItemTabsView,
  MissingItemView,
  RequestContentView,
  RequestMetaView,
} from "../../../../src/renderer/pages/contributions/ui/ItemPageView";
import { ItemTopBarView } from "../../../../src/renderer/pages/contributions/ui/ItemTopBarView";
import {
  MergeCardView,
  MergeLineView,
} from "../../../../src/renderer/pages/contributions/ui/MergeCardView";
import { StartMissionView } from "../../../../src/renderer/pages/contributions/ui/StartMissionView";

const changeTab = fn();

const requestMeta = (
  <ItemMetaView kind="pull-request" state="open" draft={false} author="sam" viewer="sam">
    <RequestMetaView merged={false} commits={3} baseBranch="main" headBranch="chef/tidy-settings" />
  </ItemMetaView>
);

const requestTabs = (
  <ItemTabsView
    noun="pull request"
    checksLabel="Checks"
    comments={2}
    commits={3}
    checks={4}
    files={5}
    additions={120}
    deletions={34}
  />
);

const mergeCard = (
  <MergeCardView>
    <MergeLineView state="success" title="All checks passed" />
  </MergeCardView>
);

const startMission = <StartMissionView primary handOff={null} onStart={fn()} />;

const meta = {
  title: "Contributions/Item page",
  component: ItemPageView,
  decorators: [
    (Story) => (
      <div className="flex h-160">
        <Story />
      </div>
    ),
  ],
  args: {
    topBar: (
      <ItemTopBarView
        kind="pull-request"
        provider="github"
        repository="tomnouchet/chef"
        reference="#42"
        forgeName="GitHub"
        url="https://github.com"
        loading={false}
        onRefresh={fn()}
      />
    ),
    announcement: "",
    loading: false,
    onRetry: fn(),
    children: (
      <ItemMainView
        title="Tidy the settings page"
        loading={false}
        tab="conversation"
        meta={requestMeta}
        actions={startMission}
        tabList={requestTabs}
        onTabChange={changeTab}
      >
        <RequestContentView
          tab="conversation"
          wide
          aside={mergeCard}
          conversation={<p>Groups the settings by topic.</p>}
          commits={null}
          checks={null}
          files={null}
          filesOpened={false}
        />
      </ItemMainView>
    ),
  },
} satisfies Meta<typeof ItemPageView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const PullRequest: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getByText("wants to merge 3 commits into")).toBeVisible();
    await expect(canvas.getByRole("tab", { name: /^Conversation/ })).toHaveAttribute(
      "aria-selected",
      "true",
    );

    await userEvent.click(canvas.getByRole("tab", { name: /^Files/ }));
    await expect(changeTab).toHaveBeenCalledWith("files");
  },
};

export const FilesOfPullRequest: Story = {
  args: {
    children: (
      <ItemMainView
        title="Tidy the settings page"
        loading={false}
        tab="files"
        meta={requestMeta}
        tabList={requestTabs}
        onTabChange={fn()}
      >
        <RequestContentView
          tab="files"
          wide
          aside={mergeCard}
          conversation={<p>Groups the settings by topic.</p>}
          commits={null}
          checks={null}
          files={<p>No changed files.</p>}
          filesOpened
        />
      </ItemMainView>
    ),
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByText("No changed files.")).toBeVisible();
    await expect(canvas.getByText("Groups the settings by topic.")).not.toBeVisible();
  },
};

export const NarrowIssue: Story = {
  args: {
    error: "Couldn’t refresh. Showing what was loaded last. GitHub took too long to answer.",
    children: (
      <ItemMainView
        title="Settings are hard to find"
        loading={false}
        tab="conversation"
        meta={
          <ItemMetaView kind="issue" state="open" draft={false} author="alex-doe" viewer="sam">
            <IssueMetaView
              timestamp="2026-03-02T09:00:00Z"
              now={Date.parse("2026-03-02T11:00:00Z")}
              comments={1}
            />
          </ItemMetaView>
        }
        onTabChange={fn()}
      >
        <IssueContentView wide={false} aside={<p>No one is assigned</p>}>
          <p>I can’t find where to change the theme.</p>
        </IssueContentView>
      </ItemMainView>
    ),
  },
  play: async ({ args, canvas }) => {
    await expect(canvas.getByText("opened this 2h ago")).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: "Retry" }));
    await expect(args.onRetry).toHaveBeenCalledOnce();
  },
};

export const Loading: Story = {
  args: {
    loading: true,
    children: (
      <ItemMainView title="Tidy the settings page" loading tab="conversation" onTabChange={fn()} />
    ),
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByText("Loading…")).toBeInTheDocument();
  },
};

export const Missing: Story = {
  render: () => <MissingItemView />,
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("heading", { name: "Nothing at this address" })).toBeVisible();
  },
};
