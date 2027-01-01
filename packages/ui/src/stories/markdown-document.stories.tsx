import { Button } from "@chef/ui/components/button";
import {
  MarkdownDocument,
  type MarkdownDocumentHandle,
} from "@chef/ui/components/markdown-document";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { useRef, useState } from "react";
import { expect, screen, userEvent, waitFor, within } from "storybook/test";

const spec = `# Saved searches

Let people save a filter and reuse it later.

## Acceptance criteria

- [ ] A saved search keeps its filters
- [x] It shows up in the sidebar

> Out of scope: sharing searches.`;

function DocumentDemo({ defaultValue }: { defaultValue?: string }) {
  const editor = useRef<MarkdownDocumentHandle>(null);
  const [markdown, setMarkdown] = useState(defaultValue ?? "");
  const [selected, setSelected] = useState<string | null>(null);

  return (
    <div className="flex w-full max-w-2xl flex-col gap-4 ps-12">
      <div className="flex gap-2">
        <Button
          variant="outline"
          size="sm"
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => setSelected(editor.current?.markSelection() ?? null)}
        >
          Mark selection
        </Button>
        <Button
          variant="outline"
          size="sm"
          disabled={selected === null}
          onClick={() => {
            editor.current?.replaceMarkedSelection(selected?.toLocaleUpperCase() ?? "");
            setSelected(null);
          }}
        >
          Shout it
        </Button>
      </div>
      <MarkdownDocument
        ref={editor}
        defaultValue={defaultValue}
        onChange={setMarkdown}
        placeholder="Write, or press / for blocks"
        aria-label="Spec"
      />
      <output aria-label="Selection" className="text-body text-muted-foreground">
        {selected ?? "Nothing marked"}
      </output>
      <pre
        aria-label="Markdown"
        className="rounded-control bg-muted p-3 text-caption whitespace-pre-wrap"
      >
        {markdown}
      </pre>
    </div>
  );
}

const meta = {
  title: "Chef/Markdown Document",
  component: DocumentDemo,
  parameters: { layout: "padded" },
} satisfies Meta<typeof DocumentDemo>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Shortcuts: Story = {
  play: async ({ canvas }) => {
    const input = canvas.getByRole("textbox", { name: "Spec" });

    await userEvent.click(input);
    await userEvent.keyboard("# Saved searches{Enter}Reuse a filter{Enter}[[ ] Keeps filters");

    await expect(canvas.getByRole("heading", { level: 1, name: "Saved searches" })).toBeVisible();
    await expect(canvas.getByRole("checkbox", { name: "Keeps filters" })).toHaveAttribute(
      "aria-checked",
      "false",
    );

    await waitFor(() =>
      expect(canvas.getByLabelText("Markdown")).toHaveTextContent(
        "# Saved searches Reuse a filter - [ ] Keeps filters",
      ),
    );
  },
};

export const BlockMenu: Story = {
  play: async ({ canvas }) => {
    const input = canvas.getByRole("textbox", { name: "Spec" });

    await userEvent.click(input);
    await userEvent.keyboard("/quo");

    const menu = await screen.findByRole("listbox", { name: "Blocks" });

    await expect(menu).toHaveTextContent("Quote");
    await waitFor(() => expect(input).toHaveAttribute("aria-activedescendant", "typeahead-item-0"));

    await userEvent.keyboard("{Enter}Keep it small");

    await expect(screen.queryByRole("listbox", { name: "Blocks" })).toBeNull();
    await waitFor(() =>
      expect(canvas.getByLabelText("Markdown")).toHaveTextContent("> Keep it small"),
    );
  },
};

