import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { expect, fn, screen } from "storybook/test";

import {
  DraftNoteView,
  FileSectionView,
  FilesStatusView,
  FilesView,
  LineCommentView,
  LineNotesView,
  ReviewSheetView,
} from "../../src/contributions/files-view";
import { DiffGroupView, DiffLinesView, DiffLineView } from "../../src/ui/diff-lines-view";

const toggle = fn();
const viewed = fn();
const editDraft = fn();
const save = fn();
const remove = fn();
const verdict = fn();
const send = fn();

const meta = {
  title: "Contributions/Files",
  component: FilesView,
  args: {
    count: 2,
    viewed: 1,
    reviews: true,
    children: (
      <>
        <FileSectionView
          path="src/pool.ts"
          additions={1}
          deletions={1}
          open
          viewed={false}
          onToggle={toggle}
          onViewed={viewed}
        >
          <DiffLinesView>
            <DiffGroupView
              note={
                <LineNotesView>
                  <DraftNoteView body="Should this be a setting?" onPress={editDraft} />
                </LineNotesView>
              }
            >
              <DiffLineView kind="removed" number={12} text="const limit = workers;" />
              <DiffLineView kind="added" number={12} text="const limit = 4;" onPress={fn()} />
            </DiffGroupView>
          </DiffLinesView>
        </FileSectionView>
        <FileSectionView
          path="tests/pool.test.ts"
          originalPath="tests/workers.test.ts"
          additions={0}
          deletions={0}
          open={false}
          viewed
          onToggle={fn()}
          onViewed={fn()}
        />
      </>
    ),
  },
} satisfies Meta<typeof FilesView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Reviewing: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByText("pool.ts"));
    await expect(toggle).toHaveBeenCalled();
    await userEvent.click(canvas.getByRole("button", { name: "Mark as viewed" }));
    await expect(viewed).toHaveBeenCalled();
    await userEvent.click(canvas.getByText("Not sent yet"));
    await expect(editDraft).toHaveBeenCalled();
  },
};

export const NoTextDiff: Story = {
  args: {
    count: 1,
    viewed: 0,
    reviews: false,
    truncated: true,
    children: (
      <FileSectionView
        path="assets/logo.png"
        additions={0}
        deletions={0}
        open
        viewed={false}
        onToggle={fn()}
        onViewed={fn()}
      />
    ),
  },
};

export const Loading: Story = {
  render: () => <FilesStatusView state="loading" onRetry={fn()} />,
};

export const Empty: Story = { render: () => <FilesStatusView state="empty" onRetry={fn()} /> };

export const Failed: Story = {
  render: () => (
    <FilesStatusView state="failed" error="GitHub didn’t answer in time." onRetry={fn()} />
  ),
};

export const NewLineComment: Story = {
  render: () => (
    <LineCommentView
      open
      line={12}
      text=""
      onText={fn()}
      onSave={fn()}
      onRemove={fn()}
      onClose={fn()}
    />
  ),
  play: async () => {
    await expect(await screen.findByRole("button", { name: "Add to review" })).toBeDisabled();
    await expect(screen.queryByRole("button", { name: "Remove" })).toBeNull();
  },
};

export const SavedLineComment: Story = {
  render: () => (
    <LineCommentView
      open
      line={12}
      text="Should this be a setting?"
      saved
      onText={fn()}
      onSave={save}
      onRemove={remove}
      onClose={fn()}
    />
  ),
  play: async ({ userEvent }) => {
    await userEvent.click(await screen.findByRole("button", { name: "Save" }));
    await expect(save).toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Remove" }));
    await expect(remove).toHaveBeenCalled();
  },
};

export const FinishReview: Story = {
  render: () => (
    <ReviewSheetView
      open
      verdict="approve"
      comments={2}
      summary="Looks good."
      onVerdict={verdict}
      onSummary={fn()}
      onSend={send}
      onClose={fn()}
    />
  ),
  play: async ({ userEvent }) => {
    await userEvent.click(await screen.findByText("Changes"));
    await expect(verdict).toHaveBeenCalledWith("request-changes");
    await expect(screen.getByText("2 line comments go with it.")).toBeInTheDocument();
  },
};

export const FinishOwnReview: Story = {
  render: () => (
    <ReviewSheetView
      open
      own
      verdict="comment"
      comments={0}
      summary=""
      disabled
      onVerdict={fn()}
      onSummary={fn()}
      onSend={fn()}
      onClose={fn()}
    />
  ),
};
