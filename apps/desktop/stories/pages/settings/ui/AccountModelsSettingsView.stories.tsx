import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent } from "storybook/test";

import {
  AccountModelsSettingsView,
  AddCustomModelForm,
  ModelGroup,
  ModelsLoading,
  ModelsNote,
  ModelsProblem,
  ModelToggleRow,
} from "../../../../src/renderer/pages/settings/ui/AccountModelsSettingsView";

const move = fn();
const closeForm = fn();
const submitForm = fn();

const meta = {
  title: "Settings/Available models",
  component: AccountModelsSettingsView,
  decorators: [
    (Story) => (
      <div className="w-3xl">
        <Story />
      </div>
    ),
  ],
  args: {
    filter: "",
    models: 3,
    favorites: 1,
    allDisabled: false,
    adding: false,
    error: undefined,
    onFilterChange: fn(),
    onToggleAll: fn(),
    onToggleAdding: fn(),
    children: (
      <>
        <ModelGroup title="Favorites">
          <ModelToggleRow
            modelId="anthropic/claude-opus"
            name="Claude Opus"
            tags="Reasoning · Images"
            favorite
            enabled
            first
            last
            onFavorite={fn()}
            onMove={fn()}
            onEnabledChange={fn()}
          />
        </ModelGroup>
        <ModelGroup title="All">
          <ModelToggleRow
            modelId="openai/gpt-codex"
            name="GPT Codex"
            tags="Reasoning"
            favorite={false}
            enabled
            first
            last={false}
            onFavorite={fn()}
            onMove={move}
            onEnabledChange={fn()}
          />
          <ModelToggleRow
            modelId="openrouter/house-model"
            name="openrouter/house-model"
            tags=""
            favorite={false}
            enabled={false}
            first={false}
            last
            onFavorite={fn()}
            onMove={fn()}
            onEnabledChange={fn()}
            onRemove={fn()}
          />
        </ModelGroup>
      </>
    ),
  },
} satisfies Meta<typeof AccountModelsSettingsView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Models: Story = {
  play: async ({ args, canvas }) => {
    await expect(canvas.getByRole("list", { name: "Favorites" })).toBeVisible();
    await expect(canvas.getByRole("button", { name: "Move GPT Codex up" })).toBeDisabled();
    await userEvent.click(canvas.getByRole("button", { name: "Move GPT Codex down" }));
    await expect(move).toHaveBeenCalledWith(1);
    await userEvent.click(canvas.getByRole("button", { name: "Disable all" }));
    await expect(args.onToggleAll).toHaveBeenCalledOnce();
    await expect(
      canvas.getByRole("button", { name: "Remove openrouter/house-model" }),
    ).toBeVisible();
  },
};

export const AddingCustomModel: Story = {
  args: {
    adding: true,
    addForm: (
      <AddCustomModelForm
        modelId="openrouter/house-model"
        name=""
        error={undefined}
        saving={false}
        onModelIdChange={fn()}
        onNameChange={fn()}
        onSubmit={submitForm}
        onClose={closeForm}
      />
    ),
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("textbox", { name: "Model ID" })).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    await expect(submitForm).toHaveBeenCalledOnce();
    await userEvent.keyboard("{Escape}");
    await expect(closeForm).toHaveBeenCalledOnce();
  },
};

export const CustomModelExists: Story = {
  args: {
    adding: true,
    addForm: (
      <AddCustomModelForm
        modelId="openai/gpt-codex"
        name="My Codex"
        error="This model is already in the list."
        saving={false}
        onModelIdChange={fn()}
        onNameChange={fn()}
        onSubmit={fn()}
        onClose={fn()}
      />
    ),
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("textbox", { name: "Model ID" })).toHaveAccessibleDescription(
      "This model is already in the list.",
    );
  },
};

export const Loading: Story = {
  args: { models: 0, favorites: 0, children: <ModelsLoading /> },
};

export const Unavailable: Story = {
  args: {
    models: 0,
    favorites: 0,
    children: <ModelsProblem message="Pi didn’t answer." />,
  },
};

export const NoMatch: Story = {
  args: { filter: "gemini", children: <ModelsNote>No models match “gemini”.</ModelsNote> },
};

export const SaveFailed: Story = {
  args: { allDisabled: true, error: "The local service didn’t answer." },
};
