import { IconAsterisk } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconAsterisk";
import { IconOpenai } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconOpenai";
import { Button } from "@chef/ui/components/button";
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
  type ModelPickerModel,
  type ModelPickerProvider,
  type ModelPickerValue,
} from "@chef/ui/components/model-picker";
import { Slider } from "@chef/ui/components/slider";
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
    badges: ["New"],
  },
  {
    id: "claude-haiku-4-5",
    providerId: "anthropic",
    name: "Claude Haiku 4.5",
    description: "Fast and lightweight",
    favorite: false,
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
    badges: ["Codex"],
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
  lockedProviderIds?: ReadonlyArray<string> | null;
  loadingProviderIds?: ReadonlyArray<string>;
  detail?: boolean;
}

const levels = ["Low", "Medium", "High"];

function ModelPickerDemo({
  initialValue,
  lockedProviderIds,
  loadingProviderIds,
  detail = false,
}: DemoProps) {
  const [level, setLevel] = useState(1);
  const [value, setValue] = useState(initialValue);
  const [models, setModels] = useState(initialModels);
  const [submits, setSubmits] = useState(0);
  const [addRequests, setAddRequests] = useState(0);

  return (
    <div className="flex w-full max-w-2xl flex-col gap-3 pt-96">
      <p role="status" className="text-sm text-muted-foreground">
        {value
          ? `Selected: ${value.providerId} / ${value.modelId ?? "default"}`
          : "Nothing selected"}
        {` · Submits: ${submits} · Add provider requests: ${addRequests}`}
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
              models={models}
              value={value}
              onValueChange={setValue}
              onFavoriteChange={(model, favorite) =>
                setModels((current) =>
                  current.map((entry) =>
                    entry.providerId === model.providerId && entry.id === model.id
                      ? { ...entry, favorite }
                      : entry,
                  ),
                )
              }
              lockedProviderIds={lockedProviderIds}
              loadingProviderIds={loadingProviderIds}
              onAddProvider={() => setAddRequests((count) => count + 1)}
              triggerDetail={detail ? levels[level] : undefined}
              renderDetail={
                detail
                  ? (row) => (
                      <div className="flex flex-col gap-3 p-3 text-sm">
                        <span className="font-medium">
                          {models.find(
                            (entry) =>
                              entry.providerId === row.providerId && entry.id === row.modelId,
                          )?.name ?? "Default"}
                        </span>
                        <span id="demo-reasoning">Reasoning · {levels[level]}</span>
                        <Slider
                          size="lg"
                          aria-labelledby="demo-reasoning"
                          min={0}
                          max={levels.length - 1}
                          step={1}
                          value={[level]}
                          getAriaValueText={(_formatted, next) => levels[next] ?? ""}
                          onValueChange={(next) => {
                            setValue(row);
                            setLevel([next].flat()[0] ?? 0);
                          }}
                        />
                      </div>
                    )
                  : undefined
              }
              footer={
                <Button variant="ghost" size="xs">
                  Manage providers
                </Button>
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

    await expect(trigger).toHaveAttribute("aria-expanded", "true");
    await expect(trigger).toHaveAttribute("type", "button");
    await expect(page.getByRole("status")).toHaveTextContent("Submits: 0");
    await expect(dialog.getByRole("button", { name: "Anthropic (API key)" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );

    await expect(dialog.getByRole("option", { name: "Claude Sonnet 4.5" })).toHaveAttribute(
      "aria-selected",
      "true",
    );

    await userEvent.keyboard("{ArrowDown}");
    const active = dialog.getByRole("option", { name: "Claude Haiku 4.5" });
    await expect(search).toHaveAttribute("aria-activedescendant", active.id);
    await userEvent.keyboard("{ArrowDown}");
    await expect(search).toHaveAttribute(
      "aria-activedescendant",
      dialog.getByRole("option", { name: "Default" }).id,
    );

    await userEvent.keyboard("{ArrowUp}{Enter}");

    await waitFor(() => expect(page.queryByRole("dialog")).not.toBeInTheDocument());
    await waitFor(() => expect(trigger).toHaveFocus());
    await expect(trigger).toHaveAccessibleName("Model: Anthropic, Claude Haiku 4.5");
    await expect(page.getByRole("status")).toHaveTextContent(
      "Selected: anthropic / claude-haiku-4-5",
    );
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

    await expect(dialog.getByRole("option", { name: "GPT-5 Codex" })).toBeInTheDocument();
    await expect(dialog.getByRole("option", { name: "GPT-5" })).toBeInTheDocument();

    await userEvent.keyboard("{Control>}a{/Control}zzzz");
    await expect(await dialog.findByText("No models found")).toBeInTheDocument();

    await userEvent.keyboard("{Control>}a{/Control}codex tuned{Enter}");
    await waitFor(() => expect(page.queryByRole("dialog")).not.toBeInTheDocument());
    await expect(trigger).toHaveAccessibleName("Model: Codex, GPT-5 Codex");
  },
};

export const FavoritesAndDefault: Story = {
  play: async ({ canvasElement }) => {
    const { dialog, page, trigger } = await openPicker(
      canvasElement,
      "Model: Anthropic, Claude Sonnet 4.5",
    );

    await userEvent.click(dialog.getByRole("button", { name: "Codex" }));
    const favorite = dialog.getByRole("button", { name: "Favorite GPT-5 Codex" });
    await expect(favorite).toHaveAttribute("aria-pressed", "false");
    await userEvent.click(favorite);
    await expect(dialog.getByRole("button", { name: "Unfavorite GPT-5 Codex" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );

    await userEvent.click(dialog.getByRole("button", { name: "Favorites" }));
    const favorites = within(dialog.getByRole("listbox", { name: "Favorite models" }));
    await expect(favorites.getByRole("option", { name: "GPT-5 Codex" })).toBeInTheDocument();
    await expect(favorites.getByRole("option", { name: "Claude Sonnet 4.5" })).toBeInTheDocument();
    await expect(
      favorites.queryByRole("option", { name: "Claude Haiku 4.5" }),
    ).not.toBeInTheDocument();

    await userEvent.click(dialog.getByRole("button", { name: "Codex" }));
    await userEvent.click(dialog.getByRole("option", { name: "Default (GPT-5)" }));
    await waitFor(() => expect(page.queryByRole("dialog")).not.toBeInTheDocument());
    await expect(page.getByRole("status")).toHaveTextContent("Selected: codex / default");
    await expect(trigger).toHaveAccessibleName("Model: Codex, Default (GPT-5)");
  },
};

export const AddProvider: Story = {
  play: async ({ canvasElement }) => {
    const { dialog, page, search, trigger } = await openPicker(
      canvasElement,
      "Model: Anthropic, Claude Sonnet 4.5",
    );

    await userEvent.keyboard("{Shift>}{Tab}{/Shift}");
    await expect(dialog.getByRole("button", { name: "Anthropic (API key)" })).toHaveFocus();
    await userEvent.keyboard("{End}");
    const add = dialog.getByRole("button", { name: "Add provider" });
    await expect(add).toHaveFocus();
    await expect(add).toHaveAttribute("tabindex", "-1");

    await userEvent.keyboard("{Enter}");
    await waitFor(() => expect(page.queryByRole("dialog")).not.toBeInTheDocument());
    await expect(page.getByRole("status")).toHaveTextContent("Add provider requests: 1");
    await expect(trigger).toHaveAccessibleName("Model: Anthropic, Claude Sonnet 4.5");
    await expect(search).not.toBeInTheDocument();
  },
};

export const LockedProvider: Story = {
  args: {
    initialValue: { providerId: "codex", modelId: "gpt-5" },
    lockedProviderIds: ["codex", "openrouter"],
    loadingProviderIds: ["codex"],
  },
  play: async ({ canvasElement }) => {
    const { dialog, search } = await openPicker(canvasElement, "Model: Codex, GPT-5");
    const claude = dialog.getByRole("button", { name: "Anthropic (Locked to this mission)" });
    await expect(claude).toHaveAttribute("aria-disabled", "true");
    await userEvent.click(claude);
    await expect(dialog.getByRole("listbox", { name: "Codex models" })).toBeInTheDocument();
    await expect(dialog.getByRole("status")).toHaveTextContent("Loading models…");
    await expect(dialog.getByRole("option", { name: "GPT-5 Pro" })).toHaveAttribute(
      "aria-disabled",
      "true",
    );

    await userEvent.click(dialog.getByRole("button", { name: "OpenRouter" }));
    const openrouter = within(dialog.getByRole("listbox", { name: "OpenRouter models" }));
    await expect(openrouter.getByRole("option", { name: "Kimi K2" })).not.toHaveAttribute(
      "aria-disabled",
    );

    await expect(openrouter.queryByRole("option", { name: /^Default/ })).not.toBeInTheDocument();

    await userEvent.click(search);
    await userEvent.keyboard("opus");
    const opus = dialog.getByRole("option", { name: "Claude Opus 4.1" });
    await expect(opus).toHaveAttribute("aria-disabled", "true");
    await expect(opus).toHaveAccessibleDescription("Locked to this mission");
    await userEvent.click(opus);
    await expect(dialog.getByRole("combobox", { name: "Search models" })).toBeVisible();
    await expect(within(canvasElement).getByRole("status")).toHaveTextContent(
      "Selected: codex / gpt-5",
    );

    await userEvent.keyboard("{Escape}");
    await waitFor(() =>
      expect(canvasElement.ownerDocument.body.querySelector("[role=dialog]")).toBeNull(),
    );

    await waitFor(() =>
      expect(
        within(canvasElement).getByRole("button", { name: "Model: Codex, GPT-5" }),
      ).toHaveFocus(),
    );
  },
};

export const DetailPane: Story = {
  args: { detail: true },
  play: async ({ canvasElement }) => {
    const trigger = within(canvasElement).getByRole("button", {
      name: "Model: Anthropic, Claude Sonnet 4.5",
    });

    await expect(trigger).toHaveAccessibleDescription("Medium");

    const { page } = await openPicker(canvasElement, "Model: Anthropic, Claude Sonnet 4.5");
    const pane = () =>
      within(
        canvasElement.ownerDocument.querySelector<HTMLElement>("[data-slot=model-picker-detail]")!,
      );

    await waitFor(() => expect(pane().getByText("Claude Sonnet 4.5")).toBeVisible());
    await userEvent.keyboard("{ArrowDown}");
    await waitFor(() => expect(pane().getByText("Claude Haiku 4.5")).toBeVisible());

    const slider = pane().getByRole("slider");
    await userEvent.click(slider);
    await userEvent.keyboard("{End}");
    await expect(slider).toHaveAttribute("aria-valuetext", "High");
    await expect(page.getByRole("dialog", { name: "Choose model" })).toBeVisible();
    await expect(within(canvasElement).getByRole("status")).toHaveTextContent(
      "Selected: anthropic / claude-haiku-4-5",
    );

    await userEvent.click(pane().getByText("Claude Haiku 4.5"));
    await userEvent.click(page.getByRole("button", { name: "Favorite Claude Opus 4.1" }));

    await expect(page.getByRole("dialog", { name: "Choose model" })).toBeVisible();

    await userEvent.keyboard("{Escape}");

    await waitFor(() =>
      expect(page.queryByRole("dialog", { name: "Choose model" })).not.toBeInTheDocument(),
    );
  },
};
