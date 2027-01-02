import {
  Combobox,
  ComboboxChip,
  ComboboxChips,
  ComboboxChipsInput,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
  ComboboxTrigger,
  ComboboxValue,
  useComboboxAnchor,
} from "@chef/ui/components/combobox";
import { Label } from "@chef/ui/components/label";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { expect, userEvent, waitFor, within } from "storybook/test";

const frameworks = ["Astro", "Next.js", "Nuxt", "Remix", "SvelteKit", "SolidStart"];

type FrameworkPickerProps = {
  disabled?: boolean;
  showTrigger?: boolean;
  showClear?: boolean;
};

function FrameworkPicker({
  disabled = false,
  showTrigger = true,
  showClear = true,
}: FrameworkPickerProps) {
  const [value, setValue] = useState<string | null>(null);

  return (
    <div className="flex w-64 flex-col gap-2">
      <Label htmlFor="combobox-framework">Framework</Label>
      <Combobox items={frameworks} value={value} onValueChange={setValue} disabled={disabled}>
        <ComboboxInput
          id="combobox-framework"
          placeholder="Search frameworks"
          disabled={disabled}
          showTrigger={showTrigger}
          showClear={showClear}
        />
        <ComboboxContent>
          <ComboboxEmpty>No frameworks found.</ComboboxEmpty>
          <ComboboxList>
            {(framework: string) => (
              <ComboboxItem key={framework} value={framework}>
                {framework}
              </ComboboxItem>
            )}
          </ComboboxList>
        </ComboboxContent>
      </Combobox>
      <p role="status" className="text-body text-muted-foreground">
        {value ? `Selected: ${value}` : "No framework selected"}
      </p>
    </div>
  );
}

function FrameworkChips() {
  const [value, setValue] = useState<string[]>(["Astro"]);
  const anchor = useComboboxAnchor();

  return (
    <div className="flex w-80 flex-col gap-2">
      <Label htmlFor="combobox-frameworks">Frameworks</Label>
      <Combobox multiple items={frameworks} value={value} onValueChange={setValue}>
        <ComboboxChips ref={anchor}>
          <ComboboxValue>
            {(selected: string[]) => (
              <>
                {selected.map((framework) => (
                  <ComboboxChip key={framework} removeLabel={`Remove ${framework}`}>
                    {framework}
                  </ComboboxChip>
                ))}
                <ComboboxChipsInput
                  id="combobox-frameworks"
                  placeholder={selected.length > 0 ? "" : "Add frameworks"}
                />
              </>
            )}
          </ComboboxValue>
        </ComboboxChips>
        <ComboboxContent anchor={anchor}>
          <ComboboxEmpty>No frameworks found.</ComboboxEmpty>
          <ComboboxList>
            {(framework: string) => (
              <ComboboxItem key={framework} value={framework}>
                {framework}
              </ComboboxItem>
            )}
          </ComboboxList>
        </ComboboxContent>
      </Combobox>
      <p role="status" className="text-body text-muted-foreground">
        {value.length > 0 ? `Selected: ${value.join(", ")}` : "No framework selected"}
      </p>
    </div>
  );
}

const branches = [
  ...Array.from({ length: 40 }, (_, index) => `chore/task-${index + 1}`),
  "dev",
  "feat/search",
];

function BranchPicker() {
  const [value, setValue] = useState<string | null>("dev");

  return (
    <Combobox
      items={branches}
      value={value}
      onValueChange={(next: string | null) => {
        if (next) setValue(next);
      }}
    >
      <ComboboxTrigger aria-label={`Branch: ${value}`}>{value}</ComboboxTrigger>
      <ComboboxContent className="w-64">
        <ComboboxInput
          showTrigger={false}
          placeholder="Search branches"
          aria-label="Search branches"
        />
        <ComboboxEmpty>No branches match.</ComboboxEmpty>
        <ComboboxList>
          {(branch: string) => (
            <ComboboxItem key={branch} value={branch}>
              {branch}
            </ComboboxItem>
          )}
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
  );
}

