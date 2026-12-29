import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { expect, fn, screen } from "storybook/test";

import { CommentView, ConversationView } from "../../../../../src/contributions/conversation-view";
import { MergeCardView, MergeLineView } from "../../../../../src/contributions/merge-card-view";
import {
  CommitRowView,
  CommitsView,
  EditItemView,
  FinishReviewView,
  HandOffItemView,
  ItemDetailsPartView,
  ItemHeadView,
  ItemMenuView,
  ItemView,
  LoadingItemView,
  MissingItemView,
  StartItemView,
} from "../../../../../src/screens/env/environmentId/item/itemId-view";
import { AvatarView } from "../../../../../src/ui/avatar-view";
import { TabStripView, TabView } from "../../../../../src/ui/controls-view";
import { Row } from "../../../../../src/ui/list";

const start = fn();
const handOff = fn();
const finish = fn();
const toggleOpen = fn();
const edit = fn();
const save = fn();
const openCommit = fn();

const meta = {
  title: "Screens/Contribution/Item",
  component: ItemView,
  args: {
    reference: "#128",
    repository: "suiramdev/chef",
    onRefresh: fn(),
    onMore: fn(),
    footer: <StartItemView kind="pull-request" onStart={start} onHandOff={handOff} />,
    head: (
      <ItemHeadView
        title="Limit the worker pool"
        icon="pull-request"
        tone="added"
        state="Open"
        author="Ada"
        updated="2h"
        additions={24}
        deletions={6}
        branches="fix-scaling-test → main"
      />
    ),
    merge: (
      <MergeCardView action="merge" onReady={fn()} onMerge={fn()}>
        <MergeLineView state="success" title="All checks passed" />
      </MergeCardView>
    ),
    tabs: (
      <TabStripView>
        <TabView label="Conversation" selected onPress={fn()} />
        <TabView label="Files" count={3} selected={false} onPress={fn()} />
        <TabView label="Commits" count={2} selected={false} onPress={fn()} />
      </TabStripView>
    ),
    children: (
      <ConversationView
        description={<CommentView who="Ada" time="3d" body="Stops at **four** workers." />}
        comment=""
        onComment={fn()}
        onSend={fn()}
      />
    ),
  },
} satisfies Meta<typeof ItemView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const PullRequest: Story = {
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "More actions" }));
    await expect(args.onMore).toHaveBeenCalled();
    await userEvent.click(canvas.getByRole("button", { name: "Continue in a mission" }));
    await expect(start).toHaveBeenCalled();
    await userEvent.click(canvas.getByRole("button", { name: "Hand off to an agent" }));
    await expect(handOff).toHaveBeenCalled();
  },
};

export const Issue: Story = {
  args: {
    reference: "#127",
    merge: undefined,
    footer: <StartItemView kind="issue" onStart={fn()} />,
    head: (
      <ItemHeadView
        title="Scaling test fails on slow computers"
        icon="issue"
        tone="added"
        state="Open"
        author={null}
        updated="5d"
      />
    ),
    children: (
      <ItemDetailsPartView>
        <Row title="Assignees" value="None" />
      </ItemDetailsPartView>
    ),
  },
};

export const Reviewing: Story = {
  args: { footer: <FinishReviewView comments={2} onFinish={finish} /> },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Finish review (2)" }));
    await expect(finish).toHaveBeenCalled();
  },
};

export const Commits: Story = {
  args: {
    children: (
      <CommitsView>
        <CommitRowView
          title="Limit the worker pool"
          sha="4f2a91c07b"
          author="Ada"
          time="2h"
          onOpen={openCommit}
        />
        <CommitRowView title="Add the scaling test" sha="91bc20de11" time="1d" />
      </CommitsView>
    ),
  },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByText("4f2a91c · Ada · 2h"));
    await expect(openCommit).toHaveBeenCalled();
  },
};

export const Menu: Story = {
  args: {
    sheets: (
      <ItemMenuView
        open
        title="#128 Limit the worker pool"
        forge="GitHub"
        noun="pull request"
        closes
        onOpenWeb={fn()}
        onShare={fn()}
        onCopy={fn()}
        onEdit={edit}
        onToggleOpen={toggleOpen}
        onClose={fn()}
      />
    ),
  },
  play: async ({ userEvent }) => {
    await userEvent.click(await screen.findByRole("button", { name: "Edit" }));
    await expect(edit).toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Close pull request" }));
    await expect(toggleOpen).toHaveBeenCalled();
  },
};

export const ReadOnlyMenu: Story = {
  args: {
    sheets: (
      <ItemMenuView
        open
        title="#12 Old request"
        forge="GitLab"
        noun="merge request"
        closes={false}
        onOpenWeb={fn()}
        onShare={fn()}
        onCopy={fn()}
        onClose={fn()}
      />
    ),
  },
};

export const HandingOff: Story = {
  args: {
    sheets: (
      <HandOffItemView open onClose={fn()}>
        <Row
          media={<AvatarView avatar="fox" size={36} />}
          title="Bug Fixer"
          detail="Finds out why it breaks"
          trail="forward"
          onPress={fn()}
        />
      </HandOffItemView>
    ),
  },
};

export const Editing: Story = {
  args: {
    sheets: (
      <EditItemView
        title="Limit the worker pool"
        body="Stops at four workers."
        onTitle={fn()}
        onBody={fn()}
        onSave={save}
        onClose={fn()}
      />
    ),
  },
  play: async ({ userEvent }) => {
    await userEvent.click(await screen.findByRole("button", { name: "Save" }));
    await expect(save).toHaveBeenCalled();
  },
};

export const Loading: Story = {
  render: () => <LoadingItemView reference="#128" repository="suiramdev/chef" onRetry={fn()} />,
};

export const Failed: Story = {
  render: () => (
    <LoadingItemView
      reference="#128"
      repository="suiramdev/chef"
      error="GitHub didn’t answer in time."
      onRetry={fn()}
    />
  ),
};

export const Missing: Story = { render: () => <MissingItemView /> };
