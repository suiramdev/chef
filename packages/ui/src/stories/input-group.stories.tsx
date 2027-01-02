import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
  InputGroupText,
  InputGroupTextarea,
} from "@chef/ui/components/input-group";
import { Label } from "@chef/ui/components/label";
import { Separator } from "@chef/ui/components/separator";
import { IconClose } from "@pixilui/icons/react/close";
import { IconSearch } from "@pixilui/icons/react/search";
import { IconSendTo } from "@pixilui/icons/react/send-to";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { useRef, useState, type ComponentProps } from "react";
import { expect, userEvent } from "storybook/test";

const FRUITS = ["Apple", "Apricot", "Banana", "Blueberry", "Cherry", "Grape", "Mango"];

function FruitSearch(args: ComponentProps<typeof InputGroupInput>) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const needle = query.trim().toLowerCase();
  const matches = FRUITS.filter((fruit) => fruit.toLowerCase().includes(needle));

  return (
    <div className="flex w-80 flex-col gap-3">
      <InputGroup>
        <InputGroupInput
          {...args}
          ref={inputRef}
          aria-label="Search fruits"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        <InputGroupAddon>
          <IconSearch />
        </InputGroupAddon>
        <InputGroupAddon align="inline-end">
          <InputGroupText role="status">
            {matches.length} {matches.length === 1 ? "result" : "results"}
          </InputGroupText>
          {query ? (
            <InputGroupButton
              size="icon-xs"
              aria-label="Clear search"
              onClick={() => {
                setQuery("");
                inputRef.current?.focus();
              }}
            >
              <IconClose />
            </InputGroupButton>
          ) : null}
        </InputGroupAddon>
      </InputGroup>
      <ul aria-label="Fruits" className="flex flex-col gap-1 text-body">
        {matches.map((fruit) => (
          <li key={fruit}>{fruit}</li>
        ))}
      </ul>
    </div>
  );
}

const meta = {
  title: "Primitives/Input Group",
  component: InputGroupInput,
  render: (args) => <FruitSearch {...args} />,
  args: { placeholder: "Search fruits…", disabled: false, "aria-invalid": false },
  argTypes: {
    placeholder: { control: "text" },
    disabled: { control: "boolean" },
    "aria-invalid": { control: "boolean" },
    value: { control: false },
    defaultValue: { control: false },
    onChange: { control: false },
  },
} satisfies Meta<typeof InputGroupInput>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Search: Story = {
  play: async ({ canvas }) => {
    const input = canvas.getByRole("textbox", { name: "Search fruits" });
    await expect(canvas.queryByRole("button", { name: "Clear search" })).not.toBeInTheDocument();
    await userEvent.type(input, "an");
    await expect(canvas.getByRole("status")).toHaveTextContent("2 results");
    await expect(canvas.getAllByRole("listitem").map((item) => item.textContent)).toEqual([
      "Banana",
      "Mango",
    ]);

    await userEvent.click(canvas.getByRole("button", { name: "Clear search" }));
    await expect(input).toHaveValue("");
    await expect(input).toHaveFocus();
    await expect(canvas.getByRole("status")).toHaveTextContent("7 results");
    await expect(canvas.queryByRole("button", { name: "Clear search" })).not.toBeInTheDocument();
  },
};

export const Disabled: Story = {
  args: { disabled: true },
  play: async ({ canvas }) => {
    const input = canvas.getByRole("textbox", { name: "Search fruits" });
    await expect(input).toBeDisabled();
    await userEvent.type(input, "an", { pointerEventsCheck: 0 });
    await expect(input).toHaveValue("");
    await expect(canvas.getByRole("status")).toHaveTextContent("7 results");
  },
};

export const TextAddons: Story = {
  render: () => (
    <div className="flex w-80 flex-col gap-2">
      <Label htmlFor="input-group-website">Website</Label>
      <InputGroup>
        <InputGroupAddon>
          <InputGroupText>https://</InputGroupText>
        </InputGroupAddon>
        <InputGroupInput id="input-group-website" placeholder="example" className="-ml-2" />
        <InputGroupAddon align="inline-end">
          <InputGroupText>.com</InputGroupText>
        </InputGroupAddon>
      </InputGroup>
    </div>
  ),
};

export const WithTextarea: Story = {
  render: () => (
    <div className="w-96">
      <InputGroup>
        <InputGroupTextarea aria-label="Message" placeholder="Write a message…" />
        <Separator />
        <InputGroupAddon align="block-end" className="mt-2">
          <InputGroupText>Markdown supported</InputGroupText>
          <InputGroupButton variant="default" size="icon-xs" className="ml-auto" aria-label="Send">
            <IconSendTo />
          </InputGroupButton>
        </InputGroupAddon>
      </InputGroup>
    </div>
  ),
};