const meta = {
  title: "Primitives/Combobox",
  component: FrameworkPicker,
  args: { disabled: false, showTrigger: true, showClear: true },
  argTypes: {
    disabled: { control: "boolean" },
    showTrigger: { control: "boolean" },
    showClear: { control: "boolean" },
  },
} satisfies Meta<typeof FrameworkPicker>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Filtering: Story = {
  play: async ({ canvas, canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    const input = canvas.getByRole("combobox", { name: "Framework" });
    await expect(canvas.getByRole("status")).toHaveTextContent("No framework selected");

    await userEvent.click(input);
    await userEvent.keyboard("s");
    await body.findByRole("listbox");
    await waitFor(() =>
      expect(body.queryByRole("option", { name: "Nuxt" })).not.toBeInTheDocument(),
    );

    await expect(body.queryByRole("option", { name: "Remix" })).not.toBeInTheDocument();
    await waitFor(() => expect(body.getByRole("option", { name: "SvelteKit" })).toBeVisible());
    await expect(body.getByRole("option", { name: "SolidStart" })).toBeVisible();

    await userEvent.keyboard("v");
    await waitFor(() =>
      expect(body.queryByRole("option", { name: "SolidStart" })).not.toBeInTheDocument(),
    );

    await userEvent.click(body.getByRole("option", { name: "SvelteKit" }));

    await waitFor(() => expect(body.queryByRole("listbox")).not.toBeInTheDocument());
    await expect(input).toHaveValue("SvelteKit");
    await expect(canvas.getByRole("status")).toHaveTextContent("Selected: SvelteKit");

    await userEvent.click(canvas.getByRole("button", { name: "Clear" }));
    await expect(input).toHaveValue("");
    await expect(canvas.getByRole("status")).toHaveTextContent("No framework selected");
  },
};

export const OptionsButton: Story = {
  args: { showClear: false },
  play: async ({ canvas, canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    const trigger = canvas.getByRole("button", { name: "Show options" });
    await expect(trigger).toHaveAttribute("aria-expanded", "false");

    await userEvent.click(trigger);
    await waitFor(() => expect(body.getByRole("listbox")).toBeVisible());
    await expect(trigger).toHaveAttribute("aria-expanded", "true");
    await expect(body.getAllByRole("option")).toHaveLength(frameworks.length);
  },
};

export const Keyboard: Story = {
  args: { showClear: false },
  play: async ({ canvas, canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    const input = canvas.getByRole("combobox", { name: "Framework" });

    await userEvent.click(input);
    await userEvent.keyboard("nu");
    await waitFor(() => expect(body.getByRole("option", { name: "Nuxt" })).toBeVisible());
    await userEvent.keyboard("{ArrowDown}{Enter}");
    await waitFor(() => expect(body.queryByRole("listbox")).not.toBeInTheDocument());
    await expect(input).toHaveValue("Nuxt");
    await expect(canvas.getByRole("status")).toHaveTextContent("Selected: Nuxt");
  },
};

export const NoResults: Story = {
  play: async ({ canvas, canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    await userEvent.click(canvas.getByRole("combobox", { name: "Framework" }));
    await userEvent.keyboard("zzz");
    await waitFor(() => expect(body.getByText("No frameworks found.")).toBeVisible());
    await expect(body.queryByRole("option")).not.toBeInTheDocument();
  },
};

export const Disabled: Story = {
  args: { disabled: true },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("combobox", { name: "Framework" })).toBeDisabled();
  },
};

export const MultipleChips: Story = {
  render: () => <FrameworkChips />,
  play: async ({ canvas, canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    const input = canvas.getByRole("combobox", { name: "Frameworks" });
    await expect(canvas.getByRole("status")).toHaveTextContent("Selected: Astro");

    await userEvent.click(input);
    await userEvent.keyboard("rem");
    await userEvent.click(await body.findByRole("option", { name: "Remix" }));
    await expect(canvas.getByRole("status")).toHaveTextContent("Selected: Astro, Remix");
    await waitFor(() => expect(canvas.getByRole("button", { name: "Remove Remix" })).toBeVisible());

    await userEvent.click(canvas.getByRole("button", { name: "Remove Astro" }));
    await expect(canvas.getByRole("status")).toHaveTextContent("Selected: Remix");
    await expect(canvas.queryByRole("button", { name: "Remove Astro" })).not.toBeInTheDocument();
  },
};

export const SearchInPopup: Story = {
  render: () => <BranchPicker />,
  play: async ({ canvas, canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    await userEvent.click(canvas.getByRole("combobox", { name: "Branch: dev" }));
    const input = await body.findByRole("combobox", { name: "Search branches" });
    await waitFor(() => expect(input).toHaveFocus());

    await userEvent.keyboard("search");
    await expect(input).toHaveValue("search");
    await waitFor(() => expect(body.getAllByRole("option")).toHaveLength(1));

    await userEvent.click(body.getByRole("option", { name: "feat/search" }));
    await waitFor(() => expect(body.queryByRole("listbox")).not.toBeInTheDocument());
    await expect(canvas.getByRole("combobox", { name: "Branch: feat/search" })).toBeVisible();
  },
};
