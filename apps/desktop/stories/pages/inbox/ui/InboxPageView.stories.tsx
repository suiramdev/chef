import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent } from "storybook/test";

import {
  InboxEmptyView,
  InboxGroupView,
  InboxPageView,
  InboxRowView,
} from "../../../../src/renderer/pages/inbox/ui/InboxPageView";

const select = fn();
const now = Date.parse("2026-01-01T12:00:00.000Z");

const meta = {
  title: "Inbox/Page",
  component: InboxPageView,
  subcomponents: { InboxGroupView, InboxRowView, InboxEmptyView },
  parameters: { layout: "fullscreen" },
  decorators: [
    (Story) => (
      <div className="h-svh">
        <Story />
      </div>
    ),
  ],
  args: { count: 3, all: true, onAllChange: fn() },
} satisfies Meta<typeof InboxPageView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const ShowAll: Story = {
  args: {
    children: (
      <>
        <InboxGroupView title="Waiting for you to continue" count={2}>
          <InboxRowView
            avatar="chef"
            title="Dev needs a credential"
            place="Document theming in the README"
            since="2026-01-01T10:00:00.000Z"
            now={now}
            onSelect={select}
          />
          <InboxRowView
            avatar="alien"
            title="Which fix should I ship for the login race, now that both tabs refresh the token?"
            place="Fix the login race that signs people out when they keep two tabs open"
            since="2026-01-01T11:58:00.000Z"
            now={now}
            onSelect={select}
          />
        </InboxGroupView>
        <InboxGroupView title="Finished since you last looked" count={1}>
          <InboxRowView
            avatar={null}
            title="Finished"
            place="Add a dark mode toggle"
            since="2026-01-01T11:35:00.000Z"
            now={now}
            onSelect={select}
          />
        </InboxGroupView>
      </>
    ),
  },
  play: async ({ args, canvas }) => {
    await expect(canvas.getByRole("status")).toHaveTextContent("3 waiting");
    await userEvent.click(canvas.getByRole("button", { name: /^Finished/ }));
    await expect(select).toHaveBeenCalledOnce();
    await userEvent.click(canvas.getByRole("button", { name: "One by one" }));
    await expect(args.onAllChange).toHaveBeenCalledWith(false);
  },
};

export const Nothing: Story = {
  args: { count: 0, all: false, children: <InboxEmptyView /> },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("heading", { name: "Nothing needs you" })).toBeVisible();
    await expect(canvas.queryByRole("button")).not.toBeInTheDocument();
  },
};
