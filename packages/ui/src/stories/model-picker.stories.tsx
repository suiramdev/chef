import { IconAsterisk } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconAsterisk";
import { IconOpenai } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconOpenai";
import {
  Composer,
  ComposerFooter,
  ComposerFooterEnd,
  ComposerFooterStart,
  ComposerSubmit,
} from "@chef/ui/components/composer";
import { ComposerEditor } from "@chef/ui/components/composer-editor";
import {
  ModelPicker,
  ModelPickerAction,
  type ModelPickerModel,
  type ModelPickerProvider,
  type ModelPickerValue,
} from "@chef/ui/components/model-picker";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { expect, userEvent, waitFor, within } from "storybook/test";

const providers: ReadonlyArray<ModelPickerProvider> = [
  { id: "anthropic", name: "Anthropic", icon: <IconAsterisk />, status: "API key" },
  { id: "codex", name: "Codex", icon: <IconOpenai />, defaultModel: { name: "GPT-5" } },
  { id: "openrouter", name: "OpenRouter", defaultOption: false },
];

const initialModels: ReadonlyArray<ModelPickerModel> = [
  {
    id: "claude-opus-4-1",
    providerId: "anthropic",
    name: "Claude Opus 4.1",
    description: "Deepest reasoning for hard problems",
    favorite: false,
  },
  {
    id: "claude-sonnet-4-5",
    providerId: "anthropic",
    name: "Claude Sonnet 4.5",
    description: "Best balance for everyday coding",
    favorite: true,
  },
  {
    id: "claude-haiku-4-5",
    providerId: "anthropic",
    name: "Claude Haiku 4.5",
    description: "Fast and lightweight",
    favorite: true,
  },
  {
    id: "gpt-5",
    providerId: "codex",
    name: "GPT-5",
    description: "General reasoning model",
    favorite: false,
  },
  {
    id: "gpt-5-codex",
    providerId: "codex",
    name: "GPT-5 Codex",
    description: "Tuned for agentic coding",
    favorite: false,
  },
  {
    id: "gpt-5-pro",
    providerId: "codex",
    name: "GPT-5 Pro",
    description: "Extended compute",
    favorite: false,
    disabledReason: "Requires a Pro plan",
  },
  {
    id: "moonshotai/kimi-k2",
    providerId: "openrouter",
    name: "Kimi K2",
    description: "Open-weight agentic model",
    favorite: false,
  },
];

interface DemoProps {
  initialValue: ModelPickerValue | null;
  favorites?: boolean;
  effort?: boolean;
  lockedProviderIds?: ReadonlyArray<string> | null;
  loadingProviderIds?: ReadonlyArray<string>;
}

const levels = ["Low", "Medium", "High"];

function ModelPickerDemo({
  initialValue,
  favorites = true,
  effort = true,
  lockedProviderIds,
  loadingProviderIds,
}: DemoProps) {
  const [level, setLevel] = useState(1);
  const [value, setValue] = useState(initialValue);
  const [models, setModels] = useState(() =>
    initialModels.map((model) => ({ ...model, favorite: favorites && model.favorite })),
  );

  const [submits, setSubmits] = useState(0);
  const [addRequests, setAddRequests] = useState(0);
  const cycle = () => setLevel((current) => (current + 1) % levels.length);

  return (
    <div className="flex w-full max-w-2xl flex-col gap-3 pt-96">
      <p role="status" className="text-sm text-muted-foreground">
        {value
          ? `Selected: ${value.providerId} / ${value.modelId ?? "default"}`
          : "Nothing selected"}
        {` · Submits: ${submits} · Add models requests: ${addRequests}`}
      </p>
      <Composer
        render={
          <form
            onSubmit={(event) => {
              event.preventDefault();
              setSubmits((count) => count + 1);
            }}
          />
        }
      >
        <ComposerEditor aria-label="Message" placeholder="Ask Chef anything…" />
        <ComposerFooter>
          <ComposerFooterStart>
            <ModelPicker
              providers={providers}
              models={models.map((model) => ({
                ...model,
                detail: effort ? levels[level] : undefined,
              }))}
              value={value}
              onValueChange={setValue}
              onFavoritesReorder={async (order) =>
                setModels((current) => [
                  ...order.map((model) => ({ ...model })),
                  ...current.filter((model) => !model.favorite),
                ])
              }
              lockedProviderIds={lockedProviderIds}
              loadingProviderIds={loadingProviderIds}
              onAddModels={() => setAddRequests((count) => count + 1)}
              onEdit={() => undefined}
              triggerDetail={effort ? levels[level] : undefined}
              onCycleEffort={effort ? cycle : undefined}
              options={
                effort ? (
                  <ModelPickerAction onClick={cycle}>
                    <span className="flex-1">Effort</span>
                    <span className="text-muted-foreground">{levels[level]}</span>
                  </ModelPickerAction>
                ) : undefined
              }
            />
          </ComposerFooterStart>
          <ComposerFooterEnd>
            <ComposerSubmit mode="send" label="Send message" />
          </ComposerFooterEnd>
        </ComposerFooter>
      </Composer>
    </div>
  );
}

