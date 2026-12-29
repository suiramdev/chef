import { IconBrandClaude } from "@pixilui/icons/react/brand-claude";
import { IconBrandOpenai } from "@pixilui/icons/react/brand-openai";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState, type ComponentProps } from "react";
import { expect, fn, userEvent, within } from "storybook/test";

import {
  ModelPickerAction,
  ModelPickerEmptyView,
  ModelPickerHandleView,
  ModelPickerLoadingView,
  ModelPickerPanelView,
  ModelPickerRowView,
  ModelPickerTriggerView,
} from "../components/ui/model-picker-view";

type PanelProps = ComponentProps<typeof ModelPickerPanelView>;

function Panel({ onQueryChange, ...props }: PanelProps) {
  const [query, setQuery] = useState(props.query);

  return (
    <div className="w-88">
      <ModelPickerPanelView
        {...props}
        query={query}
        onQueryChange={(next) => {
          setQuery(next);
          onQueryChange(next);
        }}
      />
    </div>
  );
}

const select = fn();

const meta = {
  title: "Primitives/Model Picker",
  component: ModelPickerPanelView,
  args: {
    query: "",
    onQueryChange: fn(),
    listboxId: "models",
    listLabel: "Models",
    onAddModels: fn(),
    onEdit: fn(),
    onCycleEffort: fn(),
  },
  render: (args) => <Panel {...args} />,
} satisfies Meta<typeof ModelPickerPanelView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Models: Story = {
  args: {
    activeOptionId: "model-sonnet",
    reorderable: true,
    options: (
      <ModelPickerAction>
        <span className="flex-1">Effort</span>
        <span className="text-muted-foreground">Medium</span>
      </ModelPickerAction>
    ),
    children: (
      <>
        <ModelPickerRowView
          id="model-default"
          label="Default (GPT-5)"
          providerName="Codex"
          icon={<IconBrandOpenai />}
          shortcut="ctrl+alt+1"
          onSelect={select}
        />
        <ModelPickerRowView
          id="model-sonnet"
          label="Claude Sonnet 4.5"
          detail="Medium"
          providerName="Anthropic"
          icon={<IconBrandClaude />}
          active
          selected
          handle={<ModelPickerHandleView />}
        />
        <ModelPickerRowView
          id="model-haiku"
          label="Claude Haiku 4.5"
          providerName="Anthropic"
          icon={<IconBrandClaude />}
          showProvider
          handle={<ModelPickerHandleView />}
        />
        <ModelPickerRowView
          id="model-pro"
          label="GPT-5 Pro"
          providerName="Codex"
          icon={<IconBrandOpenai />}
          disabledReason="Requires a Pro plan"
        />
      </>
    ),
  },
  play: async ({ canvas, args }) => {
    const search = canvas.getByRole("combobox", { name: "Search models" });
    const models = within(canvas.getByRole("listbox", { name: "Models" }));
    const pro = models.getByRole("option", { name: "GPT-5 Pro" });

    await expect(search).toHaveAttribute(
      "aria-activedescendant",
      models.getByRole("option", { name: "Claude Sonnet 4.5", selected: true }).id,
    );

    await expect(search).toHaveAccessibleDescription(/Press Alt/);
    await expect(pro).toHaveAttribute("aria-disabled", "true");
    await expect(pro).toHaveAccessibleDescription(/Requires a Pro plan/);

    await userEvent.click(models.getByRole("option", { name: "Default (GPT-5)" }));
    await expect(select).toHaveBeenCalled();
    await userEvent.type(search, "codex");
    await expect(args.onQueryChange).toHaveBeenLastCalledWith("codex");

    await userEvent.click(canvas.getByRole("button", { name: "Add models" }));
    await expect(args.onAddModels).toHaveBeenCalledTimes(1);
    await userEvent.click(canvas.getByRole("button", { name: "Edit" }));
    await expect(args.onEdit).toHaveBeenCalledTimes(1);
    await userEvent.click(canvas.getByRole("button", { name: "Cycle effort" }));
    await expect(args.onCycleEffort).toHaveBeenCalledTimes(1);
  },
};

export const Loading: Story = { args: { note: <ModelPickerLoadingView /> } };

export const NoResults: Story = {
  args: { query: "zzzz", listLabel: "Search results", note: <ModelPickerEmptyView searching /> },
};

export const NoModels: Story = {
  args: {
    note: <ModelPickerEmptyView />,
    onAddModels: undefined,
    onEdit: undefined,
    onCycleEffort: undefined,
  },
};

export const Trigger: Story = {
  render: () => (
    <div className="flex flex-col items-start gap-2">
      <ModelPickerTriggerView label="Select model" />
      <ModelPickerTriggerView
        aria-label="Model: Anthropic, Claude Sonnet 4.5"
        icon={<IconBrandClaude />}
        label="Claude Sonnet 4.5"
        detail="High"
      />
      <ModelPickerTriggerView
        aria-label="Model: Codex, GPT-5"
        icon={<IconBrandOpenai />}
        label="GPT-5"
        disabled
      />
    </div>
  ),
  play: async ({ canvas }) => {
    await expect(
      canvas.getByRole("button", { name: "Model: Anthropic, Claude Sonnet 4.5" }),
    ).toHaveAccessibleDescription("High");
  },
};
