import {
  Menubar,
  MenubarCheckboxItem,
  MenubarContent,
  MenubarGroup,
  MenubarItem,
  MenubarLabel,
  MenubarMenu,
  MenubarRadioGroup,
  MenubarRadioItem,
  MenubarSeparator,
  MenubarShortcut,
  MenubarSub,
  MenubarSubContent,
  MenubarSubTrigger,
  MenubarTrigger,
} from "@chef/ui/components/menubar";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState, type ComponentProps } from "react";
import { expect, userEvent, waitFor, within } from "storybook/test";

function EditorMenubar(args: ComponentProps<typeof Menubar>) {
  const [lastAction, setLastAction] = useState("None");
  const [wordWrap, setWordWrap] = useState(false);
  const [lineNumbers, setLineNumbers] = useState(true);
  const [zoom, setZoom] = useState("100");

  return (
    <div className="flex flex-col items-start gap-4 p-8">
      <Menubar {...args}>
        <MenubarMenu>
          <MenubarTrigger>File</MenubarTrigger>
          <MenubarContent>
            <MenubarGroup>
              <MenubarItem onClick={() => setLastAction("Created a file")}>
                New file
                <MenubarShortcut>⌘N</MenubarShortcut>
              </MenubarItem>
              <MenubarItem onClick={() => setLastAction("Saved the file")}>
                Save
                <MenubarShortcut>⌘S</MenubarShortcut>
              </MenubarItem>
              <MenubarItem disabled>
                Print
                <MenubarShortcut>⌘P</MenubarShortcut>
              </MenubarItem>
            </MenubarGroup>
            <MenubarSeparator />
            <MenubarSub>
              <MenubarSubTrigger>Share</MenubarSubTrigger>
              <MenubarSubContent>
                <MenubarItem onClick={() => setLastAction("Copied a share link")}>
                  Copy link
                </MenubarItem>
                <MenubarItem onClick={() => setLastAction("Shared by email")}>Email</MenubarItem>
              </MenubarSubContent>
            </MenubarSub>
          </MenubarContent>
        </MenubarMenu>
        <MenubarMenu>
          <MenubarTrigger>Edit</MenubarTrigger>
          <MenubarContent>
            <MenubarGroup>
              <MenubarItem onClick={() => setLastAction("Undid the last change")}>
                Undo
                <MenubarShortcut>⌘Z</MenubarShortcut>
              </MenubarItem>
              <MenubarItem onClick={() => setLastAction("Redid the last change")}>
                Redo
                <MenubarShortcut>⇧⌘Z</MenubarShortcut>
              </MenubarItem>
            </MenubarGroup>
            <MenubarSeparator />
            <MenubarGroup>
              <MenubarItem onClick={() => setLastAction("Cut the selection")}>
                Cut
                <MenubarShortcut>⌘X</MenubarShortcut>
              </MenubarItem>
              <MenubarItem onClick={() => setLastAction("Copied the selection")}>
                Copy
                <MenubarShortcut>⌘C</MenubarShortcut>
              </MenubarItem>
              <MenubarItem onClick={() => setLastAction("Pasted the clipboard")}>
                Paste
                <MenubarShortcut>⌘V</MenubarShortcut>
              </MenubarItem>
            </MenubarGroup>
          </MenubarContent>
        </MenubarMenu>
        <MenubarMenu>
          <MenubarTrigger>View</MenubarTrigger>
          <MenubarContent>
            <MenubarCheckboxItem checked={wordWrap} onCheckedChange={setWordWrap}>
              Word wrap
            </MenubarCheckboxItem>
            <MenubarCheckboxItem checked={lineNumbers} onCheckedChange={setLineNumbers}>
              Line numbers
            </MenubarCheckboxItem>
            <MenubarSeparator />
            <MenubarGroup>
              <MenubarLabel inset>Zoom</MenubarLabel>
              <MenubarRadioGroup value={zoom} onValueChange={setZoom}>
                <MenubarRadioItem value="90">90%</MenubarRadioItem>
                <MenubarRadioItem value="100">100%</MenubarRadioItem>
                <MenubarRadioItem value="125">125%</MenubarRadioItem>
              </MenubarRadioGroup>
            </MenubarGroup>
          </MenubarContent>
        </MenubarMenu>
      </Menubar>
      <ul
        aria-label="Editor settings"
        className="flex flex-col gap-1 text-body text-muted-foreground"
      >
        <li>Word wrap: {wordWrap ? "On" : "Off"}</li>
        <li>Line numbers: {lineNumbers ? "On" : "Off"}</li>
        <li>Zoom: {zoom}%</li>
      </ul>
      <p role="status" className="text-body">
        Last action: {lastAction}
      </p>
    </div>
  );
}

const meta = {
  title: "Primitives/Menubar",
  component: Menubar,
  render: (args) => <EditorMenubar {...args} />,
  args: { disabled: false, loopFocus: true, modal: true },
  argTypes: {
    disabled: { control: "boolean" },
    loopFocus: { control: "boolean" },
    modal: { control: "boolean" },
  },
} satisfies Meta<typeof Menubar>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Editor: Story = {
  play: async ({ canvas, canvasElement }) => {
    const page = within(canvasElement.ownerDocument.body);
    const file = canvas.getByRole("menuitem", { name: "File" });
    const edit = canvas.getByRole("menuitem", { name: "Edit" });
    await expect(canvas.getByRole("status")).toHaveTextContent("Last action: None");
    await userEvent.click(file);
    const newFile = await page.findByRole("menuitem", { name: /New file/ });
    await waitFor(() => expect(newFile).toBeVisible());
    await expect(file).toHaveAttribute("aria-expanded", "true");

    await userEvent.keyboard("{ArrowRight}");
    await waitFor(() => expect(edit).toHaveAttribute("aria-expanded", "true"));
    await waitFor(() => expect(file).toHaveAttribute("aria-expanded", "false"));
    await waitFor(() =>
      expect(page.queryByRole("menuitem", { name: /New file/ })).not.toBeInTheDocument(),
    );

    await userEvent.click(await page.findByRole("menuitem", { name: /Undo/ }));
    await waitFor(() => expect(page.queryByRole("menu")).not.toBeInTheDocument());
    await expect(canvas.getByRole("status")).toHaveTextContent(
      "Last action: Undid the last change",
    );

    await userEvent.click(canvas.getByRole("menuitem", { name: "View" }));
    const wordWrap = await page.findByRole("menuitemcheckbox", { name: "Word wrap" });
    await expect(wordWrap).toHaveAttribute("aria-checked", "false");
    await userEvent.click(wordWrap);
    await expect(wordWrap).toHaveAttribute("aria-checked", "true");
    await expect(canvas.getByText("Word wrap: On")).toBeInTheDocument();
  },
};