const meta = {
  title: "Primitives/Model Picker",
  component: ModelPickerDemo,
  args: { initialValue: { providerId: "anthropic", modelId: "claude-sonnet-4-5" } },
  parameters: { layout: "padded" },
} satisfies Meta<typeof ModelPickerDemo>;

export default meta;

type Story = StoryObj<typeof meta>;

async function openPicker(canvasElement: HTMLElement, name: string) {
  const canvas = within(canvasElement);
  const page = within(canvasElement.ownerDocument.body);
  const trigger = canvas.getByRole("button", { name });
  await userEvent.click(trigger);
  const dialog = await page.findByRole("dialog", { name: "Choose model" });
  const search = within(dialog).getByRole("combobox", { name: "Search models" });
  await waitFor(() => expect(search).toHaveFocus());

  return { trigger, dialog: within(dialog), page, search };
}

export const Overview: Story = {};

export const KeyboardSelection: Story = {
  play: async ({ canvasElement }) => {
    const { trigger, dialog, page, search } = await openPicker(
      canvasElement,
      "Model: Anthropic, Claude Sonnet 4.5",
    );

    const options = () => dialog.getAllByRole("option").map((option) => option.textContent);

    await expect(dialog.getByRole("option", { name: "Claude Sonnet 4.5" })).toHaveAttribute(
      "aria-selected",
      "true",
    );

    await expect(options()).toHaveLength(4);
    await expect(dialog.queryByRole("option", { name: "Claude Opus 4.1" })).not.toBeInTheDocument();

    await userEvent.keyboard("{ArrowDown}");
    await expect(search).toHaveAttribute(
      "aria-activedescendant",
      dialog.getByRole("option", { name: "Claude Haiku 4.5" }).id,
    );

    await userEvent.keyboard("{ArrowDown}");
    await expect(search).toHaveAttribute(
      "aria-activedescendant",
      dialog.getByRole("option", { name: "Default" }).id,
    );

    await userEvent.keyboard("{ArrowUp}{Enter}");
    await waitFor(() => expect(page.queryByRole("dialog")).not.toBeInTheDocument());
    await waitFor(() => expect(trigger).toHaveFocus());
    await expect(trigger).toHaveAccessibleName("Model: Anthropic, Claude Haiku 4.5");
    await expect(page.getByRole("status")).toHaveTextContent("Submits: 0");
  },
};

export const SearchAcrossProviders: Story = {
  play: async ({ canvasElement }) => {
    const { dialog, page, trigger } = await openPicker(
      canvasElement,
      "Model: Anthropic, Claude Sonnet 4.5",
    );

    await userEvent.keyboard("codex");
    await waitFor(() =>
      expect(dialog.queryByRole("option", { name: /Claude/ })).not.toBeInTheDocument(),
    );

    await expect(dialog.getByRole("option", { name: "GPT-5" })).toBeInTheDocument();
    await expect(dialog.getByRole("option", { name: "GPT-5 Pro" })).toHaveAccessibleDescription(
      /Requires a Pro plan/,
    );

    await userEvent.keyboard("{Control>}a{/Control}zzzz");
    await expect(await dialog.findByText("No models found")).toBeInTheDocument();

    await userEvent.keyboard("{Control>}a{/Control}codex tuned{Enter}");
    await waitFor(() => expect(page.queryByRole("dialog")).not.toBeInTheDocument());
    await expect(trigger).toHaveAccessibleName("Model: Codex, GPT-5 Codex");
  },
};

