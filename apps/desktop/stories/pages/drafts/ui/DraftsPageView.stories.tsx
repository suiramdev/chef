import { IconArrowUp } from "@pixilui/icons/react/arrow-up";
import { IconDelete } from "@pixilui/icons/react/delete";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { expect, fn, screen, userEvent, within } from "storybook/test";

import {
  DraftActionView,
  DraftGroupsView,
  DraftGroupView,
  DraftRowsView,
  DraftRowView,
  DraftsListView,
  DraftsNoteView,
  DraftsPageView,
  NewDraftButtonView,
  NoDraftOpenView,
  ProjectOptionView,
} from "../../../../src/renderer/pages/drafts/ui/DraftsPageView";

const now = Date.parse("2026-03-02T11:00:00Z");
const select = fn();
const launch = fn();
const create = fn();
const createInWebsite = fn();
const changeQuery = fn();
const leaveList = fn();

const actions = (
  <>
    <DraftActionView label="Launch" icon={<IconArrowUp aria-hidden="true" />} onSelect={launch} />
    <DraftActionView
      label="Delete"
      icon={<IconDelete aria-hidden="true" />}
      destructive
      separated
      onSelect={fn()}
    />
  </>
);

function Groups() {
  const [open, setOpen] = useState(false);

  return (
    <DraftGroupsView onEscape={leaveList}>
      <DraftGroupView
        projectId="chef"
        name="Chef"
        pending={2}
        launched={1}
        open={open}
        onToggle={() => setOpen(!open)}
        launchedRows={
          <DraftRowsView>
            <DraftRowView
              draftId="theme"
              title="Follow the system theme"
              preview="Dark at night, light by day."
              updated="2026-02-20T09:00:00Z"
              now={now}
              focusable={false}
              actions={actions}
              onSelect={fn()}
            />
          </DraftRowsView>
        }
      >
        <DraftRowsView>
          <DraftRowView
            draftId="search"
            title="Search in settings"
            preview="Find a setting by its name."
            updated="2026-03-02T09:00:00Z"
            now={now}
            selected
            focusable
            actions={actions}
            onSelect={select}
          />
          <DraftRowView
            draftId="shortcuts"
            title="Keyboard shortcuts"
            updated="2026-03-01T09:00:00Z"
            now={now}
            improving
            focusable={false}
            actions={actions}
            onSelect={fn()}
          />
        </DraftRowsView>
      </DraftGroupView>
      <DraftGroupView
        projectId="website"
        name="Website"
        pending={0}
        launched={3}
        open={false}
        onToggle={fn()}
      />
    </DraftGroupsView>
  );
}

const newDraft = <NewDraftButtonView compact onCreate={create} />;

const meta = {
  title: "Drafts/Drafts page",
  component: DraftsPageView,
  decorators: [
    (Story) => (
      <div className="flex h-160">
        <Story />
      </div>
    ),
  ],
  args: {
    open: false,
    onClose: fn(),
    list: (
      <DraftsListView open={false} newDraft={newDraft} query="" onQueryChange={changeQuery}>
        <Groups />
      </DraftsListView>
    ),
    editor: (
      <NoDraftOpenView
        reason="none-open"
        newDraft={<NewDraftButtonView compact={false} onCreate={fn()} />}
      />
    ),
  },
} satisfies Meta<typeof DraftsPageView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const WithDrafts: Story = {
  play: async ({ canvas }) => {
    const first = canvas.getByRole("button", { name: /^Search in settings/ });

    await userEvent.click(first);
    await expect(select).toHaveBeenCalledOnce();
    await userEvent.keyboard("{ArrowDown}");
    await expect(canvas.getByRole("button", { name: /^Keyboard shortcuts/ })).toHaveFocus();
    await userEvent.keyboard("{Home}");
    await expect(first).toHaveFocus();
    await userEvent.keyboard("{Escape}");
    await expect(leaveList).toHaveBeenCalledOnce();
    await userEvent.click(canvas.getByRole("button", { name: "Launched 1" }));
    await expect(canvas.getByText("Follow the system theme")).toBeVisible();
  },
};

export const Filters: Story = {
  play: async ({ canvas }) => {
    const filter = canvas.getByRole("searchbox", { name: "Filter drafts by title or text" });

    await userEvent.keyboard("/");
    await expect(filter).toHaveFocus();
    await userEvent.keyboard("s");
    await expect(changeQuery).toHaveBeenCalledWith("s");
    await userEvent.keyboard("{ArrowDown}");
    await expect(canvas.getByRole("button", { name: /^Search in settings/ })).toHaveFocus();
  },
};

export const RowMenu: Story = {
  play: async ({ canvas }) => {
    await userEvent.pointer({
      keys: "[MouseRight]",
      target: canvas.getByRole("button", { name: /^Search in settings/ }),
    });

    await userEvent.click(await screen.findByRole("menuitem", { name: "Launch" }));
    await expect(launch).toHaveBeenCalledOnce();
  },
};

export const SeveralProjects: Story = {
  args: {
    list: (
      <DraftsListView
        open={false}
        query="calendar"
        error="Chef is offline."
        onQueryChange={fn()}
        newDraft={
          <NewDraftButtonView
            compact
            onCreate={fn()}
            projectOptions={
              <>
                <ProjectOptionView name="Chef" onSelect={fn()} />
                <ProjectOptionView name="Website" onSelect={createInWebsite} />
              </>
            }
          />
        }
      >
        <DraftsNoteView query="calendar" />
      </DraftsListView>
    ),
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("alert")).toHaveTextContent("Couldn’t create the draft.");
    await userEvent.click(
      within(canvas.getByRole("region", { name: "Drafts" })).getByRole("button", {
        name: "New draft",
      }),
    );

    await userEvent.click(await screen.findByRole("menuitem", { name: "Website" }));
    await expect(createInWebsite).toHaveBeenCalledOnce();
  },
};

export const NoDrafts: Story = {
  args: {
    list: (
      <DraftsListView open={false} newDraft={newDraft} query="" onQueryChange={fn()}>
        <DraftsNoteView />
      </DraftsListView>
    ),
    editor: (
      <NoDraftOpenView
        reason="no-drafts"
        newDraft={<NewDraftButtonView compact={false} onCreate={create} />}
      />
    ),
  },
  play: async ({ canvas }) => {
    await userEvent.click(
      within(canvas.getByRole("region", { name: "Drafts" })).getByRole("button", {
        name: "New draft",
      }),
    );

    await expect(create).toHaveBeenCalledOnce();
  },
};

export const NoProjects: Story = {
  args: {
    list: (
      <DraftsListView
        open={false}
        newDraft={<NewDraftButtonView compact disabled onCreate={fn()} />}
        query=""
        onQueryChange={fn()}
      >
        <DraftsNoteView />
      </DraftsListView>
    ),
    editor: <NoDraftOpenView reason="no-projects" />,
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByText("Add a project first")).toBeInTheDocument();
    await expect(canvas.getByRole("button", { name: "New draft" })).toBeDisabled();
  },
};
