import { IconCheck } from "@pixilui/icons/react/check";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent } from "storybook/test";

import {
  ChoiceSectionView,
  PeopleView,
} from "../../../../src/renderer/pages/contributions/ui/ChoiceSectionView";
import {
  FieldsView,
  ItemDetailsView,
  LinkedItemView,
  LinkedView,
  MissionLinkView,
  MissionsView,
  ParticipantsView,
  ReviewersView,
  ReviewerView,
} from "../../../../src/renderer/pages/contributions/ui/ItemDetailsView";
import {
  MissionBadgesView,
  MissionBadgeView,
} from "../../../../src/renderer/shared/plugins/MissionBadgesView";

const meta = {
  title: "Contributions/Item details",
  component: ItemDetailsView,
  decorators: [
    (Story) => (
      <div className="w-76">
        <Story />
      </div>
    ),
  ],
  args: {
    collapsible: false,
    expanded: false,
    summary: "2 reviewers, 1 mission",
    onExpandedChange: fn(),
    children: (
      <FieldsView>
        <ChoiceSectionView field="reviewers">
          <ReviewersView>
            <ReviewerView name="sam" viewer="sam" state="waiting" />
            <ReviewerView name="alex-doe" viewer="sam" state="approved" />
            <ReviewerView name="robin" viewer="sam" state="changes-requested" />
            <ReviewerView name="charlie" viewer="sam" state="commented" />
          </ReviewersView>
        </ChoiceSectionView>
        <ChoiceSectionView field="assignees">
          <PeopleView names={["alex-doe"]} viewer="sam" />
        </ChoiceSectionView>
        <MissionsView count={2}>
          <MissionLinkView
            missionId="tidy-settings"
            name="Tidy the settings page"
            status="Working"
            working
          />
          <MissionLinkView missionId="review-settings" name="Review the settings" status="Done" />
        </MissionsView>
        <LinkedView title="Linked issues" empty="No linked issue">
          <LinkedItemView
            itemId="settings-search"
            title="Settings are hard to find"
            reference="#38"
            kind="issue"
            state="open"
          />
          <LinkedItemView
            itemId="settings-groups"
            title="Group the settings by topic"
            reference="#31"
            kind="issue"
            state="closed"
          />
        </LinkedView>
        <ParticipantsView names={["sam", "alex-doe", "robin"]} />
      </FieldsView>
    ),
  },
} satisfies Meta<typeof ItemDetailsView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Column: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.queryByRole("button", { name: /^Details/ })).not.toBeInTheDocument();
    await expect(canvas.getByText("sam (you)")).toBeVisible();
    await expect(canvas.getByText("#31 · Closed")).toBeVisible();
    await expect(canvas.getByRole("link", { name: /Tidy the settings page/ })).toHaveAttribute(
      "href",
      expect.stringContaining("/missions/tidy-settings"),
    );
  },
};

export const Collapsed: Story = {
  args: { collapsible: true },
  play: async ({ args, canvas }) => {
    await expect(canvas.queryByText("sam (you)")).not.toBeInTheDocument();
    await userEvent.click(canvas.getByRole("button", { name: /^Details/ }));
    await expect(args.onExpandedChange).toHaveBeenCalled();
  },
};

export const Expanded: Story = { args: { collapsible: true, expanded: true } };

export const NothingYet: Story = {
  args: {
    children: (
      <FieldsView>
        <MissionsView count={0} />
        <LinkedView title="Linked pull requests" empty="No linked pull request" />
      </FieldsView>
    ),
  },
};

export const LinkedPullRequests: Story = {
  args: {
    children: (
      <LinkedView title="Linked pull requests" empty="No linked pull request">
        <LinkedItemView
          itemId="settings-draft"
          title="Tidy the settings page"
          reference="#42"
          kind="pull-request"
          state="open"
          draft
        />
        <LinkedItemView
          itemId="settings-merged"
          title="Search the settings"
          reference="#40"
          kind="pull-request"
          state="merged"
        />
      </LinkedView>
    ),
  },
};

export const PluginBadge: Story = {
  args: {
    children: (
      <MissionsView count={1}>
        <MissionLinkView
          missionId="tidy-settings"
          name="Tidy the settings page"
          status="Done"
          badges={
            <MissionBadgesView id="badges">
              <MissionBadgeView
                title="Checks"
                label="Passed"
                icon={<IconCheck aria-hidden="true" className="size-3.5 shrink-0" />}
                tone="success"
              />
            </MissionBadgesView>
          }
        />
      </MissionsView>
    ),
  },
};