export const ReorderFavorites: Story = {
  play: async ({ canvasElement }) => {
    const { dialog } = await openPicker(canvasElement, "Model: Anthropic, Claude Sonnet 4.5");
    const names = () =>
      dialog
        .getAllByRole("option", { name: /^Claude/ })
        .map((option) => option.textContent?.match(/^Claude \w+/)?.[0]);

    await expect(names()).toEqual(["Claude Sonnet", "Claude Haiku"]);
    await userEvent.keyboard("{Alt>}{ArrowDown}{/Alt}");
    await waitFor(() => expect(names()).toEqual(["Claude Haiku", "Claude Sonnet"]));
    await expect(dialog.getByRole("status")).toHaveTextContent(
      "Claude Sonnet 4.5 moved to position 2 of 2.",
    );
  },
};

export const Shortcuts: Story = {
  play: async ({ canvasElement }) => {
    const { dialog, page, trigger } = await openPicker(
      canvasElement,
      "Model: Anthropic, Claude Sonnet 4.5",
    );

    await userEvent.keyboard("{Control>}{Shift>}/{/Shift}{/Control}");
    await expect(trigger).toHaveAccessibleDescription("High");
    await userEvent.click(dialog.getByRole("button", { name: "Cycle effort" }));
    await expect(trigger).toHaveAccessibleDescription("Low");

    const mac = /mac/i.test(navigator.platform);
    await userEvent.keyboard(
      mac ? "{Control>}{Meta>}2{/Meta}{/Control}" : "{Control>}{Alt>}2{/Alt}{/Control}",
    );

    await waitFor(() => expect(page.queryByRole("dialog")).not.toBeInTheDocument());
    await expect(trigger).toHaveAccessibleName("Model: Codex, Default (GPT-5)");
  },
};

export const AddModels: Story = {
  play: async ({ canvasElement }) => {
    const { dialog, page } = await openPicker(canvasElement, "Model: Anthropic, Claude Sonnet 4.5");

    await userEvent.tab();
    await expect(dialog.getByRole("button", { name: "Add models" })).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    await waitFor(() => expect(page.queryByRole("dialog")).not.toBeInTheDocument());
    await expect(page.getByRole("status")).toHaveTextContent("Add models requests: 1");
  },
};

export const NoFavorites: Story = {
  args: { favorites: false, effort: false },
  play: async ({ canvasElement }) => {
    const { dialog } = await openPicker(canvasElement, "Model: Anthropic, Claude Sonnet 4.5");

    await expect(dialog.getAllByRole("option")).toHaveLength(9);
    await expect(dialog.queryByRole("button", { name: "Cycle effort" })).not.toBeInTheDocument();
  },
};

export const LockedProvider: Story = {
  args: {
    initialValue: { providerId: "codex", modelId: "gpt-5" },
    lockedProviderIds: ["codex", "openrouter"],
  },
  play: async ({ canvasElement }) => {
    const { dialog, page, trigger } = await openPicker(canvasElement, "Model: Codex, GPT-5");

    await expect(dialog.queryByRole("option", { name: "Default" })).not.toBeInTheDocument();
    const locked = dialog.getByRole("option", { name: "Claude Haiku 4.5" });
    await expect(locked).toHaveAttribute("aria-disabled", "true");
    await expect(locked).toHaveAccessibleDescription(/Locked to this mission/);
    await userEvent.click(locked);
    await expect(page.getByRole("dialog", { name: "Choose model" })).toBeVisible();

    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(page.queryByRole("dialog")).not.toBeInTheDocument());
    await waitFor(() => expect(trigger).toHaveFocus());
    await expect(trigger).toHaveAccessibleName("Model: Codex, GPT-5");
  },
};

export const Loading: Story = {
  args: { initialValue: null, loadingProviderIds: ["pending"] },
  play: async ({ canvasElement }) => {
    const { dialog } = await openPicker(canvasElement, "Select model");

    await waitFor(() => expect(dialog.getByText("Loading models…")).toBeVisible());
  },
};
