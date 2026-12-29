import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, screen, userEvent } from "storybook/test";

import {
  ChoicePickerView,
  ChoiceSectionView,
  LabelsView,
  LabelView,
  MilestoneView,
  PeopleView,
} from "../../../../src/renderer/pages/contributions/ui/ChoiceSectionView";
import { LabelDot, PersonAvatar } from "../../../../src/renderer/pages/contributions/ui/item-parts";

const savePeople = fn();
const saveMilestone = fn();

const meta = {
  title: "Contributions/Choice section",
  component: ChoiceSectionView,
  decorators: [
    (Story) => (
      <div className="w-76">
        <Story />
      </div>
    ),
  ],
  args: {
    field: "assignees",
    children: <PeopleView names={["sam", "alex-doe"]} viewer="sam" />,
    picker: (
      <ChoicePickerView
        field="assignees"
        selected={["sam", "alex-doe"]}
        items={["sam", "alex-doe", "robin"]}
        empty="Nothing matches."
        onOpen={fn()}
        onSave={savePeople}
      >
        {(name) => <PersonAvatar name={name} />}
      </ChoicePickerView>
    ),
  },
} satisfies Meta<typeof ChoiceSectionView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const People: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getByText("sam (you)")).toBeVisible();
    await userEvent.click(canvas.getByRole("combobox", { name: "Edit assignees" }));
    await userEvent.click(await screen.findByRole("option", { name: "robin" }));
    await userEvent.keyboard("{Escape}");
    await expect(savePeople).toHaveBeenCalledWith(["sam", "alex-doe", "robin"]);
  },
};

export const Labels: Story = {
  args: {
    field: "labels",
    children: (
      <LabelsView>
        <LabelView name="bug" color="d73a4a" />
        <LabelView name="good first issue" color="7057ff" />
      </LabelsView>
    ),
    picker: (
      <ChoicePickerView
        field="labels"
        selected={["bug", "good first issue"]}
        items={["bug", "good first issue", "docs"]}
        empty="Nothing matches."
        onOpen={fn()}
        onSave={fn()}
      >
        {() => <LabelDot color="7057ff" />}
      </ChoicePickerView>
    ),
  },
};

export const Milestone: Story = {
  args: {
    field: "milestone",
    children: <MilestoneView name="Spring release" />,
    picker: (
      <ChoicePickerView
        field="milestone"
        selected={["Spring release"]}
        items={["Spring release", "Summer release"]}
        empty="Nothing matches."
        onOpen={fn()}
        onSave={saveMilestone}
      />
    ),
  },
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole("combobox", { name: "Edit milestone" }));
    await userEvent.click(await screen.findByRole("option", { name: "Summer release" }));
    await userEvent.keyboard("{Escape}");
    await expect(saveMilestone).toHaveBeenCalledWith(["Summer release"]);
  },
};

export const Empty: Story = { args: { field: "reviewers", children: undefined } };

export const ReadOnly: Story = { args: { picker: undefined } };

export const LoadingChoices: Story = {
  args: {
    field: "reviewers",
    children: undefined,
    picker: (
      <ChoicePickerView
        field="reviewers"
        selected={[]}
        items={[]}
        empty="Loading…"
        onOpen={fn()}
        onSave={fn()}
      />
    ),
  },
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole("combobox", { name: "Edit reviewers" }));
    await expect(await screen.findByText("Loading…")).toBeInTheDocument();
  },
};

export const Saving: Story = {
  args: {
    picker: (
      <ChoicePickerView
        field="assignees"
        selected={["sam", "alex-doe"]}
        items={["sam", "alex-doe"]}
        empty="Nothing matches."
        busy
        onOpen={fn()}
        onSave={fn()}
      />
    ),
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("combobox", { name: "Edit assignees" })).toBeDisabled();
  },
};
