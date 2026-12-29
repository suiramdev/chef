import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent, within } from "storybook/test";

import {
  ChoiceSectionView,
  PeopleView,
} from "../../../../src/renderer/pages/contributions/ui/ChoiceSectionView";
import {
  BranchesView,
  ChooseBranchesView,
  ComparingView,
  ComparisonView,
  FromMissionView,
  NewPullRequestDetailsView,
  NewPullRequestFormView,
  NewPullRequestPageView,
  NoRepositoryView,
  ProblemWithRetryView,
} from "../../../../src/renderer/pages/contributions/ui/NewPullRequestPageView";
import { PickField } from "../../../../src/renderer/pages/contributions/ui/PickField";

const create = fn();
const write = fn();
const undo = fn();
const cancelWriting = fn();
const compareAgain = fn();

const meta = {
  title: "Contributions/New pull request page",
  component: NewPullRequestPageView,
  decorators: [
    (Story) => (
      <div className="flex h-200">
        <Story />
      </div>
    ),
  ],
  args: {
    wide: true,
    provider: "github",
    repository: "tomnouchet/chef",
    request: "pull request",
    children: (
      <>
        <NewPullRequestFormView
          request="pull request"
          branches={
            <BranchesView
              wide
              repository={null}
              from={
                <PickField
                  label="From"
                  placeholder="Choose a branch"
                  search="Search branches"
                  empty="No branch matches."
                  items={["chef/tidy-settings"]}
                  value="chef/tidy-settings"
                  disabled={false}
                  onChange={fn()}
                />
              }
              into={
                <PickField
                  label="Into"
                  placeholder="Choose a branch"
                  search="Search branches"
                  empty="No branch matches."
                  items={["main"]}
                  value="main"
                  disabled={false}
                  onChange={fn()}
                />
              }
            />
          }
          comparison={
            <ComparisonView
              base="main"
              head="chef/tidy-settings"
              commits={3}
              files={5}
              additions={120}
              deletions={34}
              unpublished
              mission={<FromMissionView missionId="tidy-settings" name="Tidy the settings page" />}
            />
          }
          title="Tidy the settings page"
          description="Groups the settings by topic."
          fromTemplate
          writing={false}
          writable
          undoable
          creatable
          pageTab={null}
          onTitleChange={fn()}
          onDescriptionChange={fn()}
          onWrite={write}
          onWritingCancel={fn()}
          onUndo={undo}
          onCreate={create}
        />
        <NewPullRequestDetailsView wide>
          <ChoiceSectionView field="reviewers">
            <PeopleView names={["alex-doe"]} viewer="sam" />
          </ChoiceSectionView>
        </NewPullRequestDetailsView>
      </>
    ),
  },
} satisfies Meta<typeof NewPullRequestPageView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Ready: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getByText("3 commits, 5 files")).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: "Write from the changes" }));
    await expect(write).toHaveBeenCalledOnce();
    await userEvent.click(canvas.getByRole("button", { name: "Undo" }));
    await expect(undo).toHaveBeenCalledOnce();
    await userEvent.click(canvas.getByRole("button", { name: "Create as draft" }));
    await expect(create).toHaveBeenLastCalledWith(true);
    await userEvent.click(canvas.getByRole("button", { name: "Create pull request" }));
    await expect(create).toHaveBeenLastCalledWith(false);
  },
};

export const Writing: Story = {
  args: {
    wide: false,
    children: (
      <NewPullRequestFormView
        request="pull request"
        branches={null}
        comparison={<ComparingView />}
        title=""
        description=""
        fromTemplate={false}
        writing
        writable
        undoable={false}
        creatable={false}
        pageTab={null}
        onTitleChange={fn()}
        onDescriptionChange={fn()}
        onWrite={fn()}
        onWritingCancel={cancelWriting}
        onUndo={fn()}
        onCreate={fn()}
      />
    ),
  },
  play: async ({ canvas, canvasElement }) => {
    await expect(canvas.getByRole("textbox", { name: "Title" })).toBeDisabled();
    const description = canvas.getByText("Reading the changes…").closest("div");

    await userEvent.click(
      within(description ?? canvasElement).getByRole("button", { name: "Cancel" }),
    );

    await expect(cancelWriting).toHaveBeenCalledOnce();
  },
};

export const Failed: Story = {
  args: {
    wide: false,
    children: (
      <NewPullRequestFormView
        request="pull request"
        branches={null}
        comparison={
          <ProblemWithRetryView message="Couldn’t compare the branches." onRetry={compareAgain} />
        }
        title="Tidy the settings page"
        description=""
        fromTemplate={false}
        writing={false}
        writable={false}
        undoable={false}
        writingError="No agent answered."
        creatable={false}
        error="GitHub took too long to answer."
        pageTab={null}
        onTitleChange={fn()}
        onDescriptionChange={fn()}
        onWrite={fn()}
        onWritingCancel={fn()}
        onUndo={fn()}
        onCreate={fn()}
      />
    ),
  },
  play: async ({ canvas }) => {
    await expect(canvas.getAllByRole("alert")).toHaveLength(3);
    await userEvent.click(canvas.getByRole("button", { name: "Retry" }));
    await expect(compareAgain).toHaveBeenCalledOnce();
  },
};

export const Creating: Story = {
  args: {
    children: (
      <NewPullRequestFormView
        request="pull request"
        branches={null}
        comparison={null}
        title="Tidy the settings page"
        description="Groups the settings by topic."
        fromTemplate={false}
        writing={false}
        writable
        undoable={false}
        creating="ready"
        creatable={false}
        pageTab={null}
        onTitleChange={fn()}
        onDescriptionChange={fn()}
        onWrite={fn()}
        onWritingCancel={fn()}
        onUndo={fn()}
        onCreate={fn()}
      />
    ),
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("button", { name: "Create pull request" })).toBeDisabled();
  },
};

export const NoBranchChosen: Story = { args: { children: <ChooseBranchesView same={false} /> } };

export const SameBranch: Story = { args: { children: <ChooseBranchesView same /> } };

export const NothingToCompare: Story = {
  args: {
    children: (
      <ComparisonView
        base="main"
        head="chef/tidy-settings"
        commits={0}
        files={0}
        additions={0}
        deletions={0}
      />
    ),
  },
};

export const NoRepository: Story = { render: () => <NoRepositoryView /> };
