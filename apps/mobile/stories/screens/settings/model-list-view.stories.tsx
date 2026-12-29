import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { expect, fn, screen } from "storybook/test";

import {
  AddModelSheet,
  ListedModelView,
  ModelGroupView,
  ModelListView,
  ModelOptionsSheet,
} from "../../../src/screens/settings/model-list-view";

const openModel = fn();
const add = fn();
const remove = fn();

const meta = {
  title: "Screens/Settings/Model list",
  component: ModelListView,
  args: {
    query: "",
    onQuery: fn(),
    editable: true,
    onAdd: fn(),
    children: [
      <ModelGroupView key="favorites" title="Favorites" count={1}>
        <ListedModelView
          provider="anthropic"
          name="Claude Opus 4.5"
          model="anthropic/claude-opus-4-5"
          enabled
          onPress={openModel}
        />
      </ModelGroupView>,
      <ModelGroupView key="models" title="Models" count={2}>
        {[
          <ListedModelView
            key="haiku"
            provider="anthropic"
            name="Claude Haiku 4.5"
            model="anthropic/claude-haiku-4-5"
            enabled
            onPress={fn()}
          />,
          <ListedModelView
            key="gpt"
            provider="openai"
            name="GPT-5"
            model="openai/gpt-5"
            enabled={false}
            onPress={fn()}
          />,
        ]}
      </ModelGroupView>,
    ],
  },
} satisfies Meta<typeof ModelListView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Models: Story = {
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: /Claude Opus/ }));
    await expect(openModel).toHaveBeenCalled();
    await userEvent.click(canvas.getByRole("button", { name: "Add custom model" }));
    await expect(args.onAdd).toHaveBeenCalled();
  },
};

export const ReadOnly: Story = {
  args: {
    editable: false,
    children: (
      <ModelGroupView title="Models" count={1}>
        <ListedModelView
          provider="anthropic"
          name="Claude Haiku 4.5"
          model="anthropic/claude-haiku-4-5"
          enabled
        />
      </ModelGroupView>
    ),
  },
};

export const ModelOptions: Story = {
  args: {
    sheets: (
      <ModelOptionsSheet
        open
        name="My local model"
        enabled
        favorite={false}
        custom
        onEnabled={async () => true}
        onFavorite={async () => true}
        onRemove={remove}
        onClose={fn()}
      />
    ),
  },
  play: async ({ userEvent }) => {
    await userEvent.click(await screen.findByRole("button", { name: "Remove" }));
    await expect(remove).toHaveBeenCalled();
  },
};

export const AddingModel: Story = {
  args: {
    sheets: (
      <AddModelSheet
        open
        model="openrouter/some-model"
        name="Some model"
        problem={null}
        onModel={fn()}
        onName={fn()}
        onAdd={add}
        onClose={fn()}
      />
    ),
  },
  play: async ({ userEvent }) => {
    await userEvent.click(await screen.findByRole("button", { name: "Add" }));
    await expect(add).toHaveBeenCalled();
  },
};

export const DuplicateModel: Story = {
  args: {
    sheets: (
      <AddModelSheet
        open
        model="openai/gpt-5"
        name=""
        problem="You already have this model."
        onModel={fn()}
        onName={fn()}
        onAdd={fn()}
        onClose={fn()}
      />
    ),
  },
};