export const ReplaceSelection: Story = {
  args: { defaultValue: spec },
  play: async ({ canvas }) => {
    const heading = canvas.getByRole("heading", { level: 1, name: "Saved searches" });

    await expect(
      canvas.getByRole("checkbox", { name: "It shows up in the sidebar" }),
    ).toHaveAttribute("aria-checked", "true");

    await userEvent.tripleClick(heading);
    await userEvent.click(canvas.getByRole("button", { name: "Mark selection" }));

    await expect(canvas.getByLabelText("Selection")).toHaveTextContent("Saved searches");

    await userEvent.click(canvas.getByRole("button", { name: "Shout it" }));

    await waitFor(() =>
      expect(canvas.getByLabelText("Markdown")).toHaveTextContent(/^# SAVED SEARCHES/),
    );

    await expect(canvas.getByLabelText("Markdown")).toHaveTextContent("## Acceptance criteria");
  },
};

const harnesses = `## Harnesses

| Harness | Id | Priority |
| --- | --- | --- |
| Claude Code | \`claude\` | existing |
| Codex | \`codex\` | P0 |`;

export const Document: Story = {
  args: { defaultValue: `${spec}\n\n${harnesses}` },
};

export const Table: Story = {
  args: { defaultValue: harnesses },
  play: async ({ canvas }) => {
    const table = canvas.getByRole("table");

    await expect(within(table).getAllByRole("columnheader")).toHaveLength(3);
    await expect(within(table).getByRole("cell", { name: "codex" })).toBeVisible();

    await userEvent.click(within(table).getByRole("cell", { name: "P0" }));
    await userEvent.click(await canvas.findByRole("button", { name: "Table actions" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Insert row below" }));
    await waitFor(() => expect(within(table).getAllByRole("row")).toHaveLength(4));
    await userEvent.keyboard("Amp");

    await waitFor(() =>
      expect(canvas.getByLabelText("Markdown")).toHaveTextContent(
        "| Harness | Id | Priority | | --- | --- | --- | | Claude Code | `claude` | existing | | Codex | `codex` | P0 | | Amp | | |",
      ),
    );
  },
};

export const InsertTable: Story = {
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole("textbox", { name: "Spec" }));
    await userEvent.keyboard("/table");
    await userEvent.click(await screen.findByRole("option", { name: "Table" }));
    await userEvent.keyboard("Name");

    await expect(within(canvas.getByRole("table")).getAllByRole("row")).toHaveLength(3);
    await waitFor(() =>
      expect(canvas.getByLabelText("Markdown")).toHaveTextContent(
        "| Name | | | | --- | --- | --- | | | | | | | | |",
      ),
    );
  },
};

export const BlockActions: Story = {
  args: { defaultValue: spec },
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole("heading", { level: 2, name: "Acceptance criteria" }));
    await userEvent.keyboard("{Control>}/{/Control}");

    const menu = await screen.findByRole("menu");

    await expect(menu).toHaveTextContent("Heading 2");
    await userEvent.click(within(menu).getByRole("menuitem", { name: /Duplicate/ }));

    await waitFor(() =>
      expect(
        canvas.getAllByRole("heading", { level: 2, name: "Acceptance criteria" }),
      ).toHaveLength(2),
    );

    await userEvent.keyboard("{Control>}/{/Control}");
    await userEvent.hover(await screen.findByRole("menuitem", { name: "Turn into" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Quote" }));

    await waitFor(() =>
      expect(canvas.getByLabelText("Markdown")).toHaveTextContent(
        "## Acceptance criteria > Acceptance criteria",
      ),
    );

    await userEvent.keyboard("{Control>}{Shift>}{ArrowUp}{/Shift}{/Control}");

    await waitFor(() =>
      expect(canvas.getByLabelText("Markdown")).toHaveTextContent(
        "> Acceptance criteria ## Acceptance criteria",
      ),
    );
  },
};

function pointAt(element: HTMLElement) {
  const box = element.getBoundingClientRect();

  element.dispatchEvent(
    new MouseEvent("mousemove", { bubbles: true, clientX: box.left + 4, clientY: box.top + 4 }),
  );
}

export const BlockHandle: Story = {
  args: { defaultValue: spec },
  play: async ({ canvas }) => {
    pointAt(canvas.getByText("Out of scope: sharing searches."));

    await userEvent.click(await canvas.findByRole("button", { name: /block actions/ }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Delete" }));

    await waitFor(() =>
      expect(canvas.getByLabelText("Markdown")).not.toHaveTextContent("Out of scope"),
    );
  },
};
