import { Button } from "@chef/ui/components/button";
import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
  CommandShortcut,
} from "@chef/ui/components/command";
import { Kbd, KbdGroup } from "@chef/ui/components/kbd";
import { IconBilling } from "@pixilui/icons/react/billing";
import { IconCalculator } from "@pixilui/icons/react/calculator";
import { IconCalendar } from "@pixilui/icons/react/calendar";
import { IconLaugh } from "@pixilui/icons/react/laugh";
import { IconSettings } from "@pixilui/icons/react/settings";
import { IconUser } from "@pixilui/icons/react/user";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { useEffect, useState, type ComponentProps } from "react";
import { expect, userEvent, waitFor, within } from "storybook/test";

function CommandItems({ onRun }: { onRun: (command: string) => void }) {
  return (
    <CommandList>
      <CommandEmpty>No results found.</CommandEmpty>
      <CommandGroup heading="Suggestions">
        <CommandItem onSelect={() => onRun("Calendar")}>
          <IconCalendar />
          Calendar
        </CommandItem>
        <CommandItem onSelect={() => onRun("Search emoji")}>
          <IconLaugh />
          Search emoji
        </CommandItem>
        <CommandItem disabled onSelect={() => onRun("Calculator")}>
          <IconCalculator />
          Calculator
        </CommandItem>
      </CommandGroup>
      <CommandSeparator />
      <CommandGroup heading="Settings">
        <CommandItem onSelect={() => onRun("Profile")}>
          <IconUser />
          Profile
          <CommandShortcut>⌘P</CommandShortcut>
        </CommandItem>
        <CommandItem onSelect={() => onRun("Billing")}>
          <IconBilling />
          Billing
          <CommandShortcut>⌘B</CommandShortcut>
        </CommandItem>
        <CommandItem onSelect={() => onRun("Settings")}>
          <IconSettings />
          Settings
          <CommandShortcut>⌘S</CommandShortcut>
        </CommandItem>
      </CommandGroup>
    </CommandList>
  );
}

function InlinePalette(args: ComponentProps<typeof Command>) {
  const [lastCommand, setLastCommand] = useState("None");

  return (
    <div className="flex flex-col items-start gap-4 p-8">
      <div className="w-80 overflow-hidden rounded-container border">
        <Command {...args}>
          <CommandInput placeholder="Type a command or search..." />
          <CommandItems onRun={setLastCommand} />
        </Command>
      </div>
      <p role="status" className="text-body">
        Last command: {lastCommand}
      </p>
    </div>
  );
}

function PaletteDialog(args: ComponentProps<typeof Command>) {
  const [open, setOpen] = useState(false);
  const [lastCommand, setLastCommand] = useState("None");

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key.toLowerCase() === "k" && (event.metaKey || event.ctrlKey)) {
        event.preventDefault();
        setOpen((current) => !current);
      }
    }

    document.addEventListener("keydown", onKeyDown);

    return () => document.removeEventListener("keydown", onKeyDown);
  }, []);

  return (
    <div className="flex flex-col items-start gap-4 p-8">
      <div className="flex items-center gap-3">
        <Button variant="outline" onClick={() => setOpen(true)}>
          Open command palette
        </Button>
        <KbdGroup>
          <Kbd>⌘</Kbd>
          <Kbd>K</Kbd>
        </KbdGroup>
      </div>
      <CommandDialog open={open} onOpenChange={setOpen}>
        <Command {...args}>
          <CommandInput placeholder="Type a command or search..." />
          <CommandItems
            onRun={(command) => {
              setLastCommand(command);
              setOpen(false);
            }}
          />
        </Command>
      </CommandDialog>
      <p role="status" className="text-body">
        Last command: {lastCommand}
      </p>
    </div>
  );
}

const meta = {
  title: "Primitives/Command",
  component: Command,
  render: (args) => <InlinePalette {...args} />,
  args: { label: "Command menu", loop: false },
  argTypes: {
    label: { control: "text" },
    loop: { control: "boolean" },
    value: { control: false },
    onValueChange: { control: false },
    filter: { control: false },
  },
} satisfies Meta<typeof Command>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Palette: Story = {
  play: async ({ canvas }) => {
    const input = canvas.getByRole("combobox", { name: "Command menu" });
    await expect(canvas.getByRole("option", { name: /Profile/ })).toBeVisible();

    await userEvent.type(input, "bill");
    await waitFor(() => expect(canvas.queryByRole("option", { name: /Profile/ })).toBeNull());
    await expect(canvas.getByRole("option", { name: /Billing/ })).toBeVisible();

    await userEvent.clear(input);
    await userEvent.type(input, "zzz");
    await expect(await canvas.findByText("No results found.")).toBeVisible();
    await expect(canvas.queryByRole("option")).toBeNull();

    await userEvent.clear(input);
    await userEvent.type(input, "prof");
    await waitFor(() =>
      expect(canvas.getByRole("option", { name: /Profile/ })).toHaveAttribute(
        "aria-selected",
        "true",
      ),
    );

    await userEvent.keyboard("{Enter}");
    await expect(canvas.getByRole("status")).toHaveTextContent("Last command: Profile");

    await userEvent.clear(input);
    await userEvent.click(canvas.getByRole("option", { name: /Calculator/ }), {
      pointerEventsCheck: 0,
    });

    await expect(canvas.getByRole("option", { name: /Calculator/ })).toHaveAttribute(
      "aria-disabled",
      "true",
    );

    await expect(canvas.getByRole("status")).toHaveTextContent("Last command: Profile");

    await userEvent.click(canvas.getByRole("option", { name: /Calendar/ }));
    await expect(canvas.getByRole("status")).toHaveTextContent("Last command: Calendar");
  },
};

export const Dialog: Story = {
  render: (args) => <PaletteDialog {...args} />,
  play: async ({ canvas, canvasElement }) => {
    const page = within(canvasElement.ownerDocument.body);
    const trigger = canvas.getByRole("button", { name: "Open command palette" });

    await userEvent.click(trigger);
    const dialog = within(await page.findByRole("dialog", { name: "Command Palette" }));
    const input = dialog.getByRole("combobox", { name: "Command menu" });
    await waitFor(() => expect(input).toHaveFocus());
    await userEvent.type(input, "sett");
    await userEvent.keyboard("{Enter}");
    await waitFor(() => expect(page.queryByRole("dialog")).not.toBeInTheDocument());
    await waitFor(() => expect(trigger).toHaveFocus());
    await expect(canvas.getByRole("status")).toHaveTextContent("Last command: Settings");

    await userEvent.keyboard("{Control>}k{/Control}");
    await page.findByRole("dialog", { name: "Command Palette" });
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(page.queryByRole("dialog")).not.toBeInTheDocument());
    await waitFor(() => expect(trigger).toHaveFocus());
    await expect(canvas.getByRole("status")).toHaveTextContent("Last command: Settings");
  },
};
