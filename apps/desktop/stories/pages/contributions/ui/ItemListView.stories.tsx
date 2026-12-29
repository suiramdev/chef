import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent } from "storybook/test";

import {
  ItemGroupView,
  ItemListView,
  ItemRowsView,
} from "../../../../src/renderer/pages/contributions/ui/ItemListView";
import { ItemRowView } from "../../../../src/renderer/pages/contributions/ui/ItemRowView";

const now = Date.parse("2026-03-10T12:00:00Z");

const sidebar = (
  <ItemRowView
    itemId="github:github.com:kitchen-dev/api:pull-request:42"
    title="Keep the sidebar in place"
    stateLabel="Open pull request"
    kind="pull-request"
    state="open"
    provider="github"
    reference="kitchen-dev/api#42"
    created="2026-03-08T12:00:00Z"
    author="alex-doe"
    checks="success"
    updated="2026-03-10T09:00:00Z"
    now={now}
    focusable
    onOpen={fn()}
  />
);

const timers = (
  <ItemRowView
    itemId="github:github.com:kitchen-dev/api:pull-request:43"
    title="Show how long each step took"
    stateLabel="Draft pull request"
    kind="pull-request"
    state="open"
    draft
    provider="github"
    reference="kitchen-dev/api#43"
    created="2026-03-09T12:00:00Z"
    comments={2}
    updated="2026-03-09T12:00:00Z"
    now={now}
    focusable={false}
    onOpen={fn()}
  />
);

const meta = {
  title: "Contributions/Item list",
  component: ItemListView,
  decorators: [
    (Story) => (
      <div className="w-4xl max-w-full">
        <Story />
      </div>
    ),
  ],
  args: {
    children: (
      <>
        <ItemGroupView relation="review-requested" title="Waiting for your review" count={1}>
          <ItemRowsView>{sidebar}</ItemRowsView>
        </ItemGroupView>
        <ItemGroupView relation="authored" title="Opened by you" count={1}>
          <ItemRowsView>{timers}</ItemRowsView>
        </ItemGroupView>
      </>
    ),
  },
} satisfies Meta<typeof ItemListView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Grouped: Story = {
  play: async ({ canvas }) => {
    const first = canvas.getByRole("link", { name: /Keep the sidebar in place/ });
    const second = canvas.getByRole("link", { name: /Show how long each step took/ });

    first.focus();
    await userEvent.keyboard("{ArrowDown}");
    await expect(second).toHaveFocus();
    await userEvent.keyboard("{ArrowDown}");
    await expect(second).toHaveFocus();
    await userEvent.keyboard("{Home}");
    await expect(first).toHaveFocus();
    await userEvent.keyboard("{End}");
    await expect(second).toHaveFocus();
  },
};

export const Flat: Story = {
  args: {
    children: (
      <ItemRowsView label="Pull requests">
        {sidebar}
        {timers}
      </ItemRowsView>
    ),
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("list", { name: "Pull requests" })).toBeVisible();
  },
};
