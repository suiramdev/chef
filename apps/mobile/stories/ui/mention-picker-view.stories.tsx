import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { expect, fn } from "storybook/test";

import { Row } from "../../src/ui/list";
import { MentionPickerView } from "../../src/ui/mention-picker-view";

const pick = fn();

const meta = {
  title: "UI/Mention picker",
  component: MentionPickerView,
  args: {
    children: (
      <>
        <Row title="Bug Fixer" detail="Finds out why it breaks" onPress={pick} />
        <Row icon="folder-open" title="recipes" detail="src" detailLines={1} onPress={fn()} />
        <Row icon="file" title="scale.ts" detail="src/recipes" detailLines={1} onPress={fn()} />
      </>
    ),
  },
} satisfies Meta<typeof MentionPickerView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Matches: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: /Bug Fixer/ }));
    await expect(pick).toHaveBeenCalled();
  },
};

export const Searching: Story = { args: { empty: "Searching…" } };

export const NothingMatches: Story = { args: { empty: "Nothing matches. Keep typing." } };
