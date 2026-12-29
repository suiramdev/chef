import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { expect, fn } from "storybook/test";

import {
  ChoiceRowsView,
  ChoiceRowView,
  DetailsView,
  LinkedRowView,
} from "../../src/contributions/details-view";
import { LabelBadge } from "../../src/contributions/parts";
import { Row } from "../../src/ui/list";

const choose = fn();
const open = fn();

const meta = {
  title: "Contributions/Details",
  component: DetailsView,
  args: {
    children: (
      <ChoiceRowsView>
        <ChoiceRowView title="Reviewers" value="Ada, Grace" onOpen={choose} />
        <ChoiceRowView title="Assignees" onOpen={fn()} />
        <ChoiceRowView title="Labels" value="bug" onOpen={fn()} />
        <ChoiceRowView title="Milestone" value="1.4" onOpen={fn()} />
      </ChoiceRowsView>
    ),
  },
} satisfies Meta<typeof DetailsView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Editable: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: /Reviewers/ }));
    await expect(choose).toHaveBeenCalled();
  },
};

export const ReadOnly: Story = {
  args: {
    children: (
      <ChoiceRowsView>
        <ChoiceRowView title="Assignees" value="Ada" />
        <ChoiceRowView title="Milestone" />
      </ChoiceRowsView>
    ),
  },
};

export const WithEverything: Story = {
  args: {
    labels: (
      <>
        <LabelBadge name="bug" color="d73a4a" />
        <LabelBadge name="mobile" color="0e8a16" />
      </>
    ),
    missions: <Row icon="chat" title="Fix the scaling test" trail="forward" onPress={fn()} />,
    linked: (
      <LinkedRowView
        icon="issue"
        tone="added"
        title="Scaling test fails on slow computers"
        repository="suiramdev/chef"
        number={127}
        onOpen={open}
      />
    ),
  },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByText("suiramdev/chef #127"));
    await expect(open).toHaveBeenCalled();
  },
};
