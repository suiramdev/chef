import { Button } from "@chef/ui/components/button";
import { Kbd, KbdGroup } from "@chef/ui/components/kbd";
import { IconSearch } from "@pixilui/icons/react/search";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect } from "storybook/test";

const meta = {
  title: "Primitives/Kbd",
  component: Kbd,
  args: { children: "Esc" },
  argTypes: { children: { control: "text" } },
} satisfies Meta<typeof Kbd>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Key: Story = {};

export const Shortcuts: Story = {
  render: () => (
    <dl className="grid w-72 grid-cols-2 items-center gap-x-6 gap-y-3 text-body">
      <dt>Search</dt>
      <dd className="justify-self-end">
        <KbdGroup>
          <Kbd>⌘</Kbd>
          <Kbd>K</Kbd>
        </KbdGroup>
      </dd>
      <dt>New document</dt>
      <dd className="justify-self-end">
        <KbdGroup>
          <Kbd>⌘</Kbd>
          <Kbd>N</Kbd>
        </KbdGroup>
      </dd>
      <dt>Redo</dt>
      <dd className="justify-self-end">
        <KbdGroup>
          <Kbd>⌘</Kbd>
          <Kbd>⇧</Kbd>
          <Kbd>Z</Kbd>
        </KbdGroup>
      </dd>
      <dt>Close panel</dt>
      <dd className="justify-self-end">
        <Kbd>Esc</Kbd>
      </dd>
    </dl>
  ),
};

export const InText: Story = {
  render: () => (
    <p className="text-body text-muted-foreground">
      Press{" "}
      <KbdGroup>
        <Kbd>Ctrl</Kbd>
        <span>+</span>
        <Kbd>B</Kbd>
      </KbdGroup>{" "}
      to toggle the sidebar.
    </p>
  ),
};

export const InButton: Story = {
  render: () => (
    <Button variant="outline" className="w-64 justify-start">
      <IconSearch data-icon="inline-start" className="text-muted-foreground" />
      <span className="text-muted-foreground">Search…</span>
      <KbdGroup className="ml-auto">
        <Kbd>⌘</Kbd>
        <Kbd>K</Kbd>
      </KbdGroup>
    </Button>
  ),
};

export const FromShortcutString: Story = {
  render: () => (
    <dl className="grid w-72 grid-cols-2 items-center gap-x-6 gap-y-3 text-body">
      <dt>Command palette</dt>
      <dd className="justify-self-end">
        <KbdGroup keys="mod+shift+p" data-testid="palette" />
      </dd>
      <dt>Next page</dt>
      <dd className="justify-self-end">
        <KbdGroup keys={["Page Down"]} data-testid="next-page" />
      </dd>
    </dl>
  ),
  play: async ({ canvas }) => {
    await expect(canvas.getByTestId("palette").querySelectorAll("[data-slot=kbd]")).toHaveLength(3);
    await expect(canvas.getByTestId("palette")).toHaveTextContent(/P$/);
    await expect(canvas.getByTestId("next-page")).toHaveTextContent("Page Down");
  },
};
